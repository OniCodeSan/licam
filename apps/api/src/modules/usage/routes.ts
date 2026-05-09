/**
 * Usage read endpoints (dashboard).
 *
 * /v1/workspaces/:workspaceId/usage — current month's totals across all
 *   tracked metrics, with the resolved quotas for context.
 */
import { schema } from '@aurora/db';
import { ALL_USAGE_METRICS, ForbiddenError } from '@aurora/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const ParamsSchema = z.object({ workspaceId: z.string().uuid() });

export const usageRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/:workspaceId/usage',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['platform'],
        summary: 'Current-month usage totals + quotas.',
        params: ParamsSchema,
        response: {
          200: z.object({
            metrics: z.array(
              z.object({
                metric: z.string(),
                used: z.number(),
                quota: z.number().nullable(),
                periodStart: z.string(),
              }),
            ),
          }),
        },
      },
    },
    async (req) => {
      const { workspaceId } = req.params;
      // Membership check.
      const [m] = await app.db
        .select({ role: schema.workspaceMembers.role })
        .from(schema.workspaceMembers)
        .where(
          and(
            eq(schema.workspaceMembers.workspaceId, workspaceId),
            eq(schema.workspaceMembers.userId, req.session!.userId),
          ),
        )
        .limit(1);
      if (!m) throw new ForbiddenError('not_a_workspace_member');

      const ent = await app.entitlements.forWorkspace(workspaceId);
      const monthStart = new Date(
        Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
      );

      const out: Array<{
        metric: string;
        used: number;
        quota: number | null;
        periodStart: string;
      }> = [];
      const quotasIndex = ent.quotas as unknown as Record<string, number | null>;
      for (const metric of ALL_USAGE_METRICS) {
        const used = await app.usage.currentMonthly(workspaceId, metric);
        out.push({
          metric,
          used,
          quota: quotaFor(metric, quotasIndex),
          periodStart: monthStart.toISOString(),
        });
      }
      return { metrics: out };
    },
  );
};

function quotaFor(metric: string, quotas: Record<string, number | null>): number | null {
  // Coarse mapping from metric name to quota key. Kept here (not in shared)
  // because the relationship is API-surface-specific.
  switch (metric) {
    case 'api_request':
      return quotas.apiRequestsPerMonth ?? null;
    case 'recording_seconds':
      return quotas.recordingMinutesPerMonth === null
        ? null
        : Math.round((quotas.recordingMinutesPerMonth as number) * 60);
    case 'webhook_delivery':
      return quotas.webhookDeliveriesPerMonth ?? null;
    default:
      return null;
  }
}
