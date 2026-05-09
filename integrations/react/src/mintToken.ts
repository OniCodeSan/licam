/**
 * Calls YOUR backend, which mints the embed token using its server-only
 * Aurora API key. The browser must NEVER hold an `ak_live_…` value.
 */
export interface JoinTokenResponse {
  embedToken: string;
  embedExpiresIn: number;
  livekitUrl: string;
  livekitToken: string;
  livekitRoom: string;
  roomId: string;
  sessionId: string;
  identity: string;
  role: 'host' | 'co_host' | 'viewer' | 'moderator';
}

export async function mintToken(
  backendBase: string,
  roomId: string,
  signal?: AbortSignal,
): Promise<JoinTokenResponse> {
  const r = await fetch(`${backendBase}/api/aurora/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomId }),
    signal,
  });
  if (!r.ok) throw new Error(`aurora_mint_failed: ${r.status}`);
  return (await r.json()) as JoinTokenResponse;
}
