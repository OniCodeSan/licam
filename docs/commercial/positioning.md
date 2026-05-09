# Positioning

## What Aurora is

> **Embedded realtime infrastructure for business applications.**

Aurora is the load-bearing piece behind a customer's product. The customer keeps their auth, their UI, their billing, their brand. Aurora supplies the boring parts that are surprisingly hard to get right: presence, chat, reactions, recordings, webhooks, replay, observability — and ships them as one coherent platform.

## What Aurora is not

- not a creator-network platform
- not a Discord or Twitch clone
- not a gaming voice / chat product
- not a video conferencing endpoint (LiveKit handles SFU; Aurora wraps it)
- not an end-user product

If a feature only makes sense for consumer realtime UX (gifting, profile pages, follow graphs, monetization storefronts), it's out of scope.

## Why this positioning

The realtime market is crowded with consumer-facing products. Few competitors target B2B / SaaS / LMS / enterprise teams that need realtime as a _dependency_, not a destination. Aurora's architectural choices — event log, plan + entitlements, signed webhooks, idempotency everywhere, deployment-mode parity — only make sense in that frame. We lean into it.

## The customer profile

Aurora is built for teams that:

1. Already have a product, brand, and auth model.
2. Need a realtime layer (live class, embedded webinar, support, internal collab).
3. Don't want to operate Postgres + Redis + LiveKit + S3 + the ten things on top.
4. Care about contracts: webhook signing, event versioning, replay windows, audit logs.
5. Will eventually need self-host or hybrid deployment for compliance reasons.

## The wedge

> "We could build presence + chat + recordings ourselves. We've estimated three engineer-quarters. Or we could pay Aurora and ship it next sprint."

That's the only sentence the buyer needs. Everything in the architecture — event lifecycle, idempotency, plan model, deployment modes — exists so we can credibly defend it.

## What we don't compete on

- Lowest possible price for hobbyists. Free tier exists for evaluation; everything else is sized for paying SaaS budgets.
- Largest set of consumer features. Aurora ships what business products need; not what creator marketplaces need.
- Fastest media path. LiveKit owns that; Aurora doesn't try to outdo it.

## Voice + tone

Specific, calm, concrete. Talk about contracts, idempotency, latency budgets. Avoid hype language ("blazing fast", "cutting-edge", "AI-powered"). Buyer trust comes from boring, not flashy.

Examples:

- ✓ "Recordings move queued → processing → ready, idempotent on the LiveKit egress id."
- ✗ "Mind-blowing recording engine with seamless playback magic."

## Naming guardrails

- Aurora — the product
- Aurora Cloud / Aurora Hybrid / Aurora Self-hosted — the three deployment modes
- Aurora Realtime — the codebase / repository name
- Embedded realtime infrastructure — the category
