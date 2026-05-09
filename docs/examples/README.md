# Aurora Realtime — examples

| Example      | Path                                       | What it shows                                              |
| ------------ | ------------------------------------------ | ---------------------------------------------------------- |
| Vanilla HTML | [`vanilla-html.html`](vanilla-html.html)   | `<script>` from CDN, `new AuroraRealtime.AuroraRoom(...)`. |
| iframe embed | [`iframe-embed.html`](iframe-embed.html)   | Parent page configures the hosted embed via `postMessage`. |
| React app    | [`react-app/`](react-app/)                 | `<AuroraProvider>` + `<RealtimeRoom>` + hooks.             |
| Node mint    | [`node-mint-token.ts`](node-mint-token.ts) | Backend example for `POST /v1/rooms/:id/join-token`.       |

## Quickest path: `pnpm seed:demo`

`pnpm seed:demo` (run from the repo root once `make up && make migrate` is green) registers a demo workspace, issues a project + API key, creates a room, and **prints two ready-to-paste URLs**:

- `viewer test URL` — the apps/viewer test page (operator surface).
- `embed test URL` — the apps/embed iframe with the join-token in URL params.

Either link will join you to a live room in seconds.

## Running the React example locally

```bash
pnpm seed:demo                      # prints a viewer URL
pnpm --filter @aurora/example-react-app dev
# Browser opens http://localhost:5180/?apiBase=…&roomId=…&embedToken=…
```

## Token lifecycle in your own backend

Your customer-facing backend mints embed tokens by calling Aurora with your secret API key:

```ts
const r = await fetch('https://api.aurora.io/v1/rooms/' + roomId + '/join-token', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': process.env.AURORA_API_KEY!, // server-side ONLY
  },
  body: JSON.stringify({ identity, role: 'viewer', ttlSeconds: 300 }),
});
const tokens = await r.json();
return tokens; // { embedToken, embedExpiresIn, livekitUrl, livekitToken, … }
```

Hand `tokens` to the browser; the SDK / iframe takes it from there.
