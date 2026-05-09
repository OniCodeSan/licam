# Stability & Chaos Handbook

Aurora's realtime control plane is asynchronous, multi-actor, and partial-failure-prone. This document captures the assumptions, failure modes, and recovery semantics we commit to.

## Acceptable failure modes

The system is designed to **degrade**, never **silently corrupt**. The categories below are explicit allowances; everything outside them is a bug.

| Class                             | What we accept                                                            |
| --------------------------------- | ------------------------------------------------------------------------- |
| Brief Redis hiccup                | A heartbeat or two may be skipped; the sweeper closes the gap.            |
| Brief Postgres latency spike      | REST p99 climbs; existing WS sessions stay alive.                         |
| API node crash                    | Open WS sessions drop client-side; reaper reclaims orphaned DB rows.      |
| One LiveKit webhook lost          | Reconciliation worker (Phase 4) catches up by polling LK API.             |
| One LiveKit webhook duplicated    | Idempotency dedup on `egress_id` / `event_id`.                            |
| Out-of-order LiveKit webhook      | Each handler is idempotent + last-write-wins on numeric counters.         |
| Same `viewer.left` from two paths | event_id unique constraint dedupes; `left_at IS NULL` guards UPDATE.      |
| Network partition between nodes   | Each node serves its half; Redis adapter resyncs on heal.                 |
| Cold start with no consumers      | Bus events buffer to MAXLEN `~100k` (oldest drop on overflow).            |
| Idempotency Redis cold start      | Replay window resets — worst case is a tolerated re-process of one event. |

## Ordering assumptions (and where we DON'T rely on them)

- **Per-stream Redis order** is honored: events written to `aurora:bus:domain` are delivered in the order they were XADD'd.
- **Cross-stream order is NOT guaranteed.** If we ever shard, consumers must use the `occurredAt` field for relative ordering between rooms.
- Within one room: `room.created → live.started → viewer.joined → ... → viewer.left → live.ended` is the canonical order. The room state machine ([03-room-state-machine.md](03-room-state-machine.md)) enforces it on writes.
- Workers MUST be commutative on the events they process within a single batch. Replaying the same event must produce no observable change.

## Eventual consistency expectations

- **Presence** is eventually consistent: a death of an API node leaves stale Redis ZSET entries until the reaper sweeps them (≤ `presenceTtlSeconds × 2`).
- **Participant rows** are eventually consistent: orphans persist until the reaper closes them (≤ `participantStaleSeconds + reaperIntervalMs`).
- **Live session status** lags participant cleanup by at most one reaper pass.
- **Webhook deliveries** are at-least-once with bounded retry (Phase 4).

## Reconnect rules of engagement

- An embed token is bound to `aud = room:<id>` and an `(jti, connectionId)` pair. A new socket may reuse the same token until expiry; the same socket cannot.
- Reconnects produce a NEW `connectionId` in `live_participants`. Multiple devices per identity is normal — the application layer collapses if needed.
- A reconnect after the embed token expired requires a fresh mint via the customer's backend.

## Discovered races + mitigations

| #   | Race                                                                 | Mitigation                                                                          |
| --- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | Concurrent `join-token` for the same room                            | `pg_advisory_xact_lock` keyed on `roomId` in `ensureActiveSession`.                 |
| 2   | Two viewers leave simultaneously → double `live.ended`               | `endSessionIfEmpty` UPDATE … WHERE `ended_at IS NULL` returns at most one row.      |
| 3   | Reaper + clean disconnect both fire `viewer.left`                    | Deterministic `eventId` via `stableUuid` + unique constraint on event_log.event_id. |
| 4   | API node restarts mid-session                                        | Reaper's orphan close + presence sweep on next pass.                                |
| 5   | Customer revokes API key while a request is in flight                | Cache invalidation on the prefix + 60 s TTL bound on stale entries.                 |
| 6   | Replay of the same embed token on a stolen connection                | `(jti, connectionId)` reservation in the idempotency store.                         |
| 7   | LiveKit `room_started` webhook lost                                  | Reconciliation worker (Phase 4); not yet exercised here.                            |
| 8   | Cross-node broadcast skew during Socket.IO Redis adapter (re)connect | Single-node fanout still works; multi-node reconverges within seconds.              |

