# Realtime Interactions & Media Lifecycle

Phase 2.5 lights up the **outbound** half of the realtime control plane:
chat sends, reactions, moderation, and the LiveKit media bridge.

## Inbound wire protocol

| Event                | Payload                                      | Server action                                                                                     |
| -------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `presence:heartbeat` | (none)                                       | Rate-limit; ZADD presence; no DB write.                                                           |
| `chat:send`          | `{ clientMessageId, body, metadata? }` + ack | Rate-limit; persist (idempotent on `clientMessageId`); emit `message.sent`; broadcast `chat:new`. |
| `reaction:send`      | `{ kind }`                                   | Rate-limit; enqueue in per-room Batcher; eventually broadcast `reaction:burst`.                   |
| `moderation:mute`    | `{ targetIdentity, reason? }` + ack          | Role check; audit row; emit `user.muted`; broadcast `user:muted`.                                 |
| `moderation:hide`    | `{ messageId, reason? }` + ack               | Role check; UPDATE chat_messages.status='hidden'; emit `message.hidden`; broadcast `chat:hidden`. |
| `moderation:kick`    | `{ targetIdentity, reason? }` + ack          | Role check; audit row; force-disconnect target sockets in the room.                               |

## Outbound wire protocol

| Event                | Payload                                              | Notes                                                                                                   |
| -------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `connected`          | `{ sessionId, heartbeatMs }`                         | First server message after auth.                                                                        |
| `room:snapshot`      | `{ v, participants, recentMessages }`                | Sent once per (re)connect — clients seed local state from this.                                         |
| `participant:joined` | `{ identity, role }`                                 | Broadcast on every fresh `connectionId`.                                                                |
| `participant:left`   | `{ identity, reason }`                               | `reason` is `"left"`, `"disconnected"`, or `"kicked"`.                                                  |
| `chat:new`           | `{ messageId, identity, body, metadata, createdAt }` | One per persisted message. The SDK may also fire optimistic versions locally (with `optimistic: true`). |
| `chat:hidden`        | `{ messageId, actor }`                               | Moderator hide; SDK removes the message from local lists.                                               |
| `reaction:burst`     | `{ counts: Record<kind, number> }`                   | Coalesced over a 250 ms window per room.                                                                |
| `user:muted`         | `{ identity, actor, reason? }`                       | Application layer interprets (kick from chat UI, etc.).                                                 |

## Chat write path — idempotency contract

```
SDK                          server                       postgres
 │                              │                            │
 │  sendChat("hi")              │                            │
 │  → clientMessageId = uuid()  │                            │
 │  ─ socket.emit('chat:send',  │                            │
 │     { clientMessageId, body, │                            │
 │       metadata }, ack) ────▶ │                            │
 │                              │ rate limit (chat)          │
 │                              │ persistChatMessage:        │
 │                              │   INSERT … ON CONFLICT     │
 │                              │     DO NOTHING             │
 │                              │     RETURNING id  ────────▶│
 │                              │  if rows>0: newlyInserted  │
 │                              │  else: SELECT existing     │
 │                              │ if newlyInserted:          │
 │                              │   buildEvent('message.sent')
 │                              │   eventStore + eventBus    │
 │                              │   ns.to(room).emit('chat:new')
 │  ◀─ ack { ok, messageId,     │                            │
 │     duplicate, status }      │                            │
 │  → resolve sendChat Promise  │                            │
 │  → emit 'chat:ack'           │                            │
```

Properties:

- A retry of the same `clientMessageId` lands once.
- A reconnect after `sendChat()` was called replays the in-memory `pendingChats` queue. The same `clientMessageId` round-trips to the same canonical `messageId`.
- The optimistic local emission of `chat:new` (when the consumer opts in) carries `optimistic: true` and `clientMessageId` so consumers can reconcile.

## Reaction batching

Inbound `reaction:send` events feed a **per-room** Batcher:

- `maxItems: 200` — flush early on hot rooms.
- `maxIntervalMs: 250` — bounded latency for cold rooms.
- `maxQueueSize: 1000` — overflow drops oldest, reports via `onDrop`.

On flush:

```
items = [{ identity: u, kind: fire }, …]      (200 entries)
counts = { fire: 142, heart: 58 }
ns.to('room:<id>').emit('reaction:burst', { counts })
INSERT INTO core.reactions (…) VALUES (…)     (one batch INSERT)
buildEvent('reaction.sent', { kind: 'fire', identity: rep })   (one event per kind)
```

Why one event per kind, not per reaction:

- Event-log size stays bounded under storms (10k reactions/s would otherwise produce 10k rows/s).
- Phase 6 analytics derives per-kind counts from the room+window aggregation.

## Moderation propagation

Mute and hide-message both append a row to `core.moderation_events` (audit) and emit a domain event. The "currently muted?" projection comes from "max(created_at) per (room_id, target_identity)" — derived state, not a flag column. That keeps moderation history replayable.

Kick is different: the audit row records the action, but the actual ejection is `socket.disconnect(true)` for every socket in the room with the target identity. The disconnect handler's existing path emits `viewer.left { reason: 'kicked' }` automatically — no separate kick event.

Race conditions:

