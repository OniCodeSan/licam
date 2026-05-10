#!/usr/bin/env bash
# Licam backup runner — pg_dump → MinIO → prune old.
#
# Modes:
#   backup.sh once      run a single backup, exit 0
#   backup.sh loop      install cron, run on the schedule, never exit
#
# Env:
#   DATABASE_URL          required
#   S3_ENDPOINT           required
#   S3_ACCESS_KEY         required
#   S3_SECRET_KEY         required
#   BACKUP_BUCKET         default: aurora-backups
#   BACKUP_KEEP_DAYS      default: 7
#   BACKUP_CRON           default: 17 3 * * *

set -euo pipefail

BUCKET="${BACKUP_BUCKET:-aurora-backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-7}"
ENDPOINT="${S3_ENDPOINT}"
ACCESS_KEY="${S3_ACCESS_KEY}"
SECRET_KEY="${S3_SECRET_KEY}"
DB_URL="${DATABASE_URL}"

cyan='\033[0;36m'; reset='\033[0m'
log() { printf "${cyan}[backup]${reset} %s\n" "$*"; }

ensure_bucket() {
  mc alias set licam "$ENDPOINT" "$ACCESS_KEY" "$SECRET_KEY" >/dev/null
  if ! mc ls "licam/$BUCKET" >/dev/null 2>&1; then
    log "creating bucket $BUCKET"
    mc mb -p "licam/$BUCKET"
  fi
}

once() {
  ensure_bucket
  ts=$(date -u +'%Y%m%dT%H%M%SZ')
  file="/tmp/backup-$ts.sql.gz"
  log "pg_dump → $file"
  pg_dump --format=custom --no-owner --no-privileges "$DB_URL" | gzip -c > "$file"
  size=$(stat -c%s "$file" 2>/dev/null || stat -f%z "$file")
  log "uploading ($size bytes) → $BUCKET/backup-$ts.sql.gz"
  mc cp "$file" "licam/$BUCKET/backup-$ts.sql.gz"
  rm -f "$file"

  log "pruning backups older than ${KEEP_DAYS}d"
  mc rm --recursive --force --older-than "${KEEP_DAYS}d" "licam/$BUCKET/" || true

  log "✓ backup complete"
}

loop() {
  cron_expr="${BACKUP_CRON:-17 3 * * *}"
  log "scheduling: $cron_expr (UTC)"
  # Write the crontab — runs `backup.sh once`.
  echo "$cron_expr /usr/local/bin/backup.sh once >> /var/log/backup.log 2>&1" > /etc/crontabs/root
  # Run one backup immediately so the bucket has something on first boot.
  once || log "initial backup failed (continuing)"
  # crond -f stays in foreground so docker tracks the process.
  exec crond -f -l 8
}

case "${1:-once}" in
  once) once ;;
  loop) loop ;;
  *) echo "usage: $0 once|loop"; exit 2 ;;
esac