## Observability surface

| Metric                                      | What it tells you                                                       |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| `aurora_ws_connect_total{result,reason}`    | Connect throughput + failure reasons.                                   |
| `aurora_ws_connections_active`              | Live socket count per node.                                             |
| `aurora_ws_disconnect_total{reason}`        | Disconnect mix; spike on `disconnected` ≈ network or LB churn.          |
| `aurora_ws_rate_limit_drops_total{kind}`    | Hot clients getting throttled.                                          |
| `aurora_ws_killed_by_limiter_total`         | Connections nuked for sustained abuse.                                  |
| `aurora_room_participants{roomId}`          | In-process gauge per room. Sum across nodes for the global view.        |
| `aurora_session_started_total`              | Fresh `live_sessions` per period.                                       |
| `aurora_session_ended_total{reason}`        | last_viewer_left vs reaper.                                             |
| `aurora_event_published_total{type}`        | Bus throughput per event type.                                          |
| `aurora_event_publish_failures_total{type}` | Bus pressure / Redis distress.                                          |
| `aurora_event_persisted_total{type}`        | Newly inserted rows in event_log.                                       |
| `aurora_event_duplicate_drops_total{type}`  | Retries hitting the unique constraint (good — replay safety in action). |
| `aurora_redis_op_duration_seconds{op}`      | p99 tail on hot Redis ops (zadd, zrem).                                 |
| `aurora_reaper_run_total{outcome}`          | Reaper liveness; `outcome=error` is alerting territory.                 |
| `aurora_reaper_orphans_recovered_total`     | Steady non-zero rate is normal; sudden spikes ≈ API churn.              |
| `aurora_reaper_sessions_closed_total`       | Same.                                                                   |

## Stress testing — the harness

`apps/loadtest` ships scenarios:

| Scenario | Validates                                                            |
| -------- | -------------------------------------------------------------------- |
| `steady` | Connect throughput, sustained heartbeats, clean teardown.            |
| `storm`  | Reconnect correctness; no duplicated sessions or ghost participants. |
| `fanout` | Many-observer broadcast path stays bounded.                          |
| `mixed`  | Combined steady + storm — closer to production traffic profile.      |

Operator usage:

```bash
# 1. Boot the stack and migrate
make up && make migrate

# 2. Get an API key with rooms:write + live:write
SESSION=$(curl -s -X POST http://localhost:3000/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"l@b.c","password":"loadtest12chars","workspaceSlug":"l","workspaceName":"L"}' \
  | jq -r .token)
PROJECT=$(curl -s -X POST http://localhost:3000/v1/projects \
  -H "Authorization: Bearer $SESSION" -H 'Content-Type: application/json' \
  -d '{"name":"loadtest"}' | jq -r .id)
APIKEY=$(curl -s -X POST http://localhost:3000/v1/projects/$PROJECT/api-keys \
  -H "Authorization: Bearer $SESSION" -H 'Content-Type: application/json' \
  -d '{"scopes":["rooms:write","live:write"]}' | jq -r .raw)

# 3. Run a storm
pnpm --filter @aurora/loadtest dev -- \
  --scenario=storm --api-base=http://localhost:3000 \
  --api-key=$APIKEY --concurrency=200 --duration=60

# 4. Watch /metrics during the run
watch -n 2 'curl -s http://localhost:3000/metrics | grep aurora_'
```

A passing storm run reports:

- `connect.ok` ≫ `connect.fail`
- `disconnect.client_namespace_disconnect` ≈ `connect.ok`
- API logs show no `disconnect_handler_failed` errors
- `aurora_reaper_orphans_recovered_total` may climb if we're racing the reaper, but does not unbounded-grow

## What the harness does NOT do (yet)

- Doesn't drive LiveKit (use LiveKit's own load tooling).
- Doesn't simulate Redis/Postgres failures (use `docker pause aurora-redis` for now).
- Doesn't validate cross-node fanout end-to-end (run two API replicas behind nginx for that).
- Doesn't verify event-log row counts after a run (Phase 1.6 follow-up).
