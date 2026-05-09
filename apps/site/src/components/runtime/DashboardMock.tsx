/**
 * The right side of the hero. A real-looking Licam dashboard, never a
 * static screenshot. Same simulator stream as the other widgets.
 *
 * Two variants:
 *   - compact (default): hero — fixed height, condensed layout
 *   - full: section 9 — wider, with chart + reconnect table
 */
import { useEffect, useState } from 'react';
import { cx } from '../../lib/classnames';
import { createSimulator, type SimulatorState } from '../../lib/simulator';
import { Beacon } from '../design/Beacon';
import { EventLogStream } from './EventLogStream';

interface DashboardMockProps {
  variant?: 'compact' | 'full';
  className?: string;
}

export function DashboardMock({ variant = 'compact', className }: DashboardMockProps): JSX.Element {
  const [state, setState] = useState<SimulatorState | null>(null);

  useEffect(() => {
    const sim = createSimulator({ seed: 0xa17071a });
    const unsub = sim.subscribe(setState);
    return () => {
      unsub();
      sim.destroy();
    };
  }, []);

  return (
    <div className={cx('surface-2 overflow-hidden', className)}>
      <Header overall={state?.beacons.postgres.status === 'ok' ? 'ok' : 'warn'} />
      <Metrics state={state} />
      <Logs state={state} variant={variant} />
    </div>
  );
}

function Header({ overall }: { overall: 'ok' | 'warn' }): JSX.Element {
  return (
    <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
      <div className="flex items-center gap-2 font-mono text-micro uppercase tracking-wide text-fg-2">
        <span className="text-fg-3">licam</span>
        <span className="text-fg-3">▸</span>
        <span>demo workspace</span>
      </div>
      <div className="flex items-center gap-2 font-mono text-micro uppercase tracking-wide">
        <Beacon status={overall} size="sm" />
        <span className="text-fg-2">{overall === 'ok' ? 'OPERATIONAL' : 'DEGRADED'}</span>
      </div>
    </div>
  );
}

function Metrics({ state }: { state: SimulatorState | null }): JSX.Element {
  const items: { label: string; value: string }[] = [
    { label: 'Active rooms', value: state ? String(state.metrics.activeRooms) : '—' },
    { label: 'Connections', value: state ? String(state.metrics.connections) : '—' },
    {
      label: 'Stream lag',
      value: state ? `${state.metrics.eventStreamLatencyMs}ms` : '—',
    },
  ];
  return (
    <div className="grid grid-cols-3 border-b border-line">
      {items.map((m, i) => (
        <div key={m.label} className={cx('p-4', i < items.length - 1 && 'border-r border-line')}>
          <div className="text-micro uppercase tracking-wide text-fg-3">{m.label}</div>
          <div className="mt-1.5 text-h2 font-medium text-fg tabular-nums">{m.value}</div>
        </div>
      ))}
    </div>
  );
}

function Logs({
  state,
  variant,
}: {
  state: SimulatorState | null;
  variant: 'compact' | 'full';
}): JSX.Element {
  const visible = variant === 'compact' ? 8 : 14;
  return (
    <div>
      <div className="px-4 py-2 text-micro uppercase tracking-wide text-fg-3 font-mono border-b border-line">
        event log · live
      </div>
      <div className="py-2">
        {state ? (
          <EventLogStream events={state.events} visible={visible} />
        ) : (
          <div className="px-4 py-8 text-fg-3 text-mono font-mono">connecting…</div>
        )}
      </div>
    </div>
  );
}
