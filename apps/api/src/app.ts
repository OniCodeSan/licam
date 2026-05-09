/**
 * Fastify app factory. Pure-function so tests can build instances easily.
 */
import { randomUUID } from 'node:crypto';
import { createDb, type DbClient } from '@aurora/db';
import {
  RedisIdempotencyStore,
  createLogger,
  serializeError,
  type Env,
  type IdempotencyStore,
} from '@aurora/shared';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import sensible from '@fastify/sensible';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { Redis } from 'ioredis';
import { authRoutes } from './modules/auth/routes.js';
import { healthRoutes } from './modules/health/routes.js';
import { correlationPlugin } from './plugins/correlation.js';
import { openapiPlugin } from './plugins/openapi.js';
import { roomAccessPlugin } from './plugins/room-access.js';
import { scopesPlugin } from './plugins/scopes.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: DbClient;
    redis: Redis;
    env: Env;
    idempotency: IdempotencyStore;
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

  // ---------- DB + Redis lifecycle ----------
  const { db, sql } = createDb(env.DATABASE_URL);
  const redis = new Redis(env.REDIS_URL, { lazyConnect: false, maxRetriesPerRequest: null });
  const idempotency: IdempotencyStore = new RedisIdempotencyStore(redis);

  app.decorate('db', db);
  app.decorate('redis', redis);
  app.decorate('env', env);
  app.decorate('idempotency', idempotency);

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

  // JWT verification enforces the issuer; per-class audience checks are done
  // in the route handlers (session vs api vs embed).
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
  await app.register(authRoutes, { prefix: '/v1/auth' });

  return app;
}
