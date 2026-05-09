/**
 * Workspace plan endpoints.
 *
 * Public:
 *   GET  /v1/plans                       — public plan catalog
 *
 * Session-auth:
 *   GET  /v1/workspaces/:id/plan         — current plan + status
 *   POST /v1/workspaces/:id/plan         — switch plan (owner only)
 *
 * No payment integration in Phase 4 — plan changes are recorded but no
 * money moves. The architecture is set up so that a future BillingService
 * gates the plan switch on Stripe (or any provider) status.
 */
import { schema } from '@aurora/db';
import { ForbiddenError, NotFoundError, PLANS, getPlan } from '@aurora/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const PlanSummary = z.object({
  key: z.string(),
  name: z.string(),
  tier: z.string(),
  isPublic: z.boolean(),
  features: z.record(z.union([z.boolean(), z.number()])),
  quotas: z.record(z.union([z.number(), z.null()])),
});

export const planRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---------- Public catalog ----------
  app.get(
    '/plans',
    {
      schema: {
        tags: ['platform'],
        summary: 'Public plan catalog (price-page input).',
        response: { 200: z.object({ plans: z.array(PlanSummary) }) },
      },
    },
    async () => ({
      plans: PLANS.filter((p) => p.isPublic).map((p) => ({
        key: p.key,
        name: p.name,
        tier: p.tier,
        isPublic: p.isPublic,
        features: p.features as unknown as Record<string, boolean | number>,
        quotas: p.quotas as unknown as Record<string, number | null>,
      })),
    }),
  );
};

const WorkspaceParam = z.object({ workspaceId: z.string().uuid() });

export const workspacePlanRoutes: FastifyPluginAsyncZod = async (app) => {
  const requireOwner = async (workspaceId: string, userId: string): Promise<void> => {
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
    if (m.role !== 'owner') throw new ForbiddenError('owner_required');
  };

  // ---------- GET workspace plan ----------
  app.get(
    '/:workspaceId/plan',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['platform'],
        summary: 'Get the workspace plan + status.',
        params: WorkspaceParam,
        response: {
          200: z.object({
            plan: PlanSummary,
            status: z.string(),
            startedAt: z.string(),
            endsAt: z.string().nullable(),
            trialEndsAt: z.string().nullable(),
          }),
        },
      },
    },
    async (req) => {
      const { workspaceId } = req.params;
      const [row] = await app.db
        .select()
        .from(schema.workspacePlans)
        .where(eq(schema.workspacePlans.workspaceId, workspaceId))
        .limit(1);
      if (!row) throw new NotFoundError('workspace_plan_not_found');
      const def = getPlan(row.planKey);
      return {
        plan: {
          key: def.key,
          name: def.name,
          tier: def.tier,
          isPublic: def.isPublic,
          features: def.features as unknown as Record<string, boolean | number>,
          quotas: def.quotas as unknown as Record<string, number | null>,
        },
        status: row.status,
        startedAt: row.startedAt.toISOString(),
        endsAt: row.endsAt ? row.endsAt.toISOString() : null,
        trialEndsAt: row.trialEndsAt ? row.trialEndsAt.toISOString() : null,
      };
    },
  );

  // ---------- POST switch plan ----------
  app.post(
    '/:workspaceId/plan',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['platform'],
        summary: 'Change the workspace plan (owner only).',
        params: WorkspaceParam,
        body: z.object({ planKey: z.string().min(1) }),
        response: { 200: z.object({ ok: z.literal(true), planKey: z.string() }) },
      },
    },
    async (req) => {
      const { workspaceId } = req.params;
      await requireOwner(workspaceId, req.session!.userId);
      const target = PLANS.find((p) => p.key === req.body.planKey);
      if (!target) throw new NotFoundError('unknown_plan');

      // Ensure the plan row exists in core.plans before FK reference.
      await app.db
        .insert(schema.plans)
        .values({
          key: target.key,
          name: target.name,
          tier: target.tier,
          isPublic: target.isPublic,
        })
        .onConflictDoNothing();

      await app.db
        .insert(schema.workspacePlans)
        .values({ workspaceId, planKey: target.key })
        .onConflictDoUpdate({
          target: schema.workspacePlans.workspaceId,
          set: { planKey: target.key, status: 'active', updatedAt: new Date() },
        });

      // Mirror onto the legacy workspaces.plan column for old code paths.
      await app.db
        .update(schema.workspaces)
        .set({ plan: target.key })
        .where(eq(schema.workspaces.id, workspaceId));

      app.entitlements.invalidate(workspaceId);
      return { ok: true as const, planKey: target.key };
    },
  );
};
