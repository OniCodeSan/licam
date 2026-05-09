/**
 * Real-world failure mode coverage for the SDK.
 *
 * These tests don't spin up a real socket — they exercise the small, pure
 * pieces (TokenManager + Errors) under the conditions a SDK consumer hits
 * in production: token expiring during use, provider throwing on refresh,
 * tabs being suspended (which manifests as a long event-loop pause), and
 * ack timeouts.
 *
 * Anything that requires real socket transport is covered by integration
 * suites in apps/loadtest and (manually) by the four reference apps.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Errors } from './errors.js';
import { TokenManager } from './token-manager.js';
import type { TokenBundle } from './types.js';

const bundle = (overrides: Partial<TokenBundle> = {}): TokenBundle => ({
  embedToken: 'tok-' + Math.random().toString(36).slice(2),
  embedExpiresAtMs: Date.now() + 60 * 60 * 1000,
  ...overrides,
});

describe('failure modes', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('token expiry during playback', () => {
    it('refreshes when the cached bundle is within the lead window', async () => {
      const provider = vi.fn().mockResolvedValue(bundle({ embedToken: 'fresh' }));
      const m = new TokenManager({
        provider,
        initial: bundle({ embedToken: 'old', embedExpiresAtMs: Date.now() + 10_000 }),
        refreshLeadMs: 30_000,
      });
      const got = await m.acquire('initial');
      expect(got.embedToken).toBe('fresh');
      m.destroy();
    });

    it('forces a refresh on `refresh` reason even when not yet expired', async () => {
      const provider = vi.fn().mockResolvedValue(bundle({ embedToken: 'fresh' }));
      const m = new TokenManager({
        provider,
        initial: bundle({ embedToken: 'old', embedExpiresAtMs: Date.now() + 60 * 60 * 1000 }),
      });
      const got = await m.acquire('refresh');
      expect(got.embedToken).toBe('fresh');
      m.destroy();
    });
  });

  describe('flaky token mint endpoint', () => {
    it('retries after the failure cooldown', async () => {
      const provider = vi
        .fn()
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValue(bundle({ embedToken: 'recovered' }));
      const onError = vi.fn();
      const m = new TokenManager({ provider, onError });
      await expect(m.acquire('initial')).rejects.toThrow('boom');
      expect(onError).toHaveBeenCalledTimes(1);
      // After cooldown the next acquire returns the fresh bundle.
      const got = await m.acquire('initial');
      expect(got.embedToken).toBe('recovered');
      m.destroy();
    });

    it('does not throw from the scheduled background refresh on failure', async () => {
      vi.useFakeTimers();
      const provider = vi.fn().mockRejectedValue(new Error('mint_offline'));
      const onError = vi.fn();
      const m = new TokenManager({
        provider,
        initial: bundle({ embedExpiresAtMs: Date.now() + 1000 }),
        refreshLeadMs: 500,
        onError,
      });
      // The internal scheduleRefresh fires after ~500ms.
      await vi.advanceTimersByTimeAsync(550);
      // Promise rejection from the background refresh must not blow up — onError fires.
      expect(onError).toHaveBeenCalled();
      m.destroy();
    });
  });

  describe('tab suspension', () => {
    it('does not double-fire the provider after a long pause + acquire', async () => {
      vi.useFakeTimers();
      const provider = vi.fn().mockResolvedValue(bundle({ embedToken: 'fresh' }));
      const m = new TokenManager({
        provider,
        initial: bundle({ embedExpiresAtMs: Date.now() + 10_000 }),
        refreshLeadMs: 30_000,
      });
      // Tab freeze: jump time forward past expiry without ticking timers.
      // (We're simulating mobile Safari which can pause the JS event loop
      // for minutes when a tab is backgrounded.)
      vi.setSystemTime(Date.now() + 60_000);
      // First post-resume acquire pulls a fresh token; second is coalesced.
      const [a, b] = await Promise.all([m.acquire('reconnect'), m.acquire('reconnect')]);
      expect(provider).toHaveBeenCalledTimes(1);
      expect(a.embedToken).toBe('fresh');
      expect(b.embedToken).toBe('fresh');
      m.destroy();
    });
  });

  describe('error mapping', () => {
    it('preserves ack-timeout context for support flows', () => {
      const e = Errors.ackTimeout('chat:send');
      expect(e.code).toBe('aurora.ack_timeout');
      expect(e.message).toContain('chat:send');
    });

    it('preserves connect-timeout duration for diagnostics', () => {
      const e = Errors.connectTimeout(5000);
      expect(e.message).toContain('5000');
    });
  });
});
