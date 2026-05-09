# Presence Lifecycle

Presence is **ephemeral** by design. Heartbeats live entirely in Redis. Postgres only sees meaningful lifecycle events.

## Why Redis-only for heartbeats

A 10k-viewer room beating once every 15s is ~700 ops/sec just for one room. Multiplied across the platform that's tens of thousands of writes per second of zero-value bookkeeping. Redis handles that natively in a sorted set; Postgres should never see it.

## Data layout

One Redis sorted set per room:

```
KEY:    aurora:presence:room:<roomId>
TYPE:   ZSET
MEMBER: <connectionId>           (one entry per device/tab)
SCORE:  <unix-ms of last heartbeat>
TTL:    ttlSeconds × 4 (refreshed on every ZADD)
```

Operations (all O(log N) or better):

- `heartbeat()` → ZADD + EXPIRE
- `leave()` → ZREM
- `count()` → ZCARD
- `listAlive()` → ZRANGEBYSCORE (cutoff, +inf)
- `sweep()` → ZRANGEBYSCORE (−inf, cutoff) + ZREMRANGEBYSCORE

Implementation: [packages/realtime-core/src/presence.ts](../../packages/realtime-core/src/presence.ts).

## Lifecycle events that DO persist

Only meaningful state transitions emit domain events and write to `core.live_participants`:

| Event           | When                                            | Persists                      |
| --------------- | ----------------------------------------------- | ----------------------------- |
| `viewer.joined` | First successful WS upgrade for a connection    | `live_participants.joined_at` |
| `viewer.left`   | Clean disconnect, kick, OR sweep-detected stale | `live_participants.left_at`   |
| `user.muted`    | Moderation action                               | `moderation_events`           |

Heartbeats themselves are NEVER persisted.

## Sweep cadence

A scheduler (api-side) runs once per minute per active room:

```
for each active room:
  evicted = presence.sweep(roomId)
  for connId in evicted:
    publish viewer.left { reason: 'disconnected' }
```

`active room` = appears in a small Redis set `aurora:presence:active-rooms` updated on every join/leave. Empty rooms are skipped automatically.

## Multi-device support

`connectionId` is the unit of presence — a user signed in on phone + laptop has two entries with the same `identity`. The application layer collapses if needed (e.g. "online" when ANY connection is alive).

## Failure modes

| Scenario                      | Behavior                                                                   |
| ----------------------------- | -------------------------------------------------------------------------- |
| Redis restart                 | Sorted sets are restored from AOF; sweep catches stragglers.               |
| Network blip drops heartbeats | Sweep evicts after `ttlSeconds`; `viewer.left` fires.                      |
| Sweeper crash                 | `expire()` on the key prevents indefinite growth.                          |
| Hot rooms (10k+ viewers)      | Single sorted set is fine; cluster shards by `roomId` if needed (Phase 7). |
