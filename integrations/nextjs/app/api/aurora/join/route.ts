/**
 * Aurora token-mint route handler.
 *
 * Auth: the request body is trusted only after YOUR auth check passes. The
 * snippet below assumes a valid session is required to call this endpoint.
 * Replace `getSession` with your real session helper.
 */
import { NextResponse } from 'next/server';

interface MintRequest {
  roomId: string;
  identity?: string;
  role?: 'host' | 'co_host' | 'viewer' | 'moderator';
}

async function getSession(): Promise<{ userId: string } | null> {
  // TODO: integrate your real session helper (e.g. auth(), getServerSession()).
  return { userId: 'demo-user' };
}

export async function POST(req: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });

  const body = (await req.json()) as MintRequest;
  if (!body.roomId) {
    return NextResponse.json({ error: 'missing_roomId' }, { status: 400 });
  }

  const apiBase = process.env.AURORA_API_BASE;
  const apiKey = process.env.AURORA_API_KEY;
  if (!apiBase || !apiKey) {
    return NextResponse.json({ error: 'aurora_not_configured' }, { status: 500 });
  }

  const r = await fetch(`${apiBase}/v1/rooms/${body.roomId}/join-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({
      identity: body.identity ?? session.userId,
      role: body.role ?? 'viewer',
      ttlSeconds: 300,
    }),
    cache: 'no-store',
  });

  if (!r.ok) {
    const text = await r.text();
    return NextResponse.json(
      { error: 'mint_failed', status: r.status, body: text.slice(0, 200) },
      { status: 502 },
    );
  }

  return NextResponse.json(await r.json());
}
