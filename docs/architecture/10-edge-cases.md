# Discovered Edge Cases (Phase 1)

Real edge cases surfaced while implementing the join flow. Each entry has the failure mode, the resolution we shipped, and any follow-up work it implies.

## 1. Concurrent join-token requests for the same room

**Symptom (without protection):** two near-simultaneous `POST /v1/rooms/:id/join-token` calls each see "no active session" and INSERT, producing two `live_sessions` rows for one room.

**Resolution:** [`session-registry.ts`](../../apps/api/src/modules/live/session-registry.ts) wraps the lookup-and-insert in a transaction guarded by `pg_advisory_xact_lock` keyed off the room UUID. The lock is held only for the duration of the transaction; cost is one round-trip.

**Follow-up:** when we add explicit `POST /v1/rooms/:id/start`, the lock pattern moves there. `ensureActiveSession` then becomes a pure read.

## 2. Client reconnects with the SAME embed token

**Symptom:** browser tab loses network for 30 s, reconnects with the (still-valid) embed token. Naïve replay defense — keying replay only on `jti` — would reject this as a reuse.

**Resolution:** the replay key is `ws:<jti>:<connectionId>`. Each reconnect gets a brand-new `socket.id`, so the pair is fresh. A token re-used on the SAME `connectionId` is the only thing rejected (which is what we want — that's a real replay attempt).

**Follow-up:** decide on a short-lived embed token TTL (currently 5 min). Reconnects past the TTL must re-mint via the customer's backend.

## 3. Multiple devices, one identity

**Symptom:** "Alice on phone" and "Alice on laptop" look like two presence entries; naive uniqueness on `(session_id, identity)` would block the second device.

**Resolution:** the uniqueness in `live_participants` is on `(session_id, connection_id)`, NOT identity. Application-layer "is this user online?" collapses by identity if needed.

## 4. Disconnect before `viewer.joined` is persisted

**Symptom:** browser closes the tab in the millisecond between `socket.io connect` and our async DB INSERT. The `disconnect` handler fires before the participant row exists.

**Resolution:** the `disconnect` handler reads from the in-memory `state` map. If the entry isn't present (because `onConnect` didn't finish), `onDisconnect` returns early. No phantom `viewer.left` event is emitted. The presence ZADD didn't run either, so there's nothing to clean up.

**Follow-up:** if we ever insert presence BEFORE the DB row, swap the order — presence first, DB second is fine; the inverse is dangerous because a sweep could fire a `viewer.left` for a participant that was never `viewer.joined`'ed.

## 5. Last-leaver race with `endSessionIfEmpty`

**Symptom:** two viewers leave at the same moment. Both run `endSessionIfEmpty`. Naïvely, both could emit `live.ended`.

**Resolution:** `endSessionIfEmpty` does an UPDATE … WHERE `ended_at IS NULL` and only emits `live.ended` if the UPDATE returned a row. Postgres serializes the two — only one wins.

**Follow-up:** consider a grace period (e.g. don't end the session for 30 s after the last leaver, in case they rejoin). Currently the session ends immediately, which is fine for now and easier to reason about.

## 6. Idempotent retries hitting `event_log`

**Symptom:** worker re-delivery (or any retry) produces the same `event_id`. Without dedup we'd see duplicate rows.

**Resolution:** `events.event_log.event_id` carries a UNIQUE constraint, and `PostgresEventStore.persist` uses `INSERT … ON CONFLICT DO NOTHING RETURNING id`. The return distinguishes "newly inserted" from "already there" so callers know whether to fire side-effects.

## 7. API key revocation is invisible to in-flight cached principals

**Symptom:** the auth middleware caches `(prefix, hash, scopes)` in Redis for 60 s to amortize argon2 cost. A revocation in that window would still authenticate.

**Resolution:** the DELETE handler deletes the cache key for the revoked prefix immediately. Worst-case latency on revocation is ~0 (synchronous DEL).

**Follow-up:** longer TTLs (or no Redis cache) increase exposure. Phase 1+ adds a "revoked at" check directly in the cached entry so even a stale entry can self-invalidate.

## 8. WS auth rate-limit storm

**Symptom:** a misbehaving client hammers WS connect with bad tokens. Each attempt does an argon2 verify (none, actually — embed JWT verify is cheap) and the replay-key reservation. Floods Redis with `idempotency:set` calls.

**Resolution:** the existing Fastify rate limiter doesn't apply to Socket.IO upgrades (different transport). Phase 1 trusts the LB's connection-rate ceiling for now; the in-process `ConnectionRateLimiter` only kicks in once a connection is established.

**Follow-up:** add a Redis-backed connect-rate counter keyed by IP and reject upgrades above threshold. Probably lives in the gateway middleware.

## 9. `live.started` emitted only when session is FRESHLY created

**Symptom:** if `ensureActiveSession` returns an existing session, we MUST NOT re-emit `live.started`. Otherwise downstream rollups double-count.

**Resolution:** `ensureActiveSession` returns `{ session, created }`. The route emits the event only when `created === true`. Tests for this pattern land when we add integration tests; for now the read path is small and well-isolated.

## 10. `viewer.left` from a sweep vs. a clean disconnect

**Symptom:** the presence sweeper runs every minute. If a viewer's network drops AND the sweeper runs before the socket's TCP timeout fires, we may emit `viewer.left` from the sweeper AND from `socket.on('disconnect')`.

**Resolution:** the `live_participants.left_at` UPDATE is guarded by `WHERE left_at IS NULL`. The second-arriving emitter writes nothing. The event log will show two `viewer.left` rows for the same connection — `eventId` is unique on each, but we accept the small duplication. Consumers SHOULD be idempotent on `(roomId, connectionId)`.

**Follow-up:** push dedup into the bus: `idempotency.acquire(\`viewer-left:<sessionId>:<connectionId>\`)` before the persist + publish. This makes the duplication invisible to consumers.

## 11. `correlationId` propagation across the WS boundary

**Symptom:** REST requests get a `requestId` automatically. WS connects don't go through the REST request lifecycle, so the per-handler `withCorrelation()` wrapper isn't applied.

**Resolution:** the gateway sets `correlationId: 'ws-<socketId>'` manually on the child logger and on every event. Logs join across HTTP and WS via the `correlationId` that the customer's backend can pass back when correlating events to its own user actions.

**Follow-up:** accept a `correlationId` from the embed-token mint request and bake it into the embed JWT (a `cor` custom claim). The gateway then reads it off the verified claims.

## 12. Restart of API while sockets are connected

**Symptom:** API rolls / dies. All Socket.IO connections drop. We've stored their participant rows but the `disconnect` handler can't run.

**Resolution:** none in Phase 1 — `live_participants.left_at` will be NULL forever for those rows. The presence sweeper (Phase 1.5) clears the Redis side; analytics rollups can join `viewer.joined` to "now()" if `left_at IS NULL` and the session has ended.

**Follow-up:** an idempotent "abandoned-session reaper" worker that, on API startup, scans for `live_participants` with `left_at IS NULL` whose `live_sessions.ended_at IS NOT NULL` and emits the missing `viewer.left` events.
