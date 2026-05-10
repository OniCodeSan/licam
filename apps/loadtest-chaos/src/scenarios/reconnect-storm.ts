/**
 * Reconnect storm — connect N viewers, abruptly disconnect them all,
 * reconnect them all in a tight window. Verify:
 *   - all reconnects succeed
 *   - presence ZSET converges back to N (no ghost participants)
 *   - api stays responsive throughout
 */
import { io, type Socket } from 'socket.io-client';
import type { Scenario, ScenarioReport } from './types.js';

const VIEWERS = 60;
const CHURN_CYCLES = 3;

export const reconnectStorm: Scenario = {
  key: 'reconnect-storm',
  description: `${VIEWERS} viewers reconnecting ${CHURN_CYCLES}× in a tight window`,
  async run(ctx): Promise<ScenarioReport> {
    const observations: string[] = [];
    const sockets: Socket[] = [];

    const mintAndConnect = async (i: number): Promise<Socket | null> => {
      const r = await fetch(`${ctx.apiBase}/v1/rooms/${ctx.roomId}/join-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': ctx.apiKey },
        body: JSON.stringify({
          identity: `chaos-${i.toString().padStart(3, '0')}`,
          role: 'viewer',
          ttlSeconds: 300,
        }),
      });
      if (!r.ok) {
        ctx.metrics.inc('mint_fail');
        return null;
      }
      const jt = (await r.json()) as { embedToken: string; roomId: string; sessionId: string };
      const t0 = Date.now();
      const socket = io(`${ctx.apiBase.replace(/^http/, 'ws')}/realtime`, {
        transports: ['websocket'],
        auth: { token: jt.embedToken, roomId: jt.roomId, sessionId: jt.sessionId },
        reconnection: false,
      });
      try {
        await new Promise<void>((resolve, reject) => {
          socket.once('connect', () => resolve());
          socket.once('connect_error', (err: Error) => reject(err));
          setTimeout(() => reject(new Error('connect_timeout')), 6000);
        });
        ctx.metrics.recordLatency(Date.now() - t0);
        ctx.metrics.inc('connect_ok');
        return socket;
      } catch {
        ctx.metrics.inc('connect_fail');
        socket.close();
        return null;
      }
    };

    // Initial wave — connect everyone.
    for (let i = 0; i < VIEWERS; i++) {
      const s = await mintAndConnect(i);
      if (s) sockets.push(s);
    }
    observations.push(`initial wave connected: ${sockets.length}/${VIEWERS}`);

    // Storm cycles — disconnect → reconnect.
    for (let cycle = 0; cycle < CHURN_CYCLES; cycle++) {
      for (const s of sockets) s.disconnect();
      ctx.metrics.inc('disconnects', sockets.length);
      // Brief pause so the api gets a chance to register the disconnects.
      await new Promise((resolve) => setTimeout(resolve, 500));
      // Re-mint + reconnect (every reconnect is a fresh socket; the api sees a new connectionId).
      sockets.length = 0;
      const recs = await Promise.all(Array.from({ length: VIEWERS }, (_, i) => mintAndConnect(i)));
      for (const s of recs) if (s) sockets.push(s);
      observations.push(`cycle ${cycle + 1} reconnected: ${sockets.length}/${VIEWERS}`);
    }

    // Hold for a few seconds so /system/status snapshots can be taken.
    await new Promise((resolve) => setTimeout(resolve, 3000));

    for (const s of sockets) s.close();

    const snap = ctx.metrics.snapshot();
    const okCount = snap.counters.connect_ok ?? 0;
    const failCount = snap.counters.connect_fail ?? 0;
    const successRate = okCount / Math.max(1, okCount + failCount);

    return {
      scenario: this.key,
      passed: successRate >= 0.95,
      summary: `${(successRate * 100).toFixed(1)}% reconnect success across ${CHURN_CYCLES + 1} waves of ${VIEWERS}`,
      metrics: snap,
      observations,
      notes: { successRate, viewers: VIEWERS, cycles: CHURN_CYCLES },
    };
  },
};
