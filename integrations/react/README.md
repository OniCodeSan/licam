# React (Vite) starter

Plain React frontend that posts to YOUR backend (Express, Rails, anything) for token mint, then uses `@aurora/sdk-react` to render the room.

## Files

- [`src/App.tsx`](src/App.tsx) — single-page app
- [`src/mintToken.ts`](src/mintToken.ts) — fetch wrapper around your backend mint route
- [`.env.example`](.env.example) — `VITE_AURORA_API_BASE` etc.

## Run

```sh
pnpm install
cp .env.example .env
pnpm dev
```

The backend is up to you. The simplest pairing is the `express/` starter in this repo — it exposes `/api/aurora/join` on `:8080`.
