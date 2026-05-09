/**
 * Onboarding wizard. Three screens:
 *   1. Welcome — confirm the demo workspace exists
 *   2. ConnectFirstRoom — open the embed in an iframe, prove realtime works
 *   3. CopyPaste — show snippets pre-filled with the demo apiKey/roomId
 *
 * On entry: hits /v1/first-run, persists the session token to localStorage.
 * On finish: POST /v1/first-run/dismiss, navigates to /home.
 */
import { useEffect, useState } from 'react';
import { api, apiBase, setToken } from '../api/client';
import type { FirstRunPayload, JoinTokenResponse } from '../api/types';
import { navigate } from '../lib/router';

const EMBED_ORIGIN = (import.meta.env.VITE_AURORA_EMBED_ORIGIN ?? 'http://localhost:5175').replace(
  /\/$/,
  '',
);

export function Onboarding(): JSX.Element {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [first, setFirst] = useState<FirstRunPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const fr = await api<FirstRunPayload>('/v1/first-run', { unauthenticated: true });
        if (cancelled) return;
        setToken(fr.sessionToken);
        setFirst(fr);
      } catch (err) {
        // 404 = no first-run state. Send the operator to home; they can
        // log in via /v1/auth/login if they're not auto-provisioned.
        const status = (err as { status?: number }).status;
        if (status === 404) {
          navigate('/home');
        } else {
          setError((err as Error).message);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <ErrorState message={error} />;
  if (!first) return <Loading />;

  return (
    <div style={{ maxWidth: 720, margin: '64px auto', padding: 24 }}>
      <Stepper current={step} />
      {step === 0 && <Welcome first={first} onNext={() => setStep(1)} />}
      {step === 1 && <ConnectFirstRoom first={first} onNext={() => setStep(2)} />}
      {step === 2 && (
        <CopyPaste
          first={first}
          onDone={() => {
            void api('/v1/first-run/dismiss', { method: 'POST' }).catch(() => {});
            navigate('/home');
          }}
        />
      )}
    </div>
  );
}

function Stepper({ current }: { current: 0 | 1 | 2 }): JSX.Element {
  return (
    <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          style={{
            flex: 1,
            height: 4,
            borderRadius: 2,
            background: i <= current ? 'var(--accent)' : 'var(--line)',
            transition: 'background 0.2s',
          }}
        />
      ))}
    </div>
  );
}

function Welcome({ first, onNext }: { first: FirstRunPayload; onNext: () => void }): JSX.Element {
  return (
    <section>
      <h1 style={{ fontSize: 28, marginTop: 0 }}>Aurora is up.</h1>
      <p style={{ color: 'var(--muted)' }}>
        We seeded a demo workspace + room + API key. You're already logged in as the owner.
      </p>
      <dl
        style={{
          display: 'grid',
          gridTemplateColumns: 'max-content 1fr',
          gap: '6px 14px',
          background: 'var(--panel)',
          padding: 16,
          borderRadius: 8,
          margin: '20px 0',
        }}
      >
        <dt style={{ color: 'var(--muted)' }}>Workspace</dt>
        <dd style={{ margin: 0 }}>
          <code>{first.workspace.slug}</code>
        </dd>
        <dt style={{ color: 'var(--muted)' }}>Owner</dt>
        <dd style={{ margin: 0 }}>{first.owner.email}</dd>
        <dt style={{ color: 'var(--muted)' }}>API key</dt>
        <dd style={{ margin: 0 }}>
          <code>{first.apiKey.prefix}…</code> <Reveal value={first.apiKey.raw} />
        </dd>
        <dt style={{ color: 'var(--muted)' }}>Room</dt>
        <dd style={{ margin: 0 }}>
          <code>{first.room.id.slice(0, 8)}…</code>
        </dd>
      </dl>
      <PrimaryButton onClick={onNext}>Open the demo room →</PrimaryButton>
    </section>
  );
}

