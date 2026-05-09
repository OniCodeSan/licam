/**
 * API key generation + verification.
 *
 * Format: `<env>_<prefix>_<secret>`
 *   - `ak_live_AbCdEf123…`  for production keys
 *   - `ak_test_…`           for test-mode keys
 *
 * The `prefix` portion (first 12 random chars) is stored cleartext and shown
 * to users. The `secret` portion (32 chars) is argon2-hashed.
 *
 * Verification:
 *   1. Parse the incoming key into `prefix` + `secret`.
 *   2. Look up the row by `prefix` (indexed).
 *   3. argon2 verify(secret, hash).
 */
import { randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; // unambiguous chars
const PREFIX_LEN = 12;
const SECRET_LEN = 32;

export type ApiKeyEnv = 'live' | 'test';

export interface GeneratedApiKey {
  /** `ak_live_…` — show ONCE to the user. */
  raw: string;
  /** Stored cleartext, used as the lookup index. */
  prefix: string;
  /** argon2id hash of the secret half. */
  hash: string;
}

function randomToken(len: number): string {
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i]! % ALPHABET.length];
  return out;
}

export async function generateApiKey(env: ApiKeyEnv = 'live'): Promise<GeneratedApiKey> {
  const prefix = randomToken(PREFIX_LEN);
  const secret = randomToken(SECRET_LEN);
  const raw = `ak_${env}_${prefix}${secret}`;
  const secretHash = await hash(secret, { memoryCost: 19_456, timeCost: 2, parallelism: 1 });
  return { raw, prefix: `ak_${env}_${prefix}`, hash: secretHash };
}

export interface ParsedApiKey {
  env: ApiKeyEnv;
  prefix: string;
  secret: string;
}

export function parseApiKey(raw: string): ParsedApiKey | null {
  const m = /^ak_(live|test)_([A-Za-z0-9]{12})([A-Za-z0-9]{32})$/.exec(raw);
  if (!m) return null;
  return {
    env: m[1] as ApiKeyEnv,
    prefix: `ak_${m[1]}_${m[2]}`,
    secret: m[3]!,
  };
}

export function verifyApiKeySecret(secret: string, encodedHash: string): Promise<boolean> {
  return verify(encodedHash, secret);
}
