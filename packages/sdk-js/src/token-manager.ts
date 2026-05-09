/**
 * Token lifecycle manager.
 *
 * Responsibilities:
 *   1. Own the current token bundle and its expiry.
 *   2. Schedule a refresh `refreshLeadMs` before expiry.
 *   3. Coalesce concurrent refreshes (one in-flight Promise at a time).
 *   4. Cache failures briefly so we don't hammer the customer's mint endpoint.
 *
 * The manager DOESN'T reconnect on refresh — Phase 2 gateways validate the
 * token only at handshake. If a future phase enforces mid-session validity
 * we'll add a `'token:invalidated'` flow here.
 */
import { debug } from './debug.js';
import type { TokenBundle, TokenProvider } from './types.js';

const DEFAULT_LEAD_MS = 30_000;
const FAILURE_COOLDOWN_MS = 2_000;

export interface TokenManagerOptions {
  provider?: TokenProvider;
  /** Inline initial bundle (used when there's no provider, or to seed it). */
  initial?: TokenBundle;
  refreshLeadMs?: number;
  onRefreshed?: (bundle: TokenBundle) => void;
  onError?: (err: unknown) => void;
}

export class TokenManager {
  private bundle: TokenBundle | null = null;
  private inflight: Promise<TokenBundle> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private lastFailureMs = 0;

  constructor(private readonly opts: TokenManagerOptions) {
    if (opts.initial) {
      this.bundle = opts.initial;
      this.scheduleRefresh();
    }
  }

  /** Current cached bundle (null until first acquire / initial seed). */
  current(): TokenBundle | null {
    return this.bundle;
  }

  /**
   * Acquire a token. Reuses the inflight Promise when one is in progress
   * so callers racing on connect+refresh both await the same fetch.
   */
  async acquire(reason: 'initial' | 'refresh' | 'reconnect'): Promise<TokenBundle> {
    if (this.bundle && !this.isExpiring(reason)) return this.bundle;
    if (this.inflight) return this.inflight;
    if (!this.opts.provider) {
      if (this.bundle) return this.bundle;
      throw new Error('aurora: no tokenProvider supplied and no inline token');
    }

    // Cooldown after a failure so we don't tight-loop.
    const wait = this.lastFailureMs + FAILURE_COOLDOWN_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));

    const provider = this.opts.provider;
    this.inflight = (async () => {
      try {
        debug.log('token', `acquire (${reason})`);
        const next = await provider({ reason });
        if (this.destroyed) return next;
        this.bundle = next;
        this.opts.onRefreshed?.(next);
        this.scheduleRefresh();
        return next;
      } catch (err) {
        this.lastFailureMs = Date.now();
        this.opts.onError?.(err);
        throw err;
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }

  /** Force a refresh now (e.g. after a 401). */
  async refresh(): Promise<TokenBundle> {
    return this.acquire('refresh');
  }

  destroy(): void {
    this.destroyed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private isExpiring(reason: 'initial' | 'refresh' | 'reconnect'): boolean {
    if (reason === 'refresh') return true;
    if (!this.bundle) return true;
    const lead = this.opts.refreshLeadMs ?? DEFAULT_LEAD_MS;
    return this.bundle.embedExpiresAtMs - Date.now() <= lead;
  }

  private scheduleRefresh(): void {
    if (this.timer) clearTimeout(this.timer);
    if (!this.opts.provider || !this.bundle) return;
    const lead = this.opts.refreshLeadMs ?? DEFAULT_LEAD_MS;
    const ms = Math.max(0, this.bundle.embedExpiresAtMs - lead - Date.now());
    debug.log('token', `refresh in ${ms}ms`);
    this.timer = setTimeout(() => {
      void this.acquire('refresh').catch(() => {
        // onError already fired; the consumer reconnect path will retry.
      });
    }, ms);
  }
}
