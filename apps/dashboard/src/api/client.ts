/**
 * Tiny typed API client for the dashboard.
 *
 * Reads the session token from localStorage. The first-run flow primes it
 * via /v1/first-run; the user never sees a login form on a fresh stack.
 *
 * Single source of truth for `apiBase` — derived from env at build time so
 * the dashboard works behind a reverse proxy without code changes.
 */
const API_BASE = import.meta.env.VITE_AURORA_API_BASE ?? 'http://localhost:3000';

const TOKEN_KEY = 'aurora.session.token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string): void {
  localStorage.setItem(TOKEN_KEY, t);
}
export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  /** When true, doesn't attach the session token (useful for /v1/first-run). */
  unauthenticated?: boolean;
  signal?: AbortSignal;
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!opts.unauthenticated) {
    const t = getToken();
    if (t) headers.Authorization = `Bearer ${t}`;
  }
  const r = await fetch(`${API_BASE}${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });
  if (!r.ok) {
    let body: unknown;
    try {
      body = await r.json();
    } catch {
      body = await r.text();
    }
    const err = new Error(`${r.status} ${r.statusText}`);
    (err as Error & { body?: unknown; status?: number }).body = body;
    (err as Error & { body?: unknown; status?: number }).status = r.status;
    throw err;
  }
  if (r.status === 204) return undefined as T;
  return (await r.json()) as T;
}

export const apiBase = API_BASE;
