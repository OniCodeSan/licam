/**
 * Quota enforcement helper.
 *
 * Called from routes that initiate a metered action (recording.start,
 * webhook delivery enqueue). Cheap: reads the rolled-up monthly total +
 * the live counter for the current bucket.
 *
 * If `cost` would push the workspace past the quota, we throw a
 * ForbiddenError tagged with `quota_exceeded:<metric>`.
 */
import { ForbiddenError, withinQuota } from '@aurora/shared';
import type { FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';

export interface QuotaCheckOptions {
  workspaceId: string;
  metric: string;
  /** What quota key to compare against (e.g. `apiRequestsPerMonth`). */
  quotaKey: string;
  /** Pre-flight cost (units of `metric`). Default 1. */
  cost?: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    enforceQuota: (opts: QuotaCheckOptions) => Promise<void>;
  }
}

export const quotasPlugin = fp(async (app) => {
  app.decorateRequest(
    'enforceQuota',
    async function (this: FastifyRequest, opts: QuotaCheckOptions) {
      const ent = await app.entitlements.forWorkspace(opts.workspaceId);
      const limit = (ent.quotas as unknown as Record<string, number | null>)[opts.quotaKey] ?? null;
      if (limit === null) return; // unlimited
      const used = await app.usage.currentMonthly(opts.workspaceId, opts.metric);
      const projected = used + (opts.cost ?? 1);
      if (!withinQuota(projected, limit)) {
        throw new ForbiddenError(`quota_exceeded:${opts.metric}`);
      }
    },
  );
});
