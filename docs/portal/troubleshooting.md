# Troubleshooting

Common issues developers hit during integration. Pair with `room.diagnostics()` (added in Phase 5) when filing support tickets.

## Embed never connects

1. Verify the embed token in the iframe URL hasn't expired (`expiresAtMs`).
2. Confirm `apiBase` reaches Aurora — the dev stack runs on `http://localhost:3000` by default.
3. Check the browser console for `connect_error` events. The most common cause is a mismatched `JWT_SECRET` between the API and the embed token mint endpoint.
4. Check `room.diagnostics()` for `lastErrorCode`:
   - `aurora.connect_error` — Socket.IO handshake failed (often token rejected)
   - `aurora.token_refresh_failed` — your backend's mint route is unreachable
   - `aurora.connect_timeout` — Aurora API not responding (network or service down)

## Chat messages don't appear

1. The SDK queues sends while disconnected; check `room.diagnostics().pendingChats`.
2. Ensure your backend grants `chat:write` scope or that the room's plan includes the `chat` feature.
3. Server-side rate limiting kicks in at the per-connection level. Heavy bursts get `chat_send_failed: rate_limited` — slow down or batch.

## Recording isn't ready

1. The state machine is `queued → processing → ready`. Confirm the LiveKit egress webhook is reaching the API at `/v1/livekit/webhook`.
2. The reaper marks recordings as `failed` if they sit in `queued`/`processing` for >2 hours. Look at the `failure_reason` column.
3. If the file is in S3 but the row stayed `processing`, replay the egress via the admin API:
   ```http
   POST /v1/admin/events/{eventId}/replay
   X-Admin-Key: …
   ```

## Webhook deliveries failing

1. Check signature verification first. The wire format is Stripe-style: `Aurora-Signature: t=<unix>,v1=<hex>`. The HMAC body is `${timestamp}.${rawBody}`.
2. Use the local inspector: `pnpm demo:inspector` and point Aurora at `http://host.docker.internal:4040/hook`.
3. After 8 retries (over ~24 hours) deliveries land in DLQ. Drain via `POST /v1/admin/deliveries/{id}/retry`.

## Mobile Safari / Chrome on iOS

- Some iframe behaviours need `allow="autoplay; clipboard-read"` to work — confirm the attribute is present.
- The embed honours `safe-area-inset-*` so notches and home indicators don't overlap controls.
- After a long backgrounded period, iOS Safari may freeze the JS event loop. The SDK detects this and forces a fresh token+reconnect on resume; verify your `tokenProvider` doesn't depend on a stale closure.

## "feature_disabled:X" errors

Your workspace plan doesn't include that feature. Either upgrade the plan in `core.workspace_plans` or set an explicit override in `core.feature_flags` (admin-only).

## Token expiry warnings in the embed

Token TTL is ≤5 min by design. The embed proactively asks the parent for a fresh token 60s before expiry via `aurora:token-expiring`. Your hosting page should respond with `aurora:refresh-token` carrying a new bundle minted from your backend.

## Where to look next

- API logs: `make logs SERVICE=api` shows correlated request ids
- Worker logs: `make logs SERVICE=worker` for delivery + reaper
- Operator console: `http://localhost:3000/admin/` (set `ADMIN_API_KEY`)
- Architecture docs: [`docs/architecture/`](../architecture/)
