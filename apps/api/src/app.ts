/**
 * Fastify app factory. Pure-function so tests can build instances easily.
 *
 * Note: Socket.IO is NOT mounted here. The HTTP server is created in
 * `server.ts`; the gateway attaches to it after Fastify is ready.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, PostgresEventStore, schema, type DbClient } from '@aurora/db';
import {
  createLogger,
  RedisIdempotencyStore,
  RedisStreamsEventBus,
  serializeError,
  type Env,
  type EventBus,
  type EventStore,
  type IdempotencyStore,
} from '@aurora/shared';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import sensible from '@fastify/sensible';
import staticPlugin from '@fastify/static';
import { eq } from 'drizzle-orm';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { Redis } from 'ioredis';
import { EgressClient } from 'livekit-server-sdk';
import { adminRoutes } from './modules/admin/routes.js';
import { apiKeysRoutes } from './modules/api-keys/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { healthRoutes } from './modules/health/routes.js';
import { liveRoutes } from './modules/live/routes.js';
import { metricsRoutes } from './modules/metrics/routes.js';
import { onboardingRoutes } from './modules/onboarding/routes.js';
import { configRoutes } from './modules/platform/config-routes.js';
import { featureFlagsRoutes } from './modules/platform/feature-flags-routes.js';
import { planRoutes, workspacePlanRoutes } from './modules/platform/plan-routes.js';
import { syncPlanCatalog } from './modules/platform/plan-sync.js';
import { projectsRoutes } from './modules/projects/routes.js';
import { buildLivekitWebhookRoutes } from './modules/recordings/livekit-webhook.js';
import { recordingsRoutes } from './modules/recordings/routes.js';
import { RecordingService } from './modules/recordings/service.js';
import { S3StorageDriver, type StorageDriver } from './modules/recordings/storage.js';
import { roomsRoutes } from './modules/rooms/routes.js';
import { firstRunRoutes } from './modules/system/first-run-routes.js';
import { systemStatusRoutes } from './modules/system/status-routes.js';
import { usageRoutes } from './modules/usage/routes.js';
import { webhooksRoutes } from './modules/webhooks/routes.js';
import { adminAuthPlugin } from './modules/admin/auth.js';
import { authApiKeyPlugin } from './plugins/auth-apikey.js';
import { authSessionPlugin } from './plugins/auth-session.js';
import { correlationPlugin } from './plugins/correlation.js';
import { entitlementsPlugin } from './plugins/entitlements.js';
import { openapiPlugin } from './plugins/openapi.js';
import { quotasPlugin } from './plugins/quotas.js';
import { roomAccessPlugin } from './plugins/room-access.js';
import { scopesPlugin } from './plugins/scopes.js';
import { usagePlugin } from './plugins/usage.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: DbClient;
    redis: Redis;
    env: Env;
    idempotency: IdempotencyStore;
    eventBus: EventBus;
    eventStore: EventStore;
    storage: StorageDriver;
    recordingService: RecordingService;
  }
}

export async function buildApp(env: Env) {
  const logger = createLogger({ service: 'aurora-api', level: env.LOG_LEVEL });

  const app = Fastify({
    loggerInstance: logger,
    disableRequestLogging: false,
    genReqId: (req) => (req.headers['x-request-id'] as string | undefined) ?? randomUUID(),
    requestIdHeader: 'x-request-id',
    requestIdLogLabel: 'requestId',
    trustProxy: true,
    bodyLimit: 1024 * 1024, // 1 MiB default
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // ---------- DB + Redis + storage + LK clients ----------
  const { db, sql } = createDb(env.DATABASE_URL);
  const redis = new Redis(env.REDIS_URL, { lazyConnect: false, maxRetriesPerRequest: null });
  const idempotency: IdempotencyStore = new RedisIdempotencyStore(redis);
  const eventBus: EventBus = new RedisStreamsEventBus(redis);
  const eventStore: EventStore = new PostgresEventStore(db);
  const storage: StorageDriver = new S3StorageDriver({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKey: env.S3_ACCESS_KEY,
    secretKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
    forcePathStyle: true,
  });
  const egressClient = new EgressClient(
    env.LIVEKIT_URL,
    env.LIVEKIT_API_KEY,
    env.LIVEKIT_API_SECRET,
  );

  const recordingService = new RecordingService({
    db,
    eventBus,
    eventStore,
    egress: egressClient,
    bucket: env.S3_BUCKET,
    bucketRegion: env.S3_REGION,
    bucketEndpoint: env.S3_ENDPOINT,
    bucketAccessKey: env.S3_ACCESS_KEY,
    bucketSecret: env.S3_SECRET_KEY,
    livekitRoomFor: async (sessionId) => {
      const [row] = await db
        .select({
          livekitRoom: schema.liveSessions.livekitRoom,
          roomId: schema.liveSessions.roomId,
          projectId: schema.rooms.projectId,
        })
        .from(schema.liveSessions)
        .innerJoin(schema.rooms, eq(schema.rooms.id, schema.liveSessions.roomId))
        .where(eq(schema.liveSessions.id, sessionId))
        .limit(1);
      return row ?? null;
    },
  });

  app.decorate('db', db);
  app.decorate('redis', redis);
  app.decorate('env', env);
  app.decorate('idempotency', idempotency);
  app.decorate('eventBus', eventBus);
  app.decorate('eventStore', eventStore);
  app.decorate('storage', storage);
  app.decorate('recordingService', recordingService);

  app.addHook('onClose', async () => {
    await Promise.allSettled([sql.end({ timeout: 5 }), redis.quit()]);
  });

  // ---------- Cross-cutting plugins ----------
  await app.register(correlationPlugin);
  await app.register(sensible);
  await app.register(openapiPlugin);

  await app.register(cors, {
    origin: env.NODE_ENV === 'production' ? false : true,
    credentials: true,
  });

  await app.register(jwt, {
    secret: env.JWT_SECRET,
    sign: { iss: 'aurora-realtime' },
    verify: { allowedIss: 'aurora-realtime' },
  });

  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
    redis,
    nameSpace: 'aurora-rl:',
    keyGenerator: (req) => (req.headers['x-api-key'] as string) ?? req.ip,
  });

  await app.register(scopesPlugin);
  await app.register(roomAccessPlugin);
  await app.register(authSessionPlugin);
  await app.register(authApiKeyPlugin);
  await app.register(adminAuthPlugin);
  await app.register(entitlementsPlugin);
  await app.register(usagePlugin);
  await app.register(quotasPlugin);

  // Idempotent plan catalog sync — keeps core.plans aligned with the in-code catalog.
  await syncPlanCatalog(db, logger);

  // Static operator console (served from this same Fastify instance).
  const here = path.dirname(fileURLToPath(import.meta.url));
  await app.register(staticPlugin, {
    root: path.resolve(here, '..', 'static'),
    prefix: '/admin/',
    decorateReply: false,
    index: ['index.html'],
  });

  // ---------- Error normalisation ----------
  app.setErrorHandler((err, req, reply) => {
    const ctx = { requestId: req.id, exposeInternal: env.NODE_ENV !== 'production' };
    const payload = serializeError(err, ctx);
    if (payload.statusCode >= 500) {
      req.log.error({ err }, 'unhandled error');
    } else {
      req.log.warn({ err: { code: payload.error, message: payload.message } }, 'request failed');
    }
    return reply.status(payload.statusCode).send(payload);
  });

  app.setNotFoundHandler((req, reply) => {
    reply.status(404).send({
      error: 'not_found',
      message: `Route ${req.method} ${req.url} not found`,
      statusCode: 404,
      requestId: req.id,
    });
  });

  // ---------- Routes ----------
  await app.register(healthRoutes);
  await app.register(systemStatusRoutes);
  await app.register(firstRunRoutes);
  await app.register(metricsRoutes);
  await app.register(authRoutes, { prefix: '/v1/auth' });
  await app.register(projectsRoutes, { prefix: '/v1/projects' });
  await app.register(apiKeysRoutes, { prefix: '/v1/projects' });
  await app.register(webhooksRoutes, { prefix: '/v1/projects' });
  await app.register(roomsRoutes, { prefix: '/v1/rooms' });
  await app.register(liveRoutes, { prefix: '/v1/rooms' });
  await app.register(recordingsRoutes, { prefix: '/v1/recordings' });
  await app.register(adminRoutes, { prefix: '/v1/admin' });
  await app.register(planRoutes, { prefix: '/v1' });
  await app.register(workspacePlanRoutes, { prefix: '/v1/workspaces' });
  await app.register(featureFlagsRoutes, { prefix: '/v1/workspaces' });
  await app.register(configRoutes, { prefix: '/v1/workspaces' });
  await app.register(usageRoutes, { prefix: '/v1/workspaces' });
  await app.register(onboardingRoutes, { prefix: '/v1/onboarding' });
  await app.register(
    buildLivekitWebhookRoutes({
      apiKey: env.LIVEKIT_API_KEY,
      apiSecret: env.LIVEKIT_API_SECRET,
      recordings: recordingService,
      idempotency,
    }),
    { prefix: '/v1' },
  );

  return app;
}
