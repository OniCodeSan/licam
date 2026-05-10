# Runtime changelog

What changed in the _behaviour_ of a running Licam instance, per phase. This is a different audience from `apps/site/src/pages/Changelog.tsx` (which is the marketing version) — this one is for someone debugging an upgrade.

If a change affects:

- the wire contract → noted as **wire**
- the database schema → noted as **schema**
- env vars → noted as **env**
- operational behavior → noted as **ops**

---

## Phase 8 — hardening (in progress)

### ops · `/system/status` adds five subsystems

`websockets`, `replay`, `memory`, `rooms`, plus richer `worker.meta` (queue stats + last error). Existing fields unchanged. External monitors that grep for `status: "ok"` still work.

### ops · new slice routes

- `GET /system/runtime` — memory + websockets + rooms
- `GET /system/queues` — worker + events + webhooks
- `GET /system/replay` — replay only

Same shape as `/system/status` but smaller payloads for the dashboard inspectors.

### schema · webhook deliveries

No migration. The reaper now resets `pending` deliveries whose `next_attempt_at` is overdue by more than `stuckDeliverySeconds` (default 5 min). New `ReaperRunResult.stuckDeliveriesReset` field is reported via logs.

### ops · worker heartbeat enriched

`aurora:worker:heartbeat:json` Redis key now carries queue stats + last unhandled rejection. The legacy `aurora:worker:heartbeat` (just a unix ms) is still written so old monitors keep working.

### ops · WebSocket counters in Redis

The api gateway now writes:

- `aurora:ws:active` — current active WS count (cross-process)
- `aurora:ws:reconnects:60s` — rolling counter, 60s expiry
- `aurora:ws:killed-by-limiter` — never expires; reset on api restart

Read by `/system/runtime` and the dashboard's HealthBeacon.

### env · new optional vars

| Var                      | Default | Purpose                               |
| ------------------------ | ------- | ------------------------------------- |
| `STUCK_DELIVERY_SECONDS` | 300     | Reaper threshold for delivery re-flag |
| (no other new env)       |         |                                       |

---

## Phase 7 — marketing site

No runtime behaviour change. New container `licam-site` on port 5181.

---

## Phase 6 — plug & play

### ops · bootstrap container

New one-shot `licam-bootstrap` runs schemas + migrations + bucket + plan catalog + demo seed before api/worker start. Re-running `make up` is a no-op.

### env · auto-generated secrets in dev

`JWT_SECRET` and `LIVEKIT_API_SECRET` auto-generated on first boot if missing in `NODE_ENV=development`. Production refuses to start without them.

### wire · `/v1/first-run` + `/v1/first-run/dismiss`

Dashboard auto-login flow. Returns 404 in production (the shared volume isn't mounted).

### ops · Caddy replaces nginx in prod

`AURORA_DOMAIN=…` triggers Let's Encrypt cert issue. Localhost stays on plain HTTP.

---

## Phase 5 — reference apps

### wire · embed postMessage protocol v1 grew

Added `aurora:resize`, `aurora:token-expiring`, `aurora:command`. All additive; existing handlers keep working.

### ops · admin timeline endpoints

`GET /v1/admin/rooms/:id/timeline`, `/v1/admin/deliveries`, `/v1/admin/reconnects/:roomId`. Powered by the existing event log.

---

## Phase 4 — productization

### schema · 0004 productization migration

Added `core.plans`, `core.workspace_plans`, `core.feature_flags`, `core.usage_events`, `core.usage_aggregates`, `core.workspace_configs`. Migration is idempotent; re-running `make migrate` is safe.

### env · plan-related vars

| Var                    | Default | Purpose                                 |
| ---------------------- | ------- | --------------------------------------- |
| `ABORT_ON_PROD_WARN`   | false   | Refuse start on weak production secrets |
| `ALLOW_INSECURE_REDIS` | false   | Bypass production redis-tls check       |
| `ALLOW_INSECURE_S3`    | false   | Bypass production s3-https check        |

---

## Phase 3 — operational runtime

### schema · 0003 durability migration

Added `core.recordings.client_egress_id` (idempotency), `core.webhook_deliveries` (per-endpoint delivery state).

### wire · webhook signature

Stripe-style `Aurora-Signature: t=…,v1=…` over `${timestamp}.${rawBody}`. v1 is current; future v2 will be added without removing v1.

### ops · admin console at `/admin/`

Static HTML served by the api. Requires `ADMIN_API_KEY` env (32+ chars). Disable by leaving `ADMIN_API_KEY` empty.

---

## Phase 2.5 — interactions

### schema · 0002 interactions migration

Added `core.chat_messages`, `core.reactions`, `core.moderation_events`.

### wire · `chat:new`, `reaction:burst`, `mod.*` events

Event envelope versioned at `version: 1`.

---

## Phase 2 — SDK foundations

### wire · SDK package surface

`@aurora/sdk-js` (AuroraRoom, AuroraClient, TokenManager) and `@aurora/sdk-react` (`<AuroraProvider>`, hooks). Public API; bumps follow semver.

### env · `AURORA_DEMO_OWNER_PASSWORD` honored by `seed-demo.ts`

For self-hosted stacks that want a known dashboard login.

---

## Phase 1.5 — stability

### ops · reaper schedule

`runReaperOnce` runs every 60s. Closes orphan `live_participants` rows older than `participantStaleSeconds` (default 90).

### ops · prom-client metrics

`/metrics` exposed by the api. Naming: `aurora_<subsystem>_<action>_<counter|gauge|histogram>`.

---

## Phase 1 — room join flow

### wire · `POST /v1/rooms/:id/join-token`

Returns the embed token + livekit token + sessionId. TTL ≤ 5 min.

### schema · 0001 hardening migration

Added connection_id, presence keyspace, idempotency tables.

---

## Phase 0.5 — hardening

### schema · 0000 init

Workspaces, projects, api keys, rooms, live_sessions, live_participants. Foundation tables.

### wire · `event_log` envelope

`{ eventId, version, type, occurredAt, projectId, roomId, actorId, payload }`. Stable contract since day one.
