/**
 * AuroraRoom — the primary SDK surface.
 *
 * Lifecycle:
 *   const room = new AuroraRoom({ roomId, apiBase, tokenProvider });
 *   room.on('connected', ({ sessionId }) => …);
 *   room.on('participant:joined', ({ identity, role }) => …);
 *   await room.connect();
 *   …
 *   room.disconnect();
 *   room.destroy();
 *
 * Reconnect strategy:
 *   - Auto-reconnect with exponential backoff (250ms → maxReconnectDelayMs).
 *   - Each reconnect calls TokenManager.acquire('reconnect') so the freshest
 *     token is always used.
 *   - Reconnects produce a NEW socket.id ⇒ a NEW connectionId on the server,
 *     which the gateway uses as the participant key. Multiple devices /
 *     reconnects coexist cleanly.
 */
import { io, type Socket } from 'socket.io-client';
import { debug, registerInstance, setConstructorDebug } from './debug.js';
import { TypedEmitter } from './emitter.js';
import { TokenManager } from './token-manager.js';
import type {
  AuroraEventMap,
  AuroraEventName,
  AuroraRoomOptions,
  ConnectionState,
  Listener,
  ParticipantRole,
  TokenBundle,
  TokenProvider,
} from './types.js';

const DEFAULT_HEARTBEAT_MS = 15_000;
const DEFAULT_MAX_RECONNECT_MS = 30_000;
const INITIAL_RECONNECT_MS = 250;

export class AuroraRoom {
  readonly roomId: string;
  readonly apiBase: string;

  private socket: Socket | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private currentState: ConnectionState = 'idle';
  private destroyed = false;
  private autoReconnect: boolean;
  private maxReconnectDelayMs: number;
  private heartbeatMs: number;
  private readonly emitter = new TypedEmitter();
  private readonly tokenManager: TokenManager;
  private readonly unregisterDebugInstance: () => void;
  private serverHeartbeatHint: number | undefined;

  constructor(opts: AuroraRoomOptions) {
    this.roomId = opts.roomId;
    this.apiBase = opts.apiBase.replace(/\/$/, '');
    this.autoReconnect = opts.autoReconnect ?? true;
    this.maxReconnectDelayMs = opts.maxReconnectDelayMs ?? DEFAULT_MAX_RECONNECT_MS;
    this.heartbeatMs = opts.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
    if (opts.debug) setConstructorDebug(true);

    const provider: TokenProvider | undefined = opts.tokenProvider;
    const initial: TokenBundle | undefined = opts.token
      ? {
          embedToken: opts.token,
          embedExpiresAtMs: opts.tokenExpiresAtMs ?? Date.now() + 5 * 60 * 1000,
        }
      : undefined;

    this.tokenManager = new TokenManager({
      provider,
      initial,
      refreshLeadMs: opts.refreshLeadMs,
      onRefreshed: (b) => {
        this.emitter.emit('token:refreshed', { expiresAtMs: b.embedExpiresAtMs });
      },
      onError: (err) => {
        this.emitter.emit('error', {
          code: 'token_refresh_failed',
          message: 'token refresh failed',
          cause: err,
        });
      },
    });

    this.unregisterDebugInstance = registerInstance(`room:${this.roomId}`, this);
  }

  /** Subscribe to a typed event. Returns an unsubscribe function. */
  on<E extends AuroraEventName>(event: E, listener: Listener<E>): () => void {
    return this.emitter.on(event, listener);
  }

  off<E extends AuroraEventName>(event: E, listener: Listener<E>): void {
    this.emitter.off(event, listener);
  }

  once<E extends AuroraEventName>(event: E, listener: Listener<E>): () => void {
    return this.emitter.once(event, listener);
  }

  /** Current connection state. */
  get state(): ConnectionState {
    return this.currentState;
  }

  /** Connect (or reconnect). Resolves once the server emits `connected`. */
  async connect(): Promise<void> {
    if (this.destroyed) throw new Error('AuroraRoom has been destroyed');
    if (this.currentState === 'connected' || this.currentState === 'connecting') {
      return;
    }
    this.setState('connecting');
    await this.attachSocket('initial');
  }

