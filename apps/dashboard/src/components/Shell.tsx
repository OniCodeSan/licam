/**
 * App shell: topbar with brand + nav + health beacon. Renders children
 * in the main pane.
 */
import { type ReactNode } from 'react';
import { navigate, useRoute } from '../lib/router';
import { HealthBeacon } from './HealthBeacon';

const NAV: { route: string; label: string }[] = [
  { route: '/home', label: 'Home' },
  { route: '/inspector/runtime', label: 'Runtime' },
  { route: '/inspector/queues', label: 'Queues' },
  { route: '/inspector/workers', label: 'Workers' },
  { route: '/inspector/replay', label: 'Replay' },
  { route: '/inspector/presence', label: 'Presence' },
];

export function Shell({ children }: { children: ReactNode }): JSX.Element {
  const route = useRoute();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '12px 24px',
          borderBottom: '1px solid var(--line)',
          background: 'var(--panel)',
        }}
      >
        <div style={{ fontWeight: 700, letterSpacing: '0.06em' }}>AURORA</div>
        <nav style={{ display: 'flex', gap: 14, marginLeft: 16 }}>
          {NAV.map((n) => (
            <a
              key={n.route}
              href={`#${n.route}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(n.route);
              }}
              style={{
                color: route === n.route ? 'var(--fg)' : 'var(--muted)',
                fontSize: 13,
                fontWeight: route === n.route ? 600 : 400,
              }}
            >
              {n.label}
            </a>
          ))}
        </nav>
        <div style={{ marginLeft: 'auto' }}>
          <HealthBeacon />
        </div>
      </header>
      <main style={{ padding: 24, flex: 1 }}>{children}</main>
    </div>
  );
}
