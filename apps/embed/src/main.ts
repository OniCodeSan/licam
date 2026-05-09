/**
 * Aurora embed entrypoint.
 *
 * The embed accepts its config from one of two sources, in this order:
 *   1. URL query: ?apiBase=…&roomId=…&embedToken=…&expiresAtMs=…
 *   2. postMessage: { type: 'aurora:configure', payload: {...} }
 *
 * Either path drives an AuroraRoom. Connection state changes and forwarded
 * room events flow back to the parent via postMessage. Customer pages can
 * also send commands (disconnect, refresh-token) via postMessage.
 */
import {
  AuroraRoom,
  type AuroraEventName,
  type ConnectionState,
  type TokenBundle,
} from '@aurora/sdk-js';
import { listenFromParent, postToParent } from './postmessage.js';

const FORWARDED_EVENTS: AuroraEventName[] = [
  'connected',
  'disconnected',
  'participant:joined',
  'participant:left',
  'chat:new',
  'chat:hidden',
  'reaction:burst',
  'token:refreshed',
  'error',
];

const els = {
  state: document.getElementById('state')!,
  dot: document.getElementById('dot')!,
  room: document.getElementById('room')!,
  count: document.getElementById('count')!,
  hint: document.getElementById('hint')!,
  reconnect: document.getElementById('reconnect')!,
  reconnectDetail: document.getElementById('reconnect-detail')!,
  skeleton: document.getElementById('skeleton')!,
  tokenWarning: document.getElementById('token-warning')!,
  degraded: document.getElementById('degraded')!,
};

/**
 * Token-expiry watcher.
 *
 * We give the parent a 60-second heads-up before the token expires; that's
 * enough time to round-trip a fresh mint via the customer backend. The
 * parent responds with `aurora:refresh-token` and we apply it transparently.
 */
const TOKEN_WARN_MS = 60_000;
let tokenExpiryTimer: number | null = null;

function scheduleTokenExpiry(expiresAtMs: number, onWarning: () => void): void {
  if (tokenExpiryTimer !== null) clearTimeout(tokenExpiryTimer);
  const fireAt = expiresAtMs - TOKEN_WARN_MS;
  const delay = Math.max(0, fireAt - Date.now());
  tokenExpiryTimer = window.setTimeout(onWarning, delay);
}

/**
 * Iframe-resize protocol.
 *
 * Customer pages may want to auto-grow their container. We post the
 * panel's clientHeight whenever it changes (debounced). Parents that
 * don't care can simply ignore the message.
 */
function watchResize(): () => void {
  const panel = document.getElementById('panel');
  if (!panel || typeof ResizeObserver === 'undefined') return () => {};
  let lastW = -1;
  let lastH = -1;
  let raf = 0;
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const w = panel.clientWidth;
      const h = panel.clientHeight;
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      postToParent({ type: 'aurora:resize', payload: { width: w, height: h } });
    });
  });
  ro.observe(panel);
  return () => {
    ro.disconnect();
    cancelAnimationFrame(raf);
  };
}

let room: AuroraRoom | null = null;
let participantCount = 0;
let pendingTokenBundle: TokenBundle | null = null;

function readQueryConfig() {
  const u = new URL(window.location.href);
  const get = (k: string) => u.searchParams.get(k) ?? '';
  return {
    apiBase: get('apiBase'),
    roomId: get('roomId'),
    embedToken: get('embedToken'),
    expiresAtMs: Number(get('expiresAtMs')) || undefined,
    livekitUrl: get('livekitUrl') || undefined,
    livekitToken: get('livekitToken') || undefined,
    livekitRoom: get('livekitRoom') || undefined,
  };
}

function start(config: {
  apiBase: string;
  roomId: string;
  embedToken: string;
  expiresAtMs?: number;
  livekitUrl?: string;
  livekitToken?: string;
  livekitRoom?: string;
}) {
  if (!config.apiBase || !config.roomId || !config.embedToken) return;
  if (room) {
    room.destroy();
    room = null;
    participantCount = 0;
  }

  els.room.textContent = config.roomId;
  pendingTokenBundle = {
    embedToken: config.embedToken,
    embedExpiresAtMs: config.expiresAtMs ?? Date.now() + 5 * 60 * 1000,
    livekitUrl: config.livekitUrl,
    livekitToken: config.livekitToken,
    livekitRoom: config.livekitRoom,
  };

  room = new AuroraRoom({
    roomId: config.roomId,
    apiBase: config.apiBase,
    token: config.embedToken,
    tokenExpiresAtMs: config.expiresAtMs,
    // tokenProvider: parent provides refreshes via postMessage; the SDK's
    // built-in scheduler is bypassed because we don't have a stable HTTP
    // refresh endpoint inside the iframe.
    autoReconnect: true,
  });

  room.on('state:changed', ({ state }) => renderState(state, config.roomId));
  room.on('participant:joined', () => {
    participantCount += 1;
    els.count.textContent = String(participantCount);
  });
  room.on('participant:left', () => {
    participantCount = Math.max(0, participantCount - 1);
    els.count.textContent = String(participantCount);
  });

  for (const evt of FORWARDED_EVENTS) {
    room.on(evt, (data) => {
      postToParent({ type: 'aurora:event', payload: { event: evt, data } });
    });
  }

  void room.connect().catch((err: Error) => {
    postToParent({
      type: 'aurora:error',
      payload: { code: 'connect_failed', message: err.message },
    });
  });
  els.hint.textContent = '';
  els.skeleton.classList.add('hidden');
  els.tokenWarning.classList.remove('visible');

  const expiresAtMs = pendingTokenBundle.embedExpiresAtMs;
  scheduleTokenExpiry(expiresAtMs, () => {
    const remaining = Math.max(0, expiresAtMs - Date.now());
    els.tokenWarning.textContent = `Token expires in ${Math.round(remaining / 1000)}s — refreshing…`;
    els.tokenWarning.classList.add('visible');
    postToParent({
      type: 'aurora:token-expiring',
      payload: { expiresAtMs, remainingMs: remaining },
    });
  });
}

