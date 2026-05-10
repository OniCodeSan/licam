# Roadmap

Public, intentional, opinionated. Updated when a phase ships.

## Now (Phase 8 — hardening)

- [x] Chaos harness with reconnect storm, redis restart, worker kill, ws flap scenarios
- [x] `/system/status` expanded with websockets, replay, memory, rooms slices
- [x] `/system/runtime`, `/system/queues`, `/system/replay` slice routes
- [x] `make doctor` runtime diagnostics
- [x] `make support-bundle` for triage zips
- [x] Stuck-delivery reaper sweep
- [x] Performance benchmarks committed (`docs/performance/`)
- [x] Dashboard inspector pages (Runtime, Queues, Replay, Workers, Presence)
- [x] team-room reference app for operational dogfooding
- [x] Manifesto + articles + runtime changelog

## Next (Phase 9 — multi-tenant + multi-region)

- [ ] Per-workspace presence keyspace (currently global)
- [ ] Sticky-session helper for /realtime behind LB
- [ ] Cross-region replication for the event log (read-only follower)
- [ ] BYO LiveKit Cloud
- [ ] Stripe billing integration (webhooks + plan-state machine)
- [ ] First-class observability stack (Prometheus + Grafana docker overlay)

## Later (Phase 10+)

- [ ] Mobile SDKs (iOS / Android) — when there's customer demand
- [ ] Embed customisation kit (CSS variables + slot composition)
- [ ] Optional WASM workers for client-side moderation
- [ ] Audit log export (S3 / SIEM)

## Not planned

We say no to these on purpose:

- AI moderation of any kind (customers can plug their own classifier in via webhook)
- Creator-economy features (gifts, tipping, paywalls)
- Social graph (follows, notifications, profile pages)
- A theme marketplace
- A no-code "build a webinar" UI on top of the runtime
- Aurora-branded notifications, emails, or push to end-users

If you want any of these, fork — MIT lets you. We'll keep the runtime focused.

## How to influence the roadmap

- File an issue with a real workload behind it. "I want X" is weaker than "I'm shipping a $4k/mo pilot for 8 customers and X is blocking me."
- Open a PR with the smallest possible version of the feature. Discussion happens around code, not abstractions.
- For Cloud-only customers: tell us in your account thread; we read those before reading the issue tracker.

## Cadence

Phases ship when they're ready, not on a schedule. The runtime changelog (`docs/runtime-changelog.md`) is the truth of what's currently in `develop`. The git log is the truth of what's in any tag.
