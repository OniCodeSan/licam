# Security policy

## Supported versions

Licam is pre-1.0; security fixes ship against `develop` and get cut into a
new tag. Older tags don't receive backports unless explicitly requested by
a self-hosting customer.

| Branch / tag    | Status                           |
| --------------- | -------------------------------- |
| `develop`       | Active — receives security fixes |
| latest `vX.Y.Z` | Active — receives security fixes |
| anything older  | Best-effort                      |

## Reporting a vulnerability

**Do not open a public issue for security reports.**

Email: `security@licam.io` _(if the domain isn't live yet, use the
maintainer's personal email listed on the GitHub profile)_.

Include:

- a description of the vulnerability
- a minimal reproduction (steps, payload, or commit)
- the impact you expect (data exposure, RCE, DoS, etc.)
- your preferred credit name (or "anonymous")

You'll get an acknowledgement within 72 hours. We aim to ship a fix within
14 days for high-severity issues and 30 days for medium/low.

## What is in scope

- The api process (Fastify)
- The worker process (BullMQ workers)
- The SDK packages (`@aurora/sdk-js`, `@aurora/sdk-react`)
- The embed iframe app
- The bootstrap container
- The Docker images we publish on GHCR
- The default Caddy configuration

## What is NOT in scope

- The bundled third-party services (Postgres, Redis, MinIO, LiveKit) — report
  upstream to those projects.
- A customer's own integration code or backend.
- Self-hosted deployments where the customer modified the codebase.

## Hardening guidance

Before reporting an "issue" with secret handling, check `docs/architecture/22-production-hardening.md` — the production env validator refuses to start on weak secrets; many "vulnerabilities" against a misconfigured dev stack are actually configuration warnings the operator ignored.

Thanks for keeping Licam safer.
