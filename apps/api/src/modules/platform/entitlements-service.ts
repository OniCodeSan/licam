/**
 * Workspace entitlements lookup with a small in-memory TTL cache.
 *
 * Why a service (not a plugin):
 *   The same resolver is used by HTTP plugins, the Socket.IO gateway, and
 *   the worker (for quota enforcement on background jobs). A class with the
 *   `db` dependency is the cleanest reusable surface.
 *
 * Cache strategy:
 *   60-second per-workspace cache. Plan / flag changes are infrequent and
 *   admins can call `invalidate(workspaceId)` from the management endpoint
 *   to force-refresh. We intentionally do NOT broadcast invalidations
 *   across nodes — eventual consistency is fine for entitlements; a 60s
 *   stale read window is well within the policy cycle of business plans.
 */
import { schema, type DbClient } from '@aurora/db';
import { DEFAULT_PLAN_KEY, resolveEntitlements, type WorkspaceEntitlements } from '@aurora/shared';
import { eq } from 'drizzle-orm';

interface CacheEntry {
  value: WorkspaceEntitlements;
  expiresAt: number;
}

export interface EntitlementsServiceOptions {
  /** Cache TTL in milliseconds. Default 60s. */
  cacheTtlMs?: number;
}

export class EntitlementsService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly ttlMs: number;

  constructor(
    private readonly db: DbClient,
    opts: EntitlementsServiceOptions = {},
  ) {
    this.ttlMs = opts.cacheTtlMs ?? 60_000;
  }

  /** Resolve the entitlements snapshot for a workspace. */
  async forWorkspace(workspaceId: string): Promise<WorkspaceEntitlements> {
    const now = Date.now();
    const cached = this.cache.get(workspaceId);
    if (cached && cached.expiresAt > now) return cached.value;

    const [planRow] = await this.db
      .select({ planKey: schema.workspacePlans.planKey })
      .from(schema.workspacePlans)
      .where(eq(schema.workspacePlans.workspaceId, workspaceId))
      .limit(1);

    const flags = await this.db
      .select({
        key: schema.featureFlags.key,
        enabled: schema.featureFlags.enabled,
        value: schema.featureFlags.value,
      })
      .from(schema.featureFlags)
      .where(eq(schema.featureFlags.workspaceId, workspaceId));

    const ent = resolveEntitlements({
      planKey: planRow?.planKey ?? DEFAULT_PLAN_KEY,
      flags: flags.map((f) => ({ key: f.key, enabled: f.enabled, value: f.value })),
    });
    this.cache.set(workspaceId, { value: ent, expiresAt: now + this.ttlMs });
    return ent;
  }

  /** Resolve via projectId — useful from API-key-authenticated routes. */
  async forProject(projectId: string): Promise<WorkspaceEntitlements> {
    const [row] = await this.db
      .select({ workspaceId: schema.projects.workspaceId })
      .from(schema.projects)
      .where(eq(schema.projects.id, projectId))
      .limit(1);
    if (!row) {
      // Project gone — fall back to free plan defaults rather than throw,
      // so request-error pages can still render entitlements.
      return resolveEntitlements({ planKey: DEFAULT_PLAN_KEY, flags: [] });
    }
    return this.forWorkspace(row.workspaceId);
  }

  invalidate(workspaceId: string): void {
    this.cache.delete(workspaceId);
  }

  invalidateAll(): void {
    this.cache.clear();
  }
}
