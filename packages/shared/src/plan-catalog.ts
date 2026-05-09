/**
 * Plan catalog — single source of truth for plan capabilities and quotas.
 *
 * Why a code catalog (not just a DB row):
 *   - Capabilities are evaluated on the hot path (per request, per WS event).
 *     Postgres lookups every time would be wasteful.
 *   - Plans evolve in lockstep with code (a new feature gates a new flag).
 *     Coupling them at compile time means a deploy can't drift from data.
 *   - The DB rows in core.plans exist only so that workspace_plans can FK to
 *     a known plan_key; all behavioural details live here.
 *
 * To add a plan:
 *   1. Add an entry below.
 *   2. Run `syncPlanCatalog(db)` at boot (already wired in apps/api/src/app.ts).
 *
 * Quotas are interpreted by the entitlements helpers — `null` means
 * unlimited. Boolean flags are `true` for "feature on", `false` for "off".
 */

export type PlanTier = 'free' | 'starter' | 'growth' | 'enterprise';

/** Boolean feature flags evaluated by SDKs and backend code. */
export interface FeatureFlags {
  /** Allow `chat:send` events from clients. */
  chat: boolean;
  /** Allow client-emitted `reaction:send` events. */
  reactions: boolean;
  /** Allow recording.start. Off on free until billing is set up. */
  recordings: boolean;
  /** Allow customer-bound webhook endpoints. */
  webhooks: boolean;
  /** Allow custom branding on the embed (logo, colors, custom CSS). */
  customBranding: boolean;
  /** Allow operator console + admin API for this workspace. */
  adminConsole: boolean;
  /** Audit log retention (days). 0 means feature off. */
  auditLogDays: number;
  /** Replay window (hours) for events from the bus. */
  eventReplayHours: number;
}

/** Numeric quotas. `null` = unlimited (enterprise typically). */
export interface PlanQuotas {
  /** Concurrent viewers per room. */
  concurrentViewersPerRoom: number | null;
  /** Concurrent viewers across the workspace at any one time. */
  concurrentViewersWorkspace: number | null;
  /** API requests per month. */
  apiRequestsPerMonth: number | null;
  /** Recording storage retention in days. */
  recordingRetentionDays: number | null;
  /** Total recording minutes per month. */
  recordingMinutesPerMonth: number | null;
  /** Outbound webhook deliveries per month. */
  webhookDeliveriesPerMonth: number | null;
  /** Number of projects. */
  projects: number | null;
  /** Number of API keys. */
  apiKeys: number | null;
  /** Number of webhook endpoints. */
  webhookEndpoints: number | null;
}

export interface PlanDefinition {
  key: string;
  name: string;
  tier: PlanTier;
  /** Show in the public pricing page. */
  isPublic: boolean;
  /** SDK + backend feature gate defaults. */
  features: FeatureFlags;
  /** Quotas — `null` means unlimited. */
  quotas: PlanQuotas;
}

const baseFeatures: FeatureFlags = {
  chat: true,
  reactions: true,
  recordings: false,
  webhooks: false,
  customBranding: false,
  adminConsole: false,
  auditLogDays: 7,
  eventReplayHours: 24,
};

const baseQuotas: PlanQuotas = {
  concurrentViewersPerRoom: 50,
  concurrentViewersWorkspace: 100,
  apiRequestsPerMonth: 100_000,
  recordingRetentionDays: 7,
  recordingMinutesPerMonth: 0,
  webhookDeliveriesPerMonth: 0,
  projects: 1,
  apiKeys: 3,
  webhookEndpoints: 0,
};

export const PLANS: readonly PlanDefinition[] = [
  {
    key: 'free',
    name: 'Free',
    tier: 'free',
    isPublic: true,
    features: { ...baseFeatures },
    quotas: { ...baseQuotas },
  },
  {
    key: 'starter',
    name: 'Starter',
    tier: 'starter',
    isPublic: true,
    features: {
      ...baseFeatures,
      recordings: true,
      webhooks: true,
      auditLogDays: 30,
      eventReplayHours: 72,
    },
    quotas: {
      concurrentViewersPerRoom: 500,
      concurrentViewersWorkspace: 2_000,
      apiRequestsPerMonth: 1_000_000,
      recordingRetentionDays: 30,
      recordingMinutesPerMonth: 5_000,
      webhookDeliveriesPerMonth: 250_000,
      projects: 5,
      apiKeys: 10,
      webhookEndpoints: 5,
    },
  },
  {
    key: 'growth',
    name: 'Growth',
    tier: 'growth',
    isPublic: true,
    features: {
      ...baseFeatures,
      recordings: true,
      webhooks: true,
      customBranding: true,
      adminConsole: true,
      auditLogDays: 90,
      eventReplayHours: 168,
    },
    quotas: {
      concurrentViewersPerRoom: 5_000,
      concurrentViewersWorkspace: 25_000,
      apiRequestsPerMonth: 10_000_000,
      recordingRetentionDays: 90,
      recordingMinutesPerMonth: 50_000,
      webhookDeliveriesPerMonth: 5_000_000,
      projects: 25,
      apiKeys: 50,
      webhookEndpoints: 25,
    },
  },
  {
    key: 'enterprise',
    name: 'Enterprise',
    tier: 'enterprise',
    isPublic: false,
    features: {
      ...baseFeatures,
      recordings: true,
      webhooks: true,
      customBranding: true,
      adminConsole: true,
      auditLogDays: 365,
      eventReplayHours: 720,
    },
    quotas: {
      concurrentViewersPerRoom: null,
      concurrentViewersWorkspace: null,
      apiRequestsPerMonth: null,
      recordingRetentionDays: null,
      recordingMinutesPerMonth: null,
      webhookDeliveriesPerMonth: null,
      projects: null,
      apiKeys: null,
      webhookEndpoints: null,
    },
  },
];

export function getPlan(key: string): PlanDefinition {
  const found = PLANS.find((p) => p.key === key);
  if (!found) {
    // Fail open to free rather than crashing — a workspace pointing at a
    // removed plan key shouldn't break the API. Logged at the call site.
    return PLANS[0]!;
  }
  return found;
}

/** Default plan for newly-created workspaces. */
export const DEFAULT_PLAN_KEY = 'free';
