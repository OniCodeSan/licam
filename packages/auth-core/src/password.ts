/**
 * Password hashing — argon2id via @node-rs/argon2 (no native build, works in Alpine).
 * Defaults aim for ~50ms on a 2025 server CPU.
 */
import { hash, verify } from '@node-rs/argon2';

const OPTS = {
  memoryCost: 19_456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
};

export function hashPassword(plain: string): Promise<string> {
  return hash(plain, OPTS);
}

export function verifyPassword(plain: string, encoded: string): Promise<boolean> {
  return verify(encoded, plain);
}
