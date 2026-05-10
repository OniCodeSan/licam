# Runtime principles

What Licam is. Nine principles that the codebase actually follows — every PR that violates one of these should be questioned.

## 1. Event-driven

Every important state change becomes an immutable row in `events.event_log` and is published on Redis Streams. Modules don't call each other across domain boundaries; they publish events. This is what gives the system replay, audit, and webhook delivery for free.

> If a feature can't be expressed as an event, the feature is in the wrong place.

## 2. Replayable

Events are the system of record. Postgres holds them forever (partitioned by month when volume warrants); the bus is the firehose. Re-publishing a stored event by id drives the same downstream logic — the unique constraint on `event_id` keeps consumers from double-processing. Replays are an operational tool, not a feature, but they exist on purpose.

## 3. Self-hostable

The same Docker images run on the maintainer's laptop, on the public demo, and on a customer's air-gapped box. Three deployment modes (Cloud / Hybrid / Self-hosted) share one codebase, one schema, one wire contract. Self-hosting isn't a degraded build; it's the same build with different env values.

## 4. Embedded-first

Licam is a runtime customers ship behind their product. The SDK + iframe embed are the primary integration surface; the dashboard is for operators, not end-users. The customer keeps brand, UI, billing, business logic. This is a design constraint that shows up everywhere — from token TTLs to the postMessage protocol.

## 5. Worker-isolated

API process and worker process never share memory. The api writes events; the worker reacts to them via Redis Streams consumer groups. Killing one doesn't take down the other. Adding a second worker replica is a config change, not a refactor.

## 6. Observable

Every subsystem has a reading on `/system/status`. Every error has a `code` + a remediation block. The dashboard's HealthBeacon polls every 5s. The worker writes a heartbeat every 30s. The reaper logs what it reaps. Operators run `make doctor` and the answer is a single screen, not a hunt through five log streams.

## 7. Runtime-portable

Licam doesn't bind itself to a cloud. The bundled stack (Postgres / Redis / MinIO / LiveKit) can each be replaced with a managed equivalent without touching application code — only env vars change. Migrations are SQL; secrets are env-var; config is one `.env`. There is no "Aurora-on-X" code path.

## 8. Operational-first

The shipped artifact is the running system, not the source. We optimize for: how fast does a fresh `make up` reach a live demo room? How fast does `make doctor` answer "is anything wrong?" How fast does `make support-bundle` produce a triagable zip? Phases are graded on operational behavior, not features added.

## 9. Idempotent by design

Every write that can be retried IS retried, and retry is a no-op. Chat: `clientMessageId`. Recordings: `clientEgressId`. Webhook deliveries: unique `(endpoint_id, event_id)`. Reaper events: deterministic UUIDs. The contract: replaying a request is safe; "retry" is the only error-handling primitive operators need.

---

These principles are the lens for every architectural decision. The architecture docs in `docs/architecture/` show how each one is implemented; the articles in `docs/articles/` argue _why_ each one matters.

## What Licam is NOT

- a videochat product
- a streaming platform
- a creator network
- a framework
- a UI kit

When a feature request arrives that requires being one of those, the right answer is usually "no" — even when it's clever.
