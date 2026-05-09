/**
 * Aurora embed ↔ parent postMessage protocol.
 *
 * Iframe → parent (events the customer's page can subscribe to):
 *   { type: 'aurora:state',  payload: { state, roomId } }
 *   { type: 'aurora:event',  payload: { event, data } }
 *   { type: 'aurora:error',  payload: { code, message } }
 *
 * Parent → iframe (commands the customer's page can issue):
 *   { type: 'aurora:configure',   payload: { embedToken, livekitUrl?, livekitToken?, livekitRoom?, expiresAtMs?, roomId, apiBase } }
 *   { type: 'aurora:disconnect' }
 *   { type: 'aurora:refresh-token', payload: { embedToken, expiresAtMs?, livekitToken?, livekitRoom?, livekitUrl? } }
 *
 * Versioning: every message carries `v: 1`. Future shapes bump `v`.
 *
 * Origin policy: customer pages are responsible for setting an explicit
 * targetOrigin when posting; we surface the parent's origin via
 * `aurora:state` so the customer can tighten its own listener.
 */

export const AURORA_PROTOCOL_VERSION = 1;

export interface OutgoingState {
  v: typeof AURORA_PROTOCOL_VERSION;
  type: 'aurora:state';
  payload: {
    state: string;
    roomId: string;
  };
}

export interface OutgoingEvent {
  v: typeof AURORA_PROTOCOL_VERSION;
  type: 'aurora:event';
  payload: {
    event: string;
    data: unknown;
  };
}

export interface OutgoingError {
  v: typeof AURORA_PROTOCOL_VERSION;
  type: 'aurora:error';
  payload: { code: string; message: string };
}

export type OutgoingMessage = OutgoingState | OutgoingEvent | OutgoingError;

export interface IncomingConfigure {
  v?: number;
  type: 'aurora:configure';
  payload: {
    apiBase: string;
    roomId: string;
    embedToken: string;
    expiresAtMs?: number;
    livekitUrl?: string;
    livekitToken?: string;
    livekitRoom?: string;
  };
}

export interface IncomingDisconnect {
  v?: number;
  type: 'aurora:disconnect';
}

export interface IncomingRefresh {
  v?: number;
  type: 'aurora:refresh-token';
  payload: {
    embedToken: string;
    expiresAtMs?: number;
    livekitToken?: string;
    livekitRoom?: string;
    livekitUrl?: string;
  };
}

export type IncomingMessage = IncomingConfigure | IncomingDisconnect | IncomingRefresh;

export function postToParent(msg: Omit<OutgoingMessage, 'v'>) {
  const target = window.parent;
  if (!target || target === window) return;
  target.postMessage({ v: AURORA_PROTOCOL_VERSION, ...msg }, '*');
}

/** Subscribe to incoming messages, filtering by our protocol shape. */
export function listenFromParent(handler: (msg: IncomingMessage) => void): () => void {
  const onMessage = (e: MessageEvent) => {
    const data = e.data as Partial<IncomingMessage>;
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
    if (!data.type.startsWith('aurora:')) return;
    handler(data as IncomingMessage);
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}
