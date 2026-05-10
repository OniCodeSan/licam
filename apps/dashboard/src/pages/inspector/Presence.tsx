/**
 * /inspector/presence — global presence pulse.
 *
 * Phase 8 ships a coarse view: cross-process WS active count + per-room
 * presence ZSET length (read via /system/runtime). Per-room drill-down
 * arrives when the admin api exposes a list-rooms endpoint with presence
 * counts (Phase 9).
 */
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { Panel } from '../../components/inspector/Panel';
import { Stat } from '../../components/inspector/Stat';

interface RuntimePayload {
  checks: {
    websockets?: { meta?: { active?: number; reconnectsLast60s?: number } };
    rooms?: { meta?: { active?: number; churnLast5m?: number } };
  };
}

export function PresenceInspector(): JSX.Element {
  const [s, setS] = useState<RuntimePayload | null>(null);
  useEffect(() => {
    let cancelled = false;
    const tick = (): void => {
      void api<RuntimePayload>('/system/runtime', { unauthenticated: true })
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

  return (
    <div style={{ maxWidth: 1080, margin: '0 auto' }}>
      <header style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Presence inspector</h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>
          Cross-process WebSocket count + room churn. Use the operator console (<code>/admin/</code>
          ) for per-room presence diff.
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
        <Stat label="WS active" value={s?.checks.websockets?.meta?.active ?? '—'} />
        <Stat
          label="Reconnects · 60s"
          value={s?.checks.websockets?.meta?.reconnectsLast60s ?? '—'}
        />
        <Stat label="Active rooms" value={s?.checks.rooms?.meta?.active ?? '—'} />
        <Stat label="Churn · 5m" value={s?.checks.rooms?.meta?.churnLast5m ?? '—'} />
      </section>

      <Panel title="HOW PRESENCE STAYS CONSISTENT">
        <div
          style={{
            padding: 16,
            color: 'var(--muted)',
            fontSize: 13,
            lineHeight: 1.6,
          }}
        >
          The api keeps a per-room sorted set in Redis (<code>aurora:presence:room:&lt;id&gt;</code>
          ) where the score is each connection's last heartbeat ms. Heartbeats older than{' '}
          <code>PRESENCE_TTL_S</code> get evicted on the next reaper sweep. Postgres (
          <code>core.live_participants</code>) is the source of truth for who joined; Redis is the
          source of truth for who's still there right now. The reaper closes the gap between the two
          on every pass.
        </div>
      </Panel>
    </div>
  );
}
