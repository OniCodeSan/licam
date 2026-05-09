#!/usr/bin/env bash
# Quick non-destructive readiness check for a self-hosted box.
# Run BEFORE bootstrap.sh on a fresh host.

set -euo pipefail

green='\033[0;32m'; red='\033[0;31m'; yellow='\033[0;33m'; reset='\033[0m'
ok()  { printf "${green}✓ %s${reset}\n" "$*"; }
warn(){ printf "${yellow}⚠ %s${reset}\n" "$*"; }
fail(){ printf "${red}✗ %s${reset}\n" "$*"; }

# Docker
if command -v docker >/dev/null 2>&1; then ok "docker present"; else fail "docker missing"; exit 1; fi
if docker compose version >/dev/null 2>&1; then ok "docker compose v2"; else fail "docker compose v2 required"; exit 1; fi

# Kernel resources — Postgres + Redis like generous limits.
if [[ "$(uname -s)" == "Linux" ]]; then
  open_files=$(ulimit -n)
  if (( open_files < 65535 )); then
    warn "ulimit -n is $open_files; recommend 65535+ for production load"
  else
    ok "ulimit -n = $open_files"
  fi
fi

# Disk
avail_kb=$(df -k . | awk 'NR==2{print $4}')
if (( avail_kb < 20 * 1024 * 1024 )); then
  warn "less than 20GB free in $(pwd) — recordings + Postgres will fill quickly"
else
  ok "disk space looks fine ($((avail_kb/1024/1024)) GB free)"
fi

# Open ports
for port in 80 443; do
  if (echo > /dev/tcp/127.0.0.1/$port) >/dev/null 2>&1; then
    warn "port $port is already in use"
  else
    ok "port $port available"
  fi
done

# Outbound connectivity (LiveKit cloud + npm)
if curl -fsS --max-time 5 https://livekit.io > /dev/null; then
  ok "outbound HTTPS reachable (livekit.io)"
else
  warn "outbound HTTPS to livekit.io failed — embed installs may not pull SDKs"
fi

ok "preflight complete — proceed with scripts/install/bootstrap.sh"
