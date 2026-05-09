# Operator Admin & Recovery Guarantees

The administrative surface of Aurora — what operators can inspect, what they can change, and what the system recovers automatically.

## Authentication

Single shared key: `ADMIN_API_KEY` (env var, ≥ 32 chars). Required on every `/v1/admin/*` request as `X-Admin-Key`. Leaving the env unset disables the entire admin surface.

In production this MUST be combined with network-level controls — VPC IP allowlist, mTLS at the LB, or both. The shared secret is defense-in-depth, not the only line.

## Endpoints

| Method | Path                               | Purpose                                                                             |
| ------ | ---------------------------------- | ----------------------------------------------------------------------------------- |
| GET    | `/v1/admin/health`                 | live rooms / active sessions / presence key count                                   |
| GET    | `/v1/admin/queues`                 | bus length + xinfo + webhook delivery counts (pending/dlq/failed)                   |
| GET    | `/v1/admin/rooms?status=…&limit=…` | list rooms                                                                          |
| GET    | `/v1/admin/rooms/:id`              | inspect a room (room + active session + participants + recordings + presence count) |
| POST   | `/v1/admin/rooms/:id/close`        | force-end the active session + flip room to `ended`                                 |
| POST   | `/v1/admin/events/:id/replay`      | re-publish a stored event onto the bus                                              |
| POST   | `/v1/admin/deliveries/:id/retry`   | reset a webhook delivery row to `pending`                                           |

## Operator console

Browser-friendly read view at `http://<api-host>/admin/`. Polls the JSON endpoints every 5 s. Inputs:

- **API base** — pre-filled from `window.location.origin`, override for cross-host operation.
- **X-Admin-Key** — paste the shared secret.

Click any room row to inspect; "Force close" button confirms before issuing the POST.

The console is intentionally a single static file ([apps/api/static/index.html](../../apps/api/static/index.html)). No build step, no framework. If the customer wants polish, point Grafana at `/metrics` and don't touch the console.

## Recovery guarantees

| Subject                                                          | Guarantee                                                                                                       | Mechanism                           |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| **Crashed API node mid-session**                                 | All open sockets drop; on reconnect to a healthy node, snapshot replays full state.                             | gateway snapshot + reaper           |
| **API node never re-runs `disconnect`**                          | Orphan participant rows reclaimed within `participantStaleSeconds + reaper interval`.                           | `runReaperOnce` orphan path         |
| **Stuck `live_session` (no participants left, but no terminal)** | Closed within one reaper pass; emits `live.ended`.                                                              | `runReaperOnce` empty-session path  |
| **Stale Redis presence ZSETs**                                   | Swept on every reaper pass; evicted entries become `viewer.left` events.                                        | `presence.sweep()`                  |
| **Recording stuck in `queued` / `processing`**                   | Marked `failed` with `failure_reason='reaper_stale_*'` after `recordingStaleSeconds`; emits `recording.failed`. | reaper extension                    |
| **Webhook customer endpoint flapping**                           | Circuit breaker pauses for 5 min after >50% failures in last 20 attempts.                                       | per-endpoint Redis sliding window   |
| **Webhook DLQ accumulation**                                     | Visible in `/v1/admin/queues`; retry via the admin endpoint.                                                    | `webhook_deliveries.status = 'dlq'` |
| **Bus consumer restart**                                         | XAUTOCLAIM rescues PEL entries older than 5 min into the new consumer.                                          | `EventFanoutConsumer.reclaim()`     |

## Eventual consistency expectations

| Surface                                                   | Lag bound (typical)                                   |
| --------------------------------------------------------- | ----------------------------------------------------- |
| Presence (Redis ZSET → DB participant row)                | ≤ `participantStaleSeconds + 60 s`                    |
| Live session ended (last leave → `live_session.ended_at`) | ≤ 1 reaper pass (60 s)                                |
| Recording stuck → failed                                  | ≤ `recordingStaleSeconds + 60 s` (default 2 h + 60 s) |
| Webhook delivery on flapping endpoint                     | bounded by retry schedule (24 h max)                  |
| Cross-node Socket.IO room broadcast                       | ≤ Redis pub/sub propagation (sub-second)              |

These are SLO inputs, not guarantees of timeliness — pick alerting thresholds higher than the expected lag.

## Replay semantics

Two distinct replay paths:

1. **`POST /v1/admin/deliveries/:id/retry`** — surgical. Resets ONE delivery row to `pending`; the worker picks it up. Use this when one customer's endpoint was down and you want to redrive their backlog.

2. **`POST /v1/admin/events/:id/replay`** — coarse. Re-publishes the event onto the bus; the fanout consumer enqueues a delivery PER active matching endpoint. Existing successful deliveries for that `(endpoint, event_id)` pair are NOT touched (the unique index blocks). Use this when you've added a new endpoint that needs to backfill, or when investigating "why didn't endpoint X get event Y".

## What is NOT in the admin surface

- Schema migrations (handled via `make migrate`).
- Workspace / project deletion (use SQL or extend the admin API later).
- Direct LiveKit pokes (use `lk` CLI; Aurora doesn't proxy).
- Customer billing / monetization (out of scope by Phase 3 rules).

## Hardening checklist for production

- [ ] Set `ADMIN_API_KEY` to a 32+ char random string from a secret manager.
- [ ] Restrict `/v1/admin/*` and `/admin/*` at the LB to operator CIDRs.
- [ ] Enable TLS termination at the LB.
- [ ] Mount the operator HTML behind a separate auth (e.g., Cloudflare Access) — the shared key is for tooling, not interactive use.
- [ ] Wire `aurora_*` Prometheus metrics into Grafana with alerts on:
  - `aurora_webhook_deliveries_total{status="dlq"}` rising
  - `aurora_reaper_orphans_recovered_total` spiking
  - `aurora_event_publish_failures_total` non-zero
  - `aurora_redis_op_duration_seconds` p99 > 50 ms
