#!/usr/bin/env bash
# Licam Runtime Doctor.
#
# Pretty-prints the state of every subsystem by hitting /system/status
# and translating it into ops-friendly language. Read it like a Grafana
# dashboard collapsed into one screen.
#
# Used by: `make doctor`. Safe to run as often as you want — it only
# performs HTTP GETs.

set -euo pipefail

API_BASE="${LICAM_API_BASE:-http://localhost:3000}"

green='\033[0;32m'; red='\033[0;31m'; yellow='\033[0;33m'
cyan='\033[0;36m'; dim='\033[2m'; bold='\033[1m'; reset='\033[0m'

ok()   { printf "  ${green}✓${reset} %-38s ${dim}%s${reset}\n" "$1" "${2:-}"; }
warn() { printf "  ${yellow}⚠${reset} %-38s ${yellow}%s${reset}\n" "$1" "${2:-}"; }
fail() { printf "  ${red}✗${reset} %-38s ${red}%s${reset}\n" "$1" "${2:-}"; }
hint() { printf "    ${dim}→ %s${reset}\n" "$1"; }

# Pre-flight: is the api up?
if ! curl -fsS --max-time 3 "$API_BASE/healthz" >/dev/null 2>&1; then
  printf "${red}✗ api unreachable at %s${reset}\n" "$API_BASE"
  hint "make up                        bring the stack up"
  hint "make logs SERVICE=api          see why the api isn't responding"
  exit 1
fi

JSON=$(curl -fsS --max-time 5 "$API_BASE/system/status")
if ! command -v jq >/dev/null 2>&1; then
  printf "${yellow}⚠ jq not installed — printing raw JSON${reset}\n"
  printf '%s\n' "$JSON"
  exit 0
fi

ts=$(date '+%Y-%m-%d %H:%M:%S')
overall=$(printf '%s' "$JSON" | jq -r '.status')
version=$(printf '%s' "$JSON" | jq -r '.version')
uptime=$(printf '%s' "$JSON" | jq -r '.uptimeSeconds')

printf "\n${bold}${cyan}Licam Runtime Doctor${reset}  ${dim}— $ts${reset}\n"
printf "${dim}runtime $version · uptime ${uptime}s · overall ${overall}${reset}\n\n"

# Per-subsystem rendering. We translate the JSON statuses into human lines
# and tack remediation hints on for known failure modes.
render() {
  local name="$1"
  local status; status=$(printf '%s' "$JSON" | jq -r ".checks.$name.status // \"missing\"")
  local detail; detail=$(printf '%s' "$JSON" | jq -r ".checks.$name.detail // empty")
  local latency; latency=$(printf '%s' "$JSON" | jq -r ".checks.$name.latencyMs // empty")
  local meta; meta=$(printf '%s' "$JSON" | jq -c ".checks.$name.meta // {}")
  local extra=""
  case "$name" in
    postgres|redis|events) [[ -n "$latency" ]] && extra="${latency}ms" ;;
    minio) extra=$(printf '%s' "$meta" | jq -r '.bucket // empty') ;;
    livekit) extra=$(printf '%s' "$meta" | jq -r '.url // empty') ;;
    worker)
      local age; age=$(printf '%s' "$meta" | jq -r '.lastHeartbeatMs // empty')
      [[ -n "$age" ]] && extra="last heartbeat $((age/1000))s ago"
      ;;
    websockets) extra=$(printf '%s' "$meta" | jq -r '"\(.active) active · \(.reconnectsLast60s)/60s reconnects"') ;;
    rooms) extra=$(printf '%s' "$meta" | jq -r '"\(.active) active · churn \(.churnLast5m)/5m"') ;;
    memory) extra=$(printf '%s' "$meta" | jq -r '"rss \(.rssMb)MB · heap \(.heapUsedMb)MB"') ;;
    webhooks)
      local pending dlq
      pending=$(printf '%s' "$meta" | jq -r '.pending // 0')
      dlq=$(printf '%s' "$meta" | jq -r '.dlq // 0')
      extra="pending $pending · dlq $dlq"
      ;;
    replay) extra=$(printf '%s' "$meta" | jq -r '"backlog \(.backlog)"') ;;
  esac
  case "$status" in
    ok) ok "$name" "$extra" ;;
    degraded) warn "$name" "${detail:-$extra}" ;;
    down) fail "$name" "${detail:-$extra}" ;;
    *) fail "$name" "missing from /system/status" ;;
  esac
}

for sub in postgres redis livekit minio worker events webhooks websockets replay rooms memory; do
  render "$sub"
done

# Surface remediation hints for the common operational issues.
dlq=$(printf '%s' "$JSON" | jq -r '.checks.webhooks.meta.dlq // 0')
if [[ "$dlq" -gt 0 ]]; then
  echo
  warn "webhook DLQ contains $dlq failed deliveries" ""
  hint "make support-bundle                      capture state for triage"
  hint "curl -X POST $API_BASE/v1/admin/deliveries/<id>/retry  re-enqueue manually"
fi

age=$(printf '%s' "$JSON" | jq -r '.checks.worker.meta.lastHeartbeatMs // 0')
if [[ "$age" -gt 60000 ]]; then
  echo
  warn "worker heartbeat is $((age/1000))s old" ""
  hint "make logs SERVICE=worker                see why the worker isn't beating"
fi

backlog=$(printf '%s' "$JSON" | jq -r '.checks.replay.meta.backlog // 0')
if [[ "$backlog" -gt 100 ]]; then
  echo
  warn "replay backlog is $backlog events" ""
  hint "watch make doctor                       monitor drain rate"
fi

echo
case "$overall" in
  ok)       printf "${green}all systems operational${reset}\n" ;;
  degraded) printf "${yellow}degraded — see warnings above${reset}\n" ;;
  down)     printf "${red}runtime is down${reset}\n"; exit 2 ;;
esac
