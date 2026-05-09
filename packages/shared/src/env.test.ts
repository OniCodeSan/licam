import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const validEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://aurora:secret@postgres:5432/aurora',
  REDIS_URL: 'redis://redis:6379',
  LIVEKIT_URL: 'ws://livekit:7880',
  LIVEKIT_API_KEY: 'devkey',
  LIVEKIT_API_SECRET: 'secret_secret_secret_secret_secret_',
  S3_ENDPOINT: 'http://minio:9000',
  S3_REGION: 'us-east-1',
  S3_ACCESS_KEY: 'minioadmin',
  S3_SECRET_KEY: 'minioadmin',
  S3_BUCKET: 'aurora-recordings',
  JWT_SECRET: 'a-long-enough-jwt-secret',
  API_PORT: '3000',
} satisfies NodeJS.ProcessEnv;

describe('loadEnv', () => {
  it('parses a valid env into typed values', () => {
    const env = loadEnv(validEnv);
    expect(env.API_PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info'); // default
    expect(env.WORKER_QUEUES).toContain('recordings');
  });

  it('throws a readable error when JWT_SECRET is too short', () => {
    expect(() => loadEnv({ ...validEnv, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  it('throws when DATABASE_URL is missing', () => {
    const { DATABASE_URL: _omit, ...rest } = validEnv;
    expect(() => loadEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it('rejects non-URL DATABASE_URL', () => {
    expect(() => loadEnv({ ...validEnv, DATABASE_URL: 'not-a-url' })).toThrow();
  });
});