  /** Clean disconnect. The server treats this as `viewer.left { reason: 'left' }`. */
  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.stopHeartbeat();
    this.setState('disconnected');
  }

  /** Permanent shutdown. Call this when the room instance is no longer needed. */
  destroy(): void {
    this.destroyed = true;
    this.disconnect();
    this.tokenManager.destroy();
    this.emitter.removeAll();
    this.unregisterDebugInstance();
  }

  // ---------- internals ----------

  private async attachSocket(reason: 'initial' | 'reconnect'): Promise<void> {
    let bundle: TokenBundle;
    try {
      bundle = await this.tokenManager.acquire(reason);
    } catch (err) {
      this.emitter.emit('error', {
        code: 'token_acquire_failed',
        message: 'failed to acquire token',
        cause: err,
      });
      this.scheduleReconnect();
      return;
    }

    const socket = io(`${this.apiBase}/realtime`, {
      transports: ['websocket'],
      auth: { token: bundle.embedToken, roomId: this.roomId },
      reconnection: false, // we drive reconnect ourselves so we can refresh the token
      timeout: 10_000,
    });
    this.socket = socket;

    socket.on('connect', () => {
      debug.log('room', 'socket connected');
    });

    socket.on('connected', (payload: { sessionId: string; heartbeatMs?: number }) => {
      this.reconnectAttempt = 0;
      this.serverHeartbeatHint = payload.heartbeatMs;
      this.startHeartbeat();
      this.setState('connected');
      this.emitter.emit('connected', payload);
    });

    socket.on('connect_error', (err: Error) => {
      this.emitter.emit('error', {
        code: 'connect_error',
        message: err.message,
        cause: err,
      });
      // connect_error doesn't always trigger 'disconnect' on socket.io-client;
      // the socket is dead either way.
      this.cleanupSocket();
      this.scheduleReconnect();
    });

    socket.on('disconnect', (reason: string) => {
      debug.log('room', `socket disconnected: ${reason}`);
      this.stopHeartbeat();
      this.cleanupSocket();
      const willReconnect = this.shouldReconnect(reason);
      this.emitter.emit('disconnected', { reason, willReconnect });
      if (willReconnect) {
        this.setState('reconnecting');
        this.scheduleReconnect();
      } else {
        this.setState('disconnected');
      }
    });

    socket.on('participant:joined', (p: { identity: string; role: ParticipantRole }) => {
      this.emitter.emit('participant:joined', p);
    });
    socket.on(
      'participant:left',
      (p: { identity: string; reason: 'left' | 'disconnected' | 'kicked' }) => {
        this.emitter.emit('participant:left', p);
      },
    );
    // Forward chat / reaction events that the gateway will emit in Phase 3+.
    socket.on('chat:new', (p: AuroraEventMap['chat:new']) => {
      this.emitter.emit('chat:new', p);
    });
    socket.on('chat:hidden', (p: AuroraEventMap['chat:hidden']) => {
      this.emitter.emit('chat:hidden', p);
    });
    socket.on('reaction:burst', (p: AuroraEventMap['reaction:burst']) => {
      this.emitter.emit('reaction:burst', p);
    });
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    const interval = this.serverHeartbeatHint ?? this.heartbeatMs;
    this.heartbeatTimer = setInterval(() => {
      if (this.socket?.connected) this.socket.emit('presence:heartbeat');
    }, interval);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private cleanupSocket(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket = null;
    }
  }

  private shouldReconnect(reason: string): boolean {
    if (this.destroyed || !this.autoReconnect) return false;
    // Caller-initiated disconnects: never reconnect.
    if (reason === 'io client disconnect' || reason === 'client namespace disconnect') {
      return false;
    }
    return true;
  }

  private scheduleReconnect(): void {
    if (this.destroyed || !this.autoReconnect) return;
    const exp = Math.min(
      this.maxReconnectDelayMs,
      INITIAL_RECONNECT_MS * 2 ** this.reconnectAttempt,
    );
    const jitter = Math.floor(Math.random() * 250);
    const delay = exp + jitter;
    this.reconnectAttempt += 1;
    debug.log('room', `reconnect in ${delay}ms (attempt ${this.reconnectAttempt})`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.attachSocket('reconnect');
    }, delay);
  }

  private setState(next: ConnectionState): void {
    if (this.currentState === next) return;
    this.currentState = next;
    debug.log('room', `state=${next}`);
    this.emitter.emit('state:changed', { state: next });
  }
}
