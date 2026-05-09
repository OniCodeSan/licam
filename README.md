# Aurora Realtime

> **Embedded realtime infrastructure for business applications.**
>
> A complete realtime runtime: events, presence, chat, recordings, webhooks,
> replay, observability. Bundled media engine, bundled storage, bundled queue.
> One command to deploy.

Aurora is **not** a gaming platform, a Twitch clone, or a Discord clone. It's
the load-bearing piece you ship behind your product so customer sessions, live
operations, classroom interactions, and team collaboration have a contract.

```sh
git clone https://github.com/OniCodeSan/licam.git aurora && cd aurora
make up
# open http://localhost:5173 — already logged into a demo workspace
```

Three deployment modes, one codebase: see [docs/architecture/18-deployment-modes.md](docs/architecture/18-deployment-modes.md). Full plug-and-play story in [docs/portal/one-command-deploy.md](docs/portal/one-command-deploy.md).

---

## Quickstart (Phase 1)

> Full end-to-end room join flow ships in Phase 1. The runbook is in
> [docs/architecture/09-room-join-flow.md](docs/architecture/09-room-join-flow.md).
> Open the viewer test page at <http://localhost:5174> with the join-token
> response baked into the URL params.

## Quickstart (Phase 0)

Requirements: Docker Desktop ≥ 4.22 (macOS) or Docker Engine ≥ 24 (Linux/WSL2). Nothing else needs to be installed on the host — no Node, no Postgres, no Redis.

```bash
# 1. Configure environment
cp .env.example .env

# 2. Boot the full stack (api, worker, postgres, redis, livekit, minio, nginx, dashboards)
make up

# 3. Apply database migrations
make migrate

# 4. Verify the API is healthy
curl http://localhost:3000/healthz       # liveness
curl http://localhost:3000/readyz        # readiness (db + redis)

# 5. Try the auth skeleton
curl -X POST http://localhost:3000/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{
    "email": "you@example.com",
    "password": "supersecure-12chars",
    "workspaceSlug": "demo",
    "workspaceName": "Demo Workspace"
  }'
```

Tear down: `make down` (preserves volumes) or `make clean` (drops volumes).

### Optional: pretty local domains

Add to `/etc/hosts`:

```
127.0.0.1 api.aurora.local dashboard.aurora.local viewer.aurora.local embed.aurora.local
```

Then nginx routes:

| URL                           | Service                              |
| ----------------------------- | ------------------------------------ |
| http://api.aurora.local       | API                                  |
| http://dashboard.aurora.local | Dashboard                            |
| http://viewer.aurora.local    | Viewer                               |
| http://embed.aurora.local     | Embed                                |
| http://localhost:9001         | MinIO console (admin/admin via .env) |

---

## Repository layout

```
licam/                              # canonical Aurora Realtime monorepo
├── apps/
│   ├── api/                        # Fastify control plane (REST + future WS gateway)
│   ├── worker/                     # BullMQ + Redis Streams consumers
│   ├── dashboard/                  # React + Vite (creator + developer dashboard)
│   ├── viewer/                     # React + Vite (standalone viewer)
│   └── embed/                      # Minimal iframe embed
│
├── packages/
│   ├── shared/                     # zod env validator, event contracts, errors, logger
│   ├── db/                         # Drizzle schema + migrations + typed client
│   ├── auth-core/                  # JWT, password hashing, API keys, RBAC
│   ├── realtime-core/              # (Phase 2+) LiveKit + Socket.IO glue
│   ├── sdk-js/                     # (Phase 5) framework-agnostic browser SDK
│   ├── sdk-react/                  # (Phase 5) <RealtimeRoom/>, hooks
│   └── ui/                         # (Phase 1+) Tailwind component library
│
├── infrastructure/
│   ├── compose/                    # docker-compose.yml + dev override
│   ├── docker/                     # multi-stage Dockerfiles (dev + prod targets)
│   ├── nginx/                      # reverse proxy
│   ├── livekit/                    # livekit.yaml
│   ├── postgres/                   # init.sql (extensions + schemas)
│   └── redis/                      # redis.conf
│
└── docs/architecture/              # Architecture decision records
```

