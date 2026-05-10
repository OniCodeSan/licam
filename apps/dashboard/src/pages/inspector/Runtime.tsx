/**
 * /inspector/runtime — memory + websockets + rooms.
 * Polls /system/runtime every 5s.
 */
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { Panel } from '../../components/inspector/Panel';
import { Stat } from '../../components/inspector/Stat';

interface RuntimePayload {
  status: 'ok' | 'degraded' | 'down';
  uptimeSeconds: number;
  checks: {
    memory?: { meta?: { rssMb?: number; heapUsedMb?: number; externalMb?: number } };
    websockets?: {
      meta?: { active?: number; reconnectsLast60s?: number; killedByLimiter?: number };
    };
    rooms?: { meta?: { active?: number; createdLast5m?: number; churnLast5m?: number } };
  };
}

export function RuntimeInspector(): JSX.Element {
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
        <h1 style={{ margin: 0, fontSize: 22 }}>Runtime inspector</h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>
          Live snapshot of memory, websocket counts, and room churn. Polls every 5s.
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
          tone={(s?.checks.websockets?.meta?.reconnectsLast60s ?? 0) > 50 ? 'warn' : 'neutral'}
        />
        <Stat
          label="Killed by limiter"
          value={s?.checks.websockets?.meta?.killedByLimiter ?? 0}
          tone={(s?.checks.websockets?.meta?.killedByLimiter ?? 0) > 0 ? 'warn' : 'neutral'}
        />
      </section>

      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 12,
          marginBottom: 16,
        }}
      >
        <Stat label="Active rooms" value={s?.checks.rooms?.meta?.active ?? '—'} />
        <Stat label="Created · 5m" value={s?.checks.rooms?.meta?.createdLast5m ?? '—'} />
        <Stat label="Churn · 5m" value={s?.checks.rooms?.meta?.churnLast5m ?? '—'} />
      </section>

      <Panel title="MEMORY" subtitle="this api process">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 0 }}>
          {(['rssMb', 'heapUsedMb', 'externalMb'] as const).map((k, i) => (
            <div
              key={k}
              style={{
                padding: 14,
                borderLeft: i > 0 ? '1px solid var(--line)' : 'none',
              }}
            >
              <div
                style={{
                  fontFamily: 'ui-monospace, Menlo, monospace',
                  fontSize: 11,
                  textTransform: 'uppercase',
                  color: 'var(--muted)',
                  letterSpacing: '0.06em',
                }}
              >
                {k}
              </div>
              <div
                style={{
                  fontSize: 20,
                  marginTop: 4,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {s?.checks.memory?.meta?.[k] ?? '—'}
                <span style={{ color: 'var(--muted)', fontSize: 12, marginLeft: 4 }}>MB</span>
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
