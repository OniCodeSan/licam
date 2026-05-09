# `@aurora/sdk-js`

Framework-agnostic browser SDK. Tree-shakeable; tiny core; LiveKit kept optional.

## Install

```bash
npm i @aurora/sdk-js
# or, for CDN consumers, drop:
# <script src="https://unpkg.com/@aurora/sdk-js"></script>   →  window.AuroraRealtime
```

## API surface

```ts
import { AuroraRoom, type TokenBundle } from '@aurora/sdk-js';
```

### `new AuroraRoom(options)`

```ts
const room = new AuroraRoom({
  apiBase: 'https://api.aurora.io',
  roomId: '11111111-1111-1111-1111-111111111111',

  // Either provide a token directly:
  token: 'eyJhbGciOi…',
  tokenExpiresAtMs: Date.now() + 5 * 60 * 1000,

  // ...or a provider that the SDK will call for refresh:
  tokenProvider: async ({ reason }) => {
    // your backend returns the join-token response
    const r = await fetch('/api/aurora/join', {
      method: 'POST',
      body: JSON.stringify({ roomId, identity }),
    });
    const { embedToken, embedExpiresIn, livekitUrl, livekitToken } = await r.json();
    return {
      embedToken,
      embedExpiresAtMs: Date.now() + embedExpiresIn * 1000,
      livekitUrl,
      livekitToken,
    };
  },

  refreshLeadMs: 30_000, // default 30 s
  heartbeatMs: 15_000, // server overrides via `connected` ack
  autoReconnect: true, // default true
  debug: false, // verbose console.debug
});

await room.connect();
```

### Events (typed)

```ts
room.on('connected', ({ sessionId }) => …);
room.on('disconnected', ({ reason, willReconnect }) => …);
room.on('participant:joined', ({ identity, role }) => …);
room.on('participant:left', ({ identity, reason }) => …);
room.on('chat:new', ({ messageId, identity, body, metadata }) => …);   // Phase 3+
room.on('chat:hidden', ({ messageId, actor }) => …);                   // Phase 3+
room.on('reaction:burst', ({ counts }) => …);                          // Phase 3+
room.on('token:refreshed', ({ expiresAtMs }) => …);
room.on('error', ({ code, message, cause }) => …);
room.on('state:changed', ({ state }) => …);     // 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'failed'
```

`room.on()` returns an unsubscribe function. `room.once()` and `room.off()` exist too.

### Lifecycle

```ts
await room.connect(); // resolves once the server emits `connected`
room.disconnect(); // clean disconnect; viewer.left { reason: 'left' } on the server
room.destroy(); // permanent shutdown; releases timers + listeners
room.state; // current ConnectionState
```

### Reconnect behaviour

- Auto-reconnect with exponential backoff (250 ms → `maxReconnectDelayMs`, default 30 s).
- Each reconnect re-acquires a token via `tokenProvider({ reason: 'reconnect' })`.
- Caller-initiated disconnects (`room.disconnect()` / `room.destroy()`) never reconnect.
- A new `connectionId` is issued by the server per reconnect. Multi-device / reconnects coexist via `(session_id, connection_id)` uniqueness.

### Token lifecycle

The `TokenManager` schedules a refresh `refreshLeadMs` before the current bundle expires:

1. Refresh fires → `tokenProvider({ reason: 'refresh' })` → `token:refreshed` event.
2. Concurrent acquires (e.g. connect racing with the timer) coalesce into one provider call.
3. Provider failures don't tear down the connection — the SDK retries on the next reconnect.

## Debug mode

Either `new AuroraRoom({ debug: true })` or `window.__AURORA_DEBUG__ = true`. Each instance also registers itself at `window.__AURORA_INSTANCES__['room:<id>']` so you can poke at it from devtools.

## CDN usage

```html
<script src="https://unpkg.com/@aurora/sdk-js"></script>
<script>
  const room = new AuroraRealtime.AuroraRoom({
    apiBase: 'https://api.aurora.io',
    roomId: '…',
    token: '…',
  });
  room.on('connected', () => console.log('joined'));
  room.connect();
</script>
```

## What's NOT in Phase 2

- Outbound `room.sendChat(body)` / `room.sendReaction(kind)` — gateway accepts these starting Phase 3.
- LiveKit media wiring — bring your own `livekit-client` import, or wait for `@aurora/sdk-js/media` (Phase 2.5).

See the [examples](../examples/) for end-to-end working integrations.
