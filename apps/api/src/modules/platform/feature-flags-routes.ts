/**
 * Feature flag management routes (workspace-scoped).
 *
 * Mounted under /v1/workspaces/:workspaceId/feature-flags. Auth: session.
 * Future work: an admin-scoped surface for cross-workspace flag policy.
 *
 * The catalog (`GET /catalog`) is the SDK-friendly view of plan defaults
 * merged with workspace overrides. SDKs poll it once per session to decide
 * which capabilities to expose; routine reads are cheap thanks to the
 * EntitlementsService cache.
 */
import { schema } from '@aurora/db';
import { ForbiddenError, NotFoundError } from '@aurora/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const ParamsSchema = z.object({ workspaceId: z.string().uuid() });

const FlagBodySchema = z.object({
  enabled: z.boolean(),
  value: z.unknown().optional(),
  reason: z.string().max(500).optional(),
});

export const featureFlagsRoutes: FastifyPluginAsyncZod = async (app) => {
  const requireMember = async (workspaceId: string, userId: string): Promise<void> => {
    const [m] = await app.db
      .select({ role: schema.workspaceMembers.role })
      .from(schema.workspaceMembers)
      .where(
        and(
          eq(schema.workspaceMembers.workspaceId, workspaceId),
          eq(schema.workspaceMembers.userId, userId),
        ),
      )
      .limit(1);
    if (!m) throw new ForbiddenError('not_a_workspace_member');
    if (m.role !== 'owner' && m.role !== 'admin') {
      throw new ForbiddenError('insufficient_role');
    }
  };

  // ---------- GET /workspaces/:workspaceId/feature-flags ----------
  app.get(
    '/:workspaceId/feature-flags',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['platform'],
        summary: 'List feature flag overrides + the resolved capability set.',
        params: ParamsSchema,
        response: {
          200: z.object({
            plan: z.object({ key: z.string(), name: z.string(), tier: z.string() }),
            features: z.record(z.union([z.boolean(), z.number()])),
            quotas: z.record(z.union([z.number(), z.null()])),
            overrides: z.record(z.object({ enabled: z.boolean(), value: z.unknown() })),
          }),
        },
      },
    },
    async (req) => {
      const { workspaceId } = req.params;
      await requireMember(workspaceId, req.session!.userId);
      const ent = await app.entitlements.forWorkspace(workspaceId);
      return {
        plan: { key: ent.plan.key, name: ent.plan.name, tier: ent.plan.tier },
        features: ent.features as unknown as Record<string, boolean | number>,
        quotas: ent.quotas as unknown as Record<string, number | null>,
        overrides: ent.overrides,
      };
    },
  );

  // ---------- PUT /workspaces/:workspaceId/feature-flags/:key ----------
  app.put(
    '/:workspaceId/feature-flags/:key',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['platform'],
        summary: 'Set or clear a feature flag override.',
        params: ParamsSchema.extend({ key: z.string().min(1).max(100) }),
        body: FlagBodySchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const { workspaceId, key } = req.params;
      await requireMember(workspaceId, req.session!.userId);
      const value = (req.body.value ?? null) as Record<string, unknown> | null;
      // UPSERT with idempotent reason audit.
      await app.db
        .insert(schema.featureFlags)
        .values({
          workspaceId,
          key,
          enabled: req.body.enabled,
          value,
          reason: req.body.reason ?? null,
        })
        .onConflictDoUpdate({
          target: [schema.featureFlags.workspaceId, schema.featureFlags.key],
          set: {
            enabled: req.body.enabled,
            value,
            reason: req.body.reason ?? null,
            updatedAt: new Date(),
          },
        });
      app.entitlements.invalidate(workspaceId);
      return { ok: true as const };
    },
  );

  // ---------- DELETE /workspaces/:workspaceId/feature-flags/:key ----------
  app.delete(
    '/:workspaceId/feature-flags/:key',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['platform'],
        summary: 'Remove an override; the plan default takes effect.',
        params: ParamsSchema.extend({ key: z.string() }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const { workspaceId, key } = req.params;
      await requireMember(workspaceId, req.session!.userId);
      const removed = await app.db
        .delete(schema.featureFlags)
        .where(
          and(eq(schema.featureFlags.workspaceId, workspaceId), eq(schema.featureFlags.key, key)),
        )
        .returning({ id: schema.featureFlags.id });
      if (removed.length === 0) throw new NotFoundError('flag_not_set');
      app.entitlements.invalidate(workspaceId);
      return { ok: true as const };
    },
  );
};
