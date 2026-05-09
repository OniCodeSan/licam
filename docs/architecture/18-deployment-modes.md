# Deployment modes

Aurora Realtime ships three packaging targets from one codebase. The plane separation in [00-overview](00-overview.md) is what makes this practical: each plane is a Docker service, and customers choose how many they self-host.

## Aurora Cloud (SaaS)

```
                   ┌─────────────────────────┐
  customer app ──► │ api.aurora.io           │  control + realtime plane
                   │ ws.aurora.io            │  (Aurora-hosted)
                   └────────────┬────────────┘
                                │ events
                   ┌────────────▼────────────┐
                   │ workers, postgres, s3   │  data plane (Aurora-hosted)
                   └─────────────────────────┘
```

Trust boundary: customer app ↔ Aurora API. The customer ships their `pk_live_…` to the browser; their backend mints embed tokens with their `ak_live_…`. No data leaves Aurora's infrastructure.

Operational responsibility: Aurora — uptime, scale, recordings, retention, compliance posture.

## Hybrid

```
        ┌──────────────────┐         ┌──────────────────┐
        │ Aurora-hosted    │  events │ Customer-hosted  │
        │ control plane    │◄────────│ workers + s3     │
        │ (api.aurora.io)  │────────►│ + postgres slave │
        └────────┬─────────┘         └──────────────────┘
                 │                            ▲
                 │ realtime (ws)              │ recordings stored
                 ▼                            │ in customer S3
        ┌──────────────────┐                  │
        │ Customer LiveKit │──────────────────┘
        │ (customer-hosted)│
        └──────────────────┘
```

Trust boundary: Aurora signs tokens, customer holds media + storage. Recording artifacts never leave the customer's S3. Useful for regulated workloads where the audio/video must stay in-region.

Operational responsibility split: Aurora runs the control plane; the customer runs LiveKit + S3 + a worker that subscribes to events. The worker is the same `apps/worker` image with `WORKER_QUEUES=recordings,…` and a different `S3_*` config.

## Self-hosted Enterprise

The full stack runs in the customer's infrastructure. The bundled `infrastructure/compose/docker-compose.prod.yml` is the reference deployment for a single host. For HA, customers replace the bundled Postgres / Redis / MinIO with managed equivalents and increase `API_REPLICAS` / `WORKER_REPLICAS`.

Trust boundary: nothing leaves the customer's network unless they configure outbound webhooks.

Operational responsibility: 100% on the customer. Aurora ships:

- the install scripts (`scripts/install/bootstrap.sh`, `preflight.sh`)
- the production overlay
- backup/restore runbooks ([21-self-hosting](21-self-hosting.md))
- secret rotation tooling (`scripts/rotate-secrets.ts`)

## Scaling assumptions

| Mode        | Postgres           | Redis              | LiveKit                                 | Object store   |
| ----------- | ------------------ | ------------------ | --------------------------------------- | -------------- |
| Cloud       | managed            | managed            | Aurora-managed                          | Aurora-managed |
| Hybrid      | shared             | shared             | customer (LiveKit Cloud or self-hosted) | customer S3    |
| Self-hosted | bundled or managed | bundled or managed | bundled or self-hosted                  | MinIO or S3    |

Across all three, the application code is identical — only env wiring differs.
