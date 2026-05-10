# Embedded-first architecture

Licam isn't a destination. The user opens _your_ product, not Licam's. They see _your_ brand, _your_ navigation, _your_ checkout. Realtime is one feature inside your product, not the whole story.

This is the difference between an embedded runtime and a creator platform — and it shapes every interface Licam exposes.

## What "embedded-first" forces

### Token TTLs are tiny

Embed tokens are ≤ 5 minutes. Why? Because they're going to a browser, the browser is going to put them in an iframe URL, the iframe might be screenshotted, and the screenshot might end up in a Slack channel. A 5-minute window means the worst case is: someone sees an old screenshot and tries to reuse it. They get a 401.

The customer's backend mints a new token every time the user opens the page. The mint endpoint is server-side; it holds the long-lived `ak_live_…` API key. The browser never sees the API key.

### Brand is the customer's

The dashboard has Licam branding because operators see it. The embed iframe has _no_ branding by default — just the customer's room. Per-workspace `branding` config (logo, primary color, accent) lets the customer push their identity into the embed if they want. The default is invisible.

### The wire contract is stable

Customers wire integrations against `chat:new`, `viewer.joined`, `recording.completed`. We don't rename those events. We add fields (additive, non-breaking) but don't remove them. Deprecation cycles for any breaking change are spelled out in [`docs/architecture/17-customer-event-model.md`](../architecture/17-customer-event-model.md).

If we treated the event names as internal we could iterate faster. But we'd ship a different product — one customers can't bet on.

### postMessage is the primary boundary

The iframe embed talks to the parent page via a versioned postMessage protocol. Out: state changes, room events, errors, resize, token-expiring. In: configure, refresh-token, command, disconnect. Every message carries `v: 1`. When the protocol changes, `v: 2` is added without removing `v: 1`.

The reason: customers embed the iframe inside Web Components, inside iframes, inside React strict-mode trees, inside Vue, inside vanilla HTML. We can't dictate their stack. postMessage is the only boundary that always works.

## What this rules out

- A consumer-facing app with a "Sign in with Aurora" button. (We don't own the user; the customer does.)
- An app store / marketplace inside Licam. (Customers integrate Licam, not Licam integrators.)
- "Themes" or "skins" that override the customer's UI. (The customer is the UI.)
- Aurora-branded notifications, emails, or messages going to the end-user. (The end-user doesn't know Aurora exists.)

## What it enables

- A customer can build a webinar product with no realtime engineers.
- A customer can swap their LMS to a self-hosted Licam without changing the embed.
- A customer can hold their entire UI accountable for performance — Licam is just an iframe with a contract.
- A customer can charge their users for realtime features Licam doesn't know about.

## Three architectural moves that follow

1. **Plug-and-play deployment**. The customer self-hosts? `make up` works in 90 seconds. They use Cloud? Same SDK, different URL.
2. **Operational tooling lives on the operator's side**. The dashboard, the admin API, the support bundle — all for the customer's ops team. End-users never see them.
3. **Quotas on the runtime, not the user**. Plans gate `recording_seconds_per_month` and `apiRequestsPerMonth` — not "premium chat features." The customer monetizes their users; Licam monetizes the customer.

---

Related: [00-overview](../architecture/00-overview.md), [06-auth-token-flows](../architecture/06-auth-token-flows.md), [17-customer-event-model](../architecture/17-customer-event-model.md), [19-plans-and-entitlements](../architecture/19-plans-and-entitlements.md).
