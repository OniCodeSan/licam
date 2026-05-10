/**
 * /inspector/workers — focused on the worker process: heartbeat age,
 * queue assignment, last error.
 */
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { Panel } from '../../components/inspector/Panel';
import { Stat } from '../../components/inspector/Stat';

interface Payload {
  checks: {
    worker?: {
      status: string;
      meta?: {
        lastHeartbeatMs?: number;
        queues?: string[];
        queueStats?: Array<Record<string, unknown>>;
        lastError?: { ts: number; message: string };
      };
    };
  };
}

export function WorkersInspector(): JSX.Element {
  const [s, setS] = useState<Payload | null>(null);
  useEffect(() => {
    let cancelled = false;
    const tick = (): void => {
      void api<Payload>('/system/queues', { unauthenticated: true })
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

  const w = s?.checks.worker;
  const age = w?.meta?.lastHeartbeatMs ?? 0;
  return (
    <div style={{ maxWidth: 1080, margin: '0 auto' }}>
      <header style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Workers inspector</h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>
          Liveness via Redis heartbeat. The worker writes a JSON payload every 30s with queue
          assignment + the most recent unhandled rejection.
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
          label="Worker status"
          value={w?.status ?? '—'}
          tone={w?.status === 'ok' ? 'ok' : 'warn'}
        />
        <Stat
          label="Heartbeat"
          value={Math.round(age / 1000)}
          unit="s ago"
          tone={age < 60_000 ? 'ok' : age < 90_000 ? 'warn' : 'err'}
        />
        <Stat label="Queue count" value={w?.meta?.queues?.length ?? 0} />
      </section>

      <Panel title="ASSIGNED QUEUES">
        <div style={{ padding: 14, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(w?.meta?.queues ?? []).map((q) => (
            <span
              key={q}
              style={{
                padding: '4px 10px',
                borderRadius: 6,
                border: '1px solid var(--line)',
                fontFamily: 'ui-monospace, Menlo, monospace',
                fontSize: 11,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: 'var(--muted)',
              }}
            >
              {q}
            </span>
          ))}
          {(w?.meta?.queues ?? []).length === 0 && (
            <span style={{ color: 'var(--muted)', fontSize: 13 }}>no queues assigned</span>
          )}
        </div>
      </Panel>

      {w?.meta?.lastError && (
        <div style={{ marginTop: 16 }}>
          <Panel title="LAST ERROR" status="err" statusLabel="captured">
            <div
              style={{
                padding: 14,
                fontFamily: 'ui-monospace, Menlo, monospace',
                fontSize: 12,
                color: 'var(--err)',
              }}
            >
              {new Date(w.meta.lastError.ts).toISOString()} ·{' '}
              <span style={{ color: 'var(--fg)' }}>{w.meta.lastError.message}</span>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
