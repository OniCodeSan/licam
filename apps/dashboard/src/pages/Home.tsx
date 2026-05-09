/**
 * Operator home: stack status, quick actions, recent activity links.
 *
 * Phase 6 keeps this minimal — the goal is "see at a glance what's
 * happening" not "exhaustive admin surface" (the admin console at
 * /admin/ already covers deeper inspection).
 */
import { useEffect, useState } from 'react';
import { api, apiBase } from '../api/client';
import type { SystemStatus } from '../api/types';

export function Home(): JSX.Element {
  const [status, setStatus] = useState<SystemStatus | null>(null);

  useEffect(() => {
    void api<SystemStatus>('/system/status', { unauthenticated: true }).then(setStatus);
  }, []);

  return (
    <div style={{ maxWidth: 960, margin: '0 auto' }}>
      <h1 style={{ fontSize: 24, marginTop: 0 }}>Welcome back.</h1>
      <p style={{ color: 'var(--muted)' }}>Aurora is running locally. Key URLs:</p>

      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: 16,
          marginTop: 24,
        }}
      >
        <Card title="Reference apps" href="http://localhost:5180/">
          <p>Webinar, classroom, support widget, creator livestream.</p>
        </Card>
        <Card title="Webhook inspector" href="http://localhost:4040">
          <p>Captures every webhook delivery, with signature verification.</p>
        </Card>
        <Card title="Operator console" href={`${apiBase}/admin/`}>
          <p>Force-close rooms, replay events, retry deliveries.</p>
        </Card>
        <Card title="API documentation" href={`${apiBase}/docs`}>
          <p>OpenAPI spec for every endpoint.</p>
        </Card>
      </section>

      <section style={{ marginTop: 32 }}>
        <h2
          style={{
            fontSize: 16,
            color: 'var(--muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
          }}
        >
          Subsystems
        </h2>
        {status ? (
          <div style={{ background: 'var(--panel)', borderRadius: 10, padding: 16, marginTop: 8 }}>
            {Object.entries(status.checks).map(([name, c]) => (
              <div
                key={name}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '8px 0',
                  borderTop: '1px solid var(--line)',
                }}
              >
                <span style={{ textTransform: 'capitalize' }}>{name}</span>
                <span
                  style={{
                    color:
                      c.status === 'ok'
                        ? 'var(--ok)'
                        : c.status === 'degraded'
                          ? 'var(--warn)'
                          : 'var(--err)',
                    fontSize: 12,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                  }}
                >
                  {c.status}
                  {c.latencyMs !== undefined ? ` · ${c.latencyMs}ms` : ''}
                  {c.detail ? ` · ${c.detail}` : ''}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ color: 'var(--muted)', padding: 16 }}>Loading subsystem status…</div>
        )}
      </section>
    </div>
  );
}

function Card({
  title,
  href,
  children,
}: {
  title: string;
  href: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      style={{
        display: 'block',
        background: 'var(--panel)',
        border: '1px solid var(--line)',
        borderRadius: 10,
        padding: 16,
        color: 'var(--fg)',
        textDecoration: 'none',
      }}
    >
      <strong style={{ display: 'block', marginBottom: 6 }}>{title}</strong>
      <span style={{ color: 'var(--muted)', fontSize: 13 }}>{children}</span>
    </a>
  );
}
