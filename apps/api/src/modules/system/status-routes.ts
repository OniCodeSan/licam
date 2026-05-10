/**
 * /system/status — full snapshot.
 * /system/runtime — memory + websockets + rooms.
 * /system/queues  — workers + events + webhooks.
 * /system/replay  — replay only.
 *
 * Every route shares the collectors in `./collectors.ts` so the slice
 * routes don't drift from the full snapshot.
 *
 * No auth: this surface is intentionally open so OSS operators can wire
 * external monitors without juggling tokens. Don't return secrets.
 */
import type { FastifyInstance } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  checkEvents,
  checkLivekit,
  checkMemory,
  checkMinio,
  checkPostgres,
  checkRedis,
  checkReplay,
  checkRooms,
  checkWebhooks,
  checkWebsockets,
  checkWorker,
  rollup,
  type CheckResult,
} from './collectors.js';

export const systemStatusRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/system/status',
    {
      schema: {
        tags: ['system'],
        summary: 'Structured health snapshot for the dashboard health beacon.',
        response: { 200: z.any(), 503: z.any() },
      },
    },
    async (_req, reply) => {
      const checks = await collectAll(app);
      const overall = rollup(checks);
      return reply.status(overall === 'down' ? 503 : 200).send(envelope(overall, checks));
    },
  );

  // Slice routes — the dashboard's specialized inspectors poll these.
  app.get(
    '/system/runtime',
    {
      schema: {
        tags: ['system'],
        summary: 'Runtime slice: memory + websockets + rooms.',
        response: { 200: z.any() },
      },
    },
    async (_req, reply) => {
      const [websockets, rooms] = await Promise.all([
        checkWebsockets(app.redis),
        checkRooms(app.db),
      ]);
      const checks = { memory: checkMemory(), websockets, rooms };
      return reply.send(envelope(rollup(checks), checks));
    },
  );

  app.get(
    '/system/queues',
    {
      schema: {
        tags: ['system'],
        summary: 'Queue slice: worker + events + webhook deliveries.',
        response: { 200: z.any() },
      },
    },
    async (_req, reply) => {
      const queues = app.env.WORKER_QUEUES.split(',')
        .map((q) => q.trim())
        .filter(Boolean);
      const [worker, events, webhooks] = await Promise.all([
        checkWorker(app.redis, queues),
        checkEvents(app.redis),
        checkWebhooks(app.db),
      ]);
      const checks = { worker, events, webhooks };
      return reply.send(envelope(rollup(checks), checks));
    },
  );

  app.get(
    '/system/replay',
    {
      schema: {
        tags: ['system'],
        summary: 'Replay slice: backlog + last replay timestamp.',
        response: { 200: z.any() },
      },
    },
    async (_req, reply) => {
      const replay = await checkReplay(app.redis);
      return reply.send(envelope(rollup({ replay }), { replay }));
    },
  );
};

/** Collect every subsystem in parallel. */
async function collectAll(app: FastifyInstance): Promise<Record<string, CheckResult>> {
  const queues = app.env.WORKER_QUEUES.split(',')
    .map((q) => q.trim())
    .filter(Boolean);
  const [postgres, redis, minio, worker, events, webhooks, websockets, replay, rooms] =
    await Promise.all([
      checkPostgres(app.db),
      checkRedis(app.redis),
      checkMinio(app.env.S3_ENDPOINT, app.env.S3_BUCKET),
      checkWorker(app.redis, queues),
      checkEvents(app.redis),
      checkWebhooks(app.db),
      checkWebsockets(app.redis),
      checkReplay(app.redis),
      checkRooms(app.db),
    ]);
  return {
    postgres,
    redis,
    livekit: await checkLivekit(app.env.LIVEKIT_URL),
    minio,
    worker,
    events,
    webhooks,
    websockets,
    replay,
    memory: checkMemory(),
    rooms,
  };
}

function envelope(
  status: 'ok' | 'degraded' | 'down',
  checks: Record<string, CheckResult>,
): Record<string, unknown> {
  return {
    status,
    version: process.env.AURORA_VERSION ?? 'dev',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    checks,
  };
}
