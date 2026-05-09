/**
 * Liveness + readiness endpoints.
 *  - /healthz  : liveness — process is up. Used by Docker HEALTHCHECK.
 *  - /readyz   : readiness — DB and Redis are reachable. Used by load balancers.
 */
import type { FastifyPluginAsync } from 'fastify';
import { sql } from 'drizzle-orm';

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/healthz', async () => ({ status: 'ok', service: 'aurora-api' }));

  app.get('/readyz', async (_req, reply) => {
    const checks: Record<string, 'ok' | 'fail'> = { db: 'fail', redis: 'fail' };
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
    const ok = Object.values(checks).every((v) => v === 'ok');
    return reply.status(ok ? 200 : 503).send({ status: ok ? 'ok' : 'degraded', checks });
  });
};
