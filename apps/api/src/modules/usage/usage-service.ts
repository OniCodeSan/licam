/**
 * Usage metering service.
 *
 * Two ingestion modes:
 *   1. `record(event)` — synchronous insert into core.usage_events. Used
 *      from low-volume hot paths (recording completion, webhook delivery).
 *   2. `bumpRedisCounter(metric, qty)` — atomic INCRBY on a per-day Redis
 *      key. The aggregator worker drains these into usage_aggregates.
 *      Used from very high-volume paths (every API request).
 *
 * Why two modes:
 *   API requests at 10k req/s would crush Postgres if every request
 *   inserted a row. The Redis counter approach absorbs the storm and the
 *   worker rolls it up once a minute. For metered-events that need an
 *   audit trail (recordings, webhooks), the row-per-event mode is fine
 *   because volumes are bounded by paying-customer cardinality.
 *
 * Quota lookups read from core.usage_aggregates (rolled up) merged with
 * the live Redis counter for the current bucket — see `currentMonthly()`.
 */
import { schema, type DbClient } from '@aurora/db';
import { sql } from 'drizzle-orm';
export interface UsageRecord {
  workspaceId: string;
  projectId?: string | null;
  /** Use the USAGE_METRICS constants for known metrics; arbitrary strings allowed for forward-compat. */
  metric: string;
  quantity?: number;
  /** Caller-supplied idempotency key. Recommended for billing-critical metrics. */
  eventId?: string;
  occurredAt?: Date;
  metadata?: Record<string, unknown>;
}

export interface UsageRedisLike {
  incrby(key: string, increment: number): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  get(key: string): Promise<string | null>;
  keys(pattern: string): Promise<string[]>;
  del(...keys: string[]): Promise<number>;
}

const COUNTER_TTL_SECONDS = 60 * 60 * 24 * 35; // ~5 weeks: covers month + replay slack
const COUNTER_KEY_PREFIX = 'aurora:usage:counter:';

export class UsageService {
  constructor(
    private readonly db: DbClient,
    private readonly redis: UsageRedisLike,
  ) {}

  /** Record a single metered event row. Idempotent on (workspaceId, metric, eventId). */
  async record(input: UsageRecord): Promise<void> {
    await this.db
      .insert(schema.usageEvents)
      .values({
        workspaceId: input.workspaceId,
        projectId: input.projectId ?? null,
        metric: input.metric,
        quantity: input.quantity ?? 1,
        eventId: input.eventId ?? null,
        occurredAt: input.occurredAt ?? new Date(),
        metadata: input.metadata ?? {},
      })
      .onConflictDoNothing(); // dedup_idx covers the (workspace, metric, event_id) key
  }

  /**
   * Bump a Redis counter for the current daily bucket. Cheap; the
   * aggregator drains these into usage_aggregates.
   */
  async bumpRedisCounter(workspaceId: string, metric: string, quantity = 1): Promise<void> {
    const key = counterKey(workspaceId, metric, dayBucket(new Date()));
    await this.redis.incrby(key, quantity);
    // Best-effort TTL — INCRBY on a fresh key starts with no TTL.
    await this.redis.expire(key, COUNTER_TTL_SECONDS);
  }

  /**
   * Sum the rolled-up monthly usage for a workspace + metric, plus the
   * current day's live Redis counter. Used by quota enforcement.
   */
  async currentMonthly(workspaceId: string, metric: string): Promise<number> {
    const start = monthStart(new Date());
    const rolled = await this.db.execute<{ total: string | null }>(
      sql`select coalesce(sum(quantity), 0)::text as total
            from core.usage_aggregates
           where workspace_id = ${workspaceId}
             and metric = ${metric}
             and period = 'day'
             and bucket_start >= ${start.toISOString()}`,
    );
    const rolledRow = (rolled as unknown as Array<{ total: string | null }>)[0];
    const rolledTotal = Number(rolledRow?.total ?? 0);

    // Add live current-day counter (not yet drained).
    const liveKey = counterKey(workspaceId, metric, dayBucket(new Date()));
    const liveStr = await this.redis.get(liveKey);
    const live = liveStr ? Number.parseInt(liveStr, 10) : 0;

    return rolledTotal + (Number.isFinite(live) ? live : 0);
  }
}

function dayBucket(d: Date): string {
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}

function counterKey(workspaceId: string, metric: string, bucket: string): string {
  return `${COUNTER_KEY_PREFIX}${workspaceId}:${metric}:${bucket}`;
}

function monthStart(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0));
}

/** Exposed for the aggregator worker so it knows how to scan / drain. */
export const USAGE_COUNTER_PREFIX = COUNTER_KEY_PREFIX;
export function parseCounterKey(
  key: string,
): { workspaceId: string; metric: string; bucket: string } | null {
  if (!key.startsWith(COUNTER_KEY_PREFIX)) return null;
  const rest = key.slice(COUNTER_KEY_PREFIX.length);
  const parts = rest.split(':');
  if (parts.length !== 3) return null;
  return { workspaceId: parts[0]!, metric: parts[1]!, bucket: parts[2]! };
}
