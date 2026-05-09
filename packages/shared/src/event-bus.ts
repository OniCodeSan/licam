/**
 * Event bus — Redis Streams transport.
 *
 * Producers publish typed envelopes; consumers (workers, projectors, webhook
 * dispatchers) subscribe via XREADGROUP. The single-stream / many-consumer-
 * group topology is documented in docs/architecture/04-queue-topology.md.
 *
 * Phase 1 ships the producer side only — consumer scaffolding lives in
 * apps/worker and lands when projection/webhook workers do.
 */
import type { TypedAuroraEvent } from './events.js';
import { metrics } from './metrics.js';

export interface EventBus {
  publish(event: TypedAuroraEvent): Promise<string>;
}

export interface RedisStreamsLike {
  xadd(key: string, ...args: (string | number)[]): Promise<string | null>;
}

export interface RedisStreamsEventBusOptions {
  /** Stream key. Defaults to `aurora:bus:domain`. */
  streamKey?: string;
  /** Soft cap on stream length (XADD MAXLEN ~). Defaults to 100k. */
  maxLen?: number;
}

export class RedisStreamsEventBus implements EventBus {
  private readonly streamKey: string;
  private readonly maxLen: number;

  constructor(
    private readonly redis: RedisStreamsLike,
    opts: RedisStreamsEventBusOptions = {},
  ) {
    this.streamKey = opts.streamKey ?? 'aurora:bus:domain';
    this.maxLen = opts.maxLen ?? 100_000;
  }

  async publish(event: TypedAuroraEvent): Promise<string> {
    // XADD <key> MAXLEN ~ <n> * event <json> type <type> projectId <id>
    // Indexed metadata fields make consumer-side filtering cheap (XADD
    // ignores duplicate indexed columns; we rely on the JSON for everything).
    try {
      const id = await this.redis.xadd(
        this.streamKey,
        'MAXLEN',
        '~',
        this.maxLen,
        '*',
        'event',
        JSON.stringify(event),
        'type',
        event.type,
        'projectId',
        event.projectId,
      );
      if (!id) {
        metrics.eventPublishFailuresTotal.inc({ type: event.type });
        throw new Error('event_bus_publish_failed');
      }
      metrics.eventPublishedTotal.inc({ type: event.type });
      return id;
    } catch (err) {
      metrics.eventPublishFailuresTotal.inc({ type: event.type });
      throw err;
    }
  }
}

/** No-op bus for tests + dev paths where we want to bypass Redis. */
export class NoopEventBus implements EventBus {
  async publish(event: TypedAuroraEvent): Promise<string> {
    return event.eventId;
  }
}
