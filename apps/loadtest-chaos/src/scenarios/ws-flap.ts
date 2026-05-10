/**
 * Websocket flap — rapid connect/disconnect on a single identity to
 * stress the duplicate-reconnect path.
 *
 * What we want to NOT see:
 *   - api crashes
 *   - presence ZSET retains a stale entry after the storm
 *   - duplicate live_participants rows for the same identity
 */
import { io, type Socket } from 'socket.io-client';
import type { Scenario, ScenarioReport } from './types.js';

const FLAPS = 25;
const IDENTITY = 'flapper-01';

export const wsFlap: Scenario = {
  key: 'ws-flap',
  description: `${FLAPS} rapid connect/disconnect cycles on a single identity`,
  async run(ctx): Promise<ScenarioReport> {
    const observations: string[] = [];
    let attempts = 0;
    let connects = 0;

    for (let i = 0; i < FLAPS; i++) {
      attempts++;
      const r = await fetch(`${ctx.apiBase}/v1/rooms/${ctx.roomId}/join-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': ctx.apiKey },
        body: JSON.stringify({ identity: IDENTITY, role: 'viewer', ttlSeconds: 300 }),
      });
      if (!r.ok) {
        ctx.metrics.inc('mint_fail');
        continue;
      }
      const jt = (await r.json()) as { embedToken: string; roomId: string; sessionId: string };
      const t0 = Date.now();
      const socket: Socket = io(`${ctx.apiBase.replace(/^http/, 'ws')}/realtime`, {
        transports: ['websocket'],
        auth: { token: jt.embedToken, roomId: jt.roomId, sessionId: jt.sessionId },
        reconnection: false,
      });
      try {
        await new Promise<void>((resolve, reject) => {
          socket.once('connect', () => resolve());
          socket.once('connect_error', (err: Error) => reject(err));
          setTimeout(() => reject(new Error('connect_timeout')), 4000);
        });
        connects++;
        ctx.metrics.recordLatency(Date.now() - t0);
      } catch {
        ctx.metrics.inc('connect_fail');
      } finally {
        socket.disconnect();
      }
    }

    observations.push(`${connects}/${attempts} connects succeeded`);

    // Hold a beat then verify api is still healthy.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const apiOk = await fetch(`${ctx.apiBase}/healthz`)
      .then((r) => r.ok)
      .catch(() => false);
    observations.push(`api healthy after flap storm: ${apiOk ? 'yes' : 'NO'}`);

    return {
      scenario: this.key,
      passed: apiOk && connects >= FLAPS * 0.9,
      summary: `${connects}/${FLAPS} flaps connected; api ${apiOk ? 'healthy' : 'unhealthy'} afterwards`,
      metrics: ctx.metrics.snapshot(),
      observations,
    };
  },
};
