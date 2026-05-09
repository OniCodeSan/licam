# Failure-Mode Analysis

A consolidated table of "what breaks, what happens, what we do about it" across every subsystem. Use this as the input to load testing, chaos drills, and runbook authoring.

## Control plane (API)

| Failure                         | Effect                                          | Mitigation                                                                            |
| ------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| Postgres unreachable            | All mutations fail; reads from cache succeed.   | `/readyz` returns 503; LB drains traffic; pgbouncer reconnects.                       |
| Postgres slow / lock contention | Latency spike; client retries.                  | Per-route p99 SLO + alerting; query timeouts.                                         |
| Redis unreachable               | Rate limiter, idempotency, pub/sub broken.      | Local in-process fallback for rate limit; events buffer briefly then drop with alert. |
| JWT secret rotation lag         | Tokens minted before rotation are invalid post. | JWKS-style multi-key trust window (Phase 1).                                          |
| Single-node load spike          | One Fastify instance saturates.                 | Horizontal scale; stateless API design supports it.                                   |

## Realtime plane

| Failure                          | Effect                                             | Mitigation                                                      |
| -------------------------------- | -------------------------------------------------- | --------------------------------------------------------------- |
| Socket.IO Redis adapter down     | Cross-node fanout breaks; single-node still works. | Health check on adapter; degrade to read-only chat with banner. |
| Reaction storm (10k/s on a room) | Broadcast bandwidth blows up.                      | `Throttler` per identity + `Batcher` per room (max 5 ack/s).    |
| Slow client                      | Backpressure on the socket.                        | Socket.IO disconnects on `maxPayload` / write timeout.          |
| Token replay                     | Hijacked socket on copied token.                   | `verifyWsConnection` reserves `(jti, connectionId)`.            |
| Heartbeat noise                  | Postgres write amplification.                      | Redis-only heartbeats; sweep evicts stale entries.              |

## Data plane (workers)

| Failure                                | Effect                          | Mitigation                                                         |
| -------------------------------------- | ------------------------------- | ------------------------------------------------------------------ |
| Worker crash mid-job                   | Job re-delivered.               | Idempotency dedup; BullMQ retry with exponential backoff.          |
| Webhook customer endpoint down         | Endless retries waste capacity. | Per-endpoint circuit breaker; DLQ after N attempts.                |
| LiveKit egress fails                   | Recording incomplete.           | `recording.failed` event; user-facing status; manual retry button. |
| Postgres saturated by analytics rollup | Hot OLTP latency rises.         | Move analytics to read replica (Phase 6); rate-limit batch jobs.   |
| Schema drift on event                  | Consumer can't parse payload.   | Unknown `(type, version)` → DLQ + alert.                           |

## LiveKit (media)

| Failure                    | Effect                                          | Mitigation                                                       |
| -------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| LiveKit node crashes       | All rooms on that node disconnect.              | Multi-node LiveKit cluster; clients reconnect to a healthy node. |
| Webhook from LiveKit lost  | `live_sessions.ended_at` never set.             | Reconciliation worker compares LK API to DB hourly.              |
| TURN server saturation     | Mobile / restrictive-NAT viewers can't connect. | Multi-region TURN; back-pressure metrics; auto-scale.            |
| Egress storage write fails | Recording lost.                                 | Retry with exponential backoff; alert on persistent failure.     |

## Storage

| Failure         | Effect                     | Mitigation                                                        |
| --------------- | -------------------------- | ----------------------------------------------------------------- |
| S3 timeouts     | Recording uploads fail.    | Multipart with checkpointed retry; egress holds object until ack. |
| S3 cost runaway | Hot-storage bill explodes. | Lifecycle policy → glacier after N days; archival worker.         |

## Auth & security

| Failure                       | Effect                                 | Mitigation                                                             |
| ----------------------------- | -------------------------------------- | ---------------------------------------------------------------------- |
| Brute-force login             | Account lockout / credential stuffing. | Per-IP + per-account rate limit; CAPTCHA (Phase 1+).                   |
| API key leak in customer logs | Workspace compromise.                  | Revocation + scoped rotation; surface "key last used at" in dashboard. |
| WS token leak                 | Cross-room access attempt.             | Audience binding + replay defense.                                     |
| Webhook signature missing     | Spoofed delivery accepted.             | Strict HMAC verification; reject unsigned by default.                  |

## Tenancy

| Failure                | Effect                              | Mitigation                                                                        |
| ---------------------- | ----------------------------------- | --------------------------------------------------------------------------------- |
| Cross-tenant query bug | Workspace A reads workspace B data. | Service-layer scope on `project_id`; Postgres RLS in Phase 2 as defense in depth. |
| Noisy-neighbor tenant  | One tenant burns the rate budget.   | Per-key rate limit; per-workspace quota counters.                                 |

## Observability gaps to close

1. p99 latency dashboards per route (Phase 1).
2. BullMQ queue depth / DLQ depth alerts (Phase 4).
3. LiveKit ingress vs egress reconciliation (Phase 4).
4. Distributed traces (OpenTelemetry) — pipeline is correlation-ID-ready already.
