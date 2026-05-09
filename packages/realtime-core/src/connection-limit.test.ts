import { describe, expect, it } from 'vitest';
import { ConnectionRateLimiter, DEFAULT_LIMITS } from './connection-limit.js';

describe('ConnectionRateLimiter', () => {
  it('enforces per-kind budgets independently', () => {
    const rl = new ConnectionRateLimiter({
      ...DEFAULT_LIMITS,
      budgets: {
        ...DEFAULT_LIMITS.budgets,
        chat: { max: 2, windowMs: 1000 },
        reaction: { max: 1, windowMs: 1000 },
      },
    });
    expect(rl.consume('chat', 0).allowed).toBe(true);
    expect(rl.consume('chat', 0).allowed).toBe(true);
    expect(rl.consume('chat', 0).allowed).toBe(false);
    expect(rl.consume('reaction', 0).allowed).toBe(true);
    expect(rl.consume('reaction', 0).allowed).toBe(false);
  });

  it('signals shouldKill once violations cross the threshold', () => {
    const rl = new ConnectionRateLimiter({
      budgets: { ...DEFAULT_LIMITS.budgets, chat: { max: 1, windowMs: 1000 } },
      killAfterViolations: 3,
    });
    rl.consume('chat', 0);
    expect(rl.consume('chat', 0).shouldKill).toBe(false);
    expect(rl.consume('chat', 0).shouldKill).toBe(false);
    expect(rl.consume('chat', 0).shouldKill).toBe(true);
  });
});
