/**
 * Event-fanout consumer: Redis Streams → BullMQ delivery jobs.
 *
 * Reads from `aurora:bus:domain` via consumer group `webhooks`, looks up
 * matching active webhook_endpoints in the event's project, and enqueues
 * one delivery job per (endpoint, event) pair. Each pair gets its own
 * `webhook_deliveries` row keyed `(endpoint_id, event_id)` for the
 * uniqueness constraint to enforce "at most once per endpoint" semantics.
 *
 * Reliability:
 *   - XAUTOCLAIM rescues entries stuck in PENDING after `claimAfterMs`.
 *   - Acknowledgement (XACK) only after we've enqueued every delivery for
 *     the event AND inserted the corresponding webhook_deliveries rows.
 */
import { schema, type DbClient } from '@aurora/db';
import { type Logger, parseEvent } from '@aurora/shared';
import type { Queue } from 'bullmq';
import { and, eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';

const STREAM_KEY = 'aurora:bus:domain';
const CONSUMER_GROUP = 'webhooks';
export const WEBHOOK_QUEUE_NAME = 'aurora-webhook-delivery';

export interface EventFanoutDeps {
  db: DbClient;
  redis: Redis;
  queue: Queue;
  logger: Logger;
}

export interface EventFanoutOptions {
  consumerName?: string;
  /** Reclaim PEL entries older than this. Default 5 min. */
  claimAfterMs?: number;
  /** Max events to fetch per XREADGROUP call. */
  batchSize?: number;
  /** Block timeout per XREADGROUP. */
  blockMs?: number;
}

export class EventFanoutConsumer {
  private readonly consumerName: string;
  private readonly claimAfterMs: number;
  private readonly batchSize: number;
  private readonly blockMs: number;
  private running = false;

  constructor(
    private readonly deps: EventFanoutDeps,
    opts: EventFanoutOptions = {},
  ) {
    this.consumerName = opts.consumerName ?? `worker-${process.pid}`;
    this.claimAfterMs = opts.claimAfterMs ?? 5 * 60 * 1000;
    this.batchSize = opts.batchSize ?? 50;
    this.blockMs = opts.blockMs ?? 5_000;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    await this.ensureGroup();
    void this.runLoop();
  }

  stop(): void {
    this.running = false;
  }

  // ---------- internals ----------

  private async ensureGroup(): Promise<void> {
    try {
      await this.deps.redis.xgroup('CREATE', STREAM_KEY, CONSUMER_GROUP, '$', 'MKSTREAM');
      this.deps.logger.info({ stream: STREAM_KEY, group: CONSUMER_GROUP }, 'fanout.group.created');
    } catch (err) {
      const code = (err as { message?: string }).message;
      if (code && code.includes('BUSYGROUP')) return; // already exists — fine
      throw err;
    }
  }

  private async runLoop(): Promise<void> {
    const log = this.deps.logger.child({ consumer: this.consumerName });
    while (this.running) {
      try {
        // 1. Reclaim any PEL entries older than `claimAfterMs`.
        await this.reclaim();
        // 2. Read fresh events.
        const result = (await this.deps.redis.xreadgroup(
          'GROUP',
          CONSUMER_GROUP,
          this.consumerName,
          'COUNT',
          this.batchSize,
          'BLOCK',
          this.blockMs,
          'STREAMS',
          STREAM_KEY,
          '>',
        )) as Array<[string, Array<[string, string[]]>]> | null;

        if (!result) continue;
        for (const [, entries] of result) {
          for (const [streamId, fields] of entries) {
            await this.handleEntry(streamId, fields).catch((err) => {
              log.warn({ err, streamId }, 'fanout.entry_failed');
            });
          }
        }
      } catch (err) {
        log.error({ err }, 'fanout.loop_error');
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }

  private async reclaim(): Promise<void> {
    try {
      await this.deps.redis.xautoclaim(
        STREAM_KEY,
        CONSUMER_GROUP,
        this.consumerName,
        this.claimAfterMs,
        '0-0',
        'COUNT',
        this.batchSize,
      );
    } catch (err) {
      // Some Redis versions before 6.2 don't support XAUTOCLAIM. Soft-fail.
      this.deps.logger.debug({ err }, 'fanout.xautoclaim_unavailable');
    }
  }

  private async handleEntry(streamId: string, fields: string[]): Promise<void> {
    const map: Record<string, string> = {};
    for (let i = 0; i + 1 < fields.length; i += 2) map[fields[i]!] = fields[i + 1]!;
    const eventJson = map.event;
    if (!eventJson) {
      await this.deps.redis.xack(STREAM_KEY, CONSUMER_GROUP, streamId);
      return;
    }
    let parsed;
    try {
      parsed = parseEvent(JSON.parse(eventJson));
    } catch (err) {
      this.deps.logger.warn({ err, streamId }, 'fanout.parse_failed');
      // Bad data on the bus — ack so we don't retry forever.
      await this.deps.redis.xack(STREAM_KEY, CONSUMER_GROUP, streamId);
      return;
    }

    // Find active endpoints in the event's project that subscribe to this type.
    const endpoints = await this.deps.db
      .select({
        id: schema.webhookEndpoints.id,
        url: schema.webhookEndpoints.url,
      })
      .from(schema.webhookEndpoints)
      .where(
        and(
          eq(schema.webhookEndpoints.projectId, parsed.projectId),
          eq(schema.webhookEndpoints.active, true),
          sql`${parsed.type} = ANY(${schema.webhookEndpoints.events})`,
        ),
      );

    for (const ep of endpoints) {
      // Reserve a delivery row idempotently.
      const [reserved] = await this.deps.db
        .insert(schema.webhookDeliveries)
        .values({
          endpointId: ep.id,
          eventId: parsed.eventId,
          eventType: parsed.type,
          status: 'pending',
        })
        .onConflictDoNothing({
          target: [schema.webhookDeliveries.endpointId, schema.webhookDeliveries.eventId],
        })
        .returning({ id: schema.webhookDeliveries.id });

      if (!reserved) continue; // a previous fanout already enqueued this pair

      await this.deps.queue.add(
        'deliver',
        { deliveryId: reserved.id },
        {
          jobId: reserved.id,
          attempts: 1, // we manage retry counts ourselves via webhook_deliveries.next_attempt_at
          removeOnComplete: 1000,
          removeOnFail: 1000,
        },
      );
    }

    await this.deps.redis.xack(STREAM_KEY, CONSUMER_GROUP, streamId);
  }
}
