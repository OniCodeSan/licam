/**
 * One simulated browser client. Owns:
 *   - REST call to mint a join-token
 *   - Socket.IO connection to /realtime
 *   - Heartbeat loop
 *   - Optional reaction flood
 *   - Records counters / latencies into the shared metrics objects
 */
import { io, type Socket } from 'socket.io-client';
import type { AuroraClient } from './aurora-client.js';
import type { Counters, LatencyHistogram } from './metrics.js';

export interface ClientHandles {
  metrics: { counters: Counters; connectMs: LatencyHistogram };
  apiBase: string;
  api: AuroraClient;
  roomId: string;
  /** Heartbeat cadence in ms; 0 disables. */
  heartbeatMs: number;
}

export class SimClient {
  private socket: Socket | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private alive = false;
  private destroyed = false;
  /** Tokens are reused across reconnects within their TTL. */
  private cachedToken: { embed: string; expiresAtMs: number } | null = null;

  constructor(
    public readonly identity: string,
    private readonly h: ClientHandles,
  ) {}

  async connectOnce(): Promise<void> {
    if (this.destroyed) return;
    const start = Date.now();

    let embed: string;
    try {
      if (!this.cachedToken || this.cachedToken.expiresAtMs - Date.now() < 30_000) {
        const t = await this.h.api.mintJoinToken(this.h.roomId, this.identity);
        this.cachedToken = {
          embed: t.embedToken,
          expiresAtMs: Date.now() + t.embedExpiresIn * 1000,
        };
      }
      embed = this.cachedToken.embed;
    } catch (err) {
      this.h.metrics.counters.inc('mint.fail');
      throw err;
    }

    return new Promise<void>((resolve, reject) => {
      const socket = io(`${this.h.apiBase}/realtime`, {
        transports: ['websocket'],
        auth: { token: embed, roomId: this.h.roomId },
        reconnection: false,
        timeout: 10_000,
      });
      this.socket = socket;

      const onceCleanup = (ok: boolean, err?: Error) => {
        if (ok) resolve();
        else reject(err ?? new Error('connect_failed'));
      };

      socket.on('connect', () => {
        this.alive = true;
        this.h.metrics.counters.inc('connect.ok');
        this.h.metrics.connectMs.push(Date.now() - start);
      });
      socket.on('connected', () => {
        // Server confirmed our join — start heartbeats and resolve.
        if (this.h.heartbeatMs > 0) {
          this.heartbeatTimer = setInterval(() => {
            if (this.alive) socket.emit('presence:heartbeat');
          }, this.h.heartbeatMs);
        }
        onceCleanup(true);
      });
      socket.on('connect_error', (err: Error) => {
        this.h.metrics.counters.inc('connect.fail');
        this.cleanup();
        onceCleanup(false, err);
      });
      socket.on('disconnect', (reason: string) => {
        this.alive = false;
        this.h.metrics.counters.inc(`disconnect.${reason.replace(/\s+/g, '_')}`);
        this.cleanup();
      });
      socket.on('participant:joined', () =>
        this.h.metrics.counters.inc('event.participant_joined'),
      );
      socket.on('participant:left', () => this.h.metrics.counters.inc('event.participant_left'));
    });
  }

  /** Force a clean disconnect (the SDK-equivalent of a user closing the tab). */
  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
    }
    this.cleanup();
  }

  /** Disconnect and never reconnect. */
  destroy(): void {
    this.destroyed = true;
    this.disconnect();
  }

  isConnected(): boolean {
    return this.alive;
  }

  private cleanup() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.socket = null;
  }
}
