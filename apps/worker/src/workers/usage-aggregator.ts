/**
 * Usage counter drainer.
 *
 * Runs on an interval. Scans `aurora:usage:counter:*` keys, sums the
 * current and prior days, and UPSERTs into core.usage_aggregates. The
 * Redis key for a given (workspace, metric, day) is reset to 0 only after
 * the upsert has succeeded; we do this with a GETSET-equivalent pattern
 * (read-then-decrement) to avoid losing increments that arrive during the
 * drain window.
 *
 * Idempotency:
 *   - The aggregate row is keyed on (workspace_id, metric, period, bucket_start).
 *     We add the counter delta with `quantity = quantity + EXCLUDED.quantity`.
 *   - If the worker crashes between read and reset, the next pass picks up
 *     the same counter and adds it again — drift. Acceptable today (we're
 *     not billing on this yet) and easy to fix later with Lua atomicity.
 *
 * Capacity: at 1k workspaces × 5 metrics × 2 buckets we scan ~10k keys per
 * pass. Trivial.
 */
import { schema, type DbClient } from '@aurora/db';
import type { Logger } from '@aurora/shared';
import { sql } from 'drizzle-orm';

const COUNTER_PREFIX = 'aurora:usage:counter:';
const SCAN_COUNT = 500;

export interface AggregatorRedisLike {
  scan(
    cursor: string,
    matchKey: 'MATCH',
    pattern: string,
    countKey: 'COUNT',
    count: number,
  ): Promise<[string, string[]]>;
  get(key: string): Promise<string | null>;
  decrby(key: string, value: number): Promise<number>;
}

export interface AggregatorDeps {
  db: DbClient;
  redis: AggregatorRedisLike;
  logger: Logger;
}

export interface AggregatorResult {
  keysScanned: number;
  bucketsUpserted: number;
}

export async function runUsageAggregatorOnce(deps: AggregatorDeps): Promise<AggregatorResult> {
  const log = deps.logger.child({ component: 'usage-aggregator' });
  let cursor = '0';
  let keysScanned = 0;
  let bucketsUpserted = 0;

  do {
    const [next, batch] = await deps.redis.scan(
      cursor,
      'MATCH',
      `${COUNTER_PREFIX}*`,
      'COUNT',
      SCAN_COUNT,
    );
    cursor = next;
    keysScanned += batch.length;

    for (const key of batch) {
      const parsed = parseKey(key);
      if (!parsed) continue;
      const valStr = await deps.redis.get(key);
      const value = valStr ? Number.parseInt(valStr, 10) : 0;
      if (!Number.isFinite(value) || value <= 0) continue;

      const bucketStart = new Date(`${parsed.bucket}T00:00:00Z`);
      if (Number.isNaN(bucketStart.getTime())) continue;

      try {
        await upsertAggregate(deps.db, parsed.workspaceId, parsed.metric, bucketStart, value);
        // Decrement (not delete) so concurrent INCRBYs are not lost.
        await deps.redis.decrby(key, value);
        bucketsUpserted += 1;
      } catch (err) {
        log.warn({ err, key }, 'usage_aggregator_upsert_failed');
      }
    }
  } while (cursor !== '0');

  log.info({ keysScanned, bucketsUpserted }, 'usage_aggregator_pass_complete');
  return { keysScanned, bucketsUpserted };
}

async function upsertAggregate(
  db: DbClient,
  workspaceId: string,
  metric: string,
  bucketStart: Date,
  delta: number,
): Promise<void> {
  // INSERT … ON CONFLICT DO UPDATE quantity = quantity + EXCLUDED.quantity.
  await db.execute(sql`
    insert into core.usage_aggregates
      (workspace_id, metric, period, bucket_start, quantity, updated_at)
    values
      (${workspaceId}, ${metric}, 'day', ${bucketStart.toISOString()}, ${delta}, now())
    on conflict (workspace_id, metric, period, bucket_start) do update
      set quantity = core.usage_aggregates.quantity + excluded.quantity,
          updated_at = now()
  `);
  void schema; // keep the import path stable
}

function parseKey(key: string): { workspaceId: string; metric: string; bucket: string } | null {
  if (!key.startsWith(COUNTER_PREFIX)) return null;
  const rest = key.slice(COUNTER_PREFIX.length);
  const parts = rest.split(':');
  if (parts.length !== 3) return null;
  return { workspaceId: parts[0]!, metric: parts[1]!, bucket: parts[2]! };
}
