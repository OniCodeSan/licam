/**
 * Worker process — Phase 1.5.
 *
 * Phase 0.5 was a scaffold. We now register the abandoned-session reaper
 * which runs once on startup and on a fixed cadence thereafter. BullMQ
 * webhook / analytics workers land in later phases via the same pattern:
 *
 *   if (queues.includes('webhooks')) registerWebhookWorker({ db, redis, metrics });
 */
import { createDb, PostgresEventStore } from '@aurora/db';
import { PresenceRegistry } from '@aurora/realtime-core';
import {
  createLogger,
  loadEnv,
  metrics as auroraMetrics,
  RedisStreamsEventBus,
} from '@aurora/shared';
import { sql as dsql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { LoggingMetricsSink, QueueMetrics } from './metrics.js';
import { DEFAULT_REAPER_OPTIONS, runReaperOnce } from './reaper.js';

const env = loadEnv();
const log = createLogger({ service: 'aurora-worker', level: env.LOG_LEVEL });
const queues = env.WORKER_QUEUES.split(',')
  .map((q) => q.trim())
  .filter(Boolean);

log.info({ queues }, 'starting worker');

const { db, sql } = createDb(env.DATABASE_URL, { max: 5 });
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });
const queueMetrics = new QueueMetrics(new LoggingMetricsSink(log));
const eventBus = new RedisStreamsEventBus(redis);
const eventStore = new PostgresEventStore(db);
const presence = new PresenceRegistry(redis, {
  ttlSeconds: DEFAULT_REAPER_OPTIONS.presenceTtlSeconds,
});

const REAPER_INTERVAL_MS = 60_000;
let reaperTimer: NodeJS.Timeout | null = null;
let reaperInFlight = false;

async function reaperPass() {
  if (reaperInFlight) return; // overlap guard
  reaperInFlight = true;
  try {
    const result = await runReaperOnce(
      { db, redis, presence, eventBus, eventStore, logger: log },
      DEFAULT_REAPER_OPTIONS,
    );
    auroraMetrics.reaperRunTotal.inc({ outcome: 'ok' });
    log.info({ ...result }, 'reaper.pass.ok');
  } catch (err) {
    auroraMetrics.reaperRunTotal.inc({ outcome: 'error' });
    log.error({ err }, 'reaper.pass.failed');
  } finally {
    reaperInFlight = false;
  }
}

async function preflight() {
  await db.execute(dsql`select 1`);
  await redis.ping();
  log.info('worker ready');

  if (queues.includes('reaper')) {
    log.info({ intervalMs: REAPER_INTERVAL_MS }, 'reaper.scheduled');
    await reaperPass();
    reaperTimer = setInterval(() => void reaperPass(), REAPER_INTERVAL_MS);
  } else {
    log.info('reaper queue not enabled (set WORKER_QUEUES=…,reaper to turn it on)');
  }
}

void preflight().catch((err) => {
  log.fatal({ err }, 'preflight failed');
  process.exit(1);
});

const heartbeat = setInterval(() => {
  log.debug({ snapshot: queueMetrics.snapshot() }, 'heartbeat');
}, 60_000);

async function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  clearInterval(heartbeat);
  if (reaperTimer) clearInterval(reaperTimer);
  await Promise.allSettled([sql.end({ timeout: 5 }), redis.quit()]);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => log.error({ reason }, 'unhandledRejection'));
process.on('uncaughtException', (err) => {
  log.fatal({ err }, 'uncaughtException');
  process.exit(1);
});
