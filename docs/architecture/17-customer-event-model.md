# Customer Event Model — Stable Wire Contract

What customer integrations can rely on. This is the surface that goes out via webhooks, that appears in the SDK's event map, and that lands in the audit-grade `events.event_log` table.

## Stability commitments

1. **Event names never change.** A renamed event is a new event. Old subscribers continue to see the old event until we explicitly stop emitting it (and that stop is announced in the changelog with at least one minor version of overlap).

2. **Required payload fields never disappear.** Optional fields may be added at any time. Removing or repurposing an existing field bumps the event's `version`.

3. **`version` is monotonic per `type`.** A consumer registered to handle `viewer.joined@v1` keeps working forever; we don't backfill changes into v1.

4. **`occurredAt` is the publisher's clock.** It's monotonic per-(roomId, projectId) for events emitted by the same node, but not globally. Use it for relative ordering, not for cross-room ordering.

5. **`correlationId`** ties events from one user-visible action together (e.g. all events from a single HTTP request share a correlationId). It's NOT a primary key — events from independent flows can collide.

## Currently shipping (Phase 3)

```
room.created               { visibility, externalId? }
room.updated               { visibility? }
live.started               { sessionId, livekitRoom }
live.ended                 { sessionId, durationMs, peakViewers }
viewer.joined              { sessionId, identity, connectionId }
viewer.left                { sessionId, identity, connectionId, watchTimeMs, reason }
message.sent               { messageId, identity, body, metadata }
message.hidden             { messageId, actor }
reaction.sent              { identity, kind }
user.muted                 { identity, actor, reason? }
recording.started          { sessionId, egressId }
recording.completed        { recordingId, storageUrl, durationMs, sizeBytes }
recording.failed           { sessionId, egressId, error }
webhook.delivered          { endpointId, eventId, statusCode }
webhook.failed             { endpointId, eventId, error, attempt }
```

Every payload is wrapped in the `AuroraEvent<T>` envelope:

```ts
{
  eventId: string;          // UUIDv4, idempotency key
  version: number;          // ≥ 1
  type: string;             // one of the names above
  occurredAt: string;       // ISO-8601 with offset
  projectId: string;        // tenant scope
  roomId?: string;          // present for room-scoped events
  actorId?: string;         // who caused this (identity / user id / 'system' / 'reaper')
  correlationId?: string;   // ties multi-event flows
  payload: T;               // shape from the table above
}
```

## Subscribe / unsubscribe

Customers express interest by event name. Wildcards aren't supported (yet) — list every event you want.

```bash
curl -X POST https://api.aurora.io/v1/projects/<id>/webhooks \
  -H "Authorization: Bearer <session-jwt>" \
  -H 'Content-Type: application/json' \
  -d '{
    "url": "https://example.com/aurora/webhook",
    "events": ["viewer.joined", "viewer.left", "recording.completed"]
  }'
```

The endpoint stays active until you `DELETE` it. The signing secret is shown ONCE on creation.

## Replay model

If you didn't subscribe yet to an event, OR your endpoint was down past the DLQ window, OR you're populating a historical dashboard, replay via the admin API:

```bash
curl -X POST https://api.aurora.io/v1/admin/events/<event-id>/replay \
  -H "X-Admin-Key: <secret>"
```

Replays produce a new fanout pass. Customers should treat the same `Aurora-Event-Id` as already-seen (idempotent on their side).

## Backwards compatibility timeline

When we add a new field:

- v1 payload: `{ identity, kind }`
- v1 payload (next minor): `{ identity, kind, ts? }` ← **same version**, new optional field

When we change semantics:

- v1: `{ identity, kind }` where `kind` was a freeform string
- v2: `{ identity, kind: 'fire' | 'heart' | … }` where `kind` is now an enum
- Server emits BOTH versions during the deprecation window. Customers MUST declare `version` on subscribe (Phase 4 — today every consumer gets v1 by default).

When we remove an event:

- Marked `deprecated` in the table here.
- Server keeps emitting it for 90 days minimum.
- Removed in a major release with at least one minor's notice.

## What's NOT contractual

- **Order across event types.** `viewer.left` and `recording.started` for the same room are NOT ordered; correlate via `occurredAt` if you need a sequence.
- **Order across rooms / projects.** Independent fan-out paths.
- **Delivery latency.** Best-effort; SLO target is p95 < 5 s for happy-path delivery. Nothing committed.
- **Payload field ORDER in JSON.** Don't rely on key ordering.
- **Side channels.** WebSocket events going to clients use the SAME types but a slightly different envelope (no `eventId` on broadcast). Only the webhook payload follows the wire contract above.
