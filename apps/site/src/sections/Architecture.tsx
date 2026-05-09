/**
 * Section 9 — three-plane architecture. CSS only, no canvas / SVG diagram
 * libs. Each pill in the middle plane lights up the related foundation
 * pill on hover (CSS state via React).
 */
import { useState } from 'react';
import { SectionHeader } from '../components/design/SectionHeader';
import { cx } from '../lib/classnames';

interface NodeMeta {
  key: string;
  label: string;
  highlights?: string[];
}

const RUNTIME_NODES: NodeMeta[] = [
  { key: 'auth', label: 'Auth', highlights: ['postgres'] },
  { key: 'rooms', label: 'Rooms', highlights: ['postgres', 'redis'] },
  { key: 'chat', label: 'Chat', highlights: ['postgres', 'redis', 'bus'] },
  { key: 'recordings', label: 'Recordings', highlights: ['s3', 'media'] },
  { key: 'webhooks', label: 'Webhooks', highlights: ['workers', 'postgres'] },
  { key: 'replay', label: 'Replay', highlights: ['postgres', 'bus'] },
  { key: 'quotas', label: 'Quotas', highlights: ['redis', 'postgres'] },
  { key: 'observability', label: 'Observability', highlights: ['postgres', 'workers'] },
];

const FOUNDATION: NodeMeta[] = [
  { key: 'postgres', label: 'Postgres' },
  { key: 'redis', label: 'Redis Streams' },
  { key: 'workers', label: 'Workers (BullMQ)' },
  { key: 'bus', label: 'Event bus' },
  { key: 'media', label: 'Media engine' },
  { key: 's3', label: 'Object store' },
];

const CLIENTS: NodeMeta[] = [
  { key: 'react-sdk', label: 'React SDK' },
  { key: 'iframe', label: 'iframe embed' },
  { key: 'rest', label: 'REST' },
  { key: 'ws', label: 'WebSocket' },
];

export function Architecture(): JSX.Element {
  const [hover, setHover] = useState<string | null>(null);
  const lit = hover ? new Set(RUNTIME_NODES.find((n) => n.key === hover)?.highlights ?? []) : null;

  return (
    <section className="py-16 md:py-24 border-t border-line">
      <div className="max-w-page mx-auto px-5 md:px-7">
        <SectionHeader
          label="ARCHITECTURE"
          title="Three planes. One contract."
          subtitle="Hover any runtime capability to see which foundation pieces it uses. Every line is covered by a real /docs/architecture page."
        />

        <div className="mt-12 surface-2 p-6 md:p-10">
          <Plane label="CLIENT APPS" tone="info" nodes={CLIENTS} />
          <PlaneArrow />
          <Plane
            label="LICAM RUNTIME"
            tone="ok"
            nodes={RUNTIME_NODES}
            hoverable
            onHover={setHover}
            hoveredKey={hover}
          />
          <PlaneArrow />
          <Plane label="FOUNDATION" tone="warn" nodes={FOUNDATION} highlightSet={lit} />
        </div>
      </div>
    </section>
  );
}

function Plane({
  label,
  tone,
  nodes,
  hoverable = false,
  onHover,
  hoveredKey,
  highlightSet,
}: {
  label: string;
  tone: 'info' | 'ok' | 'warn';
  nodes: NodeMeta[];
  hoverable?: boolean;
  onHover?: (k: string | null) => void;
  hoveredKey?: string | null;
  highlightSet?: Set<string> | null;
}): JSX.Element {
  const accent =
    tone === 'ok'
      ? 'text-ok border-ok-dim'
      : tone === 'info'
        ? 'text-info border-info-dim'
        : 'text-warn border-warn-dim';
  return (
    <div className="surface p-5">
      <div className={cx('font-mono text-micro uppercase tracking-wide mb-3', accent)}>{label}</div>
      <div className="flex flex-wrap gap-2">
        {nodes.map((n) => {
          const isLit = highlightSet?.has(n.key) ?? false;
          const isHovered = hoveredKey === n.key;
          return (
            <span
              key={n.key}
              onMouseEnter={() => hoverable && onHover?.(n.key)}
              onMouseLeave={() => hoverable && onHover?.(null)}
              onFocus={() => hoverable && onHover?.(n.key)}
              onBlur={() => hoverable && onHover?.(null)}
              tabIndex={hoverable ? 0 : -1}
              className={cx(
                'px-3 py-1.5 rounded-md border text-small transition-all',
                hoverable ? 'cursor-default' : '',
                isLit
                  ? 'border-warn bg-warn-dim text-fg'
                  : isHovered
                    ? 'border-ok bg-ok-dim text-fg'
                    : 'border-line bg-bg-2 text-fg-2',
              )}
            >
              {n.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function PlaneArrow(): JSX.Element {
  return (
    <div className="flex justify-center my-3 text-fg-3 font-mono" aria-hidden="true">
      ▼
    </div>
  );
}
