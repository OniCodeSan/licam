/**
 * Usage metering plugin.
 *
 * On every successful request that resolved to a workspace (via apiKey or
 * session), bump the api_request Redis counter. The bump is async/fire-and-
 * forget — we never block a response on metering.
 */
import { schema } from '@aurora/db';
import { USAGE_METRICS } from '@aurora/shared';
import { eq } from 'drizzle-orm';
import fp from 'fastify-plugin';
import { UsageService } from '../modules/usage/usage-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    usage: UsageService;
  }
}

export const usagePlugin = fp(async (app) => {
  const service = new UsageService(app.db, app.redis);
  app.decorate('usage', service);

  app.addHook('onResponse', async (req, reply) => {
    // Skip noise: health, metrics, OpenAPI, static.
    const url = req.url;
    if (
      url === '/healthz' ||
      url === '/readyz' ||
      url.startsWith('/metrics') ||
      url.startsWith('/admin/') ||
      url.startsWith('/docs') ||
      url.startsWith('/openapi')
    )
      return;

    if (reply.statusCode >= 500) return; // don't bill ourselves for errors

    let workspaceId: string | undefined = req.session?.workspaceId;
    if (!workspaceId && req.apiKey) {
      // We only have projectId on the key; resolve workspace lazily and
      // cheaply. The DB hit here is hot but covered by an index.
      const [row] = await app.db
        .select({ workspaceId: schema.projects.workspaceId })
        .from(schema.projects)
        .where(eq(schema.projects.id, req.apiKey.projectId))
        .limit(1);
      workspaceId = row?.workspaceId;
    }
    if (!workspaceId) return;

    void service
      .bumpRedisCounter(workspaceId, USAGE_METRICS.apiRequest, 1)
      .catch((err) => req.log.warn({ err }, 'usage_meter_bump_failed'));
  });
});
