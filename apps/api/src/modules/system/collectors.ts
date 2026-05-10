/**
 * Subsystem health collectors.
 *
 * Each function returns a CheckResult shaped exactly the way /system/status
 * exposes it. We extract them out of the monolithic route handler so the
 * thin slice routes (/system/runtime, /system/queues, /system/replay) can
 * reuse them without duplicating SQL.
 *
 * Every collector is best-effort: it returns a `degraded` status with a
 * detail string instead of throwing, so a failure in one subsystem never
 * fails the whole snapshot.
 */
import type { DbClient } from '@aurora/db';
import { sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';

export type CheckStatus = 'ok' | 'degraded' | 'down';

export interface CheckResult {
  status: CheckStatus;
  latencyMs?: number;
  detail?: string;
  meta?: Record<string, unknown>;
}

interface Timed<T> {
  value: T | null;
  latencyMs: number;
  err?: Error;
}

async function timed<T>(fn: () => Promise<T>): Promise<Timed<T>> {
  const t0 = Date.now();
  try {
    const value = await fn();
    return { value, latencyMs: Date.now() - t0 };
  } catch (err) {
    return { value: null, latencyMs: Date.now() - t0, err: err as Error };
  }
}

export async function checkPostgres(db: DbClient): Promise<CheckResult> {
  const r = await timed(() => db.execute(sql`select 1`));
  return r.err
    ? { status: 'down', latencyMs: r.latencyMs, detail: r.err.message }
    : { status: 'ok', latencyMs: r.latencyMs };
}

export async function checkRedis(redis: Redis): Promise<CheckResult> {
  const ping = await timed(() => redis.ping());
  if (ping.err || ping.value !== 'PONG') {
    return {
      status: 'down',
      latencyMs: ping.latencyMs,
      detail: ping.err?.message ?? 'unexpected response',
    };
  }
  // INFO is best-effort and quick; surface memory + evictions for ops.
  const info = await timed(() => redis.info('memory'));
  const meta: Record<string, unknown> = {};
  if (info.value) {
    const mem = /used_memory:(\d+)/.exec(info.value);
    if (mem) meta.memoryMb = Math.round(Number(mem[1]) / 1024 / 1024);
    const ev = /evicted_keys:(\d+)/.exec(info.value);
    if (ev) meta.evictions = Number(ev[1]);
  }
  return { status: 'ok', latencyMs: ping.latencyMs, meta };
}

export async function checkLivekit(url: string): Promise<CheckResult> {
  // We don't open a WS just to probe — surface the configured URL and let
  // dashboards decide whether to do client-side reachability.
  return { status: 'ok', meta: { url } };
}

export async function checkMinio(endpoint: string, bucket: string): Promise<CheckResult> {
  const r = await timed(async () => {
    const res = await fetch(`${endpoint}/minio/health/live`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  });
  return r.err
    ? {
        status: 'degraded',
        latencyMs: r.latencyMs,
        detail: r.err.message,
        meta: { bucket },
      }
    : { status: 'ok', latencyMs: r.latencyMs, meta: { bucket } };
}

export async function checkEvents(redis: Redis): Promise<CheckResult> {
  const len = await timed(() => redis.xlen('aurora:bus:domain'));
  if (len.err) {
    return { status: 'degraded', detail: len.err.message };
  }
  // Consumer-group lag — best-effort. XINFO GROUPS gives `lag` per group
  // on Redis 7+; we tolerate older Redis by skipping.
  const lag: Record<string, number> = {};
  try {
    const groups = (await redis.xinfo('GROUPS', 'aurora:bus:domain')) as Array<
      Array<string | number>
    >;
    for (const group of groups) {
      // Each group is a flat array: [name, "<n>", consumers, "<n>", pending, "<n>", last-delivered-id, "<id>", ...]
      const obj: Record<string, string | number | undefined> = {};
      for (let i = 0; i < group.length; i += 2) {
        const key = String(group[i]);
        const val = group[i + 1];
        obj[key] = typeof val === 'string' || typeof val === 'number' ? val : undefined;
      }
      const name = obj.name !== undefined ? String(obj.name) : '';
      const lagVal = obj.lag !== undefined ? Number(obj.lag) : 0;
      if (name) lag[name] = lagVal;
    }
  } catch {
    // older redis or group missing — skip
  }
  return {
    status: 'ok',
    latencyMs: len.latencyMs,
    meta: { streamKey: 'aurora:bus:domain', length: len.value, consumerLag: lag },
  };
}

export async function checkWebhooks(db: DbClient): Promise<CheckResult> {
  const r = await timed(async () => {
    const [pending] = (await db.execute<{ count: number }>(
      sql`select count(*)::int as count from core.webhook_deliveries where status = 'pending'`,
    )) as unknown as Array<{ count: number }>;
    const [dlq] = (await db.execute<{ count: number }>(
      sql`select count(*)::int as count from core.webhook_deliveries where status = 'dlq'`,
    )) as unknown as Array<{ count: number }>;
    return {
      pending: Number(pending?.count ?? 0),
      dlq: Number(dlq?.count ?? 0),
    };
  });
  if (r.err) {
    return { status: 'degraded', detail: r.err.message };
  }
  const dlq = r.value?.dlq ?? 0;
  return {
    status: dlq > 0 ? 'degraded' : 'ok',
    latencyMs: r.latencyMs,
    meta: r.value ?? {},
  };
}

/**
 * Worker liveness + queue snapshot.
 *
 * The worker writes a JSON heartbeat every 30s — keys we read here:
 *   aurora:worker:heartbeat        unix ms (legacy, still set for compat)
 *   aurora:worker:heartbeat:json   { ts, queues: [{name, depth, pending, dlq, drainP50Ms, lastError?}] }
 */
export async function checkWorker(redis: Redis, queues: string[]): Promise<CheckResult> {
  const last = await redis.get('aurora:worker:heartbeat').catch(() => null);
  if (!last) return { status: 'degraded', detail: 'no heartbeat yet' };
  const ageMs = Date.now() - Number(last);
  const meta: Record<string, unknown> = { lastHeartbeatMs: ageMs, queues };

  const json = await redis.get('aurora:worker:heartbeat:json').catch(() => null);
  if (json) {
    try {
      const parsed = JSON.parse(json) as { queues?: unknown; lastError?: string };
      if (parsed.queues) meta.queueStats = parsed.queues;
      if (parsed.lastError) meta.lastError = parsed.lastError;
    } catch {
      /* ignore */
    }
  }
  return {
    status: ageMs < 90_000 ? 'ok' : 'degraded',
    meta,
  };
}

export async function checkWebsockets(redis: Redis): Promise<CheckResult> {
  // The api gateway writes these counters (see live/gateway.ts).
  const [active, reconnects, killed] = await Promise.all([
    redis
      .get('aurora:ws:active')
      .then((v) => Number(v ?? 0))
      .catch(() => 0),
    redis
      .get('aurora:ws:reconnects:60s')
      .then((v) => Number(v ?? 0))
      .catch(() => 0),
    redis
      .get('aurora:ws:killed-by-limiter')
      .then((v) => Number(v ?? 0))
      .catch(() => 0),
  ]);
  return {
    status: 'ok',
    meta: { active, reconnectsLast60s: reconnects, killedByLimiter: killed },
  };
}

export async function checkReplay(redis: Redis): Promise<CheckResult> {
  // Replay backlog = events in the bus not yet ack'd by the webhooks group.
  // Reuses the consumer-lag we collect for events.
  const backlog = await redis
    .get('aurora:replay:backlog')
    .then((v) => Number(v ?? 0))
    .catch(() => 0);
  const last = await redis.get('aurora:replay:last-ts').catch(() => null);
  return {
    status: backlog > 1000 ? 'degraded' : 'ok',
    meta: {
      backlog,
      lastReplayedAt: last ?? null,
    },
  };
}

export function checkMemory(): CheckResult {
  const m = process.memoryUsage();
  return {
    status: m.rss / 1024 / 1024 > 1024 ? 'degraded' : 'ok',
    meta: {
      rssMb: Math.round(m.rss / 1024 / 1024),
      heapUsedMb: Math.round(m.heapUsed / 1024 / 1024),
      externalMb: Math.round(m.external / 1024 / 1024),
    },
  };
}

export async function checkRooms(db: DbClient): Promise<CheckResult> {
  const r = await timed(async () => {
    const [active] = (await db.execute<{ count: number }>(
      sql`select count(*)::int as count from core.rooms where status = 'live'`,
    )) as unknown as Array<{ count: number }>;
    const [created] = (await db.execute<{ count: number }>(
      sql`select count(*)::int as count from core.rooms where created_at > now() - interval '5 minutes'`,
    )) as unknown as Array<{ count: number }>;
    const [churn] = (await db.execute<{ count: number }>(
      sql`select count(*)::int as count from core.live_participants where joined_at > now() - interval '5 minutes' or left_at > now() - interval '5 minutes'`,
    )) as unknown as Array<{ count: number }>;
    return {
      active: Number(active?.count ?? 0),
      createdLast5m: Number(created?.count ?? 0),
      churnLast5m: Number(churn?.count ?? 0),
    };
  });
  if (r.err) return { status: 'degraded', detail: r.err.message };
  return { status: 'ok', latencyMs: r.latencyMs, meta: r.value ?? {} };
}

/**
 * Roll up an arbitrary set of checks into a top-level status.
 *   any "down"  → "down"
 *   any "degraded" → "degraded"
 *   else "ok"
 */
export function rollup(checks: Record<string, CheckResult>): CheckStatus {
  const vals = Object.values(checks);
  if (vals.some((c) => c.status === 'down')) return 'down';
  if (vals.some((c) => c.status !== 'ok')) return 'degraded';
  return 'ok';
}
