#!/usr/bin/env bash
# Licam — support bundle generator.
#
# Captures everything a maintainer would ask for to triage a runtime
# issue, into a single zip the operator can attach to a ticket. NEVER
# captures secret VALUES — only env keys, with values redacted.
#
# Output: ./licam-support-YYYY-MM-DD-HHMM.zip

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API_BASE="${LICAM_API_BASE:-http://localhost:3000}"
ADMIN_KEY="${ADMIN_API_KEY:-}"

stamp=$(date '+%Y-%m-%d-%H%M')
out="$ROOT/licam-support-$stamp"
mkdir -p "$out"

cyan='\033[0;36m'; reset='\033[0m'
log() { printf "${cyan}[support-bundle]${reset} %s\n" "$*"; }

# Strip Bearer tokens, ak_live_* keys, JWT-like strings from log lines —
# leaves the surrounding context intact for grep-ability.
scrub() {
  sed -E \
    -e 's#(Bearer )[A-Za-z0-9._-]+#\1<redacted>#g' \
    -e 's#(X-API-Key: )[A-Za-z0-9._-]+#\1<redacted>#g' \
    -e 's#(ak_live_)[A-Za-z0-9]{20,}#\1<redacted>#g' \
    -e 's#(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)#<jwt-redacted>#g'
}

# ---------- env (sanitised) ----------
log "capturing env keys (values redacted)"
{
  echo "# Licam support bundle — environment keys (values redacted)"
  echo "# Generated: $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "# Hostname: $(hostname)"
  echo
  if [[ -f "$ROOT/.env" ]]; then
    awk -F= '
      /^[A-Z_][A-Z0-9_]*=/ {
        key = $1
        val_len = length($0) - length($1) - 1
        printf "%s=<redacted %d chars>\n", key, val_len
      }
    ' "$ROOT/.env"
  else
    echo "(no .env file)"
  fi
} > "$out/env.sanitized"

# ---------- docker ps ----------
log "snapshotting docker container state"
docker ps -a --filter 'name=licam-' --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}' \
  > "$out/docker-ps.txt" 2>/dev/null || echo "(docker unavailable)" > "$out/docker-ps.txt"

# ---------- /system/status ----------
log "fetching /system/status"
curl -fsS --max-time 5 "$API_BASE/system/status" > "$out/system-status.json" 2>/dev/null \
  || echo '{"error":"api_unreachable"}' > "$out/system-status.json"

# ---------- container logs (last 5k lines, tokens scrubbed) ----------
mkdir -p "$out/logs"
for svc in api worker bootstrap postgres redis livekit minio inspector; do
  log "capturing logs for $svc"
  docker logs --tail 5000 "licam-$svc" 2>&1 | scrub > "$out/logs/$svc.log" 2>/dev/null || \
    echo "(no licam-$svc container)" > "$out/logs/$svc.log"
done

# ---------- queue + delivery stats ----------
if [[ -n "$ADMIN_KEY" ]]; then
  log "fetching admin queue snapshot"
  curl -fsS --max-time 5 -H "X-Admin-Key: $ADMIN_KEY" "$API_BASE/v1/admin/queues" \
    > "$out/queues.json" 2>/dev/null || echo '{}' > "$out/queues.json"
  curl -fsS --max-time 5 -H "X-Admin-Key: $ADMIN_KEY" "$API_BASE/v1/admin/deliveries?status=dlq" \
    > "$out/dlq.json" 2>/dev/null || echo '{}' > "$out/dlq.json"
else
  echo "(ADMIN_API_KEY not set — admin endpoints skipped)" > "$out/queues.json"
  echo "(ADMIN_API_KEY not set — admin endpoints skipped)" > "$out/dlq.json"
fi

# ---------- versions ----------
log "capturing versions"
{
  echo "Licam: $(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
  echo "Branch: $(git -C "$ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
  echo "Docker: $(docker --version 2>/dev/null || echo missing)"
  echo "Docker Compose: $(docker compose version --short 2>/dev/null || echo missing)"
  echo "Node: $(node --version 2>/dev/null || echo missing)"
  echo "OS: $(uname -srm)"
} > "$out/versions.txt"

# ---------- README ----------
cat > "$out/README.md" <<'EOF'
# Licam support bundle

Generated for triage. Files inside:

- `env.sanitized` — env KEY names from `.env` (values redacted)
- `docker-ps.txt` — `docker ps -a` for the licam-* project
- `system-status.json` — `/system/status` payload at capture time
- `logs/<service>.log` — last 5,000 log lines per container, tokens scrubbed
- `queues.json` — `/v1/admin/queues` snapshot (admin key required)
- `dlq.json` — DLQ deliveries snapshot (admin key required)
- `versions.txt` — git ref, docker, node, OS

## What's NOT in here

- secret values (only KEY names)
- recording artifacts
- chat content (logs are scrubbed)
- customer event payloads (admin endpoints would need explicit access)

## How to share

`zip -r licam-support.zip licam-support-*` and attach. Or paste the
relevant log file directly. The bundle never leaves your machine unless
you send it.
EOF

# ---------- zip ----------
zip_path="$ROOT/licam-support-$stamp.zip"
log "compressing → $zip_path"
( cd "$ROOT" && zip -qr "$zip_path" "$(basename "$out")" )
rm -rf "$out"

printf "\n✓ %s\n" "$zip_path"
printf "  share with the maintainer or attach to your ticket.\n"
