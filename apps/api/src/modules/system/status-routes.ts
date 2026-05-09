/**
 * /system/status — full structured snapshot of every Aurora subsystem.
 *
 * The dashboard's HealthBeacon polls this every 5 s. Each check has its
 * own latency + status so a slow subsystem is visible before it fails.
 *
 * Top-level `status`:
 *   "ok"       all checks ok
 *   "degraded" at least one check failed but the API itself is serving
 *   "down"     api can't service requests at all (won't be rendered — it
 *              would have failed before this handler ran)
 *
 * No auth: this endpoint is intentionally open so OSS operators can wire
 * external monitors without juggling tokens. Don't return secrets.
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

interface CheckResult {
  status: 'ok' | 'degraded' | 'down';
  latencyMs?: number;
  detail?: string;
  meta?: Record<string, unknown>;
}

async function timed<T>(
  fn: () => Promise<T>,
): Promise<{ value: T | null; latencyMs: number; err?: Error }> {
  const t0 = Date.now();
  try {
    const value = await fn();
    return { value, latencyMs: Date.now() - t0 };
  } catch (err) {
    return { value: null, latencyMs: Date.now() - t0, err: err as Error };
  }
}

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
      // ---- subsystem checks ----
      const dbCheck = await timed(() => app.db.execute(sql`select 1`));
      const db: CheckResult = dbCheck.err
        ? { status: 'down', latencyMs: dbCheck.latencyMs, detail: dbCheck.err.message }
        : { status: 'ok', latencyMs: dbCheck.latencyMs };

      const redisCheck = await timed(() => app.redis.ping());
      const redis: CheckResult =
        redisCheck.err || redisCheck.value !== 'PONG'
          ? {
              status: 'down',
              latencyMs: redisCheck.latencyMs,
              detail: redisCheck.err?.message ?? 'unexpected response',
            }
          : { status: 'ok', latencyMs: redisCheck.latencyMs };

      // LiveKit: we don't open a WS just to probe it; report the configured URL
      // and let dashboards do client-side reachability if needed.
      const livekit: CheckResult = {
        status: 'ok',
        meta: { url: app.env.LIVEKIT_URL },
      };

      // MinIO / S3 reachability: HEAD the bucket cheaply.
      let minio: CheckResult;
      try {
        // Use a tiny HEAD via the existing storage driver if available; for
        // simplicity (and to avoid adding more deps to the api), we ping
        // the endpoint with fetch. MinIO's `/minio/health/live` is unauthenticated.
        const t0 = Date.now();
        const r = await fetch(`${app.env.S3_ENDPOINT}/minio/health/live`, {
          signal: AbortSignal.timeout(2000),
        }).catch(() => null);
        const latencyMs = Date.now() - t0;
        if (r?.ok) minio = { status: 'ok', latencyMs, meta: { bucket: app.env.S3_BUCKET } };
        else
          minio = {
            status: 'degraded',
            latencyMs,
            detail: r ? `HTTP ${r.status}` : 'unreachable',
            meta: { bucket: app.env.S3_BUCKET },
          };
      } catch (err) {
        minio = { status: 'degraded', detail: (err as Error).message };
      }

      // Event stream lag — XLEN on the domain bus + group lag if available.
      let events: CheckResult;
      try {
        const t0 = Date.now();
        const len = await app.redis.xlen('aurora:bus:domain').catch(() => 0);
        events = {
          status: 'ok',
          latencyMs: Date.now() - t0,
          meta: { streamKey: 'aurora:bus:domain', length: len },
        };
      } catch (err) {
        events = { status: 'degraded', detail: (err as Error).message };
      }

      // Webhook queue depth — pending vs DLQ.
      let webhooks: CheckResult;
      try {
        const t0 = Date.now();
        const [pending] = await app.db.execute<{ count: number }>(
          sql`select count(*)::int as count from core.webhook_deliveries where status = 'pending'`,
        );
        const [dlq] = await app.db.execute<{ count: number }>(
          sql`select count(*)::int as count from core.webhook_deliveries where status = 'dlq'`,
        );
        const pendingN = Number((pending as unknown as { count: number })?.count ?? 0);
        const dlqN = Number((dlq as unknown as { count: number })?.count ?? 0);
        webhooks = {
          status: dlqN > 0 ? 'degraded' : 'ok',
          latencyMs: Date.now() - t0,
          meta: { pending: pendingN, dlq: dlqN },
        };
      } catch (err) {
        webhooks = { status: 'degraded', detail: (err as Error).message };
      }

      // Worker — best-effort presence check via a heartbeat key the worker writes.
      let worker: CheckResult;
      try {
        const last = await app.redis.get('aurora:worker:heartbeat');
        if (!last) {
          worker = { status: 'degraded', detail: 'no heartbeat yet' };
        } else {
          const ageMs = Date.now() - Number(last);
          worker = {
            status: ageMs < 90_000 ? 'ok' : 'degraded',
            meta: { lastHeartbeatMs: ageMs, queues: app.env.WORKER_QUEUES.split(',') },
          };
        }
      } catch (err) {
        worker = { status: 'degraded', detail: (err as Error).message };
      }

      const checks = { postgres: db, redis, livekit, minio, worker, events, webhooks };
      const anyDown = Object.values(checks).some((c) => c.status === 'down');
      const anyDegraded = Object.values(checks).some((c) => c.status !== 'ok');
      const overall: 'ok' | 'degraded' | 'down' = anyDown
        ? 'down'
        : anyDegraded
          ? 'degraded'
          : 'ok';

      const body = {
        status: overall,
        version: process.env.AURORA_VERSION ?? 'dev',
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
        checks,
      };
      return reply.status(overall === 'down' ? 503 : 200).send(body);
    },
  );
};