---

## Available `make` targets

| Target                          | Effect                                 |
| ------------------------------- | -------------------------------------- |
| `make up`                       | Start the stack (detached).            |
| `make down`                     | Stop the stack.                        |
| `make logs`                     | Tail all logs.                         |
| `make logs SERVICE=api`         | Tail one service.                      |
| `make migrate`                  | Apply Drizzle migrations.              |
| `make db-generate`              | Regenerate migrations from the schema. |
| `make db-studio`                | Launch Drizzle Studio.                 |
| `make psql`                     | Open psql in the postgres container.   |
| `make redis-cli`                | Open redis-cli.                        |
| `make exec SERVICE=api CMD="…"` | Run an arbitrary command.              |
| `make clean`                    | Stop and **drop** volumes.             |
| `make nuke`                     | `clean` + prune Docker images.         |

---

## Tech stack

| Layer       | Choice                                                |
| ----------- | ----------------------------------------------------- |
| Monorepo    | pnpm workspaces + Turborepo                           |
| Language    | TypeScript (strict, ESM only)                         |
| API         | Fastify 5 + `@fastify/type-provider-zod`              |
| DB          | Postgres 16 + Drizzle ORM                             |
| Cache + Bus | Redis 7 (BullMQ + Streams + Socket.IO adapter)        |
| Media       | LiveKit (SFU, recording, TURN/STUN)                   |
| Storage     | S3-compatible (MinIO locally)                         |
| Auth        | JWT (jose) + argon2id-hashed API keys                 |
| Frontend    | React 18 + Vite + Tailwind + Zustand + TanStack Query |
| Observ.     | pino structured logs + request IDs + readiness probes |
| Containers  | Docker Compose (dev) → Kubernetes (Phase 7)           |

---

## Environment files

| File                      | Purpose                                                     |
| ------------------------- | ----------------------------------------------------------- |
| `.env.example`            | Committed template for local development.                   |
| `.env`                    | Local dev — copy from `.env.example`. **Never commit.**     |
| `.env.local.example`      | Optional per-developer override template.                   |
| `.env.staging.example`    | Staging template — real values live in the secret store.    |
| `.env.production.example` | Production template — real values live in the secret store. |

Validation runs on startup via `loadEnv()` (in `@aurora/shared`) — a single missing var fails fast with a readable error.

---

## Phase 0 success checklist

- [x] `docker compose up` boots the full stack
- [x] Postgres + Redis healthchecks pass
- [x] LiveKit reachable on `ws://livekit:7880`
- [x] MinIO bucket `aurora-recordings` is auto-created
- [x] `pnpm db:migrate` applies the initial Drizzle migration
- [x] API exposes `/healthz` (liveness) and `/readyz` (readiness with DB + Redis checks)
- [x] `/v1/auth/register` and `/v1/auth/login` work end-to-end
- [x] Structured logs with request IDs
- [x] Graceful shutdown on SIGINT/SIGTERM
- [x] Hot reload inside containers for api, worker, dashboard, viewer, embed
- [x] Strict TypeScript, ESM only across the monorepo

---

## What lands in later phases

| Phase | Scope                                                              |
| ----- | ------------------------------------------------------------------ |
| 1     | Workspaces / projects / API keys CRUD, rooms domain, dashboard MVP |
| 2     | LiveKit token mint, webhook handler, viewer joins live rooms       |
| 3     | Socket.IO chat / presence / reactions, basic moderation            |
| 4     | Recordings (LiveKit egress), customer webhooks with signing + DLQ  |
| 5     | `sdk-js`, `sdk-react`, hosted iframe embed, public docs            |
| 6     | Analytics rollup workers, dashboard charts, event explorer         |
| 7     | Helm chart, RLS hardening, SSO, self-hosted enterprise installer   |

See [`docs/architecture/`](docs/architecture/) for the full technical architecture.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for branch strategy and commit conventions.
