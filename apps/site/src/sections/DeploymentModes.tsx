/**
 * Section 7 — three deployment modes via tab control. Each tab shows the
 * exact command, who runs what, and a one-line trade-off.
 */
import { Code } from '../components/design/Code';
import { SectionHeader } from '../components/design/SectionHeader';
import { Tabs } from '../components/design/Tabs';
import { Pill } from '../components/design/Pill';

interface ModeMeta {
  key: string;
  label: string;
  pill: string;
  blurb: string;
  tradeoff: string;
  command: string;
  rows: { label: string; value: string }[];
}

const MODES: ModeMeta[] = [
  {
    key: 'cloud',
    label: 'Cloud',
    pill: 'managed',
    blurb: 'Aurora-managed control plane and media. You ship code, we keep it running.',
    tradeoff: 'Lowest friction. Single-region for v1.',
    command: '$ # SDK + your backend → api.licam.io\n# (Cloud signups open via Discord)',
    rows: [
      { label: 'Control plane', value: 'Aurora' },
      { label: 'Media', value: 'Aurora' },
      { label: 'Recordings', value: 'Aurora S3' },
      { label: 'Time to first room', value: 'minutes' },
    ],
  },
  {
    key: 'hybrid',
    label: 'Hybrid',
    pill: 'data residency',
    blurb: 'Aurora runs the control plane; you run media and storage in your region.',
    tradeoff: 'Right when recordings cannot leave your boundary.',
    command: '$ make preset NAME=staging\n$ make up',
    rows: [
      { label: 'Control plane', value: 'Aurora' },
      { label: 'Media', value: 'Customer LiveKit / region' },
      { label: 'Recordings', value: 'Customer S3' },
      { label: 'Compliance fit', value: 'High (EU residency, etc.)' },
    ],
  },
  {
    key: 'self-hosted',
    label: 'Self-hosted',
    pill: 'air-gappable',
    blurb: 'Full stack inside your infra. Same Docker images, same database schema.',
    tradeoff: 'Right when sovereignty matters more than ops cost.',
    command: '$ curl -fsSL https://install.licam.io | bash',
    rows: [
      { label: 'Control plane', value: 'Customer' },
      { label: 'Media', value: 'Customer' },
      { label: 'Recordings', value: 'Customer S3 / MinIO' },
      { label: 'Audit boundary', value: 'Customer-owned' },
    ],
  },
];

export function DeploymentModes(): JSX.Element {
  return (
    <section className="py-16 md:py-24 border-t border-line">
      <div className="max-w-page mx-auto px-5 md:px-7">
        <SectionHeader
          label="DEPLOYMENT MODES"
          title="Same runtime, different deployment model."
          subtitle="One codebase. One docker stack. Cloud, hybrid, or self-hosted — pick by data residency, not by feature parity."
        />

        <div className="mt-12">
          <Tabs
            items={MODES.map((m) => ({
              key: m.key,
              label: m.label,
              content: <ModePanel mode={m} />,
            }))}
          />
        </div>
      </div>
    </section>
  );
}

function ModePanel({ mode }: { mode: ModeMeta }): JSX.Element {
  return (
    <div className="grid lg:grid-cols-[1fr_1fr] gap-6 items-start">
      <div>
        <Pill className="mb-4">{mode.pill}</Pill>
        <p className="text-fg text-h2 font-medium tracking-tight-1">{mode.blurb}</p>
        <p className="mt-3 text-fg-2 text-small">{mode.tradeoff}</p>
        <dl className="mt-6 space-y-2">
          {mode.rows.map((r) => (
            <div key={r.label} className="flex justify-between border-b border-line py-2">
              <dt className="text-fg-3 font-mono text-micro uppercase tracking-wide">{r.label}</dt>
              <dd className="text-fg-2 text-small">{r.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Code lang="sh" filename="install command">
        {mode.command}
      </Code>
    </div>
  );
}
