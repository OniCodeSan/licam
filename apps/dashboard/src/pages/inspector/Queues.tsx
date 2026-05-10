/**
 * /inspector/queues — workers + events + webhook deliveries.
 */
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { Panel } from '../../components/inspector/Panel';
import { Stat } from '../../components/inspector/Stat';

interface QueuesPayload {
  status: 'ok' | 'degraded' | 'down';
  checks: {
    worker?: {
      status: string;
      meta?: {
        lastHeartbeatMs?: number;
        queues?: string[];
        queueStats?: Array<{ name: string; depth?: number; active?: number; failed?: number }>;
        lastError?: { ts: number; message: string };
      };
    };
    events?: {
      status: string;
      meta?: { length?: number; consumerLag?: Record<string, number> };
    };
    webhooks?: { status: string; meta?: { pending?: number; dlq?: number } };
  };
}

export function QueuesInspector(): JSX.Element {
  const [s, setS] = useState<QueuesPayload | null>(null);
  useEffect(() => {
    let cancelled = false;
    const tick = (): void => {
      void api<QueuesPayload>('/system/queues', { unauthenticated: true })
        .then((r) => !cancelled && setS(r))
        .catch(() => {});
    };
    tick();
    const id = window.setInterval(tick, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  const heartbeatAge = s?.checks.worker?.meta?.lastHeartbeatMs ?? 0;
  return (
    <div style={{ maxWidth: 1080, margin: '0 auto' }}>
      <header style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Queues inspector</h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>
          Worker heartbeat, BullMQ depth, event-stream length, webhook delivery state.
        </p>
      </header>

      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 12,
          marginBottom: 16,
        }}
      >
        <Stat
          label="Worker heartbeat"
          value={Math.round(heartbeatAge / 1000)}
          unit="s ago"
          tone={heartbeatAge < 60_000 ? 'ok' : heartbeatAge < 90_000 ? 'warn' : 'err'}
        />
        <Stat label="Stream length" value={s?.checks.events?.meta?.length ?? '—'} />
        <Stat label="Webhooks pending" value={s?.checks.webhooks?.meta?.pending ?? '—'} />
        <Stat
          label="Webhooks DLQ"
          value={s?.checks.webhooks?.meta?.dlq ?? 0}
          tone={(s?.checks.webhooks?.meta?.dlq ?? 0) > 0 ? 'err' : 'ok'}
        />
      </section>

      <Panel
        title="QUEUE STATS · per worker"
        status={s?.checks.worker?.status === 'ok' ? 'ok' : 'warn'}
      >
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontFamily: 'ui-monospace, Menlo, monospace',
            fontSize: 12,
          }}
        >
          <thead>
            <tr
              style={{
                color: 'var(--muted)',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                fontSize: 10,
              }}
            >
              <th style={{ textAlign: 'left', padding: '8px 14px' }}>queue</th>
              <th style={{ textAlign: 'right', padding: '8px 14px' }}>depth</th>
              <th style={{ textAlign: 'right', padding: '8px 14px' }}>active</th>
              <th style={{ textAlign: 'right', padding: '8px 14px' }}>failed</th>
            </tr>
          </thead>
          <tbody>
            {(
              s?.checks.worker?.meta?.queueStats ??
              s?.checks.worker?.meta?.queues?.map((name) => ({ name })) ??
              []
            ).map((q) => (
              <tr key={q.name} style={{ borderTop: '1px solid var(--line)' }}>
                <td style={{ padding: '8px 14px' }}>{q.name}</td>
                <td
                  style={{
                    padding: '8px 14px',
                    textAlign: 'right',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {(q as { depth?: number }).depth ?? '—'}
                </td>
                <td
                  style={{
                    padding: '8px 14px',
                    textAlign: 'right',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {(q as { active?: number }).active ?? '—'}
                </td>
                <td
                  style={{
                    padding: '8px 14px',
                    textAlign: 'right',
                    fontVariantNumeric: 'tabular-nums',
                    color: ((q as { failed?: number }).failed ?? 0) > 0 ? 'var(--warn)' : undefined,
                  }}
                >
                  {(q as { failed?: number }).failed ?? '—'}
                </td>
              </tr>
            ))}
            {(s?.checks.worker?.meta?.queueStats ?? []).length === 0 &&
              (s?.checks.worker?.meta?.queues ?? []).length === 0 && (
                <tr>
                  <td colSpan={4} style={{ padding: 14, color: 'var(--muted)' }}>
                    no worker heartbeat yet
                  </td>
                </tr>
              )}
          </tbody>
        </table>
        {s?.checks.worker?.meta?.lastError && (
          <div
            style={{
              padding: 14,
              borderTop: '1px solid var(--line)',
              color: 'var(--err)',
              fontFamily: 'ui-monospace, Menlo, monospace',
              fontSize: 12,
            }}
          >
            last error: {s.checks.worker.meta.lastError.message}
          </div>
        )}
      </Panel>

      <div style={{ marginTop: 16 }}>
        <Panel title="EVENT STREAM CONSUMER LAG">
          <div style={{ padding: 14 }}>
            {Object.entries(s?.checks.events?.meta?.consumerLag ?? {}).length === 0 ? (
              <div style={{ color: 'var(--muted)', fontSize: 13 }}>no consumer groups yet</div>
            ) : (
              Object.entries(s?.checks.events?.meta?.consumerLag ?? {}).map(([name, lag]) => (
                <div
                  key={name}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '6px 0',
                    borderTop: '1px solid var(--line)',
                    fontFamily: 'ui-monospace, Menlo, monospace',
                    fontSize: 12,
                  }}
                >
                  <span>{name}</span>
                  <span style={{ color: lag > 100 ? 'var(--warn)' : 'var(--fg)' }}>{lag}</span>
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
