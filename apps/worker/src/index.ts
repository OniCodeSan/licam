/**
 * Worker process — Phase 0 placeholder.
 * BullMQ workers and Redis-Streams consumers register here in Phase 4+.
 * For now: validates env, opens shared DB/Redis connections, idles cleanly.
 */
import { Redis } from 'ioredis';
import { sql as dsql } from 'drizzle-orm';
import { createDb } from '@aurora/db';
import { createLogger, loadEnv } from '@aurora/shared';

const env = loadEnv();
const log = createLogger({ service: 'aurora-worker', level: env.LOG_LEVEL });
const queues = env.WORKER_QUEUES.split(',').map((q) => q.trim()).filter(Boolean);

log.info({ queues }, 'starting worker');

const { db, sql } = createDb(env.DATABASE_URL, { max: 5 });
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });

// Sanity check: prove DB and Redis are reachable, then idle.
async function preflight() {
  await db.execute(dsql`select 1`);
  await redis.ping();
  log.info('worker ready (idle — no queues registered yet)');
}

void preflight().catch((err) => {
  log.fatal({ err }, 'preflight failed');
  process.exit(1);
});

const heartbeat = setInterval(() => {
  log.debug('heartbeat');
}, 60_000);

async function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  clearInterval(heartbeat);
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
