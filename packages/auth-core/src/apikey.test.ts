import { describe, expect, it } from 'vitest';
import { generateApiKey, parseApiKey, verifyApiKeySecret } from './apikey.js';

describe('api keys', () => {
  it('generates a key whose secret half verifies against its hash', async () => {
    const key = await generateApiKey('live');
    expect(key.raw).toMatch(/^ak_live_[A-Za-z0-9]{44}$/);

    const parsed = parseApiKey(key.raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.prefix).toBe(key.prefix);

    const ok = await verifyApiKeySecret(parsed!.secret, key.hash);
    expect(ok).toBe(true);
  });

  it('rejects malformed keys', () => {
    expect(parseApiKey('not-a-key')).toBeNull();
    expect(parseApiKey('ak_live_short')).toBeNull();
    expect(parseApiKey('ak_prod_AbCdEf123456789012345678901234567890123456')).toBeNull();
  });

  it('does not verify a wrong secret', async () => {
    const key = await generateApiKey('test');
    const ok = await verifyApiKeySecret('not-the-secret-no-way-this-matches-32', key.hash);
    expect(ok).toBe(false);
  });
});
