#!/usr/bin/env bash
# Run on the public-demo VM. Idempotent: re-runnable to upgrade.
#
#   ./scripts/deploy/bootstrap-public-host.sh
#
# Pre-reqs on the host:
#   - Ubuntu 22.04 / Debian 12 / RHEL 9
#   - Docker Engine 24+
#   - DNS records pointing licam.io / demo.licam.io / etc. at this VM

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="$ROOT/.env"
COMPOSE_BASE="$ROOT/infrastructure/compose/docker-compose.yml"
COMPOSE_PUBLIC="$ROOT/infrastructure/compose/docker-compose.public.yml"

cyan='\033[0;36m'; green='\033[0;32m'; red='\033[0;31m'; reset='\033[0m'
log()  { printf "${cyan}[deploy]${reset} %s\n" "$*"; }
ok()   { printf "${cyan}[deploy]${reset} ${green}✓${reset} %s\n" "$*"; }
fail() { printf "${cyan}[deploy]${reset} ${red}✗${reset} %s\n" "$*" >&2; exit 1; }

# ---------- preflight ----------
command -v docker >/dev/null 2>&1 || fail 'docker not installed'
docker compose version >/dev/null 2>&1 || fail 'docker compose v2 required'

# ---------- env ----------
if [[ ! -f "$ENV_FILE" ]]; then
  log "copying production preset to .env (edit before re-running if needed)"
  cp "$ROOT/scripts/install/presets/production.env" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi

# Required for the public deploy:
for key in AURORA_DOMAIN ACME_EMAIL JWT_SECRET ADMIN_API_KEY; do
  if ! grep -qE "^${key}=" "$ENV_FILE" || grep -qE "^${key}=CHANGE_ME" "$ENV_FILE"; then
    fail "$key is missing or unset in $ENV_FILE"
  fi
done
ok "env file looks complete"

# ---------- pull (or build locally) ----------
if [[ "${LICAM_PULL:-true}" == "true" ]]; then
  log "pulling images from registry"
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_BASE" -f "$COMPOSE_PUBLIC" pull
else
  log "building images locally (LICAM_PULL=false)"
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_BASE" -f "$COMPOSE_PUBLIC" build
fi

# ---------- up ----------
log "bringing up the public stack"
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_BASE" -f "$COMPOSE_PUBLIC" up -d

# ---------- wait for health ----------
log "waiting for the api to become healthy (up to 120s)"
for i in $(seq 1 60); do
  if docker compose --env-file "$ENV_FILE" -f "$COMPOSE_BASE" -f "$COMPOSE_PUBLIC" \
        exec -T api wget -qO- http://localhost:3000/healthz >/dev/null 2>&1; then
    ok 'api healthy'
    break
  fi
  sleep 2
done

# ---------- summary ----------
DOMAIN=$(grep -E '^AURORA_DOMAIN=' "$ENV_FILE" | cut -d= -f2)
echo
ok 'deployment complete'
echo
echo "  → marketing      https://${DOMAIN}"
echo "  → dashboard      https://demo.${DOMAIN}"
echo "  → api            https://api.${DOMAIN}"
echo "  → status         https://status.${DOMAIN}/system/status"
echo
echo "  Logs:  docker compose --env-file .env -f infrastructure/compose/docker-compose.yml \\"
echo "                    -f infrastructure/compose/docker-compose.public.yml logs -f"
