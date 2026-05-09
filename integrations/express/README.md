# Express starter

Single-file backend that exposes `/api/aurora/join` and serves a static index page that embeds Aurora.

## Run

```sh
pnpm install
AURORA_API_BASE=http://localhost:3000 AURORA_API_KEY=ak_live_… node server.mjs
# open http://localhost:8080
```

## Files

- [`server.mjs`](server.mjs) — Express server with auth + token mint
- [`public/index.html`](public/index.html) — page that calls `/api/aurora/join` and renders the iframe embed
