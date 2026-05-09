import { describe, expect, it, vi } from 'vitest';
import { Debouncer, Throttler } from './throttle.js';

describe('Throttler', () => {
  it('allows up to max in window then rejects', () => {
    const t = new Throttler({ max: 3, windowMs: 1000 });
    const now = 1000;
    expect(t.consume('k', now)).toBe(true);
    expect(t.consume('k', now + 10)).toBe(true);
    expect(t.consume('k', now + 20)).toBe(true);
    expect(t.consume('k', now + 30)).toBe(false);
  });

  it('refills as old stamps fall out of the window', () => {
    const t = new Throttler({ max: 2, windowMs: 1000 });
    expect(t.consume('k', 0)).toBe(true);
    expect(t.consume('k', 100)).toBe(true);
    expect(t.consume('k', 500)).toBe(false);
    expect(t.consume('k', 1500)).toBe(true); // first stamp now expired
  });

  it('keys are independent', () => {
    const t = new Throttler({ max: 1, windowMs: 1000 });
    expect(t.consume('a', 0)).toBe(true);
    expect(t.consume('b', 0)).toBe(true);
    expect(t.consume('a', 0)).toBe(false);
  });
});

describe('Debouncer', () => {
  it('coalesces rapid triggers into one trailing invocation', async () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = new Debouncer<[number]>(50, fn);
    d.trigger('k', 1);
    d.trigger('k', 2);
    d.trigger('k', 3);
    vi.advanceTimersByTime(60);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('k', 3);
    vi.useRealTimers();
  });
});
