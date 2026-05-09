/**
 * Per-key sliding-window throttler.
 *
 * Use cases:
 *   - reactions: cap per-identity reactions to N per second
 *   - chat: cap per-identity messages to N per minute
 *   - typing indicators: drop bursts above 1 per N ms per identity
 *
 * Implementation:
 *   - In-memory rolling-window counter; one Throttler per Node process.
 *   - For multi-node enforcement, wrap with a Redis-based variant later.
 *     Phase 0.5 stops at the in-process layer; cross-node is Phase 3+.
 */

export interface ThrottleOptions {
  max: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export class Throttler {
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly opts: ThrottleOptions) {}

  /**
   * Try to consume one slot for `key`.
   * @returns true if allowed, false if the key is over its budget.
   */
  consume(key: string, now = Date.now()): boolean {
    const cutoff = now - this.opts.windowMs;
    const arr = this.buckets.get(key);
    if (!arr) {
      this.buckets.set(key, [now]);
      return true;
    }
    // Drop expired stamps.
    let i = 0;
    while (i < arr.length && arr[i]! < cutoff) i++;
    if (i > 0) arr.splice(0, i);

    if (arr.length >= this.opts.max) return false;
    arr.push(now);
    return true;
  }

  /** Total active keys (informational; lightweight). */
  size(): number {
    return this.buckets.size;
  }

  /** Drop bookkeeping for keys that have no activity in the window. */
  gc(now = Date.now()): void {
    const cutoff = now - this.opts.windowMs;
    for (const [k, arr] of this.buckets) {
      if (arr.length === 0 || arr[arr.length - 1]! < cutoff) this.buckets.delete(k);
    }
  }
}

/**
 * Simple per-key debouncer. Coalesces rapid-fire calls (typing indicators,
 * presence pings) into a single trailing-edge invocation per `intervalMs`.
 */
export class Debouncer<TArgs extends unknown[]> {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly intervalMs: number,
    private readonly fn: (key: string, ...args: TArgs) => void,
  ) {}

  trigger(key: string, ...args: TArgs): void {
    const existing = this.timers.get(key);
    if (existing) clearTimeout(existing);
    const t = setTimeout(() => {
      this.timers.delete(key);
      this.fn(key, ...args);
    }, this.intervalMs);
    this.timers.set(key, t);
  }

  cancel(key: string): void {
    const t = this.timers.get(key);
    if (t) {
      clearTimeout(t);
      this.timers.delete(key);
    }
  }

  cancelAll(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
