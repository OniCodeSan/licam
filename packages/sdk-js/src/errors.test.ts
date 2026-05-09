import { describe, expect, it } from 'vitest';
import { AuroraError, Errors } from './errors.js';

describe('AuroraError + Errors', () => {
  it('preserves code and message', () => {
    const e = Errors.notConnected();
    expect(e).toBeInstanceOf(AuroraError);
    expect(e.code).toBe('aurora.not_connected');
    expect(e.message).toMatch(/connect/i);
  });

  it('apiError captures status + requestId', () => {
    const e = Errors.apiError('/x', 502, 'bad gateway', 'req-123');
    expect(e.code).toBe('aurora.api_error');
    expect(e.context.status).toBe(502);
    expect(e.context.requestId).toBe('req-123');
  });

  it('chatSendFailed retains the server code', () => {
    const e = Errors.chatSendFailed('rate_limited');
    expect(e.context.serverCode).toBe('rate_limited');
    expect(e.message).toMatch(/rate_limited/);
  });

  it('connectFailed preserves cause', () => {
    const cause = new Error('econnreset');
    const e = Errors.connectFailed(cause);
    expect(e.context.cause).toBe(cause);
    expect(e.message).toBe('econnreset');
  });

  it('connectFailed coerces non-Error causes', () => {
    expect(Errors.connectFailed('boom').message).toBe('boom');
    expect(Errors.connectFailed({ a: 1 }).message).toMatch(/{/);
    // Surface circular without crashing
    const c: Record<string, unknown> = {};
    c.self = c;
    expect(Errors.connectFailed(c).message).toBeTruthy();
  });
});
