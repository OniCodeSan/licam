# Quickstart

> Goal: a working room embedded in your product in under 5 minutes.

## 0. Run the stack locally

Everything is in Docker. No host installs except Docker itself.

```sh
git clone https://github.com/OniCodeSan/licam.git aurora
cd aurora
make up           # api, worker, postgres, redis, livekit, minio,
                  # embed (5175), reference apps (5180), inspector (4040)
make migrate      # apply database migrations
pnpm seed:demo    # creates a workspace, project, API key, and room
make demo         # prints the URLs you'll want to open
```

Optional: synthetic activity so the room feels populated —

```sh
make demo-activity ARGS="--viewers=10 --duration=180"
```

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

For local dev, the webhook inspector is part of the docker stack and runs at <http://localhost:4040>. Configure an endpoint that uses the docker-network hostname so the API container can reach it:

```sh
curl -X POST http://localhost:3000/v1/projects/$PROJECT_ID/webhooks \
  -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"url":"http://inspector:4040/hook","events":["*"]}'
```

Then open <http://localhost:4040> on the host to watch deliveries arrive live (signature status, headers, parsed body).

## 4. Production

Before shipping:

- [`docs/architecture/22-production-hardening.md`](../architecture/22-production-hardening.md) — env validation, secret rotation, surface area
- [`docs/architecture/21-self-hosting.md`](../architecture/21-self-hosting.md) — backups, restore, scaling
- [`docs/architecture/19-plans-and-entitlements.md`](../architecture/19-plans-and-entitlements.md) — plan + quota model

For Aurora Cloud (managed), the same SDK + token mint flow works against `https://api.aurora.io` — only the URL changes.
