# Production hardening

## Boot-time validation

Every service calls `loadEnv()` for type/shape checks. In production we additionally call `validateProductionEnv(env)` ([`packages/shared/src/production-env.ts`](../../packages/shared/src/production-env.ts)) which enforces:

| Check                                   | Level | Override                     |
| --------------------------------------- | ----- | ---------------------------- |
| `JWT_SECRET` ≥ 32 chars                 | error | —                            |
| `LIVEKIT_API_SECRET` ≥ 32               | error | —                            |
| `DATABASE_URL` has `sslmode=require`    | error | —                            |
| `LIVEKIT_URL` is `wss://` or `https://` | error | —                            |
| `REDIS_URL` is `rediss://`              | warn  | `ALLOW_INSECURE_REDIS=true`  |
| `S3_ENDPOINT` is `https://`             | warn  | `ALLOW_INSECURE_S3=true`     |
| `ADMIN_API_KEY` is set                  | warn  | leaving unset disables admin |

API and worker entrypoints abort on `error` issues. Set `ABORT_ON_PROD_WARN=true` to escalate warnings into hard failures.

## Secret rotation

All operator-managed secrets live in env vars (or your secret manager). Rotation policy:

| Secret               | Rotate every | Notes                                |
| -------------------- | ------------ | ------------------------------------ |
| `JWT_SECRET`         | 90 days      | requires overlap window (see below)  |
| `ADMIN_API_KEY`      | 30 days      | rotate immediately on staff offboard |
| `LIVEKIT_API_SECRET` | 90 days      | coordinate with LiveKit-side keys    |
| Webhook signing key  | 90 days      | per-endpoint; generated on creation  |

### JWT rotation with overlap

Tokens minted with the previous secret should remain valid until they expire (12h for sessions, ≤5min for embeds). The rollout pattern:

1. Mint a new secret (`pnpm tsx scripts/rotate-secrets.ts JWT_SECRET`).
2. Add it as `JWT_SECRET_NEXT` and let services read both during verification.
3. Wait for the longest-lived token TTL to elapse (12h).
4. Promote `JWT_SECRET_NEXT` to `JWT_SECRET`, drop the old one.

Phase 4 ships the helper but not the dual-secret reader; that's a Phase 5+ concern when rotation cadence accelerates.

### Admin key rotation

Single secret, no overlap concern: change the env value, restart the API. Customers using the operator console need the new value.

## Persistent volume strategy

The compose overlay declares three named volumes:

- `pgdata` — Postgres data directory
- `redisdata` — Redis AOF/RDB
- `miniodata` — MinIO objects

For backups, see [21-self-hosting](21-self-hosting.md). For migration to managed services, dump + restore Postgres, then point `DATABASE_URL` at the new host. MinIO data can be migrated with `mc mirror`.

## Logging

The bundled compose drives container logs through the json-file driver capped at 20MB × 5. For production, replace with a centralized log drain (Loki, ELK, Datadog) by changing the `logging` block. Aurora services log JSON via pino — no parsing needed.

## Health gates

Every service exposes:

- `/healthz` — process liveness (always 200 if the event loop is running)
- `/readyz` — readiness (returns 503 if Postgres/Redis/S3 are unreachable)

Compose healthchecks already wire these in; load balancers should target `/readyz` for routing decisions.

## Surface area review

Out of the box the production overlay only exposes:

- nginx :80 → 301 redirect (and ACME challenges)
- nginx :443 → API + realtime

Everything else (Postgres, Redis, MinIO console, LiveKit signaling, internal API port) is on the docker network only. Don't `expose` or publish ports for those services unless an operator explicitly needs to reach them, and prefer SSH port-forwarding over publishing.

## Failure modes worth noting

- **Clock skew** between API replicas breaks JWT verification (`iat`/`exp` checks) — run NTP.
- **Postgres disk full** — recordings bucket also lives on the same VM by default; the compose log driver caps help, but provision generously and alert at 70%.
- **Redis OOM** — sweeps + idempotency keys grow with traffic. Configure `maxmemory-policy allkeys-lru` for a soft fallback (already in `infrastructure/redis/redis.conf`).
