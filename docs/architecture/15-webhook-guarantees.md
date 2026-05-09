# Webhook Delivery — Customer-Facing Contract

What customers can rely on when they subscribe a URL to Aurora's events.

## Wire shape

Every delivery is a `POST` with:

```
Content-Type: application/json
Aurora-Signature: t=<unix_seconds>,v1=<hex_hmac_sha256>
Aurora-Event-Id:  <uuid>
Aurora-Event-Type: viewer.joined          # or any registered type
User-Agent: aurora-realtime-webhooks/1
```

Body (JSON):

```json
{
  "eventId": "11111111-…",
  "type": "viewer.joined",
  "version": 1,
  "projectId": "22222222-…",
  "roomId": "33333333-…",
  "actorId": "user-1",
  "correlationId": "ws-abc",
  "payload": { "sessionId": "…", "identity": "user-1", "connectionId": "sock-1" },
  "occurredAt": "2026-05-09T15:00:00.000Z"
}
```

## Signature verification

```ts
import { createHmac, timingSafeEqual } from 'node:crypto';

function verify(req: Request, secret: string): boolean {
  const header = req.headers.get('Aurora-Signature') ?? '';
  const body = await req.text();
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=', 2)));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${body}`).digest();
  const got = Buffer.from(parts.v1 ?? '', 'hex');
  return got.length === expected.length && timingSafeEqual(got, expected);
}
```

Tolerance: 5 minutes. Aurora's outbound clock is NTP-synced.

## Delivery guarantees

| Guarantee                                | Detail                                                                                                                                                                                             |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **At-least-once**                        | Each (endpoint, event) pair gets at least one HTTP attempt. Duplicate delivery is possible during retries — dedupe with `Aurora-Event-Id`.                                                         |
| **Per-endpoint ordering NOT guaranteed** | Endpoints are delivered in parallel; retries scramble order further. Use `occurredAt` + `correlationId` to reconstruct.                                                                            |
| **Per-event uniqueness PER endpoint**    | The `webhook_deliveries (endpoint_id, event_id)` unique index makes the SAME endpoint never see the SAME event twice from a single fanout pass. Replays via the admin API are explicitly distinct. |
| **No drops on transient failure**        | Backoff up to 8 attempts; failures past that go to a DLQ replayable via the admin API.                                                                                                             |
| **Replayable from the event log**        | Every `event_id` in `events.event_log` can be replayed via `POST /v1/admin/events/:id/replay`.                                                                                                     |

## Retry policy

```
attempt   delay (after previous failure)
1         1 s
2         5 s
3         30 s
4         5 min
5         30 min
6         2 h
7         12 h
8         24 h
DLQ       (status = 'dlq', no further automatic attempts)
```

Successful delivery (`2xx` from your endpoint) terminates the retry chain. Any non-2xx (or network error / timeout > 10 s) increments `attempts` and schedules the next attempt.

## Circuit breaker

Per-endpoint sliding window of the last 20 outcomes (Redis list). If failures > 50% of the window, the endpoint is paused for 5 minutes — pending jobs are requeued at `+5 min`. Successful outcomes refill the window.

## DLQ + replay

Move a failed delivery back to `pending`:

```
POST /v1/admin/deliveries/<delivery-id>/retry
X-Admin-Key: …
```

Replay an entire event onto the bus (drives a fresh delivery for every active matching endpoint):

```
POST /v1/admin/events/<event-id>/replay
X-Admin-Key: …
```

The first form respects the original `(endpoint, event)` uniqueness — only the targeted delivery row is reset. The second writes a new fanout pass; existing successful delivery rows for that event won't be touched, but DLQ'd ones will, since the per-pair unique index is on `(endpoint_id, event_id)` and the row already exists. Use the targeted form for forensic replays.

## Subscription lifecycle

```
POST /v1/projects/:projectId/webhooks  (session JWT)
  body: { url, events: ['viewer.joined', 'recording.completed', …] }
  → returns { id, secret: 'whsec_…' }   // shown ONCE
GET  /v1/projects/:projectId/webhooks
DELETE /v1/projects/:projectId/webhooks/:id  (deactivates; doesn't drop history)
```

Inactive endpoints stop receiving new fanout. Existing pending deliveries to an inactive endpoint are marked `failed` on the next worker pass.

## Subscribed event vocabulary

Phase 3 customers can subscribe to any of:

```
room.created          room.updated
live.started          live.ended
viewer.joined         viewer.left
message.sent          message.hidden
reaction.sent         user.muted
recording.started     recording.completed     recording.failed
webhook.delivered     webhook.failed
```

Future event types are additive (new `type` strings). The `version` field handles **payload** evolution within a type (see [01-event-lifecycle.md](01-event-lifecycle.md)).

## Failure modes

| Scenario                                         | Behavior                                                                                 |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Customer endpoint returns 500                    | Retried with backoff. After 8 attempts → DLQ.                                            |
| Customer endpoint slow (> 10 s)                  | Aborted; counted as failure.                                                             |
| Customer endpoint times out for hours            | Circuit breaker opens; requeued at +5 min until breaker resets.                          |
| Aurora restarts mid-delivery                     | BullMQ reschedules the job; the `webhook_deliveries` row still has the right state.      |
| Endpoint deleted while jobs in flight            | Job loads inactive endpoint → marks `failed` with `endpoint_inactive`.                   |
| Customer accidentally mints a key, can't find it | Secret is shown once. Rotate via DELETE + POST; old endpoint still works during cutover. |
