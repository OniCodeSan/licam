/**
 * Polls /system/status every 5s and renders a status pill in the topbar.
 * Click expands to per-subsystem detail.
 */
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { SystemStatus } from '../api/types';

const POLL_MS = 5_000;

const COLOR: Record<string, string> = {
  ok: 'var(--ok)',
  degraded: 'var(--warn)',
  down: 'var(--err)',
  unknown: 'var(--muted)',
};

export function HealthBeacon(): JSX.Element {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const tick = async (): Promise<void> => {
      try {
        const s = await api<SystemStatus>('/system/status', { unauthenticated: true });
        if (!cancelled) {
          setStatus(s);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      }
    };
    void tick();
    const id = setInterval(() => void tick(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const overall = error ? 'down' : (status?.status ?? 'unknown');
  const label = error ? 'down' : (status?.status ?? 'connecting');

  return (
    <div style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen((o) => !o)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 10px',
          borderRadius: 8,
          border: '1px solid var(--line)',
          background: 'var(--panel)',
          color: 'var(--fg)',
          font: 'inherit',
          cursor: 'pointer',
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: COLOR[overall] ?? COLOR.unknown,
            display: 'inline-block',
          }}
        />
        <span style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          {label}
        </span>
      </button>
      {open && status && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            background: 'var(--panel)',
            border: '1px solid var(--line)',
            borderRadius: 10,
            padding: 12,
            minWidth: 280,
            zIndex: 30,
            boxShadow: '0 12px 24px rgba(0, 0, 0, 0.4)',
          }}
        >
          <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 8 }}>
            Aurora {status.version} · uptime {Math.round(status.uptimeSeconds / 60)}m
          </div>
          {Object.entries(status.checks).map(([name, c]) => (
            <div
              key={name}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                padding: '4px 0',
                borderTop: '1px solid var(--line)',
              }}
            >
              <span style={{ textTransform: 'capitalize' }}>{name}</span>
              <span
                style={{
                  color: COLOR[c.status],
                  fontSize: 11,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
                title={c.detail}
              >
                {c.status}
                {c.latencyMs !== undefined ? ` · ${c.latencyMs}ms` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
