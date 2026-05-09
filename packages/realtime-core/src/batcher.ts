/**
 * Per-key time + size batcher.
 *
 * Collects items keyed by some discriminator (typically a roomId) and flushes
 * the batch when EITHER `maxItems` OR `maxIntervalMs` is reached.
 *
 * Use cases:
 *   - reaction bursts: emit one `reaction:burst` packet per room every 200ms
 *   - presence updates: coalesce 50 join/leave events into one frame
 *   - chat backfills: batch hidden-message updates
 *
 * Drop strategy: when `maxQueueSize` is exceeded for a key, the OLDEST items
 * are dropped to keep memory bounded under sustained overload. The dropped
 * count is reported via the `onDrop` callback.
 */

export interface BatcherOptions<TItem> {
  /** Hard upper bound on items per batch. A full batch flushes immediately. */
  maxItems: number;
  /** Maximum wall-clock delay before any pending batch flushes. */
  maxIntervalMs: number;
  /** Memory ceiling per key — older items are evicted FIFO above this. */
  maxQueueSize?: number;
  /** Called once per flush with the batched items. May be async. */
  flush: (key: string, items: TItem[]) => void | Promise<void>;
  /** Called when items are dropped due to queue overflow. */
  onDrop?: (key: string, dropped: number) => void;
}

interface Bucket<TItem> {
  items: TItem[];
  timer: NodeJS.Timeout;
}

export class Batcher<TItem> {
  private readonly buckets = new Map<string, Bucket<TItem>>();

  constructor(private readonly opts: BatcherOptions<TItem>) {}

  add(key: string, item: TItem): void {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      const timer = setTimeout(() => void this.flushKey(key), this.opts.maxIntervalMs);
      bucket = { items: [item], timer };
      this.buckets.set(key, bucket);
    } else {
      bucket.items.push(item);
    }

    // Memory pressure relief.
    if (this.opts.maxQueueSize && bucket.items.length > this.opts.maxQueueSize) {
      const dropped = bucket.items.length - this.opts.maxQueueSize;
      bucket.items.splice(0, dropped);
      this.opts.onDrop?.(key, dropped);
    }

    if (bucket.items.length >= this.opts.maxItems) void this.flushKey(key);
  }

  /** Flush a single key immediately. */
  async flushKey(key: string): Promise<void> {
    const bucket = this.buckets.get(key);
    if (!bucket) return;
    clearTimeout(bucket.timer);
    this.buckets.delete(key);
    if (bucket.items.length > 0) await this.opts.flush(key, bucket.items);
  }

  /** Flush every pending key. Useful on graceful shutdown. */
  async flushAll(): Promise<void> {
    const keys = [...this.buckets.keys()];
    await Promise.all(keys.map((k) => this.flushKey(k)));
  }

  size(): number {
    return this.buckets.size;
  }
}
