# Plans, feature flags, entitlements

## Why a code catalog

Plan capabilities are evaluated on the hot path — every API request, every WebSocket event, every webhook delivery may need to ask "is this allowed?". Sourcing the answer from a database row per check would burn latency for no benefit; the plan list is also small (single-digit count) and changes only when a new product tier ships. So plans live in code: [`packages/shared/src/plan-catalog.ts`](../../packages/shared/src/plan-catalog.ts).

The DB table `core.plans` exists only so that `core.workspace_plans.plan_key` can FK to a known value. Editing a plan means editing the file, running the build, and letting `syncPlanCatalog()` UPSERT the row at boot.

## Resolution

Three layers, lowest precedence first:

1. **Plan defaults** — `PLANS[plan].features` and `PLANS[plan].quotas`.
2. **Workspace overrides** — rows in `core.feature_flags` keyed by workspace + flag name.
3. _(reserved)_ per-project overrides — not implemented in Phase 4; the schema can support it later by widening the unique key on `feature_flags`.

The resolver is pure: [`packages/shared/src/entitlements.ts`](../../packages/shared/src/entitlements.ts) takes inputs and returns a snapshot. The DB lookup + caching lives in [`apps/api/src/modules/platform/entitlements-service.ts`](../../apps/api/src/modules/platform/entitlements-service.ts) (60s in-memory TTL per workspace).

## Hot-path usage

Routes call `request.requireFeature('chat')` (throws `feature_disabled:chat` on miss) or read `await request.getEntitlements()` for richer logic. The Socket.IO gateway resolves once at connect time and stamps the snapshot onto the connection — the per-event check then reads the cached value.

## Quotas

Numeric ceilings live alongside features. `null` means unlimited. The runtime check is:

```
const ent = await app.entitlements.forWorkspace(ws);
const used = await app.usage.currentMonthly(ws, 'api_request');
if (!withinQuota(used + cost, ent.quotas.apiRequestsPerMonth)) throw quota_exceeded;
```

Routes that initiate billable actions (`recording.start`, custom webhook fire) call `request.enforceQuota({ workspaceId, metric, quotaKey })`. The plugin lives in [`apps/api/src/plugins/quotas.ts`](../../apps/api/src/plugins/quotas.ts).

## Cache invalidation

Plan / flag mutations call `app.entitlements.invalidate(workspaceId)` synchronously after the DB write. We deliberately do NOT broadcast invalidations across nodes — the 60s window is acceptable for plan changes; the customer-visible delay is bounded.

The session JWT does not embed entitlements, only `userId + workspaceId`, so a plan change takes effect for the next request without requiring a re-login. SDKs can call `POST /v1/onboarding/refresh-session` after a plan switch if they want a fresh JWT for whatever reason.

## Adding a feature

1. Add the field to `FeatureFlags` in [`plan-catalog.ts`](../../packages/shared/src/plan-catalog.ts).
2. Set defaults across the four plans.
3. Use it via `request.requireFeature('newThing')` in routes, or read the snapshot in shared code.
4. Optionally expose it as an admin override by passing through the existing `PUT /v1/workspaces/:id/feature-flags/:key` endpoint — no schema change needed.
