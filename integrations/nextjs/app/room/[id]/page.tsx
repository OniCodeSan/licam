/**
 * Server component that mints a token and hands it to a client component.
 * The client component renders the iframe embed.
 *
 * Why server-side: the API key never reaches the browser, and the page is
 * fully cacheable per-(roomId, userId) — easy CDN integration later.
 */
import { headers } from 'next/headers';

interface JoinTokenResponse {
  embedToken: string;
  embedExpiresIn: number;
  livekitUrl: string;
  livekitToken: string;
  livekitRoom: string;
  roomId: string;
  sessionId: string;
  identity: string;
  role: string;
}

async function mintToken(roomId: string): Promise<JoinTokenResponse> {
  const h = await headers();
  const proto = h.get('x-forwarded-proto') ?? 'http';
  const host = h.get('host') ?? 'localhost:3000';
  const r = await fetch(`${proto}://${host}/api/aurora/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomId }),
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(`mint_failed: ${r.status}`);
  return (await r.json()) as JoinTokenResponse;
}

export default async function RoomPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<JSX.Element> {
  const { id } = await params;
  const jt = await mintToken(id);
  const embedOrigin = process.env.NEXT_PUBLIC_AURORA_EMBED_ORIGIN ?? 'http://localhost:5175';
  const apiBase = process.env.NEXT_PUBLIC_AURORA_API_BASE ?? 'http://localhost:3000';
  const expiresAtMs = Date.now() + jt.embedExpiresIn * 1000;

  // Pass the (roomId, embedToken) to a client island via URL params on the iframe src.
  const src = `${embedOrigin}/?apiBase=${encodeURIComponent(apiBase)}&roomId=${jt.roomId}&embedToken=${encodeURIComponent(jt.embedToken)}&expiresAtMs=${expiresAtMs}&livekitUrl=${encodeURIComponent(jt.livekitUrl)}&livekitToken=${encodeURIComponent(jt.livekitToken)}`;

  return (
    <main style={{ padding: 24 }}>
      <h1>Room {id}</h1>
      <iframe
        src={src}
        allow="autoplay; clipboard-read"
        style={{ width: '100%', aspectRatio: '16 / 9', border: '1px solid #ddd', borderRadius: 8 }}
      />
    </main>
  );
}
