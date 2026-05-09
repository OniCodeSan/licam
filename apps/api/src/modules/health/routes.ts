/**
 * Liveness + readiness endpoints.
 *  - /healthz  : liveness — process is up. Used by Docker HEALTHCHECK.
 *  - /readyz   : readiness — DB and Redis are reachable. Used by load balancers.
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const healthResponse = z.object({
  status: z.literal('ok'),
  service: z.literal('aurora-api'),
});

const readyResponse = z.object({
  status: z.enum(['ok', 'degraded']),
  checks: z.object({
    db: z.enum(['ok', 'fail']),
    redis: z.enum(['ok', 'fail']),
  }),
});

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/healthz',
    {
      schema: {
        tags: ['health'],
        summary: 'Liveness probe',
        response: { 200: healthResponse },
      },
    },
    async () => ({ status: 'ok' as const, service: 'aurora-api' as const }),
  );

  app.get(
    '/readyz',
    {
      schema: {
        tags: ['health'],
        summary: 'Readiness probe (DB + Redis)',
        response: { 200: readyResponse, 503: readyResponse },
      },
    },
    async (_req, reply) => {
      const checks: { db: 'ok' | 'fail'; redis: 'ok' | 'fail' } = { db: 'fail', redis: 'fail' };
      try {
        await app.db.execute(sql`select 1`);
        checks.db = 'ok';
      } catch (err) {
        app.log.error({ err }, 'readyz: db check failed');
      }
      try {
        const pong = await app.redis.ping();
        checks.redis = pong === 'PONG' ? 'ok' : 'fail';
      } catch (err) {
        app.log.error({ err }, 'readyz: redis check failed');
      }
      const ok = checks.db === 'ok' && checks.redis === 'ok';
      return reply.status(ok ? 200 : 503).send({ status: ok ? 'ok' : 'degraded', checks });
    },
  );
};
