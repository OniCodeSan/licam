/**
 * Worker process — Phase 3.
 *
 * Registers (depending on WORKER_QUEUES env):
 *   - reaper                 → orphan participants + stale sessions + recordings
 *   - webhooks               → event-fanout consumer + webhook-delivery worker
 *
 * Future: recordings / analytics / moderation queues.
 */
import { createDb, PostgresEventStore } from '@aurora/db';
import { PresenceRegistry } from '@aurora/realtime-core';
import {
  createLogger,
  formatProductionIssues,
  loadEnv,
  metrics as auroraMetrics,
  RedisStreamsEventBus,
  validateProductionEnv,
} from '@aurora/shared';
import { Queue } from 'bullmq';
import { sql as dsql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { LoggingMetricsSink, QueueMetrics } from './metrics.js';
import { DEFAULT_REAPER_OPTIONS, runReaperOnce } from './reaper.js';
import { EventFanoutConsumer } from './workers/event-fanout.js';
import { WEBHOOK_QUEUE_NAME } from './workers/event-fanout.js';
import { runUsageAggregatorOnce } from './workers/usage-aggregator.js';
import { WebhookDeliveryWorker } from './workers/webhook-delivery.js';

const env = loadEnv();
const prodIssues = validateProductionEnv(env, {
  allowInsecureRedis: process.env.ALLOW_INSECURE_REDIS === 'true',
  allowInsecureS3: process.env.ALLOW_INSECURE_S3 === 'true',
});
if (prodIssues.length > 0) {
  console.warn(`[aurora-worker] production env check:\n${formatProductionIssues(prodIssues)}`);
}
if (prodIssues.some((i) => i.level === 'error')) {
  console.error('[aurora-worker] refusing to start due to production env issues');
  process.exit(2);
}
const log = createLogger({ service: 'aurora-worker', level: env.LOG_LEVEL });
const queues = env.WORKER_QUEUES.split(',')
  .map((q) => q.trim())
  .filter(Boolean);

log.info({ queues }, 'starting worker');

const { db, sql } = createDb(env.DATABASE_URL, { max: 8 });
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });
const queueMetrics = new QueueMetrics(new LoggingMetricsSink(log));
const eventBus = new RedisStreamsEventBus(redis);
const eventStore = new PostgresEventStore(db);
const presence = new PresenceRegistry(redis, {
  ttlSeconds: DEFAULT_REAPER_OPTIONS.presenceTtlSeconds,
});

let reaperTimer: NodeJS.Timeout | null = null;
let reaperInFlight = false;
const REAPER_INTERVAL_MS = 60_000;

let usageTimer: NodeJS.Timeout | null = null;
let usageInFlight = false;
const USAGE_INTERVAL_MS = 60_000;

let fanout: EventFanoutConsumer | null = null;
let deliveryWorker: WebhookDeliveryWorker | null = null;
let webhookQueue: Queue | null = null;

async function reaperPass() {
  if (reaperInFlight) return;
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

  if (queues.includes('usage')) {
    log.info({ intervalMs: USAGE_INTERVAL_MS }, 'usage_aggregator.scheduled');
    const usagePass = async () => {
      if (usageInFlight) return;
      usageInFlight = true;
      try {
        await runUsageAggregatorOnce({ db, redis, logger: log });
      } catch (err) {
        log.error({ err }, 'usage_aggregator.pass.failed');
      } finally {
        usageInFlight = false;
      }
    };
    await usagePass();
    usageTimer = setInterval(() => void usagePass(), USAGE_INTERVAL_MS);
  } else {
    log.info('usage queue not enabled (set WORKER_QUEUES=…,usage to turn it on)');
  }

  if (queues.includes('webhooks')) {
    webhookQueue = new Queue(WEBHOOK_QUEUE_NAME, {
      connection: redis as unknown as never,
      defaultJobOptions: { attempts: 1, removeOnComplete: 1000, removeOnFail: 1000 },
    });
    fanout = new EventFanoutConsumer({ db, redis, queue: webhookQueue, logger: log });
    await fanout.start();
    deliveryWorker = new WebhookDeliveryWorker({ db, redis, queue: webhookQueue, logger: log });
    log.info('webhooks: fanout + delivery worker registered');
  } else {
    log.info('webhooks queue not enabled');
  }
}

void preflight().catch((err) => {
  log.fatal({ err }, 'preflight failed');
  process.exit(1);
});

/**
 * Worker heartbeat — two keys:
 *   aurora:worker:heartbeat       unix ms (legacy; the api still reads it)
 *   aurora:worker:heartbeat:json  rich payload with per-queue depth, drain
 *                                  p50, last error, queue assignment.
 *
 * Both are written together so a stale `:json` key is impossible — if
 * one is fresh, the other is too.
 */
let lastWorkerError: { ts: number; message: string } | null = null;
process.on('unhandledRejection', (reason) => {
  lastWorkerError = { ts: Date.now(), message: String(reason).slice(0, 240) };
  log.error({ reason }, 'unhandledRejection');
});

async function writeHeartbeat(): Promise<void> {
  const now = Date.now();
  const payload: Record<string, unknown> = {
    ts: now,
    queues: queues.map((name) => ({ name })),
    lastError: lastWorkerError ?? undefined,
  };
  // Webhook queue has BullMQ depth + DLQ count we can sample cheaply.
  if (webhookQueue) {
    try {
      const [waiting, active, failed, delayed] = await Promise.all([
        webhookQueue.getWaitingCount(),
        webhookQueue.getActiveCount(),
        webhookQueue.getFailedCount(),
        webhookQueue.getDelayedCount(),
      ]);
      const queueArr = payload.queues as Array<Record<string, unknown>>;
      const wq = queueArr.find((q) => q.name === 'webhooks');
      if (wq) {
        wq.depth = waiting + delayed;
        wq.active = active;
        wq.failed = failed;
      }
    } catch {
      /* best-effort */
    }
  }
  await Promise.allSettled([
    redis.set('aurora:worker:heartbeat', String(now), 'EX', 120),
    redis.set('aurora:worker:heartbeat:json', JSON.stringify(payload), 'EX', 120),
  ]);
}

const heartbeat = setInterval(() => {
  log.debug({ snapshot: queueMetrics.snapshot() }, 'heartbeat');
  void writeHeartbeat().catch((err) => log.warn({ err }, 'heartbeat write failed'));
}, 30_000);
// Stamp once immediately so /system/status doesn't have to wait 30s.
void writeHeartbeat().catch(() => {});

async function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  clearInterval(heartbeat);
  if (reaperTimer) clearInterval(reaperTimer);
  if (usageTimer) clearInterval(usageTimer);
  fanout?.stop();
  if (deliveryWorker) await deliveryWorker.close();
  if (webhookQueue) await webhookQueue.close();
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
