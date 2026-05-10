# Public demo

How the licam.io demo is deployed, and how to recover it when something breaks. This is operational documentation for the maintainers of the public host — not for customers.

## Hostnames + DNS

| Host                 | Container target  | Purpose                              |
| -------------------- | ----------------- | ------------------------------------ |
| `licam.io`           | `site:80`         | Marketing site                       |
| `demo.licam.io`      | `dashboard:80`    | Operator dashboard, auto-logged in   |
| `docs.licam.io`      | redirect → site   | Docs viewer (shareable URL)          |
| `status.licam.io`    | `api:3000` filter | `/system/status` and `/healthz`      |
| `api.licam.io`       | `api:3000`        | Control plane + WebSocket            |
| `examples.licam.io`  | `examples:80`     | Reference applications               |
| `inspector.licam.io` | `inspector:4040`  | Webhook inspector (basic-auth gated) |

Each is an A record at the DNS provider pointing at the public-host VM. Caddy handles cert issuance via Let's Encrypt on first request.

## Deploy / upgrade

From the public host:

```sh
cd /opt/aurora
git pull origin develop
./scripts/deploy/bootstrap-public-host.sh
```

The script is idempotent: it checks the env, optionally pulls images, and brings the stack up. New images come either from `docker compose build` (host builds locally) or from GHCR (`scripts/deploy/publish-images.sh` from the maintainer's machine, then `LICAM_PULL=true` on the host).

## Backups

The `licam-backup` container runs `pg_dump` daily at 03:17 UTC and uploads to the `aurora-backups` bucket. Default retention 7 days.

**This single bucket is not enough.** Mirror it off-host:

```sh
# Run on a second host (or as a cronjob on the same host's host-side):
mc mirror --watch licam/aurora-backups offsite/aurora-backups-replica
```

If you skip this and the host dies, you've lost everything. See [`recovery.md`](recovery.md) for what to do when that happens.

## Reseed cadence

`AURORA_DEMO_RESET_INTERVAL_HOURS=12` makes the bootstrap container reseed the demo workspace twice a day. Why: visitors land on a clean room, not one filled with random chat from the previous tester. The reseed is idempotent (matches by workspace slug) but truncates the workspace's chat + recording history.

To preserve a specific demo state, set `AURORA_SKIP_SEED=true` after the seed you want to keep.

## Inspector basic-auth

The webhook inspector is reachable at `inspector.licam.io` behind basic-auth. The credential lives in `INSPECTOR_BASIC_AUTH_HASH` (generated with `caddy hash-password`). It's not a secret of consequence — the inspector doesn't read sensitive data — but the gate stops drive-by misuse.

```sh
# Generate a hash for "ops:<password>"
docker run --rm caddy caddy hash-password --plaintext '<password>'
# Set INSPECTOR_BASIC_AUTH_HASH=<output> in .env
```

## Removing services from the public deploy

For a customer-facing deployment (not licam.io), strip these services from the compose file:

- `examples` — reference apps are demo-only
- `inspector` — webhook inspector is demo-only
- `activity` (already profile-gated)

The api / worker / dashboard / site / Caddy are the production-relevant set.

## What's intentionally missing

- Multi-replica api / worker — single host. Phase 9 adds the LB story.
- External monitoring — wire `https://status.licam.io/system/status` into Pingdom / UptimeRobot / your tool.
- Alerting rules — set them on the metrics from `/metrics` (Prometheus) or on `status: "degraded"` in `/system/status`.

These are "Phase 8 doesn't cover them on purpose" rather than "we forgot."
