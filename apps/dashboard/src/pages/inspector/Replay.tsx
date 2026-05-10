/**
 * /inspector/replay — backlog + last-replay timestamp.
 */
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { Panel } from '../../components/inspector/Panel';
import { Stat } from '../../components/inspector/Stat';

interface ReplayPayload {
  status: 'ok' | 'degraded' | 'down';
  checks: {
    replay?: { status: string; meta?: { backlog?: number; lastReplayedAt?: string | null } };
  };
}

export function ReplayInspector(): JSX.Element {
  const [s, setS] = useState<ReplayPayload | null>(null);
  useEffect(() => {
    let cancelled = false;
    const tick = (): void => {
      void api<ReplayPayload>('/system/replay', { unauthenticated: true })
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

  const backlog = s?.checks.replay?.meta?.backlog ?? 0;
  return (
    <div style={{ maxWidth: 1080, margin: '0 auto' }}>
      <header style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Replay inspector</h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>
          Replay drives webhook re-delivery + backfills. Backlog should sit near zero in steady
          state.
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
          label="Backlog"
          value={backlog}
          tone={backlog > 1000 ? 'err' : backlog > 100 ? 'warn' : 'ok'}
        />
        <Stat
          label="Last replayed"
          value={
            s?.checks.replay?.meta?.lastReplayedAt
              ? new Date(s.checks.replay.meta.lastReplayedAt).toLocaleTimeString()
              : '—'
          }
        />
      </section>

      <Panel title="HOW TO REPLAY AN EVENT" subtitle="admin endpoints">
        <div style={{ padding: 16, fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12 }}>
          <p style={{ color: 'var(--muted)', marginTop: 0 }}>
            Replay re-publishes an event onto the bus. Webhook deliveries are deduped on the unique
            constraint, so calling replay twice is a no-op for endpoints that already saw it.
          </p>
          <pre
            style={{
              background: 'var(--bg-2)',
              border: '1px solid var(--line)',
              padding: 12,
              borderRadius: 6,
              overflow: 'auto',
            }}
          >
            {`POST /v1/admin/events/<event_id>/replay
  X-Admin-Key: <ADMIN_API_KEY>

POST /v1/admin/deliveries/<delivery_id>/retry
  X-Admin-Key: <ADMIN_API_KEY>`}
          </pre>
        </div>
      </Panel>
    </div>
  );
}
