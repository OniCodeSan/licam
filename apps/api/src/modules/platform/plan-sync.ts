/**
 * One-shot at startup: ensure every plan in PLANS exists in core.plans.
 * Idempotent UPSERT — safe to run on every boot.
 */
import { schema, type DbClient } from '@aurora/db';
import { PLANS, type Logger } from '@aurora/shared';

export async function syncPlanCatalog(db: DbClient, logger?: Logger): Promise<void> {
  for (const p of PLANS) {
    await db
      .insert(schema.plans)
      .values({ key: p.key, name: p.name, tier: p.tier, isPublic: p.isPublic })
      .onConflictDoUpdate({
        target: schema.plans.key,
        set: { name: p.name, tier: p.tier, isPublic: p.isPublic, updatedAt: new Date() },
      });
  }
  logger?.info?.({ count: PLANS.length }, 'plan_catalog_synced');
}
