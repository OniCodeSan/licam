# Next.js (App Router) starter

Mint embed tokens from a Route Handler, embed via React.

## Files

- [`app/api/aurora/join/route.ts`](app/api/aurora/join/route.ts) — server-only token mint
- [`app/room/[id]/page.tsx`](app/room/[id]/page.tsx) — page that fetches a token + renders the embed
- [`.env.local.example`](.env.local.example) — required environment

## Run

```sh
pnpm install
cp .env.local.example .env.local   # fill in AURORA_API_KEY + AURORA_API_BASE
pnpm dev
# open http://localhost:3000/room/$ROOM_ID
```

## What's not here

- Auth — wire your existing session/JWT system into `route.ts` before allowing token mint.
- Origin allowlist — production embeds should pin `embedOrigin` to your hosted Aurora embed.
- Loading states / error pages — expand the `page.tsx` to taste.
