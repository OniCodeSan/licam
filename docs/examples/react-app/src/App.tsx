/**
 * Aurora React example.
 *
 * This app reads `apiBase`, `roomId`, and either `embedToken` (one-shot) or
 * `mintUrl` (a customer-side endpoint that returns a join-token) from the
 * URL. Run `pnpm seed:demo` to print a ready-to-paste link.
 */
import {
  AuroraProvider,
  RealtimeRoom,
  usePresence,
  useRoom,
  type AuroraProviderConfig,
} from '@aurora/sdk-react';
import type { TokenBundle, TokenProvider } from '@aurora/sdk-js';
import { useMemo } from 'react';

interface Params {
  apiBase: string;
  roomId: string;
  embedToken?: string;
  expiresAtMs?: number;
  livekitUrl?: string;
  livekitToken?: string;
  mintUrl?: string;
}

function readParams(): Params | null {
  const u = new URLSearchParams(window.location.search);
  const apiBase = u.get('apiBase') ?? '';
  const roomId = u.get('roomId') ?? '';
  if (!apiBase || !roomId) return null;
  return {
    apiBase,
    roomId,
    embedToken: u.get('embedToken') ?? undefined,
    expiresAtMs: Number(u.get('expiresAtMs')) || undefined,
    livekitUrl: u.get('livekitUrl') ?? undefined,
    livekitToken: u.get('livekitToken') ?? undefined,
    mintUrl: u.get('mintUrl') ?? undefined,
  };
}

export function App() {
  const params = readParams();
  if (!params) {
    return (
      <main style={{ padding: 24 }}>
        <h1>Aurora React example</h1>
        <p>
          Append <code>?apiBase=&roomId=&embedToken=</code> (or <code>&mintUrl=</code>) to the URL.
          Or run <code>pnpm seed:demo</code> for a paste-ready link.
        </p>
      </main>
    );
  }
  return <Bootstrap params={params} />;
}

function Bootstrap({ params }: { params: Params }) {
  const tokenProvider = useMemo<TokenProvider>(
    () => async () => {
      // Simplest path: token came in via URL.
      if (params.embedToken) {
        const bundle: TokenBundle = {
          embedToken: params.embedToken,
          embedExpiresAtMs: params.expiresAtMs ?? Date.now() + 5 * 60 * 1000,
          livekitUrl: params.livekitUrl,
          livekitToken: params.livekitToken,
        };
        return bundle;
      }
      // Otherwise, hit the customer-side mint endpoint.
      if (params.mintUrl) {
        const r = await fetch(params.mintUrl, { method: 'POST' });
        if (!r.ok) throw new Error(`mint ${r.status}`);
        const data = (await r.json()) as {
          embedToken: string;
          embedExpiresIn: number;
          livekitUrl?: string;
          livekitToken?: string;
        };
        return {
          embedToken: data.embedToken,
          embedExpiresAtMs: Date.now() + data.embedExpiresIn * 1000,
          livekitUrl: data.livekitUrl,
          livekitToken: data.livekitToken,
        };
      }
      throw new Error('no token source available');
    },
    [params.embedToken, params.expiresAtMs, params.livekitUrl, params.livekitToken, params.mintUrl],
  );

  const config: AuroraProviderConfig = {
    apiBase: params.apiBase,
    tokenProvider,
    defaults: { debug: true },
  };

  return (
    <AuroraProvider {...config}>
      <main style={{ padding: 24 }}>
        <h1>Aurora React example</h1>
        <RealtimeRoom roomId={params.roomId}>
          <Body />
        </RealtimeRoom>
      </main>
    </AuroraProvider>
  );
}

function Body() {
  const { state } = useRoom();
  const participants = usePresence();
  return (
    <section>
      <p>
        state: <code>{state}</code>
      </p>
      <p>participants: {participants.length}</p>
      <ul>
        {participants.map((p) => (
          <li key={p.identity}>
            {p.identity} <small>({p.role})</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
