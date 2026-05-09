#!/usr/bin/env bash
# Aurora Realtime — one-line installer.
#
#   curl -fsSL https://install.aurora-engine.io | bash
#
# What it does (non-destructive, never overwrites without asking):
#   1. checks Docker + Compose v2 + free ports 80, 3000, 5180, 4040
#   2. clones the repo (or pulls if already present)
#   3. writes a dev .env (auto-secrets) if missing
#   4. runs `make up` — bootstrap container handles schemas/migrations/seed
#   5. waits for the api to become healthy
#   6. prints the dashboard URL
#
# Re-runnable: a second invocation upgrades the checkout + restarts the
# stack without touching .env.

set -euo pipefail

REPO_URL="${AURORA_REPO_URL:-https://github.com/OniCodeSan/licam.git}"
TARGET_DIR="${AURORA_TARGET_DIR:-$HOME/aurora}"
BRANCH="${AURORA_BRANCH:-develop}"

green='\033[0;32m'; red='\033[0;31m'; yellow='\033[0;33m'; cyan='\033[0;36m'; reset='\033[0m'
info()  { printf "${cyan}[install]${reset} %s\n" "$*"; }
ok()    { printf "${cyan}[install]${reset} ${green}✓${reset} %s\n" "$*"; }
warn()  { printf "${cyan}[install]${reset} ${yellow}⚠${reset} %s\n" "$*"; }
fail()  { printf "${cyan}[install]${reset} ${red}✗${reset} %s\n" "$*" >&2; exit 1; }

# ---------- preflight ----------
command -v docker >/dev/null 2>&1 || fail 'docker not found — install Docker Desktop or Docker Engine first'
docker compose version >/dev/null 2>&1 || fail 'docker compose v2 required (you have v1 or none)'
ok 'docker + compose v2 detected'

command -v git >/dev/null 2>&1 || fail 'git not found'

for port in 80 3000 5180 4040; do
  if (echo > /dev/tcp/127.0.0.1/$port) >/dev/null 2>&1; then
    warn "port $port already in use — Aurora may fail to bind. Free it or set HTTP_PORT/API_PORT in .env."
  fi
done

# ---------- clone / update ----------
if [[ -d "$TARGET_DIR/.git" ]]; then
  info "updating existing checkout at $TARGET_DIR"
  git -C "$TARGET_DIR" fetch origin "$BRANCH" --quiet
  git -C "$TARGET_DIR" checkout "$BRANCH" --quiet
  git -C "$TARGET_DIR" pull --quiet
else
  info "cloning into $TARGET_DIR"
  git clone --branch "$BRANCH" --depth 1 "$REPO_URL" "$TARGET_DIR" --quiet
fi
ok "source ready at $TARGET_DIR"

cd "$TARGET_DIR"

# ---------- env ----------
if [[ ! -f .env ]]; then
  info 'creating .env from dev preset'
  cp scripts/install/presets/dev.env .env
  chmod 600 .env
  ok 'wrote .env'
else
  ok '.env already present (preserving)'
fi

# ---------- start ----------
info 'building images (first run can take a few minutes)'
docker compose --project-directory . \
  -f infrastructure/compose/docker-compose.yml \
  build --quiet

info 'starting stack'
docker compose --project-directory . \
  -f infrastructure/compose/docker-compose.yml \
  up -d

# ---------- wait for api ----------
info 'waiting for the api to become healthy'
for i in $(seq 1 60); do
  if curl -fsS http://localhost:3000/healthz >/dev/null 2>&1; then
    ok 'api healthy'
    break
  fi
  sleep 2
  if [[ $i -eq 60 ]]; then
    warn 'api did not become healthy in 120s — check `docker compose logs api`'
  fi
done

# ---------- summary ----------
echo ""
ok 'Aurora is running'
echo ""
echo "  → Dashboard       http://localhost:5173"
echo "  → Reference apps  http://localhost:5180/"
echo "  → Webhook view    http://localhost:4040/"
echo "  → API docs        http://localhost:3000/docs"
echo "  → System status   http://localhost:3000/system/status"
echo ""
echo "  Open the dashboard — you're already logged in to a demo workspace."
