# Deployment comparison

A buyer-facing matrix of the three deployment modes Aurora supports. The architecture detail lives in [`docs/architecture/18-deployment-modes.md`](../architecture/18-deployment-modes.md); this doc is the talk-track for sales conversations.

| Dimension                    | Aurora Cloud            | Hybrid                            | Self-hosted Enterprise         |
| ---------------------------- | ----------------------- | --------------------------------- | ------------------------------ |
| Who runs the control plane   | Aurora                  | Aurora                            | Customer                       |
| Who runs the media (LiveKit) | Aurora                  | Customer                          | Customer                       |
| Who stores recordings        | Aurora S3               | Customer S3                       | Customer S3 / MinIO            |
| Where customer data flows    | Aurora-managed VPC      | Aurora API + customer media       | Customer infrastructure only   |
| Compliance fit               | SOC 2 (in progress)     | Customer chooses region for media | Customer-owned audit boundary  |
| Ops effort                   | None                    | Run LiveKit + S3                  | Full stack                     |
| Time to first room           | Minutes                 | Hours                             | Day                            |
| Pricing shape                | Usage-based             | Usage + infra fee                 | License + support              |
| Best for                     | SaaS, support, internal | LMS, regulated SaaS, EU residency | Enterprise IT, healthcare, gov |

## How to choose

- **Default to Aurora Cloud.** Lowest friction, fastest deploy, smallest team needed.
- **Pick Hybrid** when the customer cannot let recording artefacts cross their boundary, but is OK letting Aurora handle metadata and orchestration. Common ask in EU education.
- **Pick Self-hosted** only when the customer's compliance team requires an air-gappable deployment OR the security team requires full data sovereignty. Don't oversell — operating four moving parts has real cost.

## Migration paths

All three modes ship from the same Docker images and the same database schema. A customer can:

1. Start on Cloud, migrate to Hybrid by re-pointing media + recordings to their infrastructure (no schema change).
2. Move from Hybrid to Self-hosted by promoting the Postgres they already operate to be the system of record (snapshot + restore).

Conversely, a Cloud-paying customer can't be downgraded to Free — plan downgrades go through the workspace plan endpoint, not the deployment mode.

## What we DON'T offer (yet)

- Multi-region active-active. Cloud is single-region per workspace today; cross-region replication is a Phase 6+ topic.
- White-label. Branding is per-workspace (logo, primary color, embed CSS) but the embed origin is `embed.aurora.io` unless self-hosted.
- BYO LiveKit Cloud. Hybrid customers run their own LiveKit OSS or LiveKit Cloud project, but in either case they own that bill, not us.
