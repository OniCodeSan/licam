import { describe, expect, it } from 'vitest';
import { signWebhook, verifyWebhook } from './webhook-signature.js';

const SECRET = 'whsec_a_long_test_secret_string_value_xxx';

describe('webhook signature', () => {
  it('round-trips sign + verify', () => {
    const body = JSON.stringify({ hello: 'world' });
    const { value, t } = signWebhook(body, SECRET, 1_700_000_000);
    const ok = verifyWebhook(value, body, SECRET, 60, t);
    expect(ok.ok).toBe(true);
  });

  it('rejects a tampered body', () => {
    const body = JSON.stringify({ hello: 'world' });
    const { value, t } = signWebhook(body, SECRET, 1_700_000_000);
    const r = verifyWebhook(value, body + ' ', SECRET, 60, t);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no_match');
  });

  it('rejects when verifying with the wrong secret', () => {
    const body = 'x';
    const { value, t } = signWebhook(body, SECRET, 1_700_000_000);
    const r = verifyWebhook(value, body, 'wrong_secret_value_padding_xxx_yyy', 60, t);
    expect(r.ok).toBe(false);
  });

  it('rejects an expired signature', () => {
    const body = 'x';
    const { value } = signWebhook(body, SECRET, 1_700_000_000);
    const r = verifyWebhook(value, body, SECRET, 60, 1_700_000_000 + 120);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('expired');
  });

  it('rejects a malformed header', () => {
    const r = verifyWebhook('garbage', 'x', SECRET);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('malformed_header');
  });
});
