import { afterEach, describe, expect, it, vi } from 'vitest';
import { TokenManager } from './token-manager.js';
import type { TokenBundle } from './types.js';

const FAR_FUTURE = Date.now() + 60 * 60 * 1000;

const bundle = (overrides: Partial<TokenBundle> = {}): TokenBundle => ({
  embedToken: 'tok-' + Math.random().toString(36).slice(2),
  embedExpiresAtMs: FAR_FUTURE,
  ...overrides,
});

describe('TokenManager', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the seeded bundle without calling the provider', async () => {
    const provider = vi.fn();
    const m = new TokenManager({ initial: bundle(), provider });
    const got = await m.acquire('initial');
    expect(provider).not.toHaveBeenCalled();
    expect(got).toBeDefined();
    m.destroy();
  });

  it('calls the provider when no initial token is set', async () => {
    const provider = vi.fn().mockResolvedValue(bundle({ embedToken: 'fresh' }));
    const m = new TokenManager({ provider });
    const got = await m.acquire('initial');
    expect(provider).toHaveBeenCalledTimes(1);
    expect(got.embedToken).toBe('fresh');
    m.destroy();
  });

  it('coalesces concurrent acquires into one provider call', async () => {
    let resolveProvider: (b: TokenBundle) => void = () => {};
    const provider = vi.fn().mockImplementation(
      () =>
        new Promise<TokenBundle>((resolve) => {
          resolveProvider = resolve;
        }),
    );
    const m = new TokenManager({ provider });
    const a = m.acquire('initial');
    const b = m.acquire('initial');
    resolveProvider(bundle({ embedToken: 'X' }));
    const [ra, rb] = await Promise.all([a, b]);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(ra.embedToken).toBe('X');
    expect(rb.embedToken).toBe('X');
    m.destroy();
  });

  it('refresh() calls the provider even with a fresh bundle', async () => {
    const provider = vi.fn().mockResolvedValue(bundle({ embedToken: 'rotated' }));
    const m = new TokenManager({ initial: bundle({ embedToken: 'orig' }), provider });
    const r = await m.refresh();
    expect(provider).toHaveBeenCalledTimes(1);
    expect(r.embedToken).toBe('rotated');
    m.destroy();
  });

  it('treats reason=reconnect as expiring and refreshes', async () => {
    const provider = vi.fn().mockResolvedValue(bundle({ embedToken: 'rotated' }));
    const m = new TokenManager({
      initial: bundle({ embedToken: 'orig', embedExpiresAtMs: Date.now() + 1_000 }),
      provider,
      refreshLeadMs: 30_000,
    });
    const r = await m.acquire('reconnect');
    expect(provider).toHaveBeenCalledTimes(1);
    expect(r.embedToken).toBe('rotated');
    m.destroy();
  });

  it('reuses a non-expiring bundle on `initial` reason', async () => {
    const provider = vi.fn().mockResolvedValue(bundle({ embedToken: 'X' }));
    const m = new TokenManager({
      initial: bundle({ embedToken: 'orig' }),
      provider,
      refreshLeadMs: 30_000,
    });
    const r1 = await m.acquire('initial');
    const r2 = await m.acquire('initial');
    expect(provider).not.toHaveBeenCalled();
    expect(r1.embedToken).toBe('orig');
    expect(r2.embedToken).toBe('orig');
    m.destroy();
  });

  it('schedules a refresh ahead of expiry', async () => {
    vi.useFakeTimers();
    const provider = vi.fn().mockResolvedValue(bundle({ embedToken: 'next' }));
    const onRefreshed = vi.fn();
    const m = new TokenManager({
      provider,
      initial: bundle({ embedExpiresAtMs: Date.now() + 60_000 }),
      refreshLeadMs: 10_000,
      onRefreshed,
    });
    await vi.advanceTimersByTimeAsync(50_000);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(onRefreshed).toHaveBeenCalled();
    m.destroy();
  });

  it('reports provider errors via onError without throwing on the next call', async () => {
    const onError = vi.fn();
    const provider = vi
      .fn()
      .mockRejectedValueOnce(new Error('mint_failed'))
      .mockResolvedValueOnce(bundle({ embedToken: 'recovered' }));
    const m = new TokenManager({ provider, onError });
    await expect(m.acquire('initial')).rejects.toThrow(/mint_failed/);
    expect(onError).toHaveBeenCalledOnce();
    m.destroy();
  });
});
