/**
 * Section 5 — the strongest section. Three-up grid of widgets that
 * mirror what's in the actual operator console.
 *
 * Every widget is driven by the same simulator instance so the page
 * feels like one coherent runtime.
 */
import { useEffect, useState } from 'react';
import { SectionHeader } from '../components/design/SectionHeader';
import { QueueDepthChart } from '../components/runtime/QueueDepthChart';
import { cx } from '../lib/classnames';
import { createSimulator, type SimulatorState } from '../lib/simulator';

export function OperationalTooling(): JSX.Element {
  const [state, setState] = useState<SimulatorState | null>(null);

  useEffect(() => {
    const sim = createSimulator({ seed: 0xc0ffee, intervalMs: 900 });
    const unsub = sim.subscribe(setState);
    return () => {
      unsub();
      sim.destroy();
    };
  }, []);

  return (
    <section className="py-16 md:py-24 border-t border-line">
      <div className="max-w-page mx-auto px-5 md:px-7">
        <SectionHeader
          label="OPERATIONAL TOOLING"
          title="Built for the people who keep it running."
          subtitle="Room timeline, webhook deliveries, queue health, reconnect diagnostics, replay — first-class. Not a separate product."
        />

        <div className="mt-12 grid lg:grid-cols-3 gap-5">
          <RoomTimelineWidget state={state} />
          <WebhookDeliveriesWidget state={state} />
          <QueueHealthWidget state={state} />
        </div>

        <div className="mt-5 grid lg:grid-cols-2 gap-5">
          <ReconnectDiagnosticsWidget state={state} />
          <ReplayWidget />
        </div>
      </div>
    </section>
  );
}

function WidgetShell({
  title,
  subtitle,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
}): JSX.Element {
  return (
    <div className={cx('surface-2 overflow-hidden', className)}>
      <div className="border-b border-line px-4 py-3">
        <div className="font-mono text-micro uppercase tracking-wide text-fg-3">{title}</div>
        {subtitle && <div className="text-small text-fg-2 mt-0.5">{subtitle}</div>}
      </div>
      <div>{children}</div>
    </div>
  );
}

function RoomTimelineWidget({ state }: { state: SimulatorState | null }): JSX.Element {
  const events = state?.events.slice(-7).reverse() ?? [];
  return (
    <WidgetShell title="ROOM TIMELINE · r/abc-9d">
      <ol className="font-mono text-mono divide-y divide-line">
        {events.length === 0 ? (
          <li className="px-4 py-8 text-fg-3">connecting…</li>
        ) : (
          events.map((e) => (
            <li key={e.id} className="px-4 py-2 flex items-center gap-3">
              <span className="text-fg-3 tabular-nums">{e.ts}</span>
              <span className="text-fg-2 truncate flex-1">{e.kind}</span>
              <span className="text-fg-3 truncate">{e.identity ?? e.meta ?? ''}</span>
            </li>
          ))
        )}
      </ol>
    </WidgetShell>
  );
}

