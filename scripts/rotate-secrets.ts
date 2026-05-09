#!/usr/bin/env tsx
/**
 * Secret rotation helper.
 *
 * Generates fresh values for a chosen secret and prints a sealed-format
 * .env diff. We do NOT mutate the running deployment — this is a tooling
 * helper for the operator to apply via their secret manager.
 *
 * Usage:
 *   pnpm tsx scripts/rotate-secrets.ts JWT_SECRET
 *   pnpm tsx scripts/rotate-secrets.ts LIVEKIT_API_SECRET ADMIN_API_KEY
 *   pnpm tsx scripts/rotate-secrets.ts --all
 *
 * Rotation rules captured in docs/architecture/22-production-hardening.md.
 */
import { randomBytes } from 'node:crypto';

const KNOWN = new Set([
  'JWT_SECRET',
  'LIVEKIT_API_SECRET',
  'ADMIN_API_KEY',
  'WEBHOOK_SIGNING_KEY',
  'S3_SECRET_KEY',
]);

const args = process.argv.slice(2);
const targets = args.includes('--all') ? Array.from(KNOWN) : args.filter((a) => !a.startsWith('-'));

if (targets.length === 0) {
  console.error(`usage: rotate-secrets.ts <NAME>...
known names: ${Array.from(KNOWN).sort().join(', ')}
or pass --all to rotate everything`);
  process.exit(2);
}

for (const name of targets) {
  if (!KNOWN.has(name)) {
    console.error(`unknown secret: ${name}`);
    process.exit(2);
  }
}

console.log('# rotated secrets — apply via your secret manager');
console.log('# generated at', new Date().toISOString());
for (const name of targets) {
  // 32-byte URL-safe base64 (~ 43 chars). Plenty for 256-bit HMAC keys.
  const value = randomBytes(32).toString('base64url');
  console.log(`${name}=${value}`);
}
console.log('# remember: rotation requires a coordinated restart so new and old');
console.log(
  '# tokens overlap during the rollout. See docs/architecture/22-production-hardening.md.',
);
