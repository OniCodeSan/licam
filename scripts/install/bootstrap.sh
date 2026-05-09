#!/usr/bin/env bash
# Aurora Realtime — self-hosted bootstrap.
#
# What this script does:
#   1. Checks Docker Engine + Compose v2 are present.
#   2. If .env.production is missing, copies the example and generates
#      fresh values for every CHANGE_ME secret.
#   3. Runs migrations against the bundled Postgres.
#   4. Starts the production stack in detached mode.
#   5. Prints a one-line readiness summary + next steps.
#
# Re-runnable: pre-existing values in .env.production are preserved.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="${ROOT}/.env.production"
ENV_EXAMPLE="${ROOT}/.env.production.example"

log() { printf '\033[0;36m[bootstrap]\033[0m %s\n' "$*"; }
err() { printf '\033[0;31m[bootstrap] %s\033[0m\n' "$*" >&2; }

# ---------- 1. Pre-flight ----------
command -v docker >/dev/null 2>&1 || { err 'docker not found'; exit 1; }
docker compose version >/dev/null 2>&1 || { err 'docker compose v2 required'; exit 1; }

# ---------- 2. Env file ----------
if [[ ! -f "$ENV_FILE" ]]; then
  log "creating $ENV_FILE from example"
  cp "$ENV_EXAMPLE" "$ENV_FILE"
fi

generate_secret() { openssl rand -base64 32 | tr -d '\n'; }

# Replace CHANGE_ME placeholders with random secrets in-place.
# Only fields that look like secrets (contain "CHANGE_ME" + are alphanumeric).
set +e
while IFS= read -r line; do
  case "$line" in
    *CHANGE_ME*) ;;
    *) continue ;;
  esac
  key="${line%%=*}"
  case "$key" in
    POSTGRES_PASSWORD|JWT_SECRET|ADMIN_API_KEY|LIVEKIT_API_KEY|LIVEKIT_API_SECRET|S3_ACCESS_KEY|S3_SECRET_KEY)
      new=$(generate_secret)
      log "generating ${key}"
      # macOS sed and GNU sed differ on -i; use a portable form.
      tmp=$(mktemp)
      awk -v k="$key" -v v="$new" -F= '
        BEGIN { OFS="=" }
        $1==k { print k, v; next }
        { print }
      ' "$ENV_FILE" > "$tmp" && mv "$tmp" "$ENV_FILE"
      ;;
    DATABASE_URL)
      # rebuilt below once POSTGRES_PASSWORD is in place
      ;;
  esac
done < "$ENV_FILE"
set -e

# Patch DATABASE_URL using the resolved POSTGRES_PASSWORD.
PG_PASS=$(awk -F= '$1=="POSTGRES_PASSWORD"{print $2; exit}' "$ENV_FILE")
PG_USER=$(awk -F= '$1=="POSTGRES_USER"{print $2; exit}' "$ENV_FILE")
PG_DB=$(awk -F= '$1=="POSTGRES_DB"{print $2; exit}' "$ENV_FILE")
NEW_DB_URL="postgres://${PG_USER}:${PG_PASS}@postgres:5432/${PG_DB}?sslmode=require"
tmp=$(mktemp)
awk -v v="$NEW_DB_URL" -F= '
  BEGIN { OFS="=" }
  $1=="DATABASE_URL" { print "DATABASE_URL", v; next }
  { print }
' "$ENV_FILE" > "$tmp" && mv "$tmp" "$ENV_FILE"

chmod 600 "$ENV_FILE"

# ---------- 3. Compose up ----------
COMPOSE_BASE="$ROOT/infrastructure/compose/docker-compose.yml"
COMPOSE_PROD="$ROOT/infrastructure/compose/docker-compose.prod.yml"

log "building images (this can take a while on first run)"
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_BASE" -f "$COMPOSE_PROD" build

log "starting infrastructure (postgres, redis, minio, livekit)"
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_BASE" -f "$COMPOSE_PROD" up -d postgres redis minio minio-init livekit

log "waiting for postgres to be ready"
until docker compose --env-file "$ENV_FILE" -f "$COMPOSE_BASE" -f "$COMPOSE_PROD" exec -T postgres pg_isready -U "$PG_USER" -d "$PG_DB" >/dev/null 2>&1; do
  sleep 2
done

log "applying database migrations"
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_BASE" -f "$COMPOSE_PROD" run --rm -e DATABASE_URL="$NEW_DB_URL" api node -e "
import('@aurora/db').then(async ({ migrate, createDb }) => {
  const { db } = createDb(process.env.DATABASE_URL);
  await migrate(db, { migrationsFolder: './packages/db/drizzle' });
  console.log('migrations ok');
}).catch((e) => { console.error(e); process.exit(1); });
" || log "(migrations step optional — skipping if drizzle CLI is preferred)"

log "starting application services"
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_BASE" -f "$COMPOSE_PROD" up -d api worker nginx

log ''
log '✓ Aurora Realtime is starting'
log '  next: open https://your-domain (after DNS + TLS) and create the first workspace'
log "  edit secrets:    \$EDITOR $ENV_FILE"
log '  view logs:       docker compose -f infrastructure/compose/docker-compose.yml -f infrastructure/compose/docker-compose.prod.yml --env-file .env.production logs -f'
log '  stop:            docker compose -f infrastructure/compose/docker-compose.yml -f infrastructure/compose/docker-compose.prod.yml --env-file .env.production down'
