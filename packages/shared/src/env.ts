import { z } from 'zod';

/**
 * Strict env validation. Every service calls `loadEnv()` at startup;
 * a single missing/invalid var fails fast with a readable error.
 *
 * Add new keys to the schema below — never `process.env.X` directly in service code.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'staging', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  LIVEKIT_URL: z.string().url(),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(16),

  S3_ENDPOINT: z.string().url(),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(1),

  API_PORT: z.coerce.number().int().positive().default(3000),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 chars'),

  /**
   * Operator-console shared key. Disable admin endpoints by leaving this
   * unset; otherwise must be at least 32 chars. NEVER expose externally —
   * gate at the LB / VPC.
   */
  ADMIN_API_KEY: z
    .string()
    .min(32, 'ADMIN_API_KEY must be at least 32 chars')
    .optional()
    .or(z.literal('').transform(() => undefined)),

  WORKER_QUEUES: z.string().default('recordings,webhooks,analytics,moderation,reaper,usage'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
