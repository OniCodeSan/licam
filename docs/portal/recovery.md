# Recovery runbook

Two scenarios: the host died but the data volumes survived (90% of incidents), or the data is also gone (the other 10%). Both are runbooks, not procedures-on-vibes.

## A. Host died, volumes intact

This is the easy case. The Docker volumes (`pgdata`, `redisdata`, `miniodata`) live in `/var/lib/docker/volumes/` on the host. If the host's filesystem is fine and only the runtime is broken, restart it:

```sh
cd /opt/aurora
git pull origin develop
make down
docker volume ls --filter 'name=licam_'    # confirm volumes are still there
make up
make doctor
```

The bootstrap container reapplies any pending migrations idempotently. Existing data is untouched. Expect `make doctor` to be green within 60s.

## B. Volumes also gone

Restoring from the off-host backup. Assumes `licam-backup` was running and uploading to MinIO / S3.

### B.1 Restore Postgres

```sh
# 1. Pull the latest dump from the backup bucket
mc alias set licam $S3_ENDPOINT $S3_ACCESS_KEY $S3_SECRET_KEY
mc ls licam/aurora-backups/                                    # find the dump you want
mc cp licam/aurora-backups/backup-20260510T031700Z.sql.gz .
gunzip backup-20260510T031700Z.sql.gz

# 2. Bring up only postgres (so we can restore before the api starts)
make up                                                        # starts everything; that's fine
docker compose exec api wget -qO- http://localhost:3000/healthz   # may 503; expected
docker compose stop api worker

# 3. Drop existing schemas and restore
docker compose exec -T postgres psql -U aurora -d aurora -c '
  DROP SCHEMA IF EXISTS core CASCADE;
  DROP SCHEMA IF EXISTS events CASCADE;
'
docker compose exec -T postgres pg_restore --no-owner --no-privileges -U aurora -d aurora \
  < backup-20260510T031700Z.sql

# 4. Re-bootstrap the api so plan catalog + cache invalidation runs
docker compose start api worker
make doctor
```

### B.2 Restore the recordings bucket (optional)

Recordings live in MinIO (or whatever S3 you point at). If the recordings bucket also vanished:

```sh
# If you've been syncing to a second bucket / region:
mc mirror licam-archive/aurora-recordings licam/aurora-recordings

# Or accept that pre-incident recordings are gone; new recordings still work.
```

The system tolerates missing recordings — playback returns a 404 with a "recording not found" remediation. New recordings start working immediately.

### B.3 Reset Redis

Redis is ephemeral by design. After a restore, the api repopulates presence + counters within minutes:

```sh
docker compose restart redis
make doctor      # presence may be empty for the first 60s
```

## Post-restore verification

Run all of these. If any fail, escalate before declaring "restored":

```sh
# 1. doctor green
make doctor

# 2. /system/status overall ok
curl -fsS http://localhost:3000/system/status | jq -r .status   # → "ok"

# 3. seed-demo can mint a join-token
pnpm seed:demo

# 4. inspector receives a webhook
make demo-activity ARGS="--viewers=1 --duration=10"
# open http://localhost:4040 — should see deliveries arrive

# 5. chaos: redis-restart still passes
make chaos ARGS="--scenario=redis-restart"
```

## What "lost" looks like

- **Postgres dump corrupt or missing**: data loss. All workspaces, rooms, recordings metadata, webhook delivery history are gone. Customers must re-onboard.
- **Backups bucket also gone**: see above; sympathies. This is why off-host backups exist.
- **Latest 0–24h of writes**: backups run daily by default. If the latest backup is 23h old, the restore loses up to 23h of new data. Set `BACKUP_CRON` more aggressively if you can't tolerate that.

## Prevent the next incident

- Off-host backups (the default daily MinIO upload doesn't help if the MinIO host also died — replicate to a second region with `mc mirror`).
- Snapshot-level VM backups for the docker-volumes path (`/var/lib/docker/volumes/`).
- Disk full alerts at 70% on the docker volumes mount.
- Verify a restore quarterly. If you've never restored, you don't have backups.
