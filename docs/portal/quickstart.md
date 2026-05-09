# Quickstart

> Goal: a working room embedded in your product in under 5 minutes.

## 0. Run the stack locally

```sh
git clone https://github.com/OniCodeSan/licam.git aurora
cd aurora
make up           # docker compose: postgres, redis, livekit, minio, api, worker
make migrate      # apply database migrations
pnpm seed:demo    # creates a workspace, project, API key, and room
```

The seed script writes `.demo.json` and prints two URLs you can paste into a browser.

## 1. Mint an embed token from your backend

Whichever language your backend speaks, the call is:

```http
POST /v1/rooms/{roomId}/join-token
X-API-Key: ak_live_…
Content-Type: application/json

{ "identity": "alice", "role": "viewer", "ttlSeconds": 300 }
```

Response (the part you forward to the browser):

```json
{
  "embedToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.…",
  "embedExpiresIn": 300,
  "livekitUrl": "wss://livekit.your-domain.com",
  "livekitToken": "…",
  "roomId": "…",
  "sessionId": "…",
  "identity": "alice",
  "role": "viewer"
}
```

Pick a starter to skip the boilerplate: [`integrations/`](../../integrations/).

## 2. Render the embed

Two options.

**Option A — iframe** (no SDK, no build step):

```html
<iframe
  src="https://embed.your-aurora.io/?apiBase=…&roomId=…&embedToken=…&expiresAtMs=…&livekitUrl=…&livekitToken=…"
  allow="autoplay; clipboard-read"
  style="width:100%;aspect-ratio:16/9;border:0"
></iframe>
```

**Option B — SDK** (own the UI):

```ts
import { AuroraRoom } from '@aurora/sdk-js';

const room = new AuroraRoom({
  apiBase: 'https://api.your-aurora.io',
  roomId,
  token: embedToken,
  tokenExpiresAtMs: Date.now() + embedExpiresIn * 1000,
  autoReconnect: true,
});

room.on('chat:new', (msg) => console.log(msg));
room.on('participant:joined', (p) => console.log('joined', p.identity));
await room.connect();
```

React: [`@aurora/sdk-react`](../sdk/sdk-react.md) — `<AuroraProvider>` + `useChat()` / `usePresence()`.

## 3. Subscribe to webhooks

Aurora emits signed webhooks for every important event (live.started, viewer.joined, recording.completed). Configure an endpoint:

```http
POST /v1/projects/{projectId}/webhooks
X-API-Key: ak_live_…

{ "url": "https://you.example/aurora", "events": ["*"] }
```

Verify the signature using `scripts/verify-webhook.ts` as a reference (or any HMAC-SHA256 library — the algorithm matches Stripe's).

For local dev, use the bundled webhook inspector:

```sh
pnpm demo:inspector  # http://localhost:4040
```

Point your endpoint at `http://host.docker.internal:4040/hook` from the dockerised Aurora and watch deliveries arrive in real time.

## 4. Production

Before shipping:

- [`docs/architecture/22-production-hardening.md`](../architecture/22-production-hardening.md) — env validation, secret rotation, surface area
- [`docs/architecture/21-self-hosting.md`](../architecture/21-self-hosting.md) — backups, restore, scaling
- [`docs/architecture/19-plans-and-entitlements.md`](../architecture/19-plans-and-entitlements.md) — plan + quota model

For Aurora Cloud (managed), the same SDK + token mint flow works against `https://api.aurora.io` — only the URL changes.