function renderState(state: ConnectionState, roomId: string) {
  els.state.textContent = state;
  els.dot.className =
    'dot ' +
    (state === 'connected'
      ? 'ok'
      : state === 'reconnecting'
        ? 'warn'
        : state === 'failed' || state === 'disconnected'
          ? 'err'
          : '');
  els.reconnect.classList.toggle('visible', state === 'reconnecting');
  els.reconnectDetail.textContent =
    state === 'reconnecting' ? 'Holding the room state — back in a moment.' : '';
  postToParent({ type: 'aurora:state', payload: { state, roomId } });
}

// 1. Try URL params first.
const queryConfig = readQueryConfig();
if (queryConfig.apiBase && queryConfig.roomId && queryConfig.embedToken) {
  start(queryConfig);
}

// 2. Listen for postMessage commands.
listenFromParent((msg) => {
  if (msg.type === 'aurora:configure') {
    start(msg.payload);
  } else if (msg.type === 'aurora:disconnect') {
    if (room) {
      room.destroy();
      room = null;
      participantCount = 0;
      els.count.textContent = '0';
      renderState('disconnected', els.room.textContent ?? '');
    }
  } else if (msg.type === 'aurora:command') {
    // Generic command channel — parents can fire reactions / chat / disconnect
    // without holding the SDK themselves.
    if (!room) return;
    switch (msg.payload.command) {
      case 'reaction':
        if (msg.payload.kind) room.sendReaction(msg.payload.kind);
        break;
      case 'chat':
        if (msg.payload.body) {
          void room.sendChat(msg.payload.body, {
            clientMessageId: msg.payload.clientMessageId,
          });
        }
        break;
      case 'disconnect':
        room.destroy();
        room = null;
        participantCount = 0;
        els.count.textContent = '0';
        renderState('disconnected', els.room.textContent ?? '');
        break;
      case 'reconnect':
        if (pendingTokenBundle && queryConfig.apiBase && queryConfig.roomId) {
          room.destroy();
          start({
            apiBase: queryConfig.apiBase,
            roomId: queryConfig.roomId,
            embedToken: pendingTokenBundle.embedToken,
            expiresAtMs: pendingTokenBundle.embedExpiresAtMs,
            livekitToken: pendingTokenBundle.livekitToken,
            livekitUrl: pendingTokenBundle.livekitUrl,
            livekitRoom: pendingTokenBundle.livekitRoom,
          });
        }
        break;
    }
  } else if (msg.type === 'aurora:refresh-token') {
    if (pendingTokenBundle) {
      pendingTokenBundle = {
        ...pendingTokenBundle,
        embedToken: msg.payload.embedToken,
        embedExpiresAtMs: msg.payload.expiresAtMs ?? Date.now() + 5 * 60 * 1000,
        livekitToken: msg.payload.livekitToken ?? pendingTokenBundle.livekitToken,
        livekitUrl: msg.payload.livekitUrl ?? pendingTokenBundle.livekitUrl,
        livekitRoom: msg.payload.livekitRoom ?? pendingTokenBundle.livekitRoom,
      };
      // The SDK's own reconnect path will pick up the new token via the
      // tokenProvider on the next reconnect. For a pure-postMessage refresh
      // we trigger a manual reconnect cycle.
      if (room) {
        room.destroy();
        start({
          apiBase: queryConfig.apiBase,
          roomId: queryConfig.roomId,
          embedToken: pendingTokenBundle.embedToken,
          expiresAtMs: pendingTokenBundle.embedExpiresAtMs,
          livekitToken: pendingTokenBundle.livekitToken,
          livekitUrl: pendingTokenBundle.livekitUrl,
          livekitRoom: pendingTokenBundle.livekitRoom,
        });
      }
    }
  }
});

// Tell the parent we're ready to receive `aurora:configure` if needed.
postToParent({ type: 'aurora:state', payload: { state: 'idle', roomId: queryConfig.roomId } });

// Wait for actual config before hiding the skeleton; if config is in URL,
// `start()` will hide it itself.
if (!queryConfig.embedToken) {
  // Allow the spinner to dwell briefly so the parent's iframe doesn't
  // flash empty content during the round-trip.
  setTimeout(() => {
    if (!room) els.skeleton.classList.remove('hidden');
  }, 0);
}

watchResize();