| Race                              | Outcome                                                                                                   |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Two moderators mute the same user | Both audit rows persist; the `user:muted` broadcast fires twice. Application layer collapses if it wants. |
| Hide on an already-hidden message | UPDATE returns 0 rows → ack `{ ok: true, hidden: false }`. No-op.                                         |
| Kick on a target who already left | `fetchSockets()` returns 0 matches → ack `{ ok: true, kicked: 0 }`.                                       |

## Snapshot semantics

`room:snapshot` is the client's source-of-truth on (re)connect:

- `participants`: distinct active identities in the current `live_session`.
- `recentMessages`: last 50 visible messages, oldest-first.
- Versioned (`v: 1`) — bumping `v` is a breaking change.

The SDK's React hooks seed from the snapshot, then de-dupe subsequent `chat:new` / `participant:joined` events by id/identity. A reconnect that produces a fresh snapshot replaces local state — server is authoritative.

## LiveKit boundary

| Aurora                           | LiveKit                             |
| -------------------------------- | ----------------------------------- |
| auth, permissions                | media transport (SFU)               |
| room lifecycle (`live_sessions`) | track lifecycle (publish/subscribe) |
| presence (Redis ZSET)            | active speakers                     |
| chat / reactions / moderation    | TURN/STUN, simulcast, recording     |
| events (`events.event_log`)      | webhooks (back into Aurora)         |

LiveKit types appear ONLY in:

- [`apps/api/src/modules/live/livekit.ts`](../../apps/api/src/modules/live/livekit.ts) — server-side token mint.
- [`packages/sdk-js/src/media.ts`](../../packages/sdk-js/src/media.ts) — browser-side adapter.

Anywhere else, leaks are bugs.

## MediaAdapter event mapping

LiveKit event → Aurora event:

| LiveKit                                     | Aurora                                                            |
| ------------------------------------------- | ----------------------------------------------------------------- |
| `connected`                                 | `media:connected` `{ livekitRoom }`                               |
| `disconnected`                              | `media:disconnected` `{ reason }`                                 |
| `reconnecting`                              | `media:reconnecting` `{}`                                         |
| `connectionStateChanged → failed`           | `media:failed` `{ reason }`                                       |
| `trackPublished`, `localTrackPublished`     | `track:published` `{ identity, trackSid, kind }`                  |
| `trackUnpublished`, `localTrackUnpublished` | `track:unpublished` `{ identity, trackSid, kind }`                |
| `activeSpeakersChanged`                     | `participant:speaking` `{ identity, speaking: true }` per speaker |

`participant:speaking` currently fires only the on-transition list. Consumers track "stopped speaking" via the absence of an identity in the next event. Refinement (delta tracking) lands when needed.

## Reconnect synchronization

When the SDK reconnects:

1. `tokenManager.acquire('reconnect')` — the freshest token is always used.
2. New WS connection → server emits `connected` + `room:snapshot`.
3. SDK calls `flushPendingChats()` — every queued chat re-fires with its
   original `clientMessageId`. The server dedupes via the unique index.
4. React hooks reseed from the snapshot.

Media (LiveKit) reconnects are independent of the Aurora WS reconnect. The MediaAdapter's `media:reconnecting` / `media:connected` events fire on the LiveKit cycle; consumers can show separate UI states for each.

## Failure modes

| Scenario                                   | Behavior                                                                                                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duplicate `sendChat` (retry, double-click) | Same `clientMessageId` → server returns existing row, ack carries `duplicate: true`.                                                               |
| `sendChat` while disconnected              | Queued in `pendingChats`. Replays on reconnect.                                                                                                    |
| Chat ack times out (10 s)                  | SDK emits `chat:ack { status: 'rejected', error: 'ack_timeout' }` and KEEPS the message queued. The next reconnect retries (server still dedupes). |
| Stale embed token on reconnect             | `verifyWsConnection` rejects → `connect_error` → SDK schedules reconnect → token manager refreshes via provider.                                   |
| Reaction flood from one identity           | `ConnectionRateLimiter.consume('reaction')` rejects after budget; server-side Batcher then bounds broadcast rate.                                  |
| Two moderators race on a hide              | Second UPDATE returns 0 rows; ack `hidden: false`.                                                                                                 |
| Media drops while WS persists              | LiveKit emits `disconnected`; the AuroraRoom WS stays connected. `media:disconnected` event fires; chat continues unaffected.                      |
| WS drops while media persists              | Symmetric: `disconnected` on Aurora; LiveKit Room unaffected. SDK reconnects independently.                                                        |
| Server restart                             | Both planes drop. SDK reconnects (auto). Reaper closes orphan participants.                                                                        |

## Performance bounds (Phase 2.5)

| Surface                             | Throughput cap                                  | Failure mode if exceeded                            |
| ----------------------------------- | ----------------------------------------------- | --------------------------------------------------- |
| `chat:send` per connection          | 8 / 10 s (`ConnectionRateLimiter.budgets.chat`) | Excess rejected with `rate_limited` error.          |
| `reaction:send` per connection      | 20 / 5 s                                        | Excess silently dropped (fire-and-forget).          |
| `presence:heartbeat` per connection | 4 / 10 s                                        | Excess dropped + counted; sustained → `shouldKill`. |
| `moderation:*` per connection       | 5 / 60 s                                        | Excess rejected with `rate_limited` error.          |
| Reaction broadcast per room         | ≤ 4 / s (250 ms flush window)                   | Coalesced into one frame per window.                |
