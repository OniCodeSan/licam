# Aurora developer portal

A guided entry point for evaluators and integrators. Time-to-understanding target: under 3 minutes.

## What Aurora is

> Embedded realtime infrastructure for business applications.

Aurora is the load-bearing piece behind your product — the control plane that wraps LiveKit, Postgres, Redis, and S3 into one coherent platform with auth, presence, recordings, webhooks, observability, and SDKs.

It is **not** a creator network, a Discord clone, or a gaming chat platform. The architecture, the SDKs, and the operational surface are all shaped around shipping realtime as a dependable building block in someone else's product.

## The 60-second tour

```
┌──────────────┐      mint embed token      ┌─────────────────┐
│ Your backend │ ─────────────────────────► │  Aurora API     │
│  (any lang)  │ ◄───── ak_live_…  ────────│                 │
└──────────────┘                             └─────────────────┘
                                                     ▲
              ┌───────────────────────┐  embed       │
              │  Browser (your app)   │ ─────────────┘
              │  iframe / SDK        │
              └───────────────────────┘
```

1. Your backend holds an `ak_live_…` API key.
2. When a user wants to join a room, your backend calls Aurora's `POST /v1/rooms/{id}/join-token` and gets back a short-lived `embedToken` (≤5 min).
3. The browser uses that token to render the embed (iframe or SDK). Aurora handles the WebSocket, presence, chat, reactions, recordings, and webhooks back to your backend.

## Pick your path

| If you want to…                   | Start here                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| **See it work in 5 minutes**      | [`pnpm seed:demo` → reference apps](../../examples/README.md)                                    |
| **Embed in a Next.js app**        | [`integrations/nextjs/`](../../integrations/nextjs/)                                             |
| **Embed in any other backend**    | [`integrations/`](../../integrations/) (Express, Laravel, WP, plain HTML)                        |
| **Use the JS SDK directly**       | [`docs/sdk/sdk-js.md`](../sdk/sdk-js.md)                                                         |
| **Use React hooks**               | [`docs/sdk/sdk-react.md`](../sdk/sdk-react.md)                                                   |
| **Understand the wire protocol**  | [`docs/architecture/02-websocket-lifecycle.md`](../architecture/02-websocket-lifecycle.md)       |
| **Wire customer-facing webhooks** | [`docs/architecture/15-webhook-guarantees.md`](../architecture/15-webhook-guarantees.md)         |
| **Self-host Aurora**              | [`docs/architecture/21-self-hosting.md`](../architecture/21-self-hosting.md)                     |
| **Compare deployment options**    | [`docs/architecture/18-deployment-modes.md`](../architecture/18-deployment-modes.md)             |
| **Plan capacity / quotas**        | [`docs/architecture/19-plans-and-entitlements.md`](../architecture/19-plans-and-entitlements.md) |

## Reference apps

Each is a single HTML file. Open them with your seeded `?apiBase=…&roomId=…&embedToken=…` URL.

- [Embedded webinar](../../examples/webinar/) — branded landing page, registration gate, iframe embed
- [LMS classroom](../../examples/lms-classroom/) — student dashboard, raise-hand, teacher controls
- [Live support widget](../../examples/support-widget/) — bottom-right launcher, chat-only, mobile sheet
- [Creator livestream](../../examples/creator-livestream/) — branded creator page with live + chat

## Operating the platform

- [Admin / recovery API](../architecture/16-admin-and-recovery.md) — operator console, force-close, replay
- [Production hardening](../architecture/22-production-hardening.md) — env validation, secret rotation, surface area
- [Observability](../../packages/shared/src/metrics.ts) — canonical Prometheus metric names

## Concepts ↔ docs

- **Events** → [01-event-lifecycle](../architecture/01-event-lifecycle.md)
- **WebSockets** → [02-websocket-lifecycle](../architecture/02-websocket-lifecycle.md)
- **Rooms** → [03-room-state-machine](../architecture/03-room-state-machine.md)
- **Queues** → [04-queue-topology](../architecture/04-queue-topology.md)
- **Presence** → [05-presence-lifecycle](../architecture/05-presence-lifecycle.md)
- **Auth tokens** → [06-auth-token-flows](../architecture/06-auth-token-flows.md)
- **Recordings** → [14-recording-lifecycle](../architecture/14-recording-lifecycle.md)
- **Customer events** → [17-customer-event-model](../architecture/17-customer-event-model.md)
- **Plans + quotas** → [19-plans-and-entitlements](../architecture/19-plans-and-entitlements.md)
- **Usage metering** → [20-usage-metering](../architecture/20-usage-metering.md)

## Health of the system

The repository ships with `pnpm verify` (format + lint + typecheck + tests). Every phase commit must keep that green; the [GitHub Actions workflow](../../.github/workflows/ci.yml) blocks any PR that doesn't.
