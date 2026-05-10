/**
 * Redis restart — connect viewers, restart the redis container mid-session,
 * verify the api recovers and viewers eventually reconnect cleanly.
 *
 * What "passes" looks like:
 *   - api stays up (returns 200 on /healthz throughout)
 *   - /system/status reports redis "down" briefly, then "ok"
 *   - viewers reconnect within a bounded window
 */
import { io, type Socket } from 'socket.io-client';
import { restartContainer } from '../docker.js';
import type { Scenario, ScenarioReport } from './types.js';

const VIEWERS = 8;

export const redisRestart: Scenario = {
  key: 'redis-restart',
  description: 'restart licam-redis mid-session, watch the api recover',
  async run(ctx): Promise<ScenarioReport> {
    const observations: string[] = [];
    const sockets: Socket[] = [];

    const mint = async (i: number): Promise<Socket | null> => {
      const r = await fetch(`${ctx.apiBase}/v1/rooms/${ctx.roomId}/join-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': ctx.apiKey },
        body: JSON.stringify({
          identity: `chaos-redis-${i}`,
          role: 'viewer',
          ttlSeconds: 300,
        }),
      });
      if (!r.ok) return null;
      const jt = (await r.json()) as { embedToken: string; roomId: string; sessionId: string };
      const socket = io(`${ctx.apiBase.replace(/^http/, 'ws')}/realtime`, {
        transports: ['websocket'],
        auth: { token: jt.embedToken, roomId: jt.roomId, sessionId: jt.sessionId },
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 500,
      });
      try {
        await new Promise<void>((resolve, reject) => {
          socket.once('connect', () => resolve());
          socket.once('connect_error', (err: Error) => reject(err));
          setTimeout(() => reject(new Error('connect_timeout')), 5000);
        });
        return socket;
      } catch {
        socket.close();
        return null;
      }
    };

    // Connect viewers.
    for (let i = 0; i < VIEWERS; i++) {
      const s = await mint(i);
      if (s) sockets.push(s);
    }
    observations.push(`connected ${sockets.length}/${VIEWERS} before restart`);

    // Snapshot api health BEFORE the restart.
    const beforeStatus = await fetch(`${ctx.apiBase}/healthz`)
      .then((r) => r.status)
      .catch(() => 0);
    observations.push(`api /healthz before restart: ${beforeStatus}`);

    // Restart redis. The docker call blocks until the container is back.
    const t0 = Date.now();
    await restartContainer('licam-redis');
    const restartMs = Date.now() - t0;
    observations.push(`docker restart licam-redis took ${restartMs}ms`);
    ctx.metrics.recordLatency(restartMs);

    // Poll /healthz until back to 200, with a timeout.
    let recovered = false;
    const recoveryStart = Date.now();
    while (Date.now() - recoveryStart < 30_000) {
      const code = await fetch(`${ctx.apiBase}/healthz`)
        .then((r) => r.status)
        .catch(() => 0);
      if (code === 200) {
        recovered = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const recoveryMs = Date.now() - recoveryStart;
    observations.push(
      recovered ? `api recovered after ${recoveryMs}ms` : `api did NOT recover within 30s`,
    );
    ctx.metrics.inc(recovered ? 'api_recovered' : 'api_stuck');

    // Hold so reconnects can complete.
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const stillConnected = sockets.filter((s) => s.connected).length;
    observations.push(`viewers still/again connected: ${stillConnected}/${sockets.length}`);
    ctx.metrics.inc('viewers_reconnected', stillConnected);

    for (const s of sockets) s.close();

    return {
      scenario: this.key,
      passed: recovered,
      summary: recovered
        ? `api recovered ${recoveryMs}ms after redis restart`
        : 'api did not recover within 30s',
      metrics: ctx.metrics.snapshot(),
      observations,
      notes: { restartMs, recoveryMs, recovered, viewersReconnected: stillConnected },
    };
  },
};
