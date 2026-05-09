# Event Lifecycle

Every meaningful action in Aurora Realtime is a typed, versioned, immutable event.

## Envelope

```ts
interface AuroraEvent<TPayload> {
  eventId: string; // UUID v4 — idempotency key
  version: number; // payload schema version, ≥ 1
  type: string; // e.g. 'live.started', 'viewer.joined'
  occurredAt: string; // ISO-8601 (publisher clock)
  projectId: string; // tenant scope
  roomId?: string; // room scope when applicable
  actorId?: string; // who caused this (identity / user id / 'system')
  correlationId?: string; // ties multi-event flows together
  payload: TPayload; // shape defined by (type, version) in the registry
}
```

Defined in [packages/shared/src/events.ts](../../packages/shared/src/events.ts). Every event constructed by `buildEvent()` is validated against the type registry at build time AND parsed back on the consumer side.

## End-to-end flow

```
┌────────────────┐   1. action       ┌─────────────────┐
│ HTTP request / │ ─────────────────▶│  Domain service │
│ LK webhook /   │                   │ (apps/api)      │
│ WS event       │                   └────────┬────────┘
└────────────────┘                            │ 2. buildEvent()
                                              ▼
                                     ┌─────────────────┐
                                     │  Event bus      │
                                     │ (Redis Streams) │
                                     └────────┬────────┘
                                              │ 3. fan-out
                          ┌───────────────────┼────────────────────┐
                          ▼                   ▼                    ▼
                  ┌───────────────┐  ┌────────────────┐  ┌──────────────────┐
                  │ event_log     │  │ analytics      │  │ webhook delivery │
                  │ projector     │  │ rollups        │  │ (signed)         │
                  │ (worker)      │  │ (worker)       │  │ (worker)         │
                  └───────┬───────┘  └────────────────┘  └──────────────────┘
                          │ 4. persist
                          ▼
                  ┌───────────────┐
                  │ events.       │
                  │ event_log     │
                  └───────────────┘
```

## Idempotency

- Producers reuse the SAME `eventId` on retry.
- Every consumer wraps its handler in `deduplicateEvent(store, event)` from `@aurora/shared`. A duplicate returns `false` and the consumer no-ops.
- The Postgres unique constraint on `events.event_log.event_id` is the last-line guarantee.

## Versioning

- Backward-compatible additions don't bump the version (consumers ignore unknown payload fields).
- Renaming, removing, or changing the meaning of a field bumps `version`. The new schema is registered alongside the old one — both stay valid for replay safety.
- Consumers explicitly declare which `(type, version)` pairs they support. Unknown versions go to the dead-letter queue rather than crashing the worker.

## Correlation

- An HTTP request gets a `correlationId` (defaults to its `requestId`).
- Every event emitted while serving that request inherits the same `correlationId`.
- Logs join requests, events, and worker activity by querying the indexed `correlation_id` column.

## Failure modes

| Scenario                     | What happens                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| Producer crashes mid-publish | Event is replayable from source-of-truth state.                                          |
| Consumer crashes mid-handle  | BullMQ retries; idempotency dedups the redelivery.                                       |
| Bus down (Redis outage)      | Producers fall back to direct DB writes; events fan out on recovery via a backfill scan. |
| Schema drift                 | Unknown `(type, version)` → DLQ + alert. No silent drops.                                |
