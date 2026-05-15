# Licam Realtime

> **Embedded realtime infrastructure for business applications.**
>
> A complete realtime runtime: events, presence, chat, recordings, webhooks,
> replay, observability. Bundled media engine, bundled storage, bundled queue.
> One command to deploy.

<p>
  <a href="https://github.com/OniCodeSan/licam/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/OniCodeSan/licam/actions/workflows/ci.yml/badge.svg?branch=develop"></a>
  <img alt="license" src="https://img.shields.io/github/license/OniCodeSan/licam">
  <img alt="node" src="https://img.shields.io/badge/node-20+-informational">
  <img alt="status" src="https://img.shields.io/badge/status-pre--1.0-blue">
</p>

Licam is **not** a gaming platform, a Twitch clone, or a Discord clone. It's
the load-bearing piece you ship behind your product so customer sessions, live
operations, classroom interactions, and team collaboration have a contract.

---

## Quickstart

Requirements: Docker Engine 24+ (or Docker Desktop 4.22+). Nothing else.

```sh
git clone https://github.com/OniCodeSan/licam.git aurora && cd aurora
make up
# open http://localhost:5173  — auto-logged into a demo workspace
```

That's the install. The bootstrap container handles schemas + migrations +
bucket + plan catalog + demo seed on first boot.

What you get:

| URL                                   | Purpose                                 |
| ------------------------------------- | --------------------------------------- |
| <http://localhost:5173>               | Dashboard with onboarding wizard        |
| <http://localhost:5180>               | Reference apps (webinar, LMS, support…) |
| <http://localhost:5181>               | Marketing site + docs viewer            |
| <http://localhost:5175>               | Embed iframe app                        |
| <http://localhost:4040>               | Webhook inspector                       |
| <http://localhost:3000/system/status> | Subsystem health snapshot (JSON)        |
| <http://localhost:3000/admin/>        | Operator console                        |
| <http://localhost:3000/docs>          | OpenAPI documentation                   |

For the full plug-and-play story see
[`docs/portal/one-command-deploy.md`](docs/portal/one-command-deploy.md).

---

## What's inside

```
apps/
  api          Fastify control plane + Socket.IO realtime gateway
  worker       BullMQ + reaper + webhook delivery + usage aggregator
  bootstrap    One-shot init (schemas + migrations + bucket + seed)
  dashboard    React SPA: onboarding + 5 inspector pages + health beacon
  embed        iframe app with versioned postMessage protocol
  site         Marketing + docs site (React + Vite + Tailwind)
  examples → see examples/    5 reference apps
  loadtest          5 perf scenarios (steady, storm, fanout, mixed, endurance)
  loadtest-chaos    4 chaos scenarios (reconnect storm, redis restart, …)
  devbox            local webhook inspector + activity simulator
  viewer            Phase 1 test page

packages/
  shared           env, errors, events, idempotency, plans, entitlements
  auth-core        password hashing, JWT, API key parsing
  db               Drizzle schema + 5 migrations + event-store
  realtime-core    presence registry, batcher, throttle, ws-auth
  sdk-js           AuroraRoom, AuroraClient, TokenManager, AuroraError
  sdk-react        AuroraProvider, RealtimeRoom, useChat / usePresence / …

infrastructure/    Dockerfiles, compose overlays, caddy configs, init.sql
docs/              architecture (23) + portal + manifesto + articles + perf
examples/          5 production-shaped reference apps
integrations/      6 starter kits (Next, React, Express, HTML, WP, Laravel)
scripts/           seed-demo, doctor, support-bundle, install, deploy
```

---

## Three deployment modes, one codebase

| Mode            | What you run                                 |
| --------------- | -------------------------------------------- |
| **Cloud**       | api.licam.io. Aurora-managed.                |
| **Hybrid**      | Aurora control plane + your media + your S3. |
| **Self-hosted** | Full stack in your infra. `curl ⏵ install`.  |

See [`docs/architecture/18-deployment-modes.md`](docs/architecture/18-deployment-modes.md).

---

## Operational ops

```sh
make doctor              # subsystem healthcheck with remediation hints
make support-bundle      # zip a triage bundle (logs scrubbed)
make chaos ARGS="…"      # run a chaos scenario
make verify-phase8       # verify + chaos + doctor
make reset               # full clean slate (drops volumes + .demo.json)
make preset NAME=production    # swap .env to a preset
```

Healthy stack output:

```
Licam Runtime Doctor — 2026-05-15 14:22:01
  ✓ postgres reachable                3ms
  ✓ redis reachable                   1ms
  ✓ bundled media engine reachable    ws://livekit:7880
  ✓ workers healthy                   last heartbeat 2s ago
  ✓ replay operational                backlog 0
  ✓ event stream healthy              4ms
  ✓ recordings bucket healthy         aurora-recordings · 12 objects
all systems operational
```

---

## Tech stack

| Layer         | Choice                                                |
| ------------- | ----------------------------------------------------- |
| Monorepo      | pnpm workspaces + Turborepo                           |
| Language      | TypeScript (strict, ESM only)                         |
| API           | Fastify 5 + `fastify-type-provider-zod`               |
| DB            | Postgres 16 + Drizzle ORM (5 migrations)              |
| Bus + queue   | Redis 7 (Streams + BullMQ + Socket.IO adapter)        |
| Media         | LiveKit (bundled; replaceable with LiveKit Cloud)     |
| Storage       | S3-compatible (MinIO bundled)                         |
| Auth          | JWT (jose) + argon2id API keys                        |
| Reverse proxy | Caddy (auto-HTTPS in prod)                            |
| Frontend      | React 18 + Vite + Tailwind                            |
| Observ.       | pino structured logs + prom-client + `/system/status` |
| Containers    | Docker Compose                                        |

---

## Documentation

| Where                                                    | What                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| [`docs/portal/`](docs/portal/)                           | Quickstart, troubleshooting, recovery, public-demo            |
| [`docs/architecture/`](docs/architecture/) (23 files)    | Internals — event lifecycle, WS lifecycle, queues…            |
| [`docs/manifesto/`](docs/manifesto/)                     | The 9 runtime principles                                      |
| [`docs/articles/`](docs/articles/)                       | Why-replayability / embedded-first / runtime-vs-framework / … |
| [`docs/sdk/`](docs/sdk/)                                 | `@aurora/sdk-js` and `@aurora/sdk-react` references           |
| [`docs/performance/`](docs/performance/)                 | Runtime limits, sizing, tuning, baseline benchmarks           |
| [`docs/commercial/`](docs/commercial/)                   | Positioning, ICP, deployment comparison                       |
| [`docs/roadmap.md`](docs/roadmap.md)                     | What's next + what we're saying no to                         |
| [`docs/runtime-changelog.md`](docs/runtime-changelog.md) | Operational behaviour changes per phase                       |

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [PR template](.github/PULL_REQUEST_TEMPLATE.md).

## Security

See [SECURITY.md](SECURITY.md) — don't open public issues for vulnerabilities.

## License

[MIT](LICENSE). Use it. Fork it. Self-host it.
