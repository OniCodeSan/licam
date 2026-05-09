/**
 * Queue metrics scaffold.
 *
 * Phase 0.5 ships a minimal counter API + structured-log emitter so future
 * BullMQ workers (Phase 4+) plug in via:
 *   queueMetrics.observe(queueName, 'processed', { jobId });
 *   queueMetrics.observe(queueName, 'failed', { jobId, error: '...' });
 *
 * This indirection keeps queue code OpenTelemetry-ready: when we wire OTel
 * later, we swap the emitter without touching consumer code.
 */
import type { Logger } from '@aurora/shared';

export type QueueMetricKind =
  | 'enqueued'
  | 'started'
  | 'processed'
  | 'failed'
  | 'retried'
  | 'dead_lettered';

export interface QueueMetricEvent {
  queue: string;
  kind: QueueMetricKind;
  attrs?: Record<string, unknown>;
  timestampMs: number;
}

export interface QueueMetricsSink {
  observe(event: QueueMetricEvent): void;
}

export class LoggingMetricsSink implements QueueMetricsSink {
  constructor(private readonly logger: Logger) {}
  observe(event: QueueMetricEvent): void {
    this.logger.info({ queue: event.queue, kind: event.kind, ...event.attrs }, 'queue.metric');
  }
}

export class QueueMetrics {
  private readonly counters = new Map<string, number>();

  constructor(private readonly sink: QueueMetricsSink) {}

  observe(queue: string, kind: QueueMetricKind, attrs?: Record<string, unknown>): void {
    const k = `${queue}:${kind}`;
    this.counters.set(k, (this.counters.get(k) ?? 0) + 1);
    this.sink.observe({ queue, kind, attrs, timestampMs: Date.now() });
  }

  snapshot(): Record<string, number> {
    return Object.fromEntries(this.counters);
  }
}
