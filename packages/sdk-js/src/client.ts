/**
 * Lightweight REST client.
 *
 * SAFE TO USE FROM A BROWSER ONLY WITH PUBLISHABLE KEYS.
 * Never put an `ak_live_…` API key in front-end code — that key is meant
 * for server-side mint endpoints. This client is provided for backend or
 * tooling environments (e.g. our own loadtest harness).
 */
import { Errors } from './errors.js';

export interface AuroraClientOptions {
  apiBase: string;
  /** Server-side API key. Never expose to browsers. */
  apiKey?: string;
  /** Replace the underlying fetch (e.g. with a custom retry wrapper). */
  fetch?: typeof fetch;
}

export interface MintJoinTokenInput {
  roomId: string;
  identity: string;
  role?: 'host' | 'co_host' | 'viewer' | 'moderator';
  ttlSeconds?: number;
}

export interface MintJoinTokenResult {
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

export class AuroraClient {
  private readonly apiBase: string;
  private readonly apiKey?: string;
  private readonly fetcher: typeof fetch;

  constructor(opts: AuroraClientOptions) {
    this.apiBase = opts.apiBase.replace(/\/$/, '');
    this.apiKey = opts.apiKey;
    this.fetcher = opts.fetch ?? fetch;
  }

  async mintJoinToken(input: MintJoinTokenInput): Promise<MintJoinTokenResult> {
    return this.post<MintJoinTokenResult>(`/v1/rooms/${input.roomId}/join-token`, {
      identity: input.identity,
      role: input.role ?? 'viewer',
      ttlSeconds: input.ttlSeconds ?? 300,
    });
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await this.fetcher(`${this.apiBase}${path}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text();
      const requestId = res.headers.get('x-request-id') ?? undefined;
      throw Errors.apiError(path, res.status, text, requestId);
    }
    return (await res.json()) as T;
  }

  private headers() {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) h['X-API-Key'] = this.apiKey;
    return h;
  }
}
