/**
 * Redis-backed presence registry.
 *
 * Design:
 *   - One sorted set per room, key `aurora:presence:room:<roomId>`.
 *   - Members are connection IDs (one entry per device/tab).
 *   - Score is the unix-ms timestamp of the last heartbeat.
 *   - Stale entries are evicted by `sweep()` on a periodic timer (or on read).
 *
 * Why sorted set + score + sweep, instead of per-connection key + TTL:
 *   - O(1) range queries to list "who is present right now" in any room.
 *   - Atomic eviction across an entire room with a single ZREMRANGEBYSCORE.
 *   - One key per room scales much better than one TTL per connection at
 *     the kind of fanout we're targeting (10k+ viewers per room).
 *
 * Importantly: presence heartbeats NEVER touch Postgres. Only meaningful
 * lifecycle transitions (joined / left / kicked / disconnected) emit events
 * on the bus and persist to `core.live_participants` + `events.event_log`.
 */

export interface PresenceRedis {
  zadd(key: string, score: number, member: string): Promise<unknown>;
  zrem(key: string, ...members: string[]): Promise<unknown>;
  zrange(key: string, start: number, stop: number, withScores?: 'WITHSCORES'): Promise<string[]>;
  zrangebyscore(key: string, min: number | string, max: number | string): Promise<string[]>;
  zremrangebyscore(key: string, min: number | string, max: number | string): Promise<unknown>;
  zcard(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
}

export interface PresenceOptions {
  /** How long a heartbeat keeps a connection alive before it's considered stale. */
  ttlSeconds: number;
  /** Optional key prefix override. */
  keyPrefix?: string;
}

export class PresenceRegistry {
  private readonly prefix: string;

  constructor(
    private readonly redis: PresenceRedis,
    private readonly opts: PresenceOptions,
  ) {
    this.prefix = opts.keyPrefix ?? 'aurora:presence:room:';
  }

  /**
   * Mark a connection alive in a room. Cheap to call repeatedly.
   * Caller is expected to call this on heartbeat from the WS connection.
   */
  async heartbeat(roomId: string, connectionId: string, now = Date.now()): Promise<void> {
    const key = this.key(roomId);
    await this.redis.zadd(key, now, connectionId);
    // Keep a soft expiry on the key itself so empty rooms get GC'd by Redis.
    await this.redis.expire(key, this.opts.ttlSeconds * 4);
  }

  /** Explicit leave (clean disconnect, kick). */
  async leave(roomId: string, connectionId: string): Promise<void> {
    await this.redis.zrem(this.key(roomId), connectionId);
  }

  /** Connection IDs currently considered alive (within TTL). */
  async listAlive(roomId: string, now = Date.now()): Promise<string[]> {
    const cutoff = now - this.opts.ttlSeconds * 1000;
    return this.redis.zrangebyscore(this.key(roomId), cutoff, '+inf');
  }

  /** Cheap count of currently-alive connections (no eviction). */
  async count(roomId: string): Promise<number> {
    return this.redis.zcard(this.key(roomId));
  }

  /**
   * Remove stale entries from a room. Returns the evicted connection IDs so
   * the caller can emit `viewer.left` events with `reason=disconnected`.
   */
  async sweep(roomId: string, now = Date.now()): Promise<string[]> {
    const cutoff = now - this.opts.ttlSeconds * 1000;
    const stale = await this.redis.zrangebyscore(this.key(roomId), '-inf', cutoff);
    if (stale.length > 0) {
      await this.redis.zremrangebyscore(this.key(roomId), '-inf', cutoff);
    }
    return stale;
  }

  private key(roomId: string): string {
    return `${this.prefix}${roomId}`;
  }
}
