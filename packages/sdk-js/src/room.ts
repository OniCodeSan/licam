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
 *     which the gateway uses as the participant key.
 *   - Pending sendChat() calls are replayed on reconnect with the SAME
 *     clientMessageId, so the server-side unique index dedupes.
 */
import { io, type Socket } from 'socket.io-client';
import { debug, registerInstance, setConstructorDebug } from './debug.js';
import { TypedEmitter } from './emitter.js';
import { Errors } from './errors.js';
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
const CHAT_ACK_TIMEOUT_MS = 10_000;

interface PendingChat {
  clientMessageId: string;
  body: string;
  metadata?: Record<string, unknown>;
  resolve: (result: ChatSendResult) => void;
  reject: (err: Error) => void;
}

/**
 * Low-cost diagnostic snapshot. Useful for support tickets ("paste the
 * output of `room.diagnostics()`") and for the operator console.
 */
export interface RoomDiagnostics {
  roomId: string;
  state: ConnectionState;
  reconnectAttempt: number;
  pendingChats: number;
  socketId: string | null;
  tokenExpiresAtMs: number | null;
  lastErrorCode: string | null;
  /** Stable across reconnects within a single AuroraRoom instance. */
  instanceId: string;
}

export interface ChatSendOptions {
  metadata?: Record<string, unknown>;
  /**
   * Emit a local optimistic `chat:new` event with `optimistic: true` so the
   * UI can show the message before the server confirms. The canonical
   * server-emitted `chat:new` arrives shortly after with a different
   * messageId (the server-generated UUID). Reconcile via `chat:ack`.
   */
  optimistic?: boolean;
  /** Override the auto-generated clientMessageId. Useful for tests / replay. */
  clientMessageId?: string;
}

export interface ChatSendResult {
  clientMessageId: string;
  messageId: string;
  status: 'visible' | 'hidden' | 'deleted';
  createdAt: string;
  duplicate: boolean;
}