function ConnectFirstRoom({
  first,
  onNext,
}: {
  first: FirstRunPayload;
  onNext: () => void;
}): JSX.Element {
  const [join, setJoin] = useState<JoinTokenResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch(`${apiBase}/v1/rooms/${first.room.id}/join-token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-Key': first.apiKey.raw },
          body: JSON.stringify({ identity: 'dashboard-owner', role: 'host', ttlSeconds: 300 }),
        });
        if (!r.ok) throw new Error(`join-token ${r.status}: ${await r.text()}`);
        const jt = (await r.json()) as JoinTokenResponse;
        if (!cancelled) setJoin(jt);
      } catch (e) {
        if (!cancelled) setErr((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [first]);

  const embedSrc = join
    ? `${EMBED_ORIGIN}/?` +
      new URLSearchParams({
        apiBase,
        roomId: join.roomId,
        embedToken: join.embedToken,
        expiresAtMs: String(Date.now() + join.embedExpiresIn * 1000),
        livekitUrl: join.livekitUrl,
        livekitToken: join.livekitToken,
      }).toString()
    : '';

  return (
    <section>
      <h1 style={{ fontSize: 28, marginTop: 0 }}>Live in 10 seconds.</h1>
      <p style={{ color: 'var(--muted)' }}>
        That's your real room running through the real WS path. The embed below talks to the API you
        just booted.
      </p>
      <div
        style={{
          margin: '16px 0',
          aspectRatio: '16 / 9',
          background: '#000',
          borderRadius: 10,
          overflow: 'hidden',
        }}
      >
        {join ? (
          <iframe
            src={embedSrc}
            allow="autoplay; clipboard-read"
            style={{ width: '100%', height: '100%', border: 0 }}
          />
        ) : err ? (
          <div style={{ padding: 24, color: 'var(--err)' }}>{err}</div>
        ) : (
          <Loading />
        )}
      </div>
      <PrimaryButton onClick={onNext}>Looks good — show me the snippet →</PrimaryButton>
    </section>
  );
}

function CopyPaste({ first, onDone }: { first: FirstRunPayload; onDone: () => void }): JSX.Element {
  const [tab, setTab] = useState<'react' | 'next' | 'curl' | 'iframe'>('react');
  const snippets = makeSnippets(first);
  return (
    <section>
      <h1 style={{ fontSize: 28, marginTop: 0 }}>Ship it.</h1>
      <p style={{ color: 'var(--muted)' }}>
        Pre-filled with your API key + room id. Paste it into your stack and you're done.
      </p>
      <div style={{ display: 'flex', gap: 4, marginBottom: 8, marginTop: 16 }}>
        {(['react', 'next', 'curl', 'iframe'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              padding: '6px 12px',
              border: '1px solid var(--line)',
              borderRadius: 6,
              background: tab === t ? 'var(--panel-2)' : 'transparent',
              color: 'var(--fg)',
              font: 'inherit',
              cursor: 'pointer',
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <pre
        style={{
          background: 'var(--panel-2)',
          border: '1px solid var(--line)',
          padding: 16,
          borderRadius: 8,
          overflow: 'auto',
          maxHeight: 360,
          margin: 0,
        }}
      >
        <code>{snippets[tab]}</code>
      </pre>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button
          onClick={() => void navigator.clipboard.writeText(snippets[tab])}
          style={{
            padding: '8px 14px',
            border: '1px solid var(--line)',
            background: 'transparent',
            color: 'var(--fg)',
            borderRadius: 8,
            cursor: 'pointer',
          }}
        >
          Copy
        </button>
        <PrimaryButton onClick={onDone}>I've got it — open the dashboard</PrimaryButton>
      </div>
    </section>
  );
}

function makeSnippets(f: FirstRunPayload): Record<'react' | 'next' | 'curl' | 'iframe', string> {
  const apiKey = f.apiKey.raw;
  const roomId = f.room.id;
  return {
    react: `import { AuroraProvider, RealtimeRoom, useChat } from '@aurora/sdk-react';

export function App() {
  return (
    <AuroraProvider apiBase="${apiBase}">
      <RealtimeRoom
        roomId="${roomId}"
        tokenProvider={async () => {
          const r = await fetch('/api/aurora/join', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ roomId: '${roomId}' }),
          });
          return r.json();
        }}
        autoConnect
      >
        <Chat />
      </RealtimeRoom>
    </AuroraProvider>
  );
}`,
    next: `// app/api/aurora/join/route.ts
export async function POST(req: Request) {
  const { roomId, identity = 'guest' } = await req.json();
  const r = await fetch('${apiBase}/v1/rooms/' + roomId + '/join-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': process.env.AURORA_API_KEY! },
    body: JSON.stringify({ identity, role: 'viewer', ttlSeconds: 300 }),
  });
  return new Response(await r.text(), { status: r.status });
}

// .env.local
// AURORA_API_KEY=${apiKey}`,
    curl: `# Mint an embed token from your backend (server-side ONLY):
curl -X POST '${apiBase}/v1/rooms/${roomId}/join-token' \\
  -H 'X-API-Key: ${apiKey}' \\
  -H 'Content-Type: application/json' \\
  -d '{"identity":"alice","role":"viewer","ttlSeconds":300}'`,
    iframe: `<!-- Drop into any HTML page -->
<iframe
  src="${EMBED_ORIGIN}/?apiBase=${encodeURIComponent(apiBase)}&roomId=${roomId}&embedToken=YOUR_MINTED_TOKEN&expiresAtMs=…"
  allow="autoplay; clipboard-read"
  style="width:100%;aspect-ratio:16/9;border:0"
></iframe>`,
  };
}

function Reveal({ value }: { value: string }): JSX.Element {
  const [shown, setShown] = useState(false);
  return (
    <button
      onClick={() => {
        setShown((s) => !s);
        if (!shown) void navigator.clipboard.writeText(value);
      }}
      style={{
        marginLeft: 8,
        padding: '2px 8px',
        fontSize: 11,
        border: '1px solid var(--line)',
        background: 'transparent',
        color: 'var(--accent)',
        borderRadius: 6,
        cursor: 'pointer',
      }}
    >
      {shown ? 'copied — click to hide' : 'show + copy'}
    </button>
  );
}

function PrimaryButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '10px 18px',
        border: 0,
        borderRadius: 8,
        background: 'var(--accent)',
        color: 'var(--accent-fg)',
        fontWeight: 600,
        cursor: 'pointer',
        font: 'inherit',
      }}
    >
      {children}
    </button>
  );
}

function Loading(): JSX.Element {
  return <div style={{ padding: 32, color: 'var(--muted)', textAlign: 'center' }}>Connecting…</div>;
}

function ErrorState({ message }: { message: string }): JSX.Element {
  return (
    <div style={{ padding: 32, color: 'var(--err)' }}>
      Onboarding failed: <code>{message}</code>
    </div>
  );
}
