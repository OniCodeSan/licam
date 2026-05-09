# Room Join Flow (Phase 1)

End-to-end flow that lights up `workspace → project → API key → room → join token → WS → LiveKit → presence → leave`. This document is the operating manual for the flow.

## End-to-end sequence

```
operator (curl)            api                    postgres            redis           livekit
     │                      │                       │                   │               │
1.   │ POST /v1/auth/register                       │                   │               │
     │ ─────────────────────▶│ insert workspace + user + member ───────▶│               │
     │ ◀── { token (session, aud=aurora-dashboard) }│                   │               │
     │                      │                       │                   │               │
2.   │ POST /v1/projects (Bearer session)           │                   │               │
     │ ─────────────────────▶│ insert project ─────▶│                   │               │
     │ ◀── { project }      │                       │                   │               │
     │                      │                       │                   │               │
3.   │ POST /v1/projects/:id/api-keys               │                   │               │
     │ ─────────────────────▶│ generate ak_live_… + argon2 hash ──────▶│               │
     │ ◀── { raw, prefix }  │   (raw shown ONCE)    │                   │               │
     │                      │                       │                   │               │
4.   │ POST /v1/rooms (X-API-Key)                   │                   │               │
     │ ─────────────────────▶│ scope rooms:write    │                   │               │
     │                      │ insert room ─────────▶│                   │               │
     │                      │ buildEvent room.created                   │               │
     │                      │ eventStore.persist ──▶│ event_log         │               │
     │                      │ eventBus.publish ──────────────▶│ XADD aurora:bus:domain  │
     │ ◀── { room }         │                       │                   │               │
     │                      │                       │                   │               │
5.   │ POST /v1/rooms/:id/join-token (X-API-Key)    │                   │               │
     │ ─────────────────────▶│ scope live:write     │                   │               │
     │                      │ ensureActiveSession (advisory lock) ────▶│               │
     │                      │ if created: room.status='live' + live.started event       │
     │                      │ signEmbedToken (aud=room:<id>, ttl=300s)                  │
     │                      │ mintLiveKitToken (livekitRoom=aurora-<id>) ──────────────▶│
     │ ◀── { embedToken,     │                       │                   │               │
     │       livekitToken,   │                       │                   │               │
     │       livekitUrl,     │                       │                   │               │
     │       sessionId }     │                       │                   │               │
     │                      │                       │                   │               │
6.   │ (browser SDK)        │                       │                   │               │
     │ WSS /realtime?token+roomId ─────────────────▶│                   │               │
     │                      │ verifyWsConnection    │                   │               │
     │                      │   - jose verify       │                   │               │
     │                      │   - audience=room:<id>│                   │               │
     │                      │   - exp check         │                   │               │
     │                      │   - replay defense    │                   │               │
     │                      │     idempotency.acquire(`ws:<jti>:<conn>`) ▶│             │
     │                      │ INSERT live_participants ─▶│              │               │
     │                      │ presence.heartbeat ──────────────────────▶│ ZADD          │
     │                      │ socket.join(room:<id>)                    │               │
     │                      │ buildEvent viewer.joined                  │               │
     │                      │ persist + publish ───▶│                   │ XADD          │
     │ ◀── connected ack ───│                       │                   │               │
     │                      │                       │                   │               │
7.   │ LiveKit connect      │                       │                   │               │
     │ ─────────────────────────────────────────────────────────────────────────────▶│  │
     │ ◀── room joined ──────────────────────────────────────────────────────────────│  │
     │                      │                       │                   │               │
8.   │ presence:heartbeat (every ~15s)              │                   │               │
     │ ─────────────────────▶│ ConnectionRateLimiter.consume('presence')                │
     │                      │ presence.heartbeat ──────────────────────▶│ ZADD          │
     │                      │   (NO Postgres write)                     │               │
     │                      │                       │                   │               │
9.   │ disconnect           │                       │                   │               │
     │ ─────────────────────▶│ presence.leave ──────────────────────────▶│ ZREM         │
     │                      │ UPDATE live_participants.left_at ▶│      │               │
     │                      │ buildEvent viewer.left { reason }         │               │
     │                      │ persist + publish ───▶│                   │ XADD          │
     │                      │ endSessionIfEmpty ───▶│                   │               │
     │                      │   if last leaver: live.ended + room.status='ended'        │
```

## Operator runbook

