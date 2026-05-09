# `@aurora/sdk-react`

Thin React layer on top of `@aurora/sdk-js`. Hooks are designed for **minimal rerenders** (state via `useSyncExternalStore`) and are **SSR-safe** (no `window` access at module scope, no connect during server render).

## Install

```bash
npm i @aurora/sdk-react @aurora/sdk-js react react-dom
# Optional, only if you'll use useMedia / MediaAdapter:
npm i livekit-client
```

## Provider + Room

```tsx
import { AuroraProvider, RealtimeRoom, useRoom, usePresence } from '@aurora/sdk-react';

const tokenProvider = async ({ reason }) => {
  const r = await fetch('/api/aurora/join', { method: 'POST', body: JSON.stringify({ roomId }) });
  const { embedToken, embedExpiresIn, livekitUrl, livekitToken } = await r.json();
  return {
    embedToken,
    embedExpiresAtMs: Date.now() + embedExpiresIn * 1000,
    livekitUrl,
    livekitToken,
  };
};

function App() {
  return (
    <AuroraProvider apiBase="https://api.aurora.io" tokenProvider={tokenProvider}>
      <RealtimeRoom roomId={roomId}>
        <RoomBody />
      </RealtimeRoom>
    </AuroraProvider>
  );
}

function RoomBody() {
  const { room, state } = useRoom();
  const participants = usePresence();
  const { messages, send } = useChat();
  const { counts, send: react } = useReactions();
  return (
    <div>
      <div>state: {state}</div>
      <div>{participants.length} present</div>
      <button onClick={() => react('fire')}>🔥 ({counts.fire ?? 0})</button>
      <button onClick={() => send('hello')}>say hi</button>
      <ul>
        {messages.map((m) => (
          <li key={m.messageId}>
            {m.identity}: {m.body}
          </li>
        ))}
      </ul>
    </div>
  );
}
```

`<RealtimeRoom>` accepts a render-prop too:

```tsx
<RealtimeRoom roomId={roomId}>
  {(state) => (state === 'connected' ? <RoomBody /> : <Spinner />)}
</RealtimeRoom>
```

## Hooks

| Hook                                         | Returns                       | Notes                                                                                                      |
| -------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `useRoom()`                                  | `{ room, state }`             | The underlying `AuroraRoom` + current connection state.                                                    |
| `usePresence()`                              | `PresenceParticipant[]`       | Tracks `participant:joined` / `:left`. Cleared on hard disconnect.                                         |
| `useChat({ maxMessages?, showOptimistic? })` | `{ messages, send }`          | Receives `chat:new`, removes on `chat:hidden`. Snapshot-reconciled. `send` is idempotent + reconnect-safe. |
| `useReactions()`                             | `{ counts, send }`            | Accumulates `reaction:burst`. `send(kind)` is fire-and-forget.                                             |
| `useModeration()`                            | `{ mute, hideMessage, kick }` | Server-side role enforcement (host / co_host / moderator).                                                 |
| `useMedia(lkRoom, opts)`                     | `void`                        | Wires a `livekit-client` Room into the AuroraRoom event surface (peer dep).                                |

Hooks must be called inside a `<RealtimeRoom>`. They throw a clear error otherwise.

## SSR

`<RealtimeRoom>` does not connect on the server. Hooks return their initial snapshot during the server render and re-hydrate on the client. No special `'use client'` boundary or Suspense scaffolding is required.

## Media

```tsx
import { Room } from 'livekit-client';
import { useMedia } from '@aurora/sdk-react';

function MyRoom({ livekitUrl, livekitToken }) {
  const lkRoom = useRef(new Room()).current;
  useMedia(lkRoom, { livekitUrl, livekitToken });
  return null; // your media UI here
}
```

The hook forwards LiveKit lifecycle events onto the AuroraRoom emitter (`media:connected`, `media:disconnected`, `track:published`, `participant:speaking`, …) so subscribers always go through one event surface.

Example app at [`docs/examples/react-app/`](../examples/react-app/).
