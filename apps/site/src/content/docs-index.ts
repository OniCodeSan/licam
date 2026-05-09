/**
 * Curated docs index. Source of truth for the docs viewer's left tree
 * and the command palette. Each entry maps to a Markdown file in the
 * repository's /docs tree; the viewer fetches it at runtime.
 *
 * Adding a doc: add an entry here AND make sure the file is reachable
 * via `/docs/...` when the site is deployed (Vite serves the entire
 * repo's /docs as static under /docs/raw).
 */
export interface DocEntry {
  slug: string;
  title: string;
  category: 'portal' | 'architecture' | 'sdk' | 'commercial';
  /** Path relative to the repo root, served at /docs-raw/<this>. */
  rawPath: string;
}

export const DOCS: DocEntry[] = [
  // ---------- portal ----------
  {
    slug: 'one-command-deploy',
    title: 'One-command deploy',
    category: 'portal',
    rawPath: 'docs/portal/one-command-deploy.md',
  },
  {
    slug: 'quickstart',
    title: 'Quickstart',
    category: 'portal',
    rawPath: 'docs/portal/quickstart.md',
  },
  {
    slug: 'troubleshooting',
    title: 'Troubleshooting',
    category: 'portal',
    rawPath: 'docs/portal/troubleshooting.md',
  },
  {
    slug: 'portal-overview',
    title: 'Developer portal',
    category: 'portal',
    rawPath: 'docs/portal/README.md',
  },

  // ---------- architecture (00–22) ----------
  {
    slug: '00-overview',
    title: '00 · Overview',
    category: 'architecture',
    rawPath: 'docs/architecture/00-overview.md',
  },
  {
    slug: '01-event-lifecycle',
    title: '01 · Event lifecycle',
    category: 'architecture',
    rawPath: 'docs/architecture/01-event-lifecycle.md',
  },
  {
    slug: '02-websocket-lifecycle',
    title: '02 · WebSocket lifecycle',
    category: 'architecture',
    rawPath: 'docs/architecture/02-websocket-lifecycle.md',
  },
  {
    slug: '03-room-state-machine',
    title: '03 · Room state machine',
    category: 'architecture',
    rawPath: 'docs/architecture/03-room-state-machine.md',
  },
  {
    slug: '04-queue-topology',
    title: '04 · Queue topology',
    category: 'architecture',
    rawPath: 'docs/architecture/04-queue-topology.md',
  },
  {
    slug: '05-presence-lifecycle',
    title: '05 · Presence lifecycle',
    category: 'architecture',
    rawPath: 'docs/architecture/05-presence-lifecycle.md',
  },
  {
    slug: '06-auth-token-flows',
    title: '06 · Auth token flows',
    category: 'architecture',
    rawPath: 'docs/architecture/06-auth-token-flows.md',
  },
  {
    slug: '07-docker-topology',
    title: '07 · Docker topology',
    category: 'architecture',
    rawPath: 'docs/architecture/07-docker-topology.md',
  },
  {
    slug: '08-failure-modes',
    title: '08 · Failure modes',
    category: 'architecture',
    rawPath: 'docs/architecture/08-failure-modes.md',
  },
  {
    slug: '09-room-join-flow',
    title: '09 · Room join flow',
    category: 'architecture',
    rawPath: 'docs/architecture/09-room-join-flow.md',
  },
  {
    slug: '10-edge-cases',
    title: '10 · Edge cases',
    category: 'architecture',
    rawPath: 'docs/architecture/10-edge-cases.md',
  },
  {
    slug: '11-stability-and-chaos',
    title: '11 · Stability and chaos',
    category: 'architecture',
    rawPath: 'docs/architecture/11-stability-and-chaos.md',
  },
  {
    slug: '12-cross-node-readiness',
    title: '12 · Cross-node readiness',
    category: 'architecture',
    rawPath: 'docs/architecture/12-cross-node-readiness.md',
  },
  {
    slug: '13-interactions-and-media',
    title: '13 · Interactions and media',
    category: 'architecture',
    rawPath: 'docs/architecture/13-interactions-and-media.md',
  },
  {
    slug: '14-recording-lifecycle',
    title: '14 · Recording lifecycle',
    category: 'architecture',
    rawPath: 'docs/architecture/14-recording-lifecycle.md',
  },
  {
    slug: '15-webhook-guarantees',
    title: '15 · Webhook guarantees',
    category: 'architecture',
    rawPath: 'docs/architecture/15-webhook-guarantees.md',
  },
  {
    slug: '16-admin-and-recovery',
    title: '16 · Admin and recovery',
    category: 'architecture',
    rawPath: 'docs/architecture/16-admin-and-recovery.md',
  },
  {
    slug: '17-customer-event-model',
    title: '17 · Customer event model',
    category: 'architecture',
    rawPath: 'docs/architecture/17-customer-event-model.md',
  },
  {
    slug: '18-deployment-modes',
    title: '18 · Deployment modes',
    category: 'architecture',
    rawPath: 'docs/architecture/18-deployment-modes.md',
  },
  {
    slug: '19-plans-and-entitlements',
    title: '19 · Plans and entitlements',
    category: 'architecture',
    rawPath: 'docs/architecture/19-plans-and-entitlements.md',
  },
  {
    slug: '20-usage-metering',
    title: '20 · Usage metering',
    category: 'architecture',
    rawPath: 'docs/architecture/20-usage-metering.md',
  },
  {
    slug: '21-self-hosting',
    title: '21 · Self-hosting',
    category: 'architecture',
    rawPath: 'docs/architecture/21-self-hosting.md',
  },
  {
    slug: '22-production-hardening',
    title: '22 · Production hardening',
    category: 'architecture',
    rawPath: 'docs/architecture/22-production-hardening.md',
  },

  // ---------- sdk ----------
  { slug: 'sdk-js', title: 'SDK · JS', category: 'sdk', rawPath: 'docs/sdk/sdk-js.md' },
  { slug: 'sdk-react', title: 'SDK · React', category: 'sdk', rawPath: 'docs/sdk/sdk-react.md' },
  { slug: 'embed', title: 'Embed', category: 'sdk', rawPath: 'docs/sdk/embed.md' },

  // ---------- commercial ----------
  {
    slug: 'positioning',
    title: 'Positioning',
    category: 'commercial',
    rawPath: 'docs/commercial/positioning.md',
  },
  {
    slug: 'customer-profiles',
    title: 'Customer profiles',
    category: 'commercial',
    rawPath: 'docs/commercial/customer-profiles.md',
  },
  {
    slug: 'deployment-comparison',
    title: 'Deployment comparison',
    category: 'commercial',
    rawPath: 'docs/commercial/deployment-comparison.md',
  },
  {
    slug: 'pricing-architecture',
    title: 'Pricing architecture',
    category: 'commercial',
    rawPath: 'docs/commercial/pricing-architecture.md',
  },
];

export function findDoc(slug: string): DocEntry | undefined {
  return DOCS.find((d) => d.slug === slug);
}
