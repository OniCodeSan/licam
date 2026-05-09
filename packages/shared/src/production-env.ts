/**
 * Production env validator.
 *
 * `loadEnv()` already enforces type/shape constraints. This module adds
 * production-specific guardrails that we deliberately don't enforce in
 * dev (because they'd block local Docker stacks):
 *
 *   - JWT_SECRET length >= 32
 *   - LIVEKIT_API_SECRET length >= 32
 *   - DATABASE_URL has sslmode=require (or libpq sslmode env)
 *   - REDIS_URL uses rediss:// or has TLS
 *   - S3_ENDPOINT is HTTPS (reject MinIO over plain HTTP)
 *   - ADMIN_API_KEY is set (otherwise admin console is silently disabled)
 *
 * Returns a list of issues (empty = ready). The caller decides whether
 * to refuse to start or merely log warnings.
 */
import type { Env } from './env.js';

export interface ProductionIssue {
  level: 'error' | 'warn';
  field: string;
  message: string;
}

export interface ProductionCheckOptions {
  /** Force the check even when NODE_ENV !== 'production' (for staging). */
  force?: boolean;
  /** Allow plain-HTTP S3 for self-hosted intranet deployments. */
  allowInsecureS3?: boolean;
  /** Allow plain-Redis for single-host self-hosted deployments. */
  allowInsecureRedis?: boolean;
}

const MIN_SECRET_LENGTH = 32;

export function validateProductionEnv(
  env: Env,
  opts: ProductionCheckOptions = {},
): ProductionIssue[] {
  const issues: ProductionIssue[] = [];
  if (env.NODE_ENV !== 'production' && !opts.force) return issues;

  if (env.JWT_SECRET.length < MIN_SECRET_LENGTH) {
    issues.push({
      level: 'error',
      field: 'JWT_SECRET',
      message: `must be at least ${MIN_SECRET_LENGTH} chars in production`,
    });
  }
  if (env.LIVEKIT_API_SECRET.length < MIN_SECRET_LENGTH) {
    issues.push({
      level: 'error',
      field: 'LIVEKIT_API_SECRET',
      message: `must be at least ${MIN_SECRET_LENGTH} chars in production`,
    });
  }
  if (!env.ADMIN_API_KEY) {
    issues.push({
      level: 'warn',
      field: 'ADMIN_API_KEY',
      message: 'admin console + recovery API will be unreachable',
    });
  }

  // DATABASE_URL: require SSL.
  if (!hasPgSsl(env.DATABASE_URL)) {
    issues.push({
      level: 'error',
      field: 'DATABASE_URL',
      message: 'must enforce SSL in production (sslmode=require)',
    });
  }

  // REDIS_URL: require TLS or explicit opt-out.
  if (!opts.allowInsecureRedis && !env.REDIS_URL.startsWith('rediss://')) {
    issues.push({
      level: 'warn',
      field: 'REDIS_URL',
      message:
        'using plain Redis in production is risky; prefer rediss:// or set allowInsecureRedis when on a private network',
    });
  }

  // S3_ENDPOINT: require HTTPS unless explicitly allowed.
  if (!opts.allowInsecureS3 && !env.S3_ENDPOINT.startsWith('https://')) {
    issues.push({
      level: 'warn',
      field: 'S3_ENDPOINT',
      message: 'plain HTTP S3 endpoint; use HTTPS or set allowInsecureS3 for trusted networks',
    });
  }

  // LIVEKIT_URL: require wss/https in production.
  if (!/^wss:\/\/|^https:\/\//.test(env.LIVEKIT_URL)) {
    issues.push({
      level: 'error',
      field: 'LIVEKIT_URL',
      message: 'must be wss:// or https:// in production',
    });
  }

  return issues;
}

function hasPgSsl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.searchParams.get('sslmode')?.toLowerCase().includes('require')) return true;
    return u.searchParams.get('ssl') === 'true' || u.protocol === 'postgres+ssl:';
  } catch {
    return false;
  }
}

/** Pretty-print issues for CLI / boot logs. */
export function formatProductionIssues(issues: ProductionIssue[]): string {
  if (issues.length === 0) return '✓ production env validated';
  return issues.map((i) => `  [${i.level.toUpperCase()}] ${i.field}: ${i.message}`).join('\n');
}
