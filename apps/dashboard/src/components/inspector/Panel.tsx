/**
 * Reusable panel for inspector pages — title strip, optional status pill,
 * children body. Same visual language as the homepage runtime widgets.
 */
import type { ReactNode } from 'react';

type Tone = 'ok' | 'warn' | 'err' | 'idle';

interface PanelProps {
  title: string;
  subtitle?: string;
  status?: Tone;
  statusLabel?: string;
  children: ReactNode;
}

const TONE: Record<Tone, string> = {
  ok: 'var(--ok)',
  warn: 'var(--warn)',
  err: 'var(--err)',
  idle: 'var(--muted)',
};

export function Panel({ title, subtitle, status, statusLabel, children }: PanelProps): JSX.Element {
  return (
    <div
      style={{
        background: 'var(--panel)',
        border: '1px solid var(--line)',
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '12px 16px',
          borderBottom: '1px solid var(--line)',
        }}
      >
        <div>
          <div
            style={{
              fontFamily: 'ui-monospace, Menlo, monospace',
              fontSize: 11,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: 'var(--muted)',
            }}
          >
            {title}
          </div>
          {subtitle && <div style={{ marginTop: 2, fontSize: 13 }}>{subtitle}</div>}
        </div>
        {status && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontFamily: 'ui-monospace, Menlo, monospace',
              fontSize: 11,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: TONE[status],
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: TONE[status],
                display: 'inline-block',
              }}
            />
            {statusLabel ?? status}
          </span>
        )}
      </div>
      <div>{children}</div>
    </div>
  );
}
