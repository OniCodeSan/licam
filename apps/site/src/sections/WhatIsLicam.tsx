/**
 * Section 3 — explains the position of Licam in the request graph and
 * names the capabilities. A flow diagram on the left, capability chips
 * on the right that expand inline on hover.
 */
import { useState } from 'react';
import { SectionHeader } from '../components/design/SectionHeader';
import { cx } from '../lib/classnames';

interface Capability {
  key: string;
  name: string;
  oneline: string;
}

const CAPS: Capability[] = [
  {
    key: 'replay',
    name: 'Replay',
    oneline: 'Re-publish stored events to drive backfills, debugging, audit reconstruction.',
  },
  {
    key: 'moderation',
    name: 'Moderation',
    oneline: 'Mute, hide-message, kick — actor + target captured in the audit log.',
  },
  {
    key: 'webhooks',
    name: 'Webhooks',
    oneline: 'Stripe-style signed deliveries with retries, DLQ, per-endpoint circuit breaker.',
  },
  {
    key: 'quotas',
    name: 'Quotas',
    oneline: 'Per-workspace ceilings on concurrency, recordings, deliveries, API requests.',
  },
  {
    key: 'recordings',
    name: 'Recordings',
    oneline: 'Idempotent egress lifecycle, signed playback, configurable retention.',
  },
  {
    key: 'observability',
    name: 'Observability',
    oneline: 'Prometheus metrics, /system/status, room timeline, reconnect diagnostics.',
  },
];

export function WhatIsLicam(): JSX.Element {
  return (
    <section className="py-16 md:py-24">
      <div className="max-w-page mx-auto px-5 md:px-7">
        <SectionHeader
          label="WHAT LICAM IS"
          title={
            <>
              Sits between your application <br className="hidden md:inline" />
              and realtime infrastructure.
            </>
          }
          subtitle="One process surface. One contract. One operational model — across cloud, hybrid, and self-hosted."
        />

        <div className="mt-12 grid md:grid-cols-2 gap-12 items-center">
          <FlowDiagram />
          <CapabilityGrid />
        </div>
      </div>
    </section>
  );
}

function FlowDiagram(): JSX.Element {
  return (
    <div className="surface-2 p-7">
      <Layer label="YOUR APP" sub="React, Next, Express, mobile, anything." />
      <Connector />
      <Layer
        label="LICAM RUNTIME"
        sub="Auth, presence, chat, recordings, webhooks, replay."
        emphasis
      />
      <Connector />
      <Layer label="FOUNDATION" sub="Bundled media engine · event bus · object store · workers." />
    </div>
  );
}

function Layer({
  label,
  sub,
  emphasis = false,
}: {
  label: string;
  sub: string;
  emphasis?: boolean;
}): JSX.Element {
  return (
    <div
      className={cx(
        'rounded-md px-4 py-3.5 border',
        emphasis ? 'border-ok bg-ok-dim/30' : 'border-line bg-bg-1',
      )}
    >
      <div
        className={cx(
          'font-mono text-micro uppercase tracking-wide',
          emphasis ? 'text-ok' : 'text-fg-3',
        )}
      >
        {label}
      </div>
      <div className="mt-1 text-fg text-small">{sub}</div>
    </div>
  );
}

function Connector(): JSX.Element {
  return (
    <div className="flex items-center justify-center my-2 text-fg-3" aria-hidden="true">
      <span className="font-mono text-mono">▼</span>
    </div>
  );
}

function CapabilityGrid(): JSX.Element {
  const [active, setActive] = useState<string | null>(null);
  return (
    <div className="grid grid-cols-2 gap-3">
      {CAPS.map((c) => (
        <button
          key={c.key}
          onMouseEnter={() => setActive(c.key)}
          onMouseLeave={() => setActive(null)}
          onFocus={() => setActive(c.key)}
          onBlur={() => setActive(null)}
          className={cx(
            'text-left p-4 rounded-md border transition-colors',
            'border-line bg-bg-1 hover:border-line-2 hover:bg-bg-2',
          )}
        >
          <div className="font-mono text-micro uppercase tracking-wide text-fg-3">{c.name}</div>
          <div
            className={cx(
              'mt-2 text-small text-fg-2 transition-all duration-200',
              active === c.key ? 'opacity-100 max-h-32' : 'opacity-70 max-h-12 overflow-hidden',
            )}
          >
            {c.oneline}
          </div>
        </button>
      ))}
    </div>
  );
}
