# Aurora Realtime — Architecture Overview

Aurora Realtime is a multi-tenant, event-driven control plane that wraps LiveKit (media) and provides everything around it: identity, permissions, lifecycle, chat, moderation, recordings, analytics, billing hooks, and SDKs.

## Index

| #   | Doc                                                    | Topic                                         |
| --- | ------------------------------------------------------ | --------------------------------------------- |
| 00  | this file                                              | High-level overview                           |
| 01  | [event-lifecycle](01-event-lifecycle.md)               | Event envelope, versioning, idempotency       |
| 02  | [websocket-lifecycle](02-websocket-lifecycle.md)       | Connect, fan-out, throttling, replay          |
| 03  | [room-state-machine](03-room-state-machine.md)         | Status transitions, concurrency               |
| 04  | [queue-topology](04-queue-topology.md)                 | Streams + BullMQ, DLQ, metrics                |
| 05  | [presence-lifecycle](05-presence-lifecycle.md)         | Redis-only heartbeats, sweep, multi-device    |
| 06  | [auth-token-flows](06-auth-token-flows.md)             | session/api/embed JWTs, scopes, replay        |
| 07  | [docker-topology](07-docker-topology.md)               | Local stack, healthchecks, hot reload         |
| 08  | [failure-modes](08-failure-modes.md)                   | Cross-system failure analysis                 |
| 09  | [room-join-flow](09-room-join-flow.md)                 | End-to-end Phase 1 join flow + runbook        |
| 10  | [edge-cases](10-edge-cases.md)                         | Edge cases discovered during Phase 1          |
| 11  | [stability-and-chaos](11-stability-and-chaos.md)       | Failure modes, races, observability surface   |
| 12  | [cross-node-readiness](12-cross-node-readiness.md)     | Multi-replica checklist + follow-ups          |
| 13  | [interactions-and-media](13-interactions-and-media.md) | Chat / reactions / moderation / media bridge  |
| 14  | [recording-lifecycle](14-recording-lifecycle.md)       | Recording state machine + LiveKit egress      |
| 15  | [webhook-guarantees](15-webhook-guarantees.md)         | Customer-facing webhook delivery contract     |
| 16  | [admin-and-recovery](16-admin-and-recovery.md)         | Operator console + recovery guarantees        |
| 17  | [customer-event-model](17-customer-event-model.md)     | Stable wire contract for external consumers   |
| 18  | [deployment-modes](18-deployment-modes.md)             | Cloud / hybrid / self-hosted topologies       |
| 19  | [plans-and-entitlements](19-plans-and-entitlements.md) | Plan catalog + feature gating + quotas        |
| 20  | [usage-metering](20-usage-metering.md)                 | Two-mode metering + aggregation pipeline      |
| 21  | [self-hosting](21-self-hosting.md)                     | Quickstart, backups, restore runbooks         |
| 22  | [production-hardening](22-production-hardening.md)     | Env validation, secret rotation, surface area |

## Three planes

| Plane                                               | Responsibility                                         | Scaling axis           |
| --------------------------------------------------- | ------------------------------------------------------ | ---------------------- |
| **Control plane** (`apps/api`)                      | REST, auth, room lifecycle, token mint, billing hooks  | Requests/sec           |
| **Realtime plane** (`apps/api` Socket.IO + LiveKit) | Chat, presence, reactions, signaling                   | Concurrent connections |
| **Data plane** (`apps/worker` + Postgres + S3)      | Recording processing, projections, webhooks, analytics | Job throughput         |

Same codebase ships as SaaS, hybrid, or self-hosted — each plane is a Docker service that can be co-located or split.

## System philosophy

Every important action becomes an immutable event in `events.event_log` and is published on the Redis Streams event bus. Modules never call each other across domain boundaries — only via events. This is what gives the system:

- analytics replay
- moderation history
- future AI processing
- event replay
- debugging and observability

## Realtime decomposition

Two distinct realtime concerns, kept separated:

1. **Wire protocol** (Socket.IO, customer ↔ Aurora) — `chat:send`, `reaction:send`, `presence:heartbeat`, etc. Horizontally scalable via the Redis adapter.
2. **Internal event bus** (Redis Streams, Aurora ↔ Aurora) — `room.created`, `live.started`, `viewer.joined`, etc. Workers consume via consumer groups.

LiveKit handles **all** media (SFU, adaptive bitrate, recording, TURN/STUN, simulcast). Aurora never touches raw WebRTC.

## Auth model

- **Dashboard users**: JWT session tokens (12h, audience `aurora-dashboard`), refresh-rotated.
- **Backend integrations**: API keys (`ak_live_…`), argon2id-hashed, prefix-displayed.
- **Browser SDK**: publishable key (`pk_live_…`) → backend mints short-lived (≤5 min) embed tokens scoped to one room + identity.

Details: [06-auth-token-flows](06-auth-token-flows.md).

## Database design

Two schemas:

- `core` — mutable OLTP (workspaces, users, projects, api_keys, rooms, live_sessions, live_participants, chat_messages, reactions, moderation_events, recordings, webhook_endpoints).
- `events` — append-only `event_log`, versioned, partitioned by month (partition DDL added when volume warrants).

Drizzle ORM owns all DDL via migrations in [`packages/db/drizzle/`](../../packages/db/drizzle/).

## Phase plan

See the README for the phase-by-phase roadmap.
