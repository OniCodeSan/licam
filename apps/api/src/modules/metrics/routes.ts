/**
 * Prometheus scrape endpoint.
 * Public on purpose (operators scrape it). DO NOT expose on the internet
 * without auth in production — gate it via the LB / nginx allowlist.
 */
import { registry } from '@aurora/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

export const metricsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/metrics',
    {
      schema: {
        tags: ['health'],
        summary: 'Prometheus metric exposition.',
      },
    },
    async (_req, reply) => {
      reply.header('Content-Type', registry.contentType);
      return registry.metrics();
    },
  );
};
