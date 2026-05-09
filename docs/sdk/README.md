# Aurora Realtime SDKs

Three integration paths, ordered by ease of integration.

| Path                                                | Build time   | When to pick                     |
| --------------------------------------------------- | ------------ | -------------------------------- |
| **iframe embed**                                    | < 1 minute   | Drop-in widget, no JS toolchain. |
| **Vanilla JS SDK** ([`@aurora/sdk-js`](sdk-js.md))  | < 10 minutes | Custom UI, framework-agnostic.   |
| **React SDK** ([`@aurora/sdk-react`](sdk-react.md)) | < 10 minutes | React or Next.js apps.           |

All three rely on the same backend flow: your server mints a short-lived embed token via `POST /v1/rooms/:id/join-token`, then the browser uses that token to connect. The mint endpoint is the only thing that touches your secret API key.

```
┌─────────────┐  POST /v1/rooms/:id/join-token   ┌──────────────┐
│  your app   │ ───────────────────────────────▶ │  Aurora API  │
│  backend    │       X-API-Key: ak_live_…       │              │
│             │ ◀─────────────────────────────── │              │
└─────┬───────┘   { embedToken, livekitToken }   └──────────────┘
      │
      │  embedToken (short-lived JWT, audience = room:<id>)
      ▼
 ┌─────────────────┐ WSS                ┌─────────────────────┐
 │ browser (SDK or │ ─────────────────▶ │ Aurora /realtime    │
 │ iframe)         │ ◀───────────────── │ + LiveKit (media)   │
 └─────────────────┘                    └─────────────────────┘
```

## Quickstart (10-minute integration)

1. **Boot the stack** if you haven't already:
   ```bash
   make up && make migrate
   ```
2. **Seed a demo workspace + room + ready-to-use tokens**:
   ```bash
   pnpm seed:demo
   ```
   This prints a viewer test URL and an embed URL with everything pre-filled. Copy either into your browser to verify the join flow end-to-end.
3. **Pick your integration path**:
   - **iframe embed**: [`embed.md`](embed.md) — paste an `<iframe>` tag.
   - **Vanilla JS**: [`sdk-js.md`](sdk-js.md) — `new AuroraRoom(...)` then `.connect()`.
   - **React**: [`sdk-react.md`](sdk-react.md) — `<AuroraProvider><RealtimeRoom>...`.

Examples for each live in [`docs/examples/`](../examples/).

## Stability promise

- **Event names are stable.** New events are additive; existing ones never get renamed without a major version bump.
- **Optional fields may appear** in event payloads or token bundles. Don't assume the absence of a field is meaningful.
- **`window.__AURORA_DEBUG__ = true`** flips on verbose `console.debug` logging in any of the SDKs. Safe to ship in production behind a feature flag.

## Bundle size targets

- `@aurora/sdk-js` — under 35 KB gzipped (core + Socket.IO client). Verify with `pnpm --filter @aurora/sdk-js build` and check `dist/index.global.js` after gzip.
- `apps/embed` (hosted iframe) — under 80 KB gzipped. Vanilla, no React; LiveKit kept out of the core bundle.
- `@aurora/sdk-react` — under 5 KB additive over `@aurora/sdk-js` (it's only hooks + provider).
