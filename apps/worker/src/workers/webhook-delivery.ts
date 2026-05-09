/**
 * Webhook delivery worker.
 *
 * Each BullMQ job carries a `deliveryId` (the webhook_deliveries row id).
 * The worker:
 *   1. Loads the delivery + endpoint + event payload from Postgres.
 *   2. Signs the body with the endpoint's secret (Stripe-style).
 *   3. POSTs to the customer URL with a 10 s timeout.
 *   4. On success: marks delivered.
 *   5. On failure: bumps attempts, schedules `next_attempt_at` via exp
 *      backoff, requeues a delayed BullMQ job. After 8 attempts → DLQ.
 *
 * Per-endpoint circuit breaker: a sliding window counter in Redis with
 * a 5-minute TTL. If failures > 50% of last 20 attempts → endpoint
 * paused for 5 min (subsequent jobs requeued at +5 min).
 */
import { schema, type DbClient } from '@aurora/db';
import { type Logger } from '@aurora/shared';
import { Worker, type Job, type Queue } from 'bullmq';
import { and, eq } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { signWebhook } from './webhook-signature.js';
import { WEBHOOK_QUEUE_NAME } from './event-fanout.js';

export const MAX_ATTEMPTS = 8;
const BACKOFF_MS = [
  1_000,
  5_000,
  30_000,
  5 * 60_000,
  30 * 60_000,
  2 * 60 * 60_000,
  12 * 60 * 60_000,
  24 * 60 * 60_000,
];
const REQUEST_TIMEOUT_MS = 10_000;
const CIRCUIT_PAUSE_MS = 5 * 60_000;
const CIRCUIT_WINDOW = 20;

export interface WebhookDeliveryDeps {
  db: DbClient;
  redis: Redis;
  queue: Queue;
  logger: Logger;
  fetch?: typeof fetch;
}

export class WebhookDeliveryWorker {
  private readonly worker: Worker;
  private readonly fetcher: typeof fetch;

  constructor(private readonly deps: WebhookDeliveryDeps) {
    this.fetcher = deps.fetch ?? fetch;
    this.worker = new Worker<{ deliveryId: string }>(
      WEBHOOK_QUEUE_NAME,
      (job) => this.handle(job),
      {
        connection: deps.redis as unknown as never,
        concurrency: 8,
      },
    );
    this.worker.on('failed', (job, err) => {
      this.deps.logger.warn({ err, deliveryId: job?.data }, 'webhook.delivery.job_failed');
    });
  }

  async close(): Promise<void> {
    await this.worker.close();
  }

  private async handle(job: Job<{ deliveryId: string }>): Promise<void> {
    const log = this.deps.logger.child({ deliveryId: job.data.deliveryId });
    const [row] = await this.deps.db
      .select({
        d: schema.webhookDeliveries,
        e: schema.webhookEndpoints,
      })
      .from(schema.webhookDeliveries)
      .innerJoin(
        schema.webhookEndpoints,
        eq(schema.webhookEndpoints.id, schema.webhookDeliveries.endpointId),
      )
      .where(eq(schema.webhookDeliveries.id, job.data.deliveryId))
      .limit(1);

    if (!row) {
      log.warn('webhook.delivery.row_missing');
      return;
    }
    const { d, e } = row;
    if (d.status !== 'pending') {
      log.debug({ status: d.status }, 'webhook.delivery.skip_terminal');
      return;
    }
    if (!e.active) {
      await this.markStatus(d.id, 'failed', { error: 'endpoint_inactive' });
      return;
    }

    // Circuit breaker check.
    if (await this.circuitOpen(e.id)) {
      log.info({ endpointId: e.id }, 'webhook.delivery.circuit_open');
      await this.scheduleRetry(d.id, d.attempts, CIRCUIT_PAUSE_MS, 'circuit_open');
      return;
    }

    // Load the event payload from event_log so the delivery is replayable.
    const [eventRow] = await this.deps.db
      .select({
        eventId: schema.eventLog.eventId,
        type: schema.eventLog.type,
        version: schema.eventLog.version,
        projectId: schema.eventLog.projectId,
        roomId: schema.eventLog.roomId,
        actorId: schema.eventLog.actorId,
        correlationId: schema.eventLog.correlationId,
        payload: schema.eventLog.payload,
        occurredAt: schema.eventLog.occurredAt,
      })
      .from(schema.eventLog)
      .where(eq(schema.eventLog.eventId, d.eventId))
      .limit(1);
    if (!eventRow) {
      log.warn({ eventId: d.eventId }, 'webhook.delivery.event_missing');
      await this.markStatus(d.id, 'failed', { error: 'event_missing' });
      return;
    }

    const body = JSON.stringify({
      eventId: eventRow.eventId,
      type: eventRow.type,
      version: eventRow.version,
      projectId: eventRow.projectId,
      roomId: eventRow.roomId,
      actorId: eventRow.actorId,
      correlationId: eventRow.correlationId,
      payload: eventRow.payload,
      occurredAt: eventRow.occurredAt.toISOString(),
    });
    const sig = signWebhook(body, e.secret);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    let res: Response;
    try {
      res = await this.fetcher(e.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Aurora-Signature': sig.value,
          'Aurora-Event-Id': eventRow.eventId,
          'Aurora-Event-Type': eventRow.type,
          'User-Agent': 'aurora-realtime-webhooks/1',
        },
        body,
        signal: ctrl.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      await this.recordFailure(d.id, d.attempts, e.id, undefined, describe(err));
      return;
    } finally {
      clearTimeout(timer);
    }

    if (res.ok) {
      await this.markStatus(d.id, 'success', { httpStatus: res.status });
      await this.recordOutcome(e.id, true);
      log.info({ url: e.url, status: res.status, attempts: d.attempts + 1 }, 'webhook.delivery.ok');
      return;
    }

    const responseText = await res.text().catch(() => '');
    await this.recordFailure(
      d.id,
      d.attempts,
      e.id,
      res.status,
      `http_${res.status}: ${responseText.slice(0, 500)}`,
    );
  }

