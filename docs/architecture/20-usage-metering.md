# Usage metering

## Two ingestion modes

| Mode               | Volume              | Path                                       |
| ------------------ | ------------------- | ------------------------------------------ |
| Redis counter      | very high (per req) | `usage.bumpRedisCounter(ws, metric, qty)`  |
| Postgres event row | bounded (per event) | `usage.record({ workspaceId, metric, … })` |

We can't INSERT a row per API request — at 10k req/s it would crush Postgres. So API requests bump an atomic Redis counter keyed by `aurora:usage:counter:<workspace>:<metric>:<YYYY-MM-DD>`. The aggregator worker drains the counter into `core.usage_aggregates` once per minute.

Recording completion, webhook delivery, and other low-frequency events do go straight into `core.usage_events` with a caller-supplied `event_id` for source-side dedup.

## Aggregation

`core.usage_aggregates` is a roll-up keyed on `(workspace_id, metric, period, bucket_start)`. The aggregator worker uses `INSERT … ON CONFLICT DO UPDATE quantity = quantity + EXCLUDED.quantity` so each pass is additive. After a successful UPSERT it `DECRBY`s the counter by the value it consumed (not `DEL`) so that increments arriving during the drain window are preserved.

Drain failure mode: if the worker crashes between `GET` and `DECRBY`, the next pass picks up the same counter and adds it again. This double-counts a single bucket, by at most `(scan interval × increment rate)`. Acceptable today (we are not billing on this yet); fixable later with a Lua script that atomically reads + decrements.

## Quota lookups

`UsageService.currentMonthly(workspaceId, metric)` reads:

1. `SUM(quantity)` from `core.usage_aggregates` where `bucket_start >= start-of-month`
2. plus the live current-day Redis counter (not yet drained)

Total = (1) + (2). Cheap point-lookup; no scans of the raw event stream.

## Stored metrics (Phase 4)

| Metric                  | Source                                        | Quota key                       |
| ----------------------- | --------------------------------------------- | ------------------------------- |
| `api_request`           | per-request Redis bump                        | `apiRequestsPerMonth`           |
| `recording_seconds`     | recording.completed handler (durationMs/1000) | `recordingMinutesPerMonth` × 60 |
| `webhook_delivery`      | delivery worker on success/failure            | `webhookDeliveriesPerMonth`     |
| `bandwidth_bytes`       | recording size + webhook payload size         | (no quota — observability)      |
| `ws_concurrent_seconds` | sum of (disconnect_t − connect_t) per WS      | (no quota — billing input)      |

`ws_concurrent_seconds` is computed in `apps/api/src/modules/live/gateway.ts` and recorded once per connection close. The other realtime metrics (peak concurrent viewers, etc.) are derivable from event_log + usage_events at billing time.

## Replay safety

Every `usage_events` row carries an optional `event_id`. The unique partial index `usage_events_dedup_idx (workspace_id, metric, event_id) WHERE event_id IS NOT NULL` makes `INSERT … ON CONFLICT DO NOTHING` a safe retry primitive. Recordings use the recording id; webhook deliveries use the delivery id; API requests don't dedup (the Redis counter is the source of truth).
