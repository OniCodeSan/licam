# Aurora integration starter kits

Drop-in starting points for the most common backend / runtime combinations. Each subdirectory is a tiny, self-contained example that shows the **two responsibilities** every Aurora integration owns:

1. **Mint short-lived embed tokens** server-side using your secret API key.
2. **Render the embed** in a browser, using either the iframe app or the SDK.

These are not finished applications. They're the smallest piece of code that actually connects your stack to Aurora.

| Folder                     | Use when                                              |
| -------------------------- | ----------------------------------------------------- |
| [`nextjs/`](nextjs/)       | Next.js (App Router) backend + React frontend         |
| [`react/`](react/)         | Plain React (Vite/CRA) with a separate token endpoint |
| [`express/`](express/)     | Express / Node backend exposing `/api/aurora/join`    |
| [`wordpress/`](wordpress/) | WordPress site + plain HTML embed                     |
| [`laravel/`](laravel/)     | Laravel controller minting tokens for blade templates |
| [`html/`](html/)           | Static HTML page using the iframe embed (no backend)  |

## How tokens flow

```
Your backend ──[ak_live_…]──▶ Aurora /v1/rooms/{id}/join-token ──▶ JoinTokenResponse
        │
        └── browser receives `embedToken` (≤5 min) and renders the iframe / SDK
```

The browser **never** sees `ak_live_…`. The integration kits show this division for each runtime.

## Local quickstart

```sh
# 1. Have an Aurora workspace + API key + a room id
make up
pnpm seed:demo

# 2. Pick an integration, follow its README. Most need just:
cd integrations/nextjs && pnpm install && pnpm dev
```
