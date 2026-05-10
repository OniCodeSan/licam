#!/usr/bin/env bash
# Push every Licam image to GHCR. Run from the repo root after building.
#
#   GITHUB_TOKEN=… ./scripts/deploy/publish-images.sh v0.7.0
#
# What gets pushed:
#   ghcr.io/onicodesan/aurora-api:<tag>
#   ghcr.io/onicodesan/aurora-worker:<tag>
#   ghcr.io/onicodesan/aurora-bootstrap:<tag>
#   ghcr.io/onicodesan/aurora-embed:<tag>
#   ghcr.io/onicodesan/aurora-dashboard:<tag>
#   ghcr.io/onicodesan/aurora-examples:<tag>
#   ghcr.io/onicodesan/aurora-devbox:<tag>
#   ghcr.io/onicodesan/licam-site:<tag>

set -euo pipefail

TAG="${1:-latest}"
NAMESPACE="${GHCR_NAMESPACE:-onicodesan}"
REGISTRY="ghcr.io/$NAMESPACE"

cyan='\033[0;36m'; reset='\033[0m'
log() { printf "${cyan}[publish]${reset} %s\n" "$*"; }

if [[ -z "${GITHUB_TOKEN:-}" ]]; then
  echo "GITHUB_TOKEN not set — set a personal access token with 'write:packages'."
  exit 2
fi

log "logging in to ghcr.io as $NAMESPACE"
echo "$GITHUB_TOKEN" | docker login ghcr.io -u "$NAMESPACE" --password-stdin

IMAGES=(
  "aurora/api"
  "aurora/worker"
  "aurora/bootstrap"
  "aurora/embed"
  "aurora/dashboard"
  "aurora/examples"
  "aurora/devbox"
  "licam/site"
)

for src in "${IMAGES[@]}"; do
  name="${src#*/}"
  prefix="${src%%/*}"
  dst="$REGISTRY/$prefix-$name:$TAG"

  if ! docker image inspect "$src:dev" >/dev/null 2>&1; then
    log "skipping $src (not built locally)"
    continue
  fi

  log "tag $src:dev → $dst"
  docker tag "$src:dev" "$dst"
  log "push $dst"
  docker push "$dst"
done

log "✓ pushed all locally-built images at tag $TAG"
