/**
 * Fastify app factory. Pure-function so tests can build instances easily.
 */
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import sensible from '@fastify/sensible';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from '@fastify/type-provider-zod';
import { Redis } from 'ioredis';
import {
  AuroraError,
  createLogger,
  type Env,
} from '@aurora/shared';
import { createDb, type DbClient } from '@aurora/db';
import { healthRoutes } from './modules/health/routes.js';
import { authRoutes } from './modules/auth/routes.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: DbClient;
    redis: Redis;
    env: Env;
  }
}

export async function buildApp(env: Env): Promise<FastifyInstance> {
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

  app.decorate('db', db);
  app.decorate('redis', redis);
  app.decorate('env', env);

  app.addHook('onClose', async () => {
    await Promise.allSettled([sql.end({ timeout: 5 }), redis.quit()]);
  });

  // ---------- Cross-cutting plugins ----------
  await app.register(sensible);

  await app.register(cors, {
    // Phase 0: permissive in dev, explicit allowlist in prod (override via env later).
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

  // ---------- Error normalisation ----------
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AuroraError) {
      req.log.warn({ err, code: err.code }, 'domain error');
      return reply.status(err.statusCode).send({
        error: err.code,
        message: err.message,
        details: err.details,
        requestId: req.id,
      });
    }
    if ((err as { statusCode?: number }).statusCode) {
      return reply.send(err);
    }
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send({
      error: 'internal_error',
      message: 'Internal server error',
      requestId: req.id,
    });
  });

  app.setNotFoundHandler((req, reply) => {
    reply.status(404).send({ error: 'not_found', message: `Route ${req.method} ${req.url} not found`, requestId: req.id });
  });

  // ---------- Routes ----------
  await app.register(healthRoutes);
  await app.register(authRoutes, { prefix: '/v1/auth' });

  return app;
}
