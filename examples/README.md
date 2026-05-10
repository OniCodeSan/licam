# Aurora reference applications

Production-shaped, dependency-free demos that show how Aurora fits into real customer products. Each one runs as a static HTML file you can open with any local web server.

| Folder                                       | Use case                                            |
| -------------------------------------------- | --------------------------------------------------- |
| [`webinar/`](webinar/)                       | Embedded webinar with registration gate             |
| [`lms-classroom/`](lms-classroom/)           | Live classroom with raise-hand + teacher controls   |
| [`support-widget/`](support-widget/)         | Bottom-right support launcher with chat-only embed  |
| [`creator-livestream/`](creator-livestream/) | Branded creator page hosting a live stream + chat   |
| [`team-room/`](team-room/)                   | Operational team room — reconnect timeline + health |

The companion examples in [`docs/examples/`](../docs/examples/) cover smaller surface area (vanilla embed wiring, Node token mint, React quickstart). Use those when you need the protocol-level detail; use these to feel the product.

## Run any of them locally

Everything is in Docker — no host installs needed except Docker itself.

```sh
# 1. Start the full Aurora stack (api, worker, livekit, postgres, redis,
#    minio, embed app, examples server, webhook inspector).
make up

# 2. Seed a demo workspace + room. Writes .demo.json + prints a join URL.
pnpm seed:demo

# 3. Print the URLs you'll want
make demo

# 4. Optional: synthetic viewers + chat + reactions, in docker
make demo-activity ARGS="--viewers=10 --duration=180"
```

Then open any of:

- http://localhost:5180/webinar/?apiBase=…&roomId=…&embedToken=…
- http://localhost:5180/lms-classroom/?…&role=host _(teacher view)_
- http://localhost:5180/support-widget/?…
- http://localhost:5180/creator-livestream/?…

(Use the URL params printed by `pnpm seed:demo`.)

## What to evaluate

Each reference is a tiny, full integration — read the source. None pull a framework, bundler, or design system; everything that matters is visible in one file.

- **Token minting** — every example accepts URL params today. In production your backend mints `embedToken` from your stored API key. Look at [`docs/examples/node-mint-token.ts`](../docs/examples/node-mint-token.ts) for the pattern.
- **postMessage protocol** — the parent ↔ embed contract is documented in [`docs/architecture/02-websocket-lifecycle.md`](../docs/architecture/02-websocket-lifecycle.md). The reference apps demonstrate `aurora:configure` (down) and `aurora:state` / `aurora:event` (up).
- **Mobile + iframe quality** — try shrinking your browser window to phone width. Each example uses CSS `safe-area-inset-*` and reflows correctly. The launcher in `support-widget` becomes a full-screen sheet under 480px.
