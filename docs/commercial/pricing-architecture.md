# Pricing architecture (draft)

This is the _architecture_ behind pricing — the dimensions we meter, the quota structure, the way plans map to capabilities. Concrete dollar amounts are not committed here; they live in the marketing site and are revised independently.

## Plans (current shape)

Source of truth: [`packages/shared/src/plan-catalog.ts`](../../packages/shared/src/plan-catalog.ts).

| Plan       | Tier       | Public | Notable capabilities                                           |
| ---------- | ---------- | ------ | -------------------------------------------------------------- |
| Free       | free       | yes    | chat + reactions only; 50 viewers/room; no recordings/webhooks |
| Starter    | starter    | yes    | + recordings + webhooks; 500 viewers/room; modest quotas       |
| Growth     | growth     | yes    | + custom branding + admin console; 5k viewers/room             |
| Enterprise | enterprise | no     | unlimited; self-host; SLA + support                            |

## Metered dimensions

| Dimension               | Why it tracks economic cost                                  |
| ----------------------- | ------------------------------------------------------------ |
| `api_request`           | Postgres + Redis IOPS scale with control-plane volume        |
| `ws_concurrent_seconds` | Socket.IO connections hold workers + Redis presence overhead |
| `recording_seconds`     | Egress + S3 egress + retention storage                       |
| `webhook_delivery`      | Outbound HTTP + retry budget + DLQ storage                   |
| `bandwidth_bytes`       | Recording transfer + webhook payload + WS frames             |

These are pre-computed daily roll-ups in `core.usage_aggregates`. Quota checks read from there; the architecture is in [`docs/architecture/20-usage-metering.md`](../architecture/20-usage-metering.md).

## Why we don't bill by-the-MAU

A monthly active user metric does not align with what costs us money. Two products with identical MAU can have wildly different concurrency profiles (a webinar tool peaks Tuesdays at 18:00; a support tool is uniform). We bill on the dimensions whose sum matches our infrastructure bill — concurrent viewers and recording minutes.

## What's NOT metered (and won't be)

- Number of API keys
- Number of webhook endpoints
- Number of projects
- Number of workspace members

These are rate-limited via plan-level **quotas** (`apiKeys`, `webhookEndpoints`, `projects`) but not metered — they don't materially affect infrastructure cost, and pricing on them creates friction during integration.

## Plan upgrade flow (architecture)

1. Owner triggers `POST /v1/workspaces/:id/plan` with the new plan key.
2. The route persists the change in `core.workspace_plans`.
3. `EntitlementsService.invalidate(workspaceId)` flushes the 60s cache.
4. Subsequent requests see the new quotas + features within milliseconds.

Phase 4 ships the plan-switch endpoint but not the billing integration. A future BillingService gates plan changes on Stripe's subscription status.

## Overage policy (recommended, not implemented)

When a workspace crosses a quota:

- Free → hard stop (HTTP 403 `quota_exceeded:X`). Forces upgrade.
- Starter / Growth → soft warning + grace period of one month, then hard stop. Avoids surprise outages.
- Enterprise → notify only; revenue arrangements are bespoke.

The hard stop is enforced in `apps/api/src/plugins/quotas.ts`. The soft-warning path is a future addition (a `quota_warning` event emitted at 80% of the limit).

## Why plan capabilities live in code

Plans are evaluated on the hot path (per request, per WS event). DB lookups per check would burn latency and create a circular dependency between the plan store and the quota store. The catalog is in code; the DB row exists only so that `core.workspace_plans.plan_key` can FK to a known plan.

This is the reverse of how Stripe's Plans work, and it's deliberate: Aurora's plan list is small, changes infrequently, and is tightly coupled to the application code. Sourcing it externally would be over-engineering.
