# Aurora reference applications

Production-shaped, dependency-free demos that show how Aurora fits into real customer products. Each one runs as a static HTML file you can open with any local web server.

| Folder                                       | Use case                                           |
| -------------------------------------------- | -------------------------------------------------- |
| [`webinar/`](webinar/)                       | Embedded webinar with registration gate            |
| [`lms-classroom/`](lms-classroom/)           | Live classroom with raise-hand + teacher controls  |
| [`support-widget/`](support-widget/)         | Bottom-right support launcher with chat-only embed |
| [`creator-livestream/`](creator-livestream/) | Branded creator page hosting a live stream + chat  |

The companion examples in [`docs/examples/`](../docs/examples/) cover smaller surface area (vanilla embed wiring, Node token mint, React quickstart). Use those when you need the protocol-level detail; use these to feel the product.

## Run any of them locally

```sh
# 1. Start the Aurora stack
make up

# 2. Seed a demo workspace + room and capture a join URL
pnpm seed:demo

# 3. Optional: spin up synthetic activity so the room feels populated
pnpm demo:activity

# 4. Open one of the reference pages with the seed params
#    (replace ROOM, TOKEN, EXP, APIBASE with the values printed by step 2)
open "examples/webinar/index.html?apiBase=http://localhost:3000&roomId=ROOM&embedToken=TOKEN&expiresAtMs=EXP"
```

You can serve any reference app over a real port (Aurora's CORS rules require a real origin in some cases):

```sh
cd examples/webinar
python3 -m http.server 5180
# then open http://localhost:5180/?apiBase=…&roomId=…&embedToken=…
```

## What to evaluate

Each reference is a tiny, full integration — read the source. None pull a framework, bundler, or design system; everything that matters is visible in one file.

- **Token minting** — every example accepts URL params today. In production your backend mints `embedToken` from your stored API key. Look at [`docs/examples/node-mint-token.ts`](../docs/examples/node-mint-token.ts) for the pattern.
- **postMessage protocol** — the parent ↔ embed contract is documented in [`docs/architecture/02-websocket-lifecycle.md`](../docs/architecture/02-websocket-lifecycle.md). The reference apps demonstrate `aurora:configure` (down) and `aurora:state` / `aurora:event` (up).
- **Mobile + iframe quality** — try shrinking your browser window to phone width. Each example uses CSS `safe-area-inset-*` and reflows correctly. The launcher in `support-widget` becomes a full-screen sheet under 480px.