```bash
# 0. Boot the stack and migrate
make up
make migrate

# 1. Register workspace + owner user
curl -s -X POST http://localhost:3000/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{
    "email": "owner@example.com",
    "password": "supersecure-12chars",
    "workspaceSlug": "demo",
    "workspaceName": "Demo"
  }' | jq -r .token | tee /tmp/aurora-session.txt
SESSION=$(cat /tmp/aurora-session.txt)

# 2. Create project
PROJECT=$(curl -s -X POST http://localhost:3000/v1/projects \
  -H "Authorization: Bearer $SESSION" \
  -H 'Content-Type: application/json' \
  -d '{ "name":"e2e","env":"live" }' | jq -r .id)

# 3. Issue API key (raw secret returned once)
APIKEY=$(curl -s -X POST http://localhost:3000/v1/projects/$PROJECT/api-keys \
  -H "Authorization: Bearer $SESSION" \
  -H 'Content-Type: application/json' \
  -d '{ "scopes":["rooms:write","rooms:read","live:write"] }' | jq -r .raw)

# 4. Create room
ROOM=$(curl -s -X POST http://localhost:3000/v1/rooms \
  -H "X-API-Key: $APIKEY" \
  -H 'Content-Type: application/json' \
  -d '{ "visibility":"public" }' | jq -r .id)

# 5. Mint join token
JOIN=$(curl -s -X POST http://localhost:3000/v1/rooms/$ROOM/join-token \
  -H "X-API-Key: $APIKEY" \
  -H 'Content-Type: application/json' \
  -d '{ "identity":"alice","role":"host" }')
echo $JOIN | jq

# 6. Open the viewer test page with the join payload as URL params:
#    http://localhost:5174/?roomId=…&embedToken=…&livekitUrl=…&livekitToken=…&apiBase=http://localhost:3000
```

After Connect: API logs show `viewer.joined`. After Disconnect: `viewer.left` and (if you were alone) `live.ended`.

## Validations the flow exercises

| Requirement                     | How                                                                                                                                                        |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Replay protection               | `verifyWsConnection` reserves `ws:<jti>:<connectionId>`. Same socket replaying the same token is rejected; different socket can re-use (refresh-friendly). |
| Rate limits                     | `@fastify/rate-limit` (REST) + `ConnectionRateLimiter` (WS).                                                                                               |
| Redis presence cleanup          | `presence.leave()` on every disconnect (clean or transport-close). Sweep evicts stale entries after `ttlSeconds`.                                          |
| Reconnect handling              | New `connectionId` per reconnect; uniq `(session_id, connection_id)` lets multiple devices coexist. Embed-token TTL of 5 min covers a brief network blip.  |
| Event persistence               | `eventStore.persist()` writes to `events.event_log` BEFORE `eventBus.publish()`. The unique constraint on `event_id` deduplicates redeliveries.            |
| Event ordering                  | Per-stream order is guaranteed by Redis Streams. Within one room: `room.created → live.started → viewer.joined → viewer.left → live.ended`.                |
| Audience binding                | Embed JWT carries `aud=room:<id>`; mismatched roomId in WS handshake → 401.                                                                                |
| Scope enforcement               | `request.requireScope('live:write')` + per-route `requireScope('rooms:write')`.                                                                            |
| Cross-project access            | `room.projectId !== apiKey.projectId` → 403 `wrong_project`.                                                                                               |
| Concurrency on session creation | Postgres advisory lock keyed on `roomId` ensures one `live_session` per room even under racing join-token requests.                                        |
| Idempotent participant insert   | Uniq idx `(session_id, connection_id)`; duplicate connect → no-op (logged).                                                                                |
| Idempotent left_at update       | `WHERE left_at IS NULL` so a re-fired disconnect doesn't move the timestamp.                                                                               |

## Logging map

Every lifecycle hop emits a structured log line with `correlationId`:

| Hop                                     | Log message                    | Correlation             |
| --------------------------------------- | ------------------------------ | ----------------------- |
| REST request                            | (default request log)          | `requestId`             |
| Domain mutation                         | `room.created`, `room.updated` | `requestId`             |
| Live session created (first join-token) | `live.started`                 | `requestId`             |
| WS handshake                            | `ws_connected_start`           | `correlationId=ws-<id>` |
| Auth failure                            | `ws_auth_failed`               | `socketId`              |
| Participant inserted                    | `viewer.joined`                | `correlationId=ws-<id>` |
| Heartbeat failure                       | `heartbeat_failed`             | `socketId`              |
| Disconnect                              | `viewer.left`                  | `correlationId=ws-<id>` |
| Empty room → session ended              | `live.ended`                   | `correlationId=ws-<id>` |

## Out of scope (this iteration)

- Polished viewer UI (Phase 5 ships the SDK + iframe).
- Cross-node Socket.IO Redis adapter (works fine on a single API replica; multi-node lands when we add the adapter wiring + a sharing test).
- Recording lifecycle (Phase 4).
- Webhook outbound delivery (Phase 4).
- Analytics rollup (Phase 6).
