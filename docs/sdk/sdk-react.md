# `@aurora/sdk-react`

Thin React layer on top of `@aurora/sdk-js`. Hooks are designed for **minimal rerenders** (state via `useSyncExternalStore`) and are **SSR-safe** (no `window` access at module scope, no connect during server render).

## Install

```bash
npm i @aurora/sdk-react @aurora/sdk-js react react-dom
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
  return (
    <div>
      <div>state: {state}</div>
      <div>{participants.length} present</div>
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

| Hook                        | Returns                 | Notes                                                              |
| --------------------------- | ----------------------- | ------------------------------------------------------------------ |
| `useRoom()`                 | `{ room, state }`       | The underlying `AuroraRoom` + current connection state.            |
| `usePresence()`             | `PresenceParticipant[]` | Tracks `participant:joined` / `:left`. Cleared on hard disconnect. |
| `useChat({ maxMessages? })` | `ChatMessage[]`         | Phase 3+: receives `chat:new` / removes on `chat:hidden`.          |
| `useReactions()`            | `Record<kind, count>`   | Phase 3+: accumulates `reaction:burst`.                            |

Hooks must be called inside a `<RealtimeRoom>`. They throw a clear error otherwise.

## SSR

`<RealtimeRoom>` does not connect on the server. Hooks return their initial snapshot during the server render and re-hydrate on the client. No special `'use client'` boundary or Suspense scaffolding is required.

## What's NOT in Phase 2

- `room.sendChat()` / `room.sendReaction()` — gateway accepts these starting Phase 3, the React hooks will expose them then.
- A `<MediaRoom>` component for LiveKit — Phase 2.5.

Example app at [`docs/examples/react-app/`](../examples/react-app/).
