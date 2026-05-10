# Why Licam is self-hostable

Self-hosting is a feature. We didn't build Licam Cloud first and then bolt on a "you can also run this yourself" mode. We built the self-hosted path first, and Cloud is the same thing managed.

## Why this matters

### Customer trust ratchets

Cloud-only platforms ask customers to trust an external operator with their workload, their data, and their uptime. That trust is a real cost. Some industries (healthcare, education, government) can't pay it. Some companies (regulated SaaS, on-prem deployments) won't. Self-hosting removes that gate.

When the customer can pull the source, build the image, and run it on their hardware, the conversation about "what happens if Licam goes away" stops being scary. It's the same image either way.

### The product gets honest

A self-hostable runtime can't hide complexity behind a managed surface. Every dependency has to be either bundled or substitutable. Every operational concern has to be documented or it's broken on customer infrastructure. Every secret has to rotate or it's worse than useless.

This forces engineering discipline that Cloud-only products skip. The bootstrap container exists because schemas + migrations + bucket creation had to "just work" on a fresh box. The remediation registry exists because logs alone aren't enough when there's no maintainer to read them.

### Failure modes leak less

In a Cloud-only model, customer X's bug gets fixed silently in production. The fix might break customer Y's integration. The customers don't see the rollout cadence. Self-hosted customers see every change before it touches them — they upgrade on their schedule.

Self-hostable forces non-breaking change discipline that benefits Cloud customers too.

## How Licam stays self-hostable

| Piece         | Bundled            | Substitutable                |
| ------------- | ------------------ | ---------------------------- |
| Postgres      | postgres:16-alpine | managed RDS, Cloud SQL       |
| Redis         | redis:7-alpine     | Upstash, ElastiCache         |
| Object store  | MinIO              | S3, R2, GCS                  |
| Media engine  | LiveKit OSS        | LiveKit Cloud                |
| Reverse proxy | Caddy + auto-HTTPS | nginx, Cloudflare            |
| Worker queue  | BullMQ             | (no swap; queue is internal) |

Every layer except the worker queue has a substitute env-var path. The worker queue is internal because it's not a customer-facing surface — swapping it would be like swapping the Linux kernel.

## What we don't compromise

We don't ship two codebases (Cloud-blessed + self-hosted-degraded). The same Docker images run in both places. The same migrations apply. The same wire contract is honored. Cloud has more replicas and observability glue; self-hosted has whatever the customer adds. The runtime is identical.

We don't gate features behind a paid tier on self-hosted. Plans + quotas are about quantity, not feature parity. A self-hosted Licam can do everything Cloud can; the customer just runs it themselves.

## What self-hosters owe themselves

- Read [`21-self-hosting.md`](../architecture/21-self-hosting.md) (backups, restore runbooks, scaling).
- Read [`22-production-hardening.md`](../architecture/22-production-hardening.md) (env validator, secret rotation).
- Run `make doctor` weekly. Make `make support-bundle` part of incident playbooks.
- Set up off-host backups for Postgres and the recordings bucket.
- Subscribe to the runtime changelog so security fixes don't surprise you.

## What self-hosting unlocks

- Air-gapped deployment.
- Per-region data residency without paying Cloud egress.
- Custom deployment topologies (e.g. one Licam per tenant).
- Auditable codebase. Forking is fine; we publish under MIT.

---

The shortest self-hosting story Licam wants to tell is: clone, `make up`, paste the install command at <http://localhost:5173> wizard. If that takes longer than five minutes on a fresh machine, we have work to do. Phase 6 made it work; Phase 8 makes it stay working under load.

Related: [`docs/portal/one-command-deploy.md`](../portal/one-command-deploy.md), [`docs/architecture/18-deployment-modes.md`](../architecture/18-deployment-modes.md).
