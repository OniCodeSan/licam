# Queue Topology

Aurora uses two kinds of asynchronous channels, both backed by Redis:

1. **Internal event bus** — Redis Streams. Publish-subscribe with consumer groups. Used for fanning domain events out to multiple workers (analytics, webhooks, projections).
2. **Job queues** — BullMQ (Redis lists + sorted sets). Single-worker-class jobs with retry, delay, and DLQ.

Each plays a different role; they don't replace each other.

## Bus topology (Redis Streams)

```
producers (api, worker)
       │
       ▼ XADD aurora:bus:domain *
┌────────────────────────┐
│  aurora:bus:domain     │  ← single stream, all domain events
└──────────┬─────────────┘
           │ consumer groups (XGROUP)
   ┌───────┼─────────────┬─────────────┐
   ▼       ▼             ▼             ▼
analytics  webhooks   projections   archival
 (worker)  (worker)   (worker)      (worker)
```

- One **stream**, many **consumer groups** — every group sees every event.
- Within a group, multiple workers split the load (Redis ensures each event goes to exactly one).
- Pending acks are surfaced via `XPENDING`; stuck consumers are reclaimed via `XAUTOCLAIM` after `claimAfter` (default 5 min).

## Job queues (BullMQ)

Each queue isolates a class of work whose failure mode is independent.

| Queue        | Concurrency | Retry policy | Description                                            |
| ------------ | ----------- | ------------ | ------------------------------------------------------ |
| `recordings` | low         | 5× exp       | Track LiveKit egress, register storage URLs.           |
| `webhooks`   | high        | 8× exp + DLQ | Deliver signed webhooks; per-endpoint circuit breaker. |
| `analytics`  | high        | 3× exp       | Roll up `events.event_log` into projections.           |
| `moderation` | medium      | 3× exp       | Run automod / future AI checks on chat.                |
| `archival`   | low (cron)  | 2×           | Move old events/recordings to cold storage.            |

DLQ pattern: failed jobs above retry limit move to `<queue>:dead`. A scheduled job emits a Slack/PagerDuty alert when DLQ depth crosses a threshold.

## Backpressure & rate limiting

- BullMQ `limiter: { max, duration }` per queue caps throughput when downstream rate limits exist (e.g. customer webhook endpoints).
- The `webhooks` queue uses a per-endpoint counter in Redis so a slow endpoint doesn't starve the queue.

## Metrics

Phase 0.5 ships `apps/worker/src/metrics.ts` with the `QueueMetrics` API:

```ts
metrics.observe('webhooks', 'enqueued', { jobId, endpointId });
metrics.observe('webhooks', 'failed', { jobId, attempt, error });
```

Backed by structured logs today; OpenTelemetry counters land later without changing the call sites.

## Failure modes

| Scenario                 | Behavior                                                  |
| ------------------------ | --------------------------------------------------------- |
| Redis cold start         | Streams + queues recover from disk (AOF + RDB).           |
| Worker crash             | BullMQ rebalances; XAUTOCLAIM rescues bus consumers.      |
| Slow customer endpoint   | Webhook queue limiter prevents queue starvation.          |
| Schema drift on consumer | Unknown event type/version → DLQ with a structured error. |
| Postgres saturation      | Analytics queue backs off via in-process backpressure.    |
