/**
 * Shared idempotency primitives.
 *
 * Use cases:
 *   - dedup duplicate domain events on the bus (`eventId`)
 *   - replay-safe webhook delivery
 *   - safe BullMQ retries
 *   - dedup webhook callbacks from LiveKit, Stripe, etc.
 *
 * The contract is intentionally minimal: a single SET-IF-ABSENT primitive
 * with TTL. Backends can be Redis (default), Postgres advisory locks, or
 * in-memory for tests.
 */

export interface IdempotencyStore {
  /**
   * Reserve `key` for `ttlSeconds`.
   * @returns `true` if the key was new (caller should perform the operation).
   *          `false` if the key already exists (caller should treat as a no-op).
   */
  acquire(key: string, ttlSeconds: number): Promise<boolean>;
}

/** Minimal Redis surface — works with ioredis, node-redis, or any client exposing SET. */
export interface RedisLike {
  set(
    key: string,
    value: string,
    expiryMode: 'EX',
    seconds: number,
    flag: 'NX',
  ): Promise<'OK' | null>;
}

export class RedisIdempotencyStore implements IdempotencyStore {
  constructor(
    private readonly redis: RedisLike,
    private readonly prefix: string = 'aurora:idem:',
  ) {}

  async acquire(key: string, ttlSeconds: number): Promise<boolean> {
    const result = await this.redis.set(`${this.prefix}${key}`, '1', 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }
}

/** In-memory store for tests + single-process deployments. */
export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly map = new Map<string, number>();

  async acquire(key: string, ttlSeconds: number): Promise<boolean> {
    const now = Date.now();
    const exp = this.map.get(key);
    if (exp !== undefined && exp > now) return false;
    this.map.set(key, now + ttlSeconds * 1000);
    if (this.map.size > 10_000) this.gc(now);
    return true;
  }

  private gc(now: number) {
    for (const [k, v] of this.map) if (v <= now) this.map.delete(k);
  }
}

const DEFAULT_TTL = 60 * 60 * 24 * 7; // 7 days

/**
 * Convenience helper for events that carry an `eventId`.
 * Returns `true` when the event is new and should be processed.
 */
export async function deduplicateEvent(
  store: IdempotencyStore,
  event: { eventId: string },
  ttlSeconds: number = DEFAULT_TTL,
): Promise<boolean> {
  return store.acquire(`event:${event.eventId}`, ttlSeconds);
}

/**
 * Convenience helper for inbound HTTP requests carrying an `Idempotency-Key`
 * header (Stripe pattern).
 */
export async function deduplicateRequest(
  store: IdempotencyStore,
  scope: string,
  key: string,
  ttlSeconds: number = 60 * 60 * 24,
): Promise<boolean> {
  return store.acquire(`req:${scope}:${key}`, ttlSeconds);
}
