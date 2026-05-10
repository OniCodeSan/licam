# Runtime limits

Conservative numbers for a single Licam node on commodity hardware. These are not theoretical maxes — they're what a stock `make up` deployment handles before queue depth or memory growth becomes operationally noticeable.

## Reference host

| Component      | Spec                      |
| -------------- | ------------------------- |
| CPU            | 4 vCPU                    |
| RAM            | 8 GB                      |
| Disk           | SSD (NVMe class)          |
| Network        | 1 Gbps                    |
| Aurora image   | bundled (default Phase 8) |
| Postgres image | bundled (default Phase 8) |
| Redis image    | bundled (default Phase 8) |

## Operational ceilings

| Dimension                            | Comfort | Stretch | Why we cap here                              |
| ------------------------------------ | ------- | ------- | -------------------------------------------- |
| Concurrent WebSocket connections     | 1,000   | 2,500   | Single-node Socket.IO; FD limits + RSS       |
| Concurrent rooms                     | 200     | 500     | Per-room presence ZSET memory                |
| Chat messages / second / room        | 50      | 200     | Postgres insert + per-connection broadcast   |
| Reactions / second / room            | 500     | 2,000   | Batcher coalesces every 250 ms               |
| Recording egresses / hour            | 50      | 150     | LiveKit-bound; Aurora is a thin orchestrator |
| Webhook deliveries / second          | 200     | 500     | BullMQ + circuit breaker per endpoint        |
| Event log writes / second            | 1,000   | 4,000   | Postgres insert with unique-on-eventId       |
| Replay throughput (drain) events / s | 5,000   | 12,000  | XREADGROUP batch size + Postgres dedup       |

## When to scale out

- **Concurrent connections > 1,000** — add an api replica (Socket.IO Redis adapter is already wired).
- **Webhook depth growing** — add a worker replica.
- **Postgres CPU > 70%** — promote to managed Postgres; the bundled one is for single-host.
- **Redis memory > 60% of `maxmemory`** — bump the limit or split presence to a second instance.

## What you should NOT do

- Run more than one bootstrap container at once (no harm, but races).
- Disable the reaper (orphan participants accumulate forever).
- Use the bundled MinIO for production-scale recordings (1 TB+).
- Skip TLS in production (the validator refuses on weak Redis/S3 in `production`).
