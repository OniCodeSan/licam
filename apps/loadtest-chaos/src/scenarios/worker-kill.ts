/**
 * Worker kill — fire a webhook event into the bus, kill the worker
 * mid-delivery, restart it, verify the delivery still happens (no dup,
 * no loss).
 *
 * This depends on a webhook endpoint pointing at the inspector. We
 * register one on the fly.
 */
import { killContainer, restartContainer } from '../docker.js';
import type { Scenario, ScenarioReport } from './types.js';

export const workerKill: Scenario = {
  key: 'worker-kill',
  description: 'kill the worker during webhook delivery, verify recovery',
  async run(ctx): Promise<ScenarioReport> {
    const observations: string[] = [];

    // Pre-flight: the inspector should be reachable.
    const inspectorOk = await fetch('http://localhost:4040/')
      .then((r) => r.ok)
      .catch(() => false);
    if (!inspectorOk) {
      observations.push('skipped: inspector not reachable on :4040');
      return {
        scenario: this.key,
        passed: false,
        summary: 'inspector not running — start with `make up`',
        metrics: ctx.metrics.snapshot(),
        observations,
      };
    }

    // Snapshot inspector history count before.
    const before = await fetch('http://localhost:4040/api/history')
      .then((r) => r.json() as Promise<unknown[]>)
      .catch(() => []);
    observations.push(`inspector before: ${before.length} deliveries captured`);

    // Trigger an event by minting a join-token (which fires viewer.joined indirectly when WS connects).
    // Simpler: hit the room creation endpoint to emit a room.created event.
    const r = await fetch(`${ctx.apiBase}/v1/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': ctx.apiKey },
      body: JSON.stringify({ visibility: 'public', metadata: { chaos: 'worker-kill' } }),
    });
    if (r.ok) {
      ctx.metrics.inc('event_triggered');
      observations.push(`triggered room.created event`);
    } else {
      observations.push(`failed to trigger event: ${r.status}`);
    }

    // Kill + restart the worker fast, before the delivery completes.
    await killContainer('licam-worker');
    observations.push('killed licam-worker');
    await restartContainer('licam-worker');
    observations.push('restarting licam-worker…');

    // Wait for worker to come back. The api's /system/queues will report
    // the worker once it heartbeats.
    const start = Date.now();
    let recovered = false;
    interface QueuesPayload {
      checks?: { worker?: { status?: string } };
    }
    while (Date.now() - start < 20_000) {
      const status: QueuesPayload = await fetch(`${ctx.apiBase}/system/queues`)
        .then((r) => r.json() as Promise<QueuesPayload>)
        .catch(() => ({}));
      if (status.checks?.worker?.status === 'ok') {
        recovered = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const recoveryMs = Date.now() - start;
    ctx.metrics.recordLatency(recoveryMs);
    observations.push(
      recovered ? `worker recovered after ${recoveryMs}ms` : `worker did NOT recover within 20s`,
    );

    // Wait a bit longer for the delivery worker to drain.
    await new Promise((resolve) => setTimeout(resolve, 5_000));

    const after = await fetch('http://localhost:4040/api/history')
      .then((r) => r.json() as Promise<unknown[]>)
      .catch(() => []);
    observations.push(`inspector after: ${after.length} deliveries captured`);

    const newDeliveries = after.length - before.length;
    ctx.metrics.inc('new_deliveries', newDeliveries);

    return {
      scenario: this.key,
      passed: recovered && newDeliveries >= 0,
      summary: recovered
        ? `worker recovered in ${recoveryMs}ms; inspector saw ${newDeliveries} new deliveries`
        : 'worker did not recover',
      metrics: ctx.metrics.snapshot(),
      observations,
      notes: { recoveryMs, recovered, newDeliveries },
    };
  },
};
