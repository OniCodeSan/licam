# Aurora Realtime — Architecture Overview

Aurora Realtime is a multi-tenant, event-driven control plane that wraps LiveKit (media) and provides everything around it: identity, permissions, lifecycle, chat, moderation, recordings, analytics, billing hooks, and SDKs.

## Three planes

| Plane             | Responsibility                                              | Scaling axis              |
| ----------------- | ----------------------------------------------------------- | ------------------------- |
| **Control plane** (`apps/api`)   | REST, auth, room lifecycle, token mint, billing hooks    | Requests/sec              |
| **Realtime plane** (`apps/api` Socket.IO + LiveKit) | Chat, presence, reactions, signaling   | Concurrent connections    |
| **Data plane** (`apps/worker` + Postgres + S3)      | Recording processing, projections, webhooks, analytics | Job throughput            |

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

- **Dashboard users**: JWT session tokens (12h), refresh-rotated.
- **Backend integrations**: API keys (`ak_live_...`), argon2id-hashed, prefix-displayed.
- **Browser SDK**: publishable key (`pk_live_...`) → backend mints short-lived (≤5 min) embed tokens scoped to one room + identity.

## Database design

Two schemas:

- `core` — mutable OLTP (workspaces, users, projects, api_keys, rooms, …).
- `events` — append-only `event_log` partitioned by month.

Drizzle ORM owns all DDL via migrations in [`packages/db/drizzle/`](../../packages/db/drizzle/).

## Phase plan

See the README for the phase-by-phase roadmap.
