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

  /** A chat message arrived. */
  'chat:new': {
    messageId: string;
    identity: string;
    body: string;
    metadata: Record<string, unknown>;
    createdAt: string;
    /**
     * True if this is a local optimistic emission. The same messageId
     * arrives later from the server; consumers should reconcile.
     * (Subscribers can ignore optimistic events safely if they don't
     * want optimistic UI.)
     */
    optimistic?: boolean;
    /** Set on optimistic events; matches the SDK-supplied clientMessageId. */
    clientMessageId?: string;
  };

  /** A message was hidden by moderation. */
  'chat:hidden': { messageId: string; actor: string };

  /**
   * Acknowledgement that an optimistic chat message was confirmed (or
   * rejected) by the server. Carries the canonical messageId so the UI
   * can replace the optimistic placeholder.
   */
  'chat:ack': {
    clientMessageId: string;
    messageId?: string;
    status: 'confirmed' | 'rejected' | 'duplicate';
    error?: { error: string; message: string };
  };

  /** Coalesced reaction burst from the server. */
  'reaction:burst': { counts: Record<string, number> };

  /** Initial / reconnect snapshot of room state. */
  'room:snapshot': {
    v: 1;
    participants: Array<{ identity: string; role: string }>;
    recentMessages: Array<{
      messageId: string;
      identity: string;
      body: string;
      metadata: Record<string, unknown>;
      status: 'visible' | 'hidden' | 'deleted';
      createdAt: string;
    }>;
  };

  /** A participant was muted. */
  'user:muted': { identity: string; actor: string; reason?: string };

  // ---------- Media events (forwarded from MediaAdapter when wired) ----------
  'media:connected': { livekitRoom: string };
  'media:disconnected': { reason: string };
  'media:reconnecting': Record<string, never>;
  'media:failed': { reason: string };
  'track:published': { identity: string; trackSid: string; kind: 'audio' | 'video' | 'data' };
  'track:unpublished': { identity: string; trackSid: string; kind: 'audio' | 'video' | 'data' };
  'participant:speaking': { identity: string; speaking: boolean };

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
