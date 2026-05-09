/**
 * Public type surface for `@aurora/sdk-js`.
 *
 * Stability promise:
 *   - The shape of these types is the contract. Adding new optional fields
 *     is fine. Removing fields, renaming events, or tightening field types
 *     is a breaking change and gets a major version bump.
 *   - The full event map below mirrors `events.event_log` types so consumers
 *     can subscribe today even if a given event isn't emitted by the gateway
 *     until a later phase. That's intentional — the SDK is forward-compatible.
 */

export type ConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'failed';

export type ParticipantRole = 'host' | 'co_host' | 'viewer' | 'moderator';

/** Token bundle returned by a `TokenProvider`. */
export interface TokenBundle {
  /** Aurora embed JWT (carry it on the WS handshake). */
  embedToken: string;
  /** Unix-ms expiry. The SDK schedules a refresh ~30 s before this. */
  embedExpiresAtMs: number;
  /** Optional: LiveKit details for SDK consumers that drive media. */
  livekitUrl?: string;
  livekitToken?: string;
  livekitRoom?: string;
  /** Identity the token was minted for (informational). */
  identity?: string;
  role?: ParticipantRole;
}

/** Caller-supplied function that mints (or refreshes) a token bundle. */
export type TokenProvider = (ctx: TokenProviderContext) => Promise<TokenBundle>;

export interface TokenProviderContext {
  /** Why the SDK is asking — useful for logging on the customer's side. */
  reason: 'initial' | 'refresh' | 'reconnect';
}

// ----------------------------------------------------------------------------
// Event map (forward-compatible — see Stability promise above).
// ----------------------------------------------------------------------------

export interface AuroraEventMap {
  /** Internal connection state changed. */
  'state:changed': { state: ConnectionState };

  /** Server has acknowledged the join; we're live. */
  connected: { sessionId: string; heartbeatMs?: number };

  /** Disconnected. `reason` is the Socket.IO reason verbatim. */
  disconnected: { reason: string; willReconnect: boolean };

  /** Auth refresh happened in the background; the next reconnect will use it. */
  'token:refreshed': { expiresAtMs: number };

  /** Another participant joined the room. */
  'participant:joined': { identity: string; role: ParticipantRole };

  /** A participant left. */
  'participant:left': { identity: string; reason: 'left' | 'disconnected' | 'kicked' };

  /** A chat message arrived. (Gateway emits these starting Phase 3.) */
  'chat:new': {
    messageId: string;
    identity: string;
    body: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  };

  /** A message was hidden by moderation. (Phase 3+.) */
  'chat:hidden': { messageId: string; actor: string };

  /** Coalesced reaction burst. (Phase 3+.) */
  'reaction:burst': { counts: Record<string, number> };

  /** Surface SDK-internal errors that don't kill the connection. */
  error: { code: string; message: string; cause?: unknown };
}

export type AuroraEventName = keyof AuroraEventMap;
export type AuroraEventPayload<E extends AuroraEventName> = AuroraEventMap[E];

export type Listener<E extends AuroraEventName> = (payload: AuroraEventPayload<E>) => void;

// ----------------------------------------------------------------------------
// Constructor options.
// ----------------------------------------------------------------------------

export interface AuroraRoomOptions {
  /** UUID of the Aurora room. */
  roomId: string;
  /**
   * Aurora API base. Used for token-provider HTTP calls AND for the WS
   * connect URL (Socket.IO is mounted on the same origin).
   * Examples:
   *   "http://localhost:3000"
   *   "https://api.aurora.io"
   */
  apiBase: string;
  /**
   * Either an inline token (the SDK will not refresh it) or a provider
   * (the SDK will call it for the initial token AND for refresh).
   */
  token?: string;
  tokenExpiresAtMs?: number;
  tokenProvider?: TokenProvider;
  /** Schedule refresh this many ms before expiry (default 30 s). */
  refreshLeadMs?: number;
  /** Heartbeat interval ms. Default 15000. The server overrides via `connected` ack. */
  heartbeatMs?: number;
  /** Auto-reconnect on disconnect (default true). */
  autoReconnect?: boolean;
  /** Maximum exponential backoff delay (default 30 s). */
  maxReconnectDelayMs?: number;
  /** Verbose logging via `console.debug` AND `window.__AURORA_DEBUG__`. */
  debug?: boolean;
}
