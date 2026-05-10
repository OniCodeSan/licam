# Deployment sizing

Three reference topologies. Pick the smallest one that contains your expected workload + headroom.

## Small — "team room, support widget, internal pilots"

```
1× node                4 vCPU · 8 GB · NVMe SSD
  api                  bundled
  worker               bundled (1 process, all queues)
  postgres             bundled
  redis                bundled
  livekit              bundled
  minio                bundled
caddy                  bundled (auto-HTTPS)
```

**Comfortable**: ≤ 500 concurrent WS, ≤ 50 rooms, ≤ 10 recordings/h, ≤ 100 webhook deliveries/s.

**Day-1 cost**: ~$30/mo on a single VPS. Backup to off-host MinIO + nightly `pg_dump`.

## Medium — "SaaS feature behind real customer traffic"

```
1× api node            8 vCPU · 16 GB
1× worker node         4 vCPU · 8 GB
managed postgres       4 vCPU · 16 GB · daily snapshots
managed redis          2 GB · TLS · persistent
self-hosted livekit    2 vCPU · 4 GB
S3-compatible          standard tier
caddy / LB             single ingress
```

**Comfortable**: ≤ 5,000 concurrent WS, ≤ 1,000 rooms, ≤ 200 recordings/h, ≤ 2k webhook/s.

**Critical knobs**:

- `WORKER_CONCURRENCY=16`
- `BULLMQ_CONCURRENCY=8`
- `S3_ENDPOINT` → real S3
- `ALLOW_INSECURE_REDIS=false`

## Large — "shipping it as a product"

```
≥ 3× api replicas      sticky-session LB for /realtime
≥ 2× worker replicas   queue split: webhooks / reaper / usage on different replicas
managed postgres       primary + read replica
managed redis cluster  TLS + AOF
livekit cluster        regional, ≥ 2 nodes
S3 + lifecycle rules   30 / 90 / 365 day tiering
observability          Prometheus + Grafana + Loki
```

**Operational requirements**:

- One on-call engineer who's read [`16-admin-and-recovery.md`](../architecture/16-admin-and-recovery.md)
- Daily backup verification (not just "it ran")
- Synthetic monitoring against `/system/status`
- Webhook DLQ alarms (≥ 1 entry → ticket)

## What changes between sizes

Same Docker images. Same migrations. Same SDK contract. Sizing is about WHAT you point them at, not about a different build.

## Anti-patterns

- "Just give it more RAM" — past 16 GB the bottleneck is Postgres connections, not memory.
- "Disable the reaper for performance" — adds 0 observable latency; orphans cost more.
- "Run a single worker for everything" — fine until something blocks. Split queues across replicas before you need to.
