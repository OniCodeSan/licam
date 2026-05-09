# Docker Topology

The local stack mirrors the production routing topology so app code stays deployment-agnostic.

## Services

```
┌─────────────────────────────── aurora (bridge network) ───────────────────────────────┐
│                                                                                       │
│   ┌────────┐    ┌──────────┐   ┌──────────┐                                           │
│   │ nginx  │◀───│ host:80  │   │ host:5173-5175 │   (browser entry points)            │
│   └───┬────┘    └──────────┘   └──────────┘                                           │
│       │ host-routing                                                                  │
│       ▼                                                                               │
│   ┌─────┐ ┌──────────┐ ┌────────┐ ┌──────┐ ┌─────────┐                                │
│   │ api │ │ dashboard│ │ viewer │ │ embed│ │  worker │                                │
│   └──┬──┘ └────┬─────┘ └────────┘ └──────┘ └────┬────┘                                │
│      │        │                                  │                                    │
│      ▼        │                                  ▼                                    │
│  ┌──────────┐ │                         ┌──────────┐                                  │
│  │ postgres │ │                         │  redis   │                                  │
│  └──────────┘ │                         └──────────┘                                  │
│      ▲                                                                                │
│      │                                                                                │
│  ┌─────────┐  ┌──────────┐  ┌────────────┐                                            │
│  │ livekit │  │  minio   │  │ minio-init │ (one-shot bucket bootstrap)                │
│  └─────────┘  └──────────┘  └────────────┘                                            │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

All services share one bridge network named `aurora`. Internal DNS uses container names (`api`, `postgres`, `redis`, etc.).

## Startup ordering

`depends_on` with `condition` clauses:

```
postgres (healthy) ──▶ api ──▶ /healthz
redis    (healthy) ──▶ api
livekit  (started) ──▶ api
minio    (healthy) ──▶ minio-init (one-shot)
minio-init (completed_successfully) ──▶ api, worker
```

A fresh `make up` cold-starts in this order:

1. `postgres`, `redis` come up; healthchecks pass within ~5 s.
2. `minio` becomes healthy; `livekit` starts.
3. `minio-init` runs `mc mb local/<bucket>` and exits 0.
4. `api`, `worker` start. `api` exposes `/healthz` ~5–10 s later.
5. `nginx` starts last and proxies the now-healthy upstreams.

## Volumes (persistent)

| Volume      | Owner    | Purpose        |
| ----------- | -------- | -------------- |
| `pgdata`    | postgres | Database files |
| `redisdata` | redis    | AOF + RDB      |
| `miniodata` | minio    | Object storage |

Per-app `node_modules` volumes (`api_node_modules`, …) are dev-only and live in `docker-compose.dev.yml` to keep the host install isolated from container installs.

## Healthchecks

Every long-running service ships a Docker `HEALTHCHECK` so `depends_on: condition: service_healthy` is trustworthy:

| Service  | Probe                                                 |
| -------- | ----------------------------------------------------- |
| postgres | `pg_isready`                                          |
| redis    | `redis-cli ping`                                      |
| minio    | `curl /minio/health/live`                             |
| livekit  | `wget /` (LiveKit returns 200 on `/`)                 |
| api      | `wget /healthz` — image `HEALTHCHECK` + compose check |
| worker   | `node -e 'process.exit(0)'` (process-alive only)      |

## Hot reload (dev)

`docker-compose.dev.yml` overrides every app service to:

- Use the `target: dev` image stage (no built artifacts).
- Bind-mount the monorepo at `/app`.
- Use a named volume for `node_modules` so the container's install is not overwritten by the host bind.
- Run `pnpm dev` (`tsx watch` for api/worker, `vite` for frontends).
- Set `CHOKIDAR_USEPOLLING=true` for reliable file watching on macOS/WSL2 bind mounts.

To verify hot reload works:

```bash
make up
make logs SERVICE=api          # watch tsx output
# edit apps/api/src/server.ts → save → see "restarting…" in the logs
```

## Reverse proxy (nginx)

Local domains (requires `/etc/hosts` mapping):

```
api.aurora.local        → api:3000
dashboard.aurora.local  → dashboard:5173
viewer.aurora.local     → viewer:5174
embed.aurora.local      → embed:5175
```

Nginx upgrades WebSocket connections and forwards `X-Request-Id` / `Host` headers so the API logs show the original hostname.

## Production parity

The same compose file is the basis for prod. In production:

- `docker-compose.dev.yml` is NOT loaded.
- Images are built once in CI, tagged with the commit SHA, and pushed.
- `target: prod` is used (compiled artifacts, no source mount).
- Volumes are EBS / NFS / managed equivalents.
- Postgres + Redis are externalized (RDS, ElastiCache, etc.); the compose entries are removed in the prod overlay.

## Failure modes

| Scenario                    | Behavior                                                       |
| --------------------------- | -------------------------------------------------------------- |
| Postgres slow to start      | api waits on `service_healthy`; nginx waits on api.            |
| MinIO bucket missing        | `minio-init` creates it; api/worker depend on its success.     |
| Bind mount permission issue | Named volume for `node_modules` prevents host shadowing.       |
| Container OOM               | `restart: unless-stopped` brings it back; healthcheck retries. |
| Port already in use         | Compose surfaces the EADDRINUSE; user adjusts host ports.      |