  private async recordFailure(
    deliveryId: string,
    priorAttempts: number,
    endpointId: string,
    httpStatus: number | undefined,
    error: string,
  ): Promise<void> {
    const nextAttempt = priorAttempts + 1;
    await this.recordOutcome(endpointId, false);

    if (nextAttempt >= MAX_ATTEMPTS) {
      await this.deps.db
        .update(schema.webhookDeliveries)
        .set({
          status: 'dlq',
          attempts: nextAttempt,
          httpStatus: httpStatus ?? null,
          error,
          updatedAt: new Date(),
        })
        .where(eq(schema.webhookDeliveries.id, deliveryId));
      this.deps.logger.warn({ deliveryId, attempts: nextAttempt }, 'webhook.delivery.dlq');
      return;
    }

    const delayMs = BACKOFF_MS[Math.min(nextAttempt - 1, BACKOFF_MS.length - 1)]!;
    const nextAttemptAt = new Date(Date.now() + delayMs);
    await this.deps.db
      .update(schema.webhookDeliveries)
      .set({
        attempts: nextAttempt,
        httpStatus: httpStatus ?? null,
        error,
        nextAttemptAt,
        updatedAt: new Date(),
      })
      .where(eq(schema.webhookDeliveries.id, deliveryId));

    await this.deps.queue.add(
      'deliver',
      { deliveryId },
      {
        delay: delayMs,
        jobId: `${deliveryId}:${nextAttempt}`,
        attempts: 1,
        removeOnComplete: 1000,
        removeOnFail: 1000,
      },
    );
  }

  private async scheduleRetry(
    deliveryId: string,
    priorAttempts: number,
    delayMs: number,
    error: string,
  ): Promise<void> {
    const nextAttemptAt = new Date(Date.now() + delayMs);
    await this.deps.db
      .update(schema.webhookDeliveries)
      .set({
        nextAttemptAt,
        error,
        updatedAt: new Date(),
      })
      .where(eq(schema.webhookDeliveries.id, deliveryId));
    await this.deps.queue.add(
      'deliver',
      { deliveryId },
      {
        delay: delayMs,
        jobId: `${deliveryId}:retry-${priorAttempts}-${Date.now()}`,
        attempts: 1,
        removeOnComplete: 1000,
        removeOnFail: 1000,
      },
    );
  }

  private async markStatus(
    deliveryId: string,
    status: 'success' | 'failed' | 'dlq',
    extras: { httpStatus?: number; error?: string } = {},
  ): Promise<void> {
    await this.deps.db
      .update(schema.webhookDeliveries)
      .set({
        status,
        httpStatus: extras.httpStatus ?? null,
        error: extras.error ?? null,
        deliveredAt: status === 'success' ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.webhookDeliveries.id, deliveryId)));
  }

  // ---------- circuit breaker (per-endpoint) ----------
  private async recordOutcome(endpointId: string, success: boolean): Promise<void> {
    const key = `aurora:webhook:cb:${endpointId}`;
    const value = success ? '1' : '0';
    // LPUSH + LTRIM = sliding window of last N outcomes.
    await this.deps.redis.lpush(key, value);
    await this.deps.redis.ltrim(key, 0, CIRCUIT_WINDOW - 1);
    await this.deps.redis.expire(key, 600);
  }

  private async circuitOpen(endpointId: string): Promise<boolean> {
    const key = `aurora:webhook:cb:${endpointId}`;
    const list = await this.deps.redis.lrange(key, 0, CIRCUIT_WINDOW - 1);
    if (list.length < CIRCUIT_WINDOW) return false;
    const failures = list.filter((v) => v === '0').length;
    return failures / list.length > 0.5;
  }
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.message;
  return JSON.stringify(err).slice(0, 200);
}
