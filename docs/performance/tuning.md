# Tuning guidance

What to change when. Each lever has a default that works for the small topology in [sizing.md](sizing.md); flip them only when you see the symptom they address.

## Knobs

| Env / setting             | Default                   | When to change                                        |
| ------------------------- | ------------------------- | ----------------------------------------------------- |
| `WORKER_QUEUES`           | all                       | Split queues across worker replicas                   |
| `BULLMQ_CONCURRENCY`      | 4                         | Bump when webhook depth grows but CPU is idle         |
| `PRESENCE_TTL_S`          | 60                        | Lower for chatty mobile networks; raise for slow LANs |
| `PARTICIPANT_STALE_S`     | 90                        | Higher than `PRESENCE_TTL_S × 1.5` always             |
| `RECORDING_STALE_S`       | 7,200                     | Raise to 24 h if your recordings are huge             |
| `WEBHOOK_MAX_ATTEMPTS`    | 8                         | Lower if your endpoints fail-fast on purpose          |
| Redis `maxmemory-policy`  | `allkeys-lru`             | Don't change                                          |
| Postgres `shared_buffers` | `256MB` (compose default) | Bump on the medium topology to `2GB`                  |
| `JWT_SECRET` length       | 32 bytes (auto-generated) | Use 64 in regulated environments                      |
| `EMBED_TOKEN_TTL_S`       | 300                       | Lower for higher-frequency mint flows                 |
| `SESSION_TOKEN_TTL_S`     | 43,200                    | Match your dashboard session policy                   |

## Queue splits across replicas

```
worker-webhooks   WORKER_QUEUES=webhooks
worker-reaper     WORKER_QUEUES=reaper
worker-usage      WORKER_QUEUES=usage
worker-rest       WORKER_QUEUES=recordings,analytics,moderation
```

Each replica processes its own queues. The reaper replica should be a single instance to avoid stepping on its own DB rows.

## When `make doctor` says "degraded"

Read the per-subsystem line and react in this order:

1. `postgres down` → check Postgres logs; storage full is the most common
2. `redis down` → restart redis; check `evictions` count
3. `worker degraded · last heartbeat 90s+` → check worker logs, restart container
4. `webhooks dlq > 0` → run `make support-bundle`, inspect DLQ rows in admin
5. `replay backlog > 1000` → events arriving faster than workers drain; scale workers

## Symptoms → checks

| Symptom                       | Look at                                            |
| ----------------------------- | -------------------------------------------------- |
| Slow chat delivery            | api WS metrics + Postgres insert latency           |
| Webhook deliveries piling up  | endpoint health (3xx/4xx/5xx ratio)                |
| Memory creeping up over hours | `process.memoryUsage()` in worker logs             |
| Reconnect storms after deploy | sticky-session LB config; client reconnect backoff |
| `/system/status` slow         | Postgres CPU; the rooms check does a `count(*)`    |