function WebhookDeliveriesWidget({ state }: { state: SimulatorState | null }): JSX.Element {
  return (
    <WidgetShell title="WEBHOOK DELIVERIES">
      <table className="w-full font-mono text-mono">
        <tbody>
          {(state?.webhooks ?? []).map((w) => (
            <tr key={w.id} className="border-t border-line first:border-t-0">
              <td className="px-4 py-2.5 text-fg-2">{w.event}</td>
              <td className="px-2 py-2.5">
                <StatusPill status={w.status} />
              </td>
              <td className="px-2 py-2.5 text-fg-3 tabular-nums text-right">{w.latencyMs}ms</td>
              <td className="px-4 py-2.5 text-fg-3 text-right">{w.age}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </WidgetShell>
  );
}

function StatusPill({
  status,
}: {
  status: 'success' | 'pending' | 'retrying' | 'dlq';
}): JSX.Element {
  const tone = status === 'success' ? 'text-ok' : status === 'dlq' ? 'text-err' : 'text-warn';
  return <span className={cx('text-micro uppercase tracking-wide', tone)}>{status}</span>;
}

function QueueHealthWidget({ state }: { state: SimulatorState | null }): JSX.Element {
  const last = state?.metrics.queueDepthHistory.at(-1) ?? 0;
  return (
    <WidgetShell title="QUEUE HEALTH">
      <div className="px-4 py-4">
        <div className="flex items-baseline justify-between">
          <div>
            <div className="text-h2 text-fg font-medium tabular-nums">{last}</div>
            <div className="text-fg-3 text-small">current depth · webhooks</div>
          </div>
          <div className="text-right">
            <div className="font-mono text-micro uppercase tracking-wide text-ok">consuming</div>
            <div className="text-fg-3 text-small">
              heartbeat {state ? `${Math.round(state.metrics.workerHeartbeatAgeMs / 1000)}s` : '—'}{' '}
              ago
            </div>
          </div>
        </div>
        <div className="mt-4">
          <QueueDepthChart values={state?.metrics.queueDepthHistory ?? []} />
        </div>
      </div>
    </WidgetShell>
  );
}

function ReconnectDiagnosticsWidget({ state }: { state: SimulatorState | null }): JSX.Element {
  return (
    <WidgetShell title="RECONNECT DIAGNOSTICS · last 200 events">
      <table className="w-full font-mono text-mono">
        <thead>
          <tr className="border-b border-line text-fg-3 text-micro uppercase tracking-wide">
            <th className="text-left px-4 py-2">identity</th>
            <th className="text-right px-3 py-2">joined</th>
            <th className="text-right px-3 py-2">left</th>
            <th className="text-right px-3 py-2">churn</th>
            <th className="text-left px-4 py-2">last reason</th>
          </tr>
        </thead>
        <tbody>
          {(state?.reconnects ?? []).map((r) => (
            <tr key={r.identity} className="border-t border-line">
              <td className="px-4 py-2 text-fg-2">{r.identity}</td>
              <td className="px-3 py-2 text-right text-fg tabular-nums">{r.joined}</td>
              <td className="px-3 py-2 text-right text-fg tabular-nums">{r.left}</td>
              <td
                className={cx(
                  'px-3 py-2 text-right tabular-nums',
                  r.churn > 9 ? 'text-warn' : 'text-fg',
                )}
              >
                {r.churn}
              </td>
              <td className="px-4 py-2 text-fg-3">{r.lastReason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </WidgetShell>
  );
}

function ReplayWidget(): JSX.Element {
  return (
    <WidgetShell title="REPLAY · event 1,294,041 → 1,294,512">
      <div className="px-4 py-5">
        <div className="font-mono text-mono text-fg-2 mb-4">
          Drag the slider to walk through the room state at any tick. The system rebuilds
          participants, chat, and moderation projections from the event log without touching the
          live runtime.
        </div>
        <div className="relative h-1 bg-bg-3 rounded-full">
          <div className="absolute inset-y-0 left-0 w-2/3 bg-info rounded-full" />
          <div
            className="absolute -top-1.5 w-4 h-4 rounded-full bg-fg shadow-sm"
            style={{ left: '66%', transform: 'translateX(-50%)' }}
          />
        </div>
        <div className="mt-3 flex items-center justify-between text-fg-3 text-mono font-mono">
          <span>22:01:14</span>
          <span className="text-fg-2">22:14:08 · current</span>
          <span>22:18:33</span>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3">
          <Stat label="Viewers" value="42" />
          <Stat label="Chat msgs" value="187" />
          <Stat label="Reactions" value="1.2k" />
        </div>
      </div>
    </WidgetShell>
  );
}

function Stat({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="surface p-3">
      <div className="font-mono text-micro uppercase tracking-wide text-fg-3">{label}</div>
      <div className="text-h2 text-fg font-medium tabular-nums">{value}</div>
    </div>
  );
}
