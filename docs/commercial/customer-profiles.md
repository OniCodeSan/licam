# Target customer profiles

We pick four ICPs that match the platform's shape. Anything outside them is a request to evaluate carefully — it's usually a sign we're being asked to ship a creator-network feature.

## ICP 1 — SaaS with embedded webinars

- **Examples**: marketing-automation platforms, B2B education startups, conference-management apps
- **Need**: branded live sessions inside their app, recordings that integrate with their CRM, webhooks back to their event-tracking pipeline
- **Why Aurora wins**: ready-to-embed iframe / SDK, signed webhooks for analytics, recording lifecycle they don't have to babysit
- **Plan fit**: Starter or Growth depending on concurrent viewer ceiling

## ICP 2 — Education / LMS

- **Examples**: K-12 platforms, post-secondary content marketplaces, corporate L&D tools
- **Need**: live classroom (raise-hand, hide-message, replay), per-class quotas, FERPA-friendly self-host
- **Why Aurora wins**: per-workspace plan + quota model, audit log, hybrid deployment for compliance jurisdictions
- **Plan fit**: Growth, often graduating to Enterprise as schools demand on-prem

## ICP 3 — Customer support / sales engagement

- **Examples**: in-app chat platforms, sales-enablement tools, success-team co-browsing tools
- **Need**: light-weight chat, mobile-friendly embed, low MAU but high session count
- **Why Aurora wins**: chat-only flag in plan catalog, embed that works on phones, predictable per-conversation token mint
- **Plan fit**: Starter; usage-based on concurrent sessions

## ICP 4 — Internal collaboration

- **Examples**: enterprise IT, engineering on-call rooms, healthcare team huddles
- **Need**: self-host, no third-party data egress, RBAC, observability, replay
- **Why Aurora wins**: full self-hosted bundle in `infrastructure/compose/docker-compose.prod.yml`, operator console, secret rotation tooling
- **Plan fit**: Enterprise

## Anti-profiles (buyer fit checks)

If a prospect says any of the below, Aurora is not their fit. Don't bend the architecture to win them.

- "We're building the next Twitch"
- "We need creator monetization built-in"
- "We need a Discord-style server / channels / DM model"
- "We want a consumer-facing app shell, not infrastructure"
- "Realtime is the entire product, not a feature inside our product"
