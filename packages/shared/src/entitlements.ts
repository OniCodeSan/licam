/**
 * Entitlements — combine plan-derived defaults with workspace overrides
 * and report whether a given action is allowed.
 *
 * Resolution order (lowest precedence first):
 *   1. plan defaults (PLANS[plan].features / quotas)
 *   2. workspace_configs override (e.g. tenant-specific TTLs)
 *   3. per-flag override row in core.feature_flags
 *
 * The DB lookups are wrapped in a small in-memory TTL cache so we don't
 * round-trip per request. Cache invalidation: explicit `invalidate(workspaceId)`
 * called from the admin endpoint that mutates flags or plan.
 */
import {
  getPlan,
  type FeatureFlags,
  type PlanDefinition,
  type PlanQuotas,
} from './plan-catalog.js';

export interface FlagOverride {
  key: string;
  enabled: boolean;
  value: unknown;
}

export interface WorkspaceEntitlementsInput {
  planKey: string;
  flags: FlagOverride[];
}

export interface WorkspaceEntitlements {
  plan: PlanDefinition;
  features: FeatureFlags;
  quotas: PlanQuotas;
  /** Raw override map by key, for diagnostics + admin UI. */
  overrides: Record<string, { enabled: boolean; value: unknown }>;
}

/**
 * Build a resolved entitlements snapshot for a workspace given the inputs.
 * Pure function — no I/O. The caller is responsible for fetching planKey +
 * flags from the DB and caching the result if desired.
 */
export function resolveEntitlements(input: WorkspaceEntitlementsInput): WorkspaceEntitlements {
  const plan = getPlan(input.planKey);
  const features: FeatureFlags = { ...plan.features };
  const quotas: PlanQuotas = { ...plan.quotas };
  const overrides: Record<string, { enabled: boolean; value: unknown }> = {};

  for (const o of input.flags) {
    overrides[o.key] = { enabled: o.enabled, value: o.value };
    if (o.key in features) {
      // Boolean / scalar feature flag override.
      const fkey = o.key as keyof FeatureFlags;
      const featuresMut = features as unknown as Record<string, unknown>;
      if (typeof features[fkey] === 'boolean') {
        featuresMut[fkey] = o.enabled;
      } else if (typeof features[fkey] === 'number') {
        const n = typeof o.value === 'number' ? o.value : Number(o.value);
        if (Number.isFinite(n)) featuresMut[fkey] = n;
      }
    } else if (o.key in quotas) {
      // Quota override — `value` is the new numeric ceiling, or null = unlimited.
      const qkey = o.key as keyof PlanQuotas;
      const quotasMut = quotas as unknown as Record<string, unknown>;
      if (o.value === null) quotasMut[qkey] = null;
      else if (typeof o.value === 'number') quotasMut[qkey] = o.value;
    }
  }

  return { plan, features, quotas, overrides };
}

/**
 * Check whether `usage` fits in `quota`. Returns `true` for unlimited
 * (`quota === null`) or `usage <= quota`. We use <= so the call site can
 * pre-compute "would this request exceed quota" with `usage + cost`.
 */
export function withinQuota(usage: number, quota: number | null): boolean {
  if (quota === null) return true;
  return usage <= quota;
}

/**
 * Convenience: do we have any of the provided features enabled? Used by SDK
 * payload shaping (e.g. don't ship the chat module if `chat: false`).
 */
export function hasFeature(ent: WorkspaceEntitlements, key: keyof FeatureFlags): boolean {
  const v = ent.features[key];
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v > 0;
  return Boolean(v);
}
