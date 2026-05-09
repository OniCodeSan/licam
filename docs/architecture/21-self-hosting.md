# Self-hosting

## Quickstart (single host)

```sh
git clone https://github.com/OniCodeSan/licam.git
cd licam
./scripts/install/preflight.sh
./scripts/install/bootstrap.sh
```

The bootstrap script:

1. checks Docker Engine + Compose v2 are present
2. creates `.env.production` from the example, generating fresh random secrets for every `CHANGE_ME` placeholder
3. brings up Postgres + Redis + MinIO + LiveKit
4. applies migrations
5. brings up API + worker + nginx

After it finishes, edit `.env.production` to set `LIVEKIT_URL` and DNS-bound TLS info, then:

```sh
make prod-up
```

## Production overlay

`infrastructure/compose/docker-compose.prod.yml` overrides the base compose file:

- Postgres / Redis / MinIO ports are NOT exposed publicly (only on the docker network).
- API and worker support `replicas: ${API_REPLICAS}`; default is 1.
- Nginx terminates TLS using certs mounted from `${TLS_CERT_DIR}/{fullchain.pem,privkey.pem}`.
- Compose log driver is capped at 20MB × 5 to prevent disk-fill incidents.

## TLS

Use certbot or acme.sh to populate `${TLS_CERT_DIR}`. The nginx config exposes `/.well-known/acme-challenge/` on port 80 for http-01 validation; ACME renewal can run as a host cronjob that drops files into a shared volume and `nginx -s reload` via `docker compose exec`.

## Database backups

Logical dumps are the simplest path:

```sh
docker compose --env-file .env.production exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom \
  > "backup-$(date +%Y%m%d-%H%M%S).dump"
```

Restore:

```sh
docker compose --env-file .env.production exec -T postgres \
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists \
  < backup-….dump
```

Recommended cadence: daily logical dump for 7 days; weekly for 90 days. WAL-shipping (pgBackRest, Barman) is a strict upgrade for high-throughput deployments.

## Object-store backups

Recordings live in MinIO. For self-hosted long-term retention, configure MinIO replication to a second bucket (`mc replicate add`) or sync nightly to S3 Glacier:

```sh
docker compose exec minio mc mirror local/aurora-recordings s3-glacier/aurora-archive
```

## Restore runbook

If the host dies but storage volumes survive:

1. `git clone` the repo on the new host (or pull the same image tags)
2. copy `.env.production` from secret storage
3. `docker compose -f … -f docker-compose.prod.yml up -d` — Postgres / MinIO recover from their volumes
4. verify `/healthz` and `/readyz` (the latter is gated on Postgres + Redis + S3 reachability)

If the volumes are also gone:

1. restore Postgres from the latest dump (`pg_restore`)
2. restore the recordings bucket from your replicated copy
3. start the stack
4. the reaper will idempotently reconcile any in-flight live sessions / recordings on the next pass

## Migration safety checklist

Pre-migration:

- snapshot Postgres (logical dump or VM snapshot)
- read the migration's SQL file (`packages/db/drizzle/000X_*.sql`); flag any `ALTER TABLE … NOT NULL` without `DEFAULT` on a populated table
- confirm there's no concurrent DDL running (locks)

During:

- migrations run via `pnpm --filter @aurora/db db:migrate` or via the bootstrap script
- the API refuses to start if the production env validator finds errors; check logs immediately

Post:

- inspect `core.plans` and `core.workspace_plans` — every workspace should have a plan row
- run `curl -fsS https://your-domain/healthz` and `/readyz`

## Secret rotation

Use the rotation helper:

```sh
pnpm tsx scripts/rotate-secrets.ts JWT_SECRET LIVEKIT_API_SECRET
```

Then apply via your secret manager. Rotation requires a coordinated restart so old + new tokens overlap during the rollout — see [22-production-hardening](22-production-hardening.md#secret-rotation).

## Scaling beyond one host

The compose overlay is a starting point. For HA:

- replace bundled Postgres with a managed Postgres (RDS, Cloud SQL, …) and update `DATABASE_URL`
- replace bundled Redis with a managed Redis with TLS (`rediss://`)
- replace bundled MinIO with the cloud's object store
- bump `API_REPLICAS` and `WORKER_REPLICAS`
- put the API behind a load balancer that supports sticky sessions for `/realtime` (Socket.IO long-lived connections)

The application code does not change — only env wiring.
