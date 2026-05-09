# Recording Lifecycle

Phase 3 wires recordings end-to-end: customer REST request → LiveKit egress → S3 upload → signed playback URL. Every transition is durable, idempotent, and replayable.

## State machine

```
                    POST /v1/recordings
                            │
                            ▼
                       ┌─────────┐
                       │ queued  │
                       └────┬────┘
                            │ LK webhook: egress_started
                            ▼
                  ┌──────────────────┐
                  │   processing     │
                  └─┬────────────────┘
                    │  │
       LK webhook:  │  │  LK webhook: egress_ended (success)
       egress_ended │  │
        (failure)   │  ▼
                    │ ┌────────┐
                    │ │ ready  │   ← signed playback URL available
                    │ └────────┘
                    ▼
                ┌────────┐
                │ failed │       ← reaper or LK
                └────────┘
```

Once a recording is in a **terminal** state (`ready` / `failed`) it never transitions again. Late-arriving webhooks for terminal rows are no-ops (`status WHERE` guards).

## Idempotency

Three layers, in order of stickiness:

1. **`client_egress_id`** — caller-supplied. The unique partial index on `(session_id, client_egress_id)` collapses retries to one row. Customer backends MUST generate one per logical recording start (typically a UUID).
2. **`egress_id`** — LiveKit-supplied. The unique index on `egress_id` (when not null) prevents two recordings from claiming the same egress.
3. **`event_id`** — every emitted domain event (`recording.started/completed/failed`) carries a deterministic id. The `events.event_log.event_id` unique constraint dedupes retries.

## LiveKit webhook handling

`POST /v1/livekit/webhook` validates the signature with `WebhookReceiver` (shared secret), reserves the event id in the idempotency store (`lk:webhook:<id>`, 24 h TTL), then dispatches by `event.event`:

| LK event           | Aurora action                                                           |
| ------------------ | ----------------------------------------------------------------------- |
| `egress_started`   | `recordings.status` queued → processing; emit `recording.started`.      |
| `egress_updated`   | logged; only finalises on terminal `EGRESS_*` statuses.                 |
| `egress_ended`     | terminal status: → ready (success) or failed; emit corresponding event. |
| Other (room/track) | ignored — Aurora's own gateway is the source of truth.                  |

**Out-of-order delivery** is tolerated because every UPDATE is idempotent on its target status (e.g., `WHERE status = 'queued'`).

## Storage layout

Object key:

```
recordings/<roomId>/<recordingId>.mp4
```

LiveKit's S3 sink writes directly to MinIO (local) or S3/R2/GCS-S3 (production). Aurora never streams the file body — it only:

- mints the signed URL via `@aws-sdk/s3-request-presigner` on `GET /v1/recordings/:id/playback`.
- HEADs the object via `S3StorageDriver.head()` to confirm size / content-type before serving the URL (Phase 3.5).

Retention: lifecycle policy on the bucket. Aurora doesn't delete blobs itself; it tracks pointers via `recordings.storage_url`. When a recording row is hard-deleted (cascade from session) the blob is left to the lifecycle policy.

## Recovery — reaper

`runReaperOnce` (worker) reclaims rows stuck in `queued` or `processing` longer than `recordingStaleSeconds` (default 2 h):

```sql
UPDATE core.recordings
   SET status = 'failed',
       failure_reason = 'reaper_stale_queued'  -- or 'reaper_stale_processing'
       ready_at = now()
 WHERE id = $1 AND status IN ('queued','processing');
```

Then emits `recording.failed` with a deterministic event id derived from `('recording-failed', recordingId, 'reaper')` — replays dedupe via the unique constraint on `event_log.event_id`.

## Operator runbook

```bash
# Start a recording (idempotency key required).
curl -s -X POST http://localhost:3000/v1/recordings \
  -H "X-API-Key: $APIKEY" -H 'Content-Type: application/json' \
  -d '{"sessionId":"…","clientEgressId":"'"$(uuidgen)"'"}'

# Stop it (LiveKit webhook completes the lifecycle).
curl -s -X POST http://localhost:3000/v1/recordings/$REC/stop -H "X-API-Key: $APIKEY"

# Mint a playback URL.
curl -s "http://localhost:3000/v1/recordings/$REC/playback?expiresIn=3600" -H "X-API-Key: $APIKEY"

# Inspect via admin console.
curl -s -H "X-Admin-Key: $ADMIN" http://localhost:3000/v1/admin/rooms/$ROOM
```

## Failure modes

| Scenario                                            | Outcome                                                                                 |
| --------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Customer retries `start` with same `clientEgressId` | Same recording row returned. No second LK egress.                                       |
| LiveKit `egress_started` webhook arrives twice      | Idempotency store dedupes; second pass no-ops.                                          |
| LiveKit egress crashes mid-stream                   | `egress_ended` arrives with non-success → status `failed`.                              |
| API restarts mid-egress                             | Reaper reclaims after `recordingStaleSeconds` if no terminal webhook.                   |
| `egress_ended` arrives BEFORE `egress_started`      | Out-of-order tolerated — `egress_started` UPDATE no-ops, `egress_ended` flips to ready. |
| Webhook signature fails verification                | 401; LiveKit retries — operator alerted via `livekit_webhook_invalid_signature` log.    |
| Two recordings race on the same `egress_id`         | Unique index rejects the second; idempotency makes second start a no-op.                |
| Customer revokes API key mid-recording              | Recording finishes; future calls fail. Replay via admin if needed.                      |
