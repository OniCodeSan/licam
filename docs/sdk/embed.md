# Hosted iframe embed

The fastest integration. No build step, no JS toolchain. Drop an `<iframe>` and pass it a join token.

## Quickstart

```html
<iframe
  src="https://embed.aurora.io/?apiBase=https://api.aurora.io&roomId=ROOM_UUID&embedToken=eyJ…&expiresAtMs=1731110400000"
  allow="autoplay; clipboard-read; clipboard-write"
  style="width: 100%; height: 100%; border: 0;"
></iframe>
```

URL params:

| Param          | Required | Notes                                                                    |
| -------------- | -------- | ------------------------------------------------------------------------ |
| `apiBase`      | yes      | Aurora API origin (e.g. `https://api.aurora.io`).                        |
| `roomId`       | yes      | UUID of the Aurora room.                                                 |
| `embedToken`   | yes      | Embed JWT minted by your backend via `POST /v1/rooms/:id/join-token`.    |
| `expiresAtMs`  | no       | Embed-token expiry; the iframe surfaces a reconnect overlay near expiry. |
| `livekitUrl`   | no       | Pass through if you want the embed to drive media in a future phase.     |
| `livekitToken` | no       | Same.                                                                    |

## postMessage protocol

If you'd rather configure the iframe at runtime (e.g. mint the token on the parent page), don't pass URL params and listen for the iframe's "ready" state, then send:

```js
iframe.contentWindow.postMessage(
  {
    v: 1,
    type: 'aurora:configure',
    payload: {
      apiBase: 'https://api.aurora.io',
      roomId: '…',
      embedToken: '…',
      expiresAtMs: Date.now() + 5 * 60 * 1000,
    },
  },
  'https://embed.aurora.io',
);
```

The iframe emits these messages back to the parent (use `event.data.type` to filter):

```ts
{ v: 1, type: 'aurora:state',  payload: { state, roomId } }
{ v: 1, type: 'aurora:event',  payload: { event, data } }
{ v: 1, type: 'aurora:error',  payload: { code, message } }
```

Parent commands you can send to the iframe:

```ts
{ type: 'aurora:configure',     payload: { apiBase, roomId, embedToken, expiresAtMs?, livekitUrl?, livekitToken? } }
{ type: 'aurora:disconnect' }
{ type: 'aurora:refresh-token', payload: { embedToken, expiresAtMs?, livekitToken?, livekitUrl?, livekitRoom? } }
```

Wire `aurora:refresh-token` from your backend's mint endpoint when the embed token is about to expire — that keeps long sessions and premium-room access valid without a hard reconnect cycle visible to the user.

## Layout + responsive

The embed honours iOS safe areas (`env(safe-area-inset-*)`) and shrinks responsively. Recommended container CSS:

```css
.aurora-embed {
  position: relative;
  width: 100%;
  /* 16:9 by default; pick what fits your layout */
  aspect-ratio: 16 / 9;
}
.aurora-embed iframe {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}
```

## Degraded states

| State          | UX                                                      |
| -------------- | ------------------------------------------------------- |
| `connecting`   | Spinner, "joining room…".                               |
| `connected`    | Live indicator + participant count.                     |
| `reconnecting` | Full-screen overlay: "Reconnecting…".                   |
| `disconnected` | Stays on screen with a "disconnected" indicator.        |
| `failed`       | Surfaces the error code; auto-reconnect remains active. |

## Bundle size

The embed currently builds to under 80 KB gzipped (vanilla TS + Socket.IO client; no React, no LiveKit in the core embed). If you fork the embed to add a media surface, expect the LiveKit client (~150 KB minified) to be the dominant size; consider a lazy-loaded chunk.

See [`docs/examples/iframe-embed.html`](../examples/iframe-embed.html) for a working parent-page example.
