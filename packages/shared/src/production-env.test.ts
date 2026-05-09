import { describe, expect, it } from 'vitest';
import { validateProductionEnv } from './production-env.js';
import type { Env } from './env.js';

const baseEnv: Env = {
  NODE_ENV: 'production',
  LOG_LEVEL: 'info',
  DATABASE_URL: 'postgres://u:p@h/db?sslmode=require',
  REDIS_URL: 'rediss://u:p@h:6380',
  LIVEKIT_URL: 'wss://livekit.example.com',
  LIVEKIT_API_KEY: 'a',
  LIVEKIT_API_SECRET: 'x'.repeat(40),
  S3_ENDPOINT: 'https://s3.example.com',
  S3_REGION: 'us-east-1',
  S3_ACCESS_KEY: 'a',
  S3_SECRET_KEY: 'b',
  S3_BUCKET: 'rec',
  API_PORT: 3000,
  AURORA_DOMAIN: 'app.example.com',
  JWT_SECRET: 'x'.repeat(40),
  ADMIN_API_KEY: 'x'.repeat(40),
  WORKER_QUEUES: 'a,b',
  AURORA_DEMO_STATE: '/tmp/.demo.json',
};

describe('validateProductionEnv', () => {
  it('returns no issues when all checks pass', () => {
    expect(validateProductionEnv(baseEnv)).toEqual([]);
  });

  it('flags short JWT secret', () => {
    const issues = validateProductionEnv({ ...baseEnv, JWT_SECRET: 'short' });
    expect(issues.some((i) => i.field === 'JWT_SECRET' && i.level === 'error')).toBe(true);
  });

  it('flags missing admin key as warn', () => {
    const issues = validateProductionEnv({ ...baseEnv, ADMIN_API_KEY: undefined });
    expect(issues.some((i) => i.field === 'ADMIN_API_KEY' && i.level === 'warn')).toBe(true);
  });

  it('errors on plain LiveKit URL', () => {
    const issues = validateProductionEnv({ ...baseEnv, LIVEKIT_URL: 'http://lk' });
    expect(issues.some((i) => i.field === 'LIVEKIT_URL' && i.level === 'error')).toBe(true);
  });

  it('errors when DATABASE_URL has no SSL', () => {
    const issues = validateProductionEnv({ ...baseEnv, DATABASE_URL: 'postgres://u:p@h/db' });
    expect(issues.some((i) => i.field === 'DATABASE_URL' && i.level === 'error')).toBe(true);
  });

  it('skips checks outside production unless force', () => {
    expect(validateProductionEnv({ ...baseEnv, NODE_ENV: 'development' })).toEqual([]);
    const forced = validateProductionEnv(
      { ...baseEnv, NODE_ENV: 'development', JWT_SECRET: 'short' },
      { force: true },
    );
    expect(forced.length).toBeGreaterThan(0);
  });

  it('respects allowInsecureRedis', () => {
    const env = { ...baseEnv, REDIS_URL: 'redis://u:p@h:6379' };
    const strict = validateProductionEnv(env);
    expect(strict.some((i) => i.field === 'REDIS_URL')).toBe(true);
    const lenient = validateProductionEnv(env, { allowInsecureRedis: true });
    expect(lenient.some((i) => i.field === 'REDIS_URL')).toBe(false);
  });
});
