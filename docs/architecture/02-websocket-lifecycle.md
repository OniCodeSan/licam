# WebSocket Lifecycle

Browsers connect to Aurora over Socket.IO for chat, presence, and reactions. LiveKit handles all media — Aurora never carries audio/video frames.

## Connection sequence

```
client                 nginx                 api (Socket.IO)            redis
  │                      │                         │                     │
  │── GET /v1/embed/token ▶│── REST ▶│             │                     │
  │                      │           │ verify API key + scope            │
  │                      │           │ mint embed JWT (aud=room:<id>)    │
  │◀── { token } ────────│           │                                   │
  │                      │                         │                     │
  │── WSS /chat?token=… ▶│── upgrade ─────────────▶│                     │
  │                      │                         │ verifyWsConnection()│
  │                      │                         │   - jose verify     │
  │                      │                         │   - audience check  │
  │                      │                         │   - exp check       │
  │                      │                         │   - replay defense  │
  │                      │                         │     (idempotency.acquire `ws:<jti>:<conn>`)
  │                      │                         │                     │
  │                      │                         │ presence.heartbeat()│──── ZADD ───▶│
  │                      │                         │ emit viewer.joined  │──── XADD ───▶│
  │◀──── room:state ─────│◀────────────────────────│                     │
```

## Per-event flow (chat send)

```
client            api gateway                       redis             postgres / bus
  │                    │                              │                       │
  │ chat:send {body} ▶ │                              │                       │
  │                    │ ConnectionRateLimiter.consume('chat')                │
  │                    │ → over budget? deny + violations++; maybe disconnect │
  │                    │                                                      │
  │                    │ moderation prefilter                                 │
  │                    │   - automod regex / future AI hook                   │
  │                    │   - if blocked: ack {status:'rejected'}              │
  │                    │                                                      │
  │                    │ insert chat_messages (body + metadata jsonb)         │──▶
  │                    │ buildEvent('message.sent', v1) + publish to bus      │──▶
  │                    │                                                      │
  │                    │ Socket.IO broadcast → room namespace via Redis adapter│
  │◀── chat:new ───────│                                                      │
```

## Per-event flow (reaction burst)

Reactions are HIGH frequency and LOW value individually. Aurora batches them per-room before broadcasting, capped to ~5 broadcasts/second per room.

```
clients ──── reaction:send (many) ──▶ api ─── Throttler.consume(identity)
                                          ─── Batcher.add(roomId, kind)
                                                     │
                                          flushed every 200ms or 50 items
                                                     ▼
                                          io.to(room).emit('reaction:burst', counts)
```

## Heartbeats

- Client sends `presence:heartbeat` every 15s.
- Server calls `PresenceRegistry.heartbeat(roomId, connectionId)` → one Redis ZADD. **No DB write.**
- A periodic sweeper task (1/min/room) calls `PresenceRegistry.sweep()`, removes stale entries, and emits `viewer.left` events with `reason='disconnected'`.

## Disconnect

```
1. Socket disconnect (client closed, network broken, kicked, …)
2. Server handler runs immediately:
   - presence.leave(roomId, connectionId)
   - update live_participants.left_at
   - buildEvent('viewer.left', v1, reason='left'|'disconnected'|'kicked')
3. Other connections in the room receive participant:left via Socket.IO.
```

## Reconnect

- Each device/tab has its own `connectionId`. Reconnects produce a NEW `connectionId`.
- The same `identity` may have multiple active connections at once.
- Application layer collapses multiple-device presence as needed (e.g. show "online" if ANY connection is alive).

## Replay protection

- The embed JWT carries a `jti`-equivalent (defaults to `sub:iat`).
- On WS upgrade, `(jti, connectionId)` is reserved in the idempotency store with a 10-minute TTL. Reusing the SAME `(jti, connectionId)` pair within that window is rejected.
- This prevents an attacker who copies a token from also stealing the connection.

## Failure modes

| Scenario                       | Behavior                                                   |
| ------------------------------ | ---------------------------------------------------------- |
| Redis adapter down             | Single-node fanout still works; cross-node breaks. Alert.  |
| LiveKit down                   | Chat/presence keep working (separate subsystem).           |
| Identity sends 100 reactions/s | Throttler caps; Batcher coalesces; broadcast is bounded.   |
| Token expires mid-session      | Server emits `auth:expired`; client re-mints + reconnects. |
| Network partition              | Sweep evicts stale entries after `ttlSeconds`.             |