export interface MuteOptions {
  reason?: string;
}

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
  /** Sends that haven't been acked yet. Replayed on reconnect. */
  private readonly pendingChats = new Map<string, PendingChat>();
  private lastErrorCode: string | null = null;
  private readonly instanceId: string;

  constructor(opts: AuroraRoomOptions) {
    this.roomId = opts.roomId;
    this.apiBase = opts.apiBase.replace(/\/$/, '');
    this.autoReconnect = opts.autoReconnect ?? true;
    this.maxReconnectDelayMs = opts.maxReconnectDelayMs ?? DEFAULT_MAX_RECONNECT_MS;
    this.heartbeatMs = opts.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
    this.instanceId = randomId();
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

  on<E extends AuroraEventName>(event: E, listener: Listener<E>): () => void {
    return this.emitter.on(event, listener);
  }
  off<E extends AuroraEventName>(event: E, listener: Listener<E>): void {
    this.emitter.off(event, listener);
  }
  once<E extends AuroraEventName>(event: E, listener: Listener<E>): () => void {
    return this.emitter.once(event, listener);
  }

  get state(): ConnectionState {
    return this.currentState;
  }

  async connect(): Promise<void> {
    if (this.destroyed) throw Errors.destroyed();
    if (this.currentState === 'connected' || this.currentState === 'connecting') return;
    this.setState('connecting');
    await this.attachSocket('initial');
  }

  /**
   * Snapshot of internal state. Stable, low-cost, safe to log. Useful for
   * embedding in customer support tickets and observability dashboards.
   */
  diagnostics(): RoomDiagnostics {
    const bundle = this.tokenManager.current();
    return {
      roomId: this.roomId,
      state: this.currentState,
      reconnectAttempt: this.reconnectAttempt,
      pendingChats: this.pendingChats.size,
      socketId: this.socket?.id ?? null,
      tokenExpiresAtMs: bundle?.embedExpiresAtMs ?? null,
      lastErrorCode: this.lastErrorCode,
      instanceId: this.instanceId,
    };
  }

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

  destroy(): void {
    this.destroyed = true;
    // Reject any pending chat sends so consumers don't await forever.
    for (const p of this.pendingChats.values()) p.reject(Errors.destroyed());
    this.pendingChats.clear();
    this.disconnect();
    this.tokenManager.destroy();
    this.emitter.removeAll();
    this.unregisterDebugInstance();
  }

  // ----------------------------------------------------------------------
  // Outbound interactions
  // ----------------------------------------------------------------------

  /**
   * Send a chat message. Returns a Promise that resolves on server ack.
   *
   * Idempotent: each call generates (or accepts) a clientMessageId; replays
   * with the same id collapse to one server-side row.
   *
   * Reconnect-safe: if disconnected when called, the message is queued and
   * re-sent on the next connect with the same clientMessageId.
   */
  async sendChat(body: string, options: ChatSendOptions = {}): Promise<ChatSendResult> {
    if (this.destroyed) throw Errors.destroyed();
    const clientMessageId = options.clientMessageId ?? randomId();

    if (options.optimistic) {
      this.emitter.emit('chat:new', {
        messageId: clientMessageId,
        identity: this.tokenManager.current()?.identity ?? 'self',
        body,
        metadata: options.metadata ?? {},
        createdAt: new Date().toISOString(),
        optimistic: true,
        clientMessageId,
      });
    }

    return new Promise<ChatSendResult>((resolve, reject) => {
      const pending: PendingChat = {
        clientMessageId,
        body,
        metadata: options.metadata,
        resolve,
        reject,
      };
      this.pendingChats.set(clientMessageId, pending);
      if (this.socket?.connected) this.flushChat(pending);
      // Otherwise: deferred until next connect (see flushPendingChats).
    });
  }

  /**
   * Send a reaction. Fire-and-forget: the server batches reactions per-room
   * and broadcasts a `reaction:burst` to every member.
   */
  sendReaction(kind: string): void {
    if (this.destroyed) return;
    if (!this.socket?.connected) return; // reactions are ephemeral; don't queue
    this.socket.emit('reaction:send', { kind });
  }

  /** Fire a heartbeat early (the SDK already runs an automatic heartbeat loop). */
  sendHeartbeat(): void {
    if (this.socket?.connected) this.socket.emit('presence:heartbeat');
  }

  /** Mute a participant. Requires moderator role. */
  async mute(targetIdentity: string, options: MuteOptions = {}): Promise<void> {
    return this.modCommand('moderation:mute', {
      targetIdentity,
      reason: options.reason,
    });
  }

  /** Hide a chat message. Requires moderator role. */
  async hideMessage(messageId: string, options: MuteOptions = {}): Promise<void> {
    return this.modCommand('moderation:hide', {
      messageId,
      reason: options.reason,
    });
  }

  /** Kick a participant out of the room. Requires moderator role. */
  async kick(targetIdentity: string, options: MuteOptions = {}): Promise<{ kicked: number }> {
    return this.modCommand<{ kicked: number }>('moderation:kick', {
      targetIdentity,
      reason: options.reason,
    });
  }

  // ----------------------------------------------------------------------
  // internals
  // ----------------------------------------------------------------------

  private async attachSocket(reason: 'initial' | 'reconnect'): Promise<void> {
    let bundle: TokenBundle;
    try {
      bundle = await this.tokenManager.acquire(reason);
    } catch (err) {
      this.lastErrorCode = 'aurora.token_refresh_failed';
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
      reconnection: false,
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
      // Replay pending chats now that we're connected.
      this.flushPendingChats();
    });

    socket.on('connect_error', (err: Error) => {
      this.lastErrorCode = 'aurora.connect_error';
      this.emitter.emit('error', { code: 'connect_error', message: err.message, cause: err });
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
    socket.on('chat:new', (p: AuroraEventMap['chat:new']) => {
      this.emitter.emit('chat:new', p);
    });
    socket.on('chat:hidden', (p: AuroraEventMap['chat:hidden']) => {
      this.emitter.emit('chat:hidden', p);
    });
    socket.on('reaction:burst', (p: AuroraEventMap['reaction:burst']) => {
      this.emitter.emit('reaction:burst', p);
    });
    socket.on('user:muted', (p: AuroraEventMap['user:muted']) => {
      this.emitter.emit('user:muted', p);
    });
    socket.on('room:snapshot', (p: AuroraEventMap['room:snapshot']) => {
      this.emitter.emit('room:snapshot', p);
    });
  }

  private flushPendingChats(): void {
    for (const pending of this.pendingChats.values()) this.flushChat(pending);
  }

  private flushChat(pending: PendingChat): void {
    if (!this.socket?.connected) return;
    const sock = this.socket;
    const timer = setTimeout(() => {
      // No ack came back in time; the message MIGHT have arrived. Leave it
      // in the queue so a reconnect retries with the same clientMessageId.
      this.emitter.emit('chat:ack', {
        clientMessageId: pending.clientMessageId,
        status: 'rejected',
        error: { error: 'ack_timeout', message: 'no ack within ' + CHAT_ACK_TIMEOUT_MS + 'ms' },
      });
    }, CHAT_ACK_TIMEOUT_MS);

    sock.emit(
      'chat:send',
      {
        clientMessageId: pending.clientMessageId,
        body: pending.body,
        metadata: pending.metadata,
      },
      (resp: unknown) => {
        clearTimeout(timer);
        if (!resp || typeof resp !== 'object') {
          pending.reject(Errors.malformedAck('chat:send'));
          return;
        }
        const r = resp as {
          ok?: boolean;
          messageId?: string;
          status?: 'visible' | 'hidden' | 'deleted';
          createdAt?: string;
          duplicate?: boolean;
          error?: { error: string; message: string };
        };
        if (r.ok && r.messageId && r.status && r.createdAt) {
          this.pendingChats.delete(pending.clientMessageId);
          const result: ChatSendResult = {
            clientMessageId: pending.clientMessageId,
            messageId: r.messageId,
            status: r.status,
            createdAt: r.createdAt,
            duplicate: Boolean(r.duplicate),
          };
          this.emitter.emit('chat:ack', {
            clientMessageId: pending.clientMessageId,
            messageId: r.messageId,
            status: r.duplicate ? 'duplicate' : 'confirmed',
          });
          pending.resolve(result);
          return;
        }
        // Server rejected — bubble up but DON'T retry. Application must decide.
        this.pendingChats.delete(pending.clientMessageId);
        this.emitter.emit('chat:ack', {
          clientMessageId: pending.clientMessageId,
          status: 'rejected',
          error: r.error,
        });
        const code = r.error?.error ?? 'chat_send_failed';
        this.lastErrorCode = code;
        pending.reject(Errors.chatSendFailed(code));
      },
    );
  }

  private modCommand<T = void>(name: string, payload: Record<string, unknown>): Promise<T> {
    if (this.destroyed) return Promise.reject(Errors.destroyed());
    if (!this.socket?.connected) return Promise.reject(Errors.notConnected());
    const sock = this.socket;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(Errors.ackTimeout(name)), 5_000);
      sock.emit(name, payload, (resp: unknown) => {
        clearTimeout(timer);
        const r = resp as { ok?: boolean; error?: { error: string; message: string } } & T;
        if (r?.ok) resolve(r);
        else {
          const code = r?.error?.error ?? 'moderation_failed';
          this.lastErrorCode = code;
          reject(Errors.moderationFailed(code));
        }
      });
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

function randomId(): string {
  // Prefer crypto.randomUUID where available; fall back to a 22-char base36
  // string for older browsers (functionally collision-resistant for our scope).
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return (
    Date.now().toString(36) +
    Math.random().toString(36).slice(2, 12) +
    Math.random().toString(36).slice(2, 12)
  );
}
