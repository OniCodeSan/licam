/**
 * Single big-number stat tile. Used by every inspector page.
 */
import { type ReactNode } from 'react';

interface StatProps {
  label: string;
  value: ReactNode;
  unit?: string;
  trend?: 'up' | 'down' | 'flat';
  tone?: 'ok' | 'warn' | 'err' | 'neutral';
}

const TONE: Record<NonNullable<StatProps['tone']>, string> = {
  ok: 'var(--ok)',
  warn: 'var(--warn)',
  err: 'var(--err)',
  neutral: 'var(--fg)',
};

export function Stat({ label, value, unit, trend, tone = 'neutral' }: StatProps): JSX.Element {
  return (
    <div
      style={{
        background: 'var(--panel)',
        border: '1px solid var(--line)',
        borderRadius: 10,
        padding: '14px 16px',
      }}
    >
      <div
        style={{
          fontFamily: 'ui-monospace, Menlo, monospace',
          fontSize: 11,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: 'var(--muted)',
        }}
      >
        {label}
      </div>
      <div style={{ marginTop: 4, display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span
          style={{
            fontSize: 24,
            fontWeight: 500,
            fontVariantNumeric: 'tabular-nums',
            color: TONE[tone],
          }}
        >
          {value}
        </span>
        {unit && <span style={{ color: 'var(--muted)', fontSize: 12 }}>{unit}</span>}
        {trend === 'up' && <span style={{ color: 'var(--warn)', fontSize: 12 }}>↑</span>}
        {trend === 'down' && <span style={{ color: 'var(--ok)', fontSize: 12 }}>↓</span>}
      </div>
    </div>
  );
}
