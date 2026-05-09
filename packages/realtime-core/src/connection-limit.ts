/**
 * Per-connection rate limiter.
 *
 * Each WS connection gets its own budget for inbound events of various kinds:
 *   - chat messages
 *   - reactions
 *   - presence pings
 *   - moderation actions
 *
 * Sits inside the Socket.IO middleware: every inbound event consumes from
 * the connection's budget. Exceeding kills the offending event with a typed
 * error and increments a counter; sustained abuse triggers a force disconnect
 * (caller decides — this module just reports).
 */

export type EventKind = 'chat' | 'reaction' | 'presence' | 'moderation' | 'system';

export interface ConnectionLimits {
  /** Per-event-kind budget within `windowMs`. */
  budgets: Record<EventKind, { max: number; windowMs: number }>;
  /** Hard fail threshold: once a connection exceeds this many over-budget events, kill it. */
  killAfterViolations: number;
}

export const DEFAULT_LIMITS: ConnectionLimits = {
  budgets: {
    chat: { max: 8, windowMs: 10_000 },
    reaction: { max: 20, windowMs: 5_000 },
    presence: { max: 4, windowMs: 10_000 },
    moderation: { max: 5, windowMs: 60_000 },
    system: { max: 10, windowMs: 5_000 },
  },
  killAfterViolations: 10,
};

interface KindState {
  stamps: number[];
}

export interface ConsumeResult {
  allowed: boolean;
  /** Cumulative violations on this connection — caller can compare to `killAfterViolations`. */
  violations: number;
  /** Helper for "should this connection be terminated now?" */
  shouldKill: boolean;
}

export class ConnectionRateLimiter {
  private readonly state = new Map<EventKind, KindState>();
  private violations = 0;

  constructor(private readonly limits: ConnectionLimits = DEFAULT_LIMITS) {}

  consume(kind: EventKind, now = Date.now()): ConsumeResult {
    const budget = this.limits.budgets[kind];
    const state = this.state.get(kind) ?? { stamps: [] };
    const cutoff = now - budget.windowMs;
    while (state.stamps.length > 0 && state.stamps[0]! < cutoff) state.stamps.shift();

    if (state.stamps.length >= budget.max) {
      this.violations += 1;
      this.state.set(kind, state);
      return {
        allowed: false,
        violations: this.violations,
        shouldKill: this.violations >= this.limits.killAfterViolations,
      };
    }
    state.stamps.push(now);
    this.state.set(kind, state);
    return { allowed: true, violations: this.violations, shouldKill: false };
  }

  reset(): void {
    this.state.clear();
    this.violations = 0;
  }
}
