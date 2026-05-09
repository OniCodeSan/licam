/**
 * Aurora bootstrap — first-boot init container.
 *
 * Runs as a one-shot container before the api / worker. Every step is
 * idempotent so re-runs are safe (and free if nothing changed).
 *
 * Order matters: schemas → migrations → bucket → demo seed. The demo seed
 * touches plan FK rows that the api would normally upsert at boot, so we
 * also run a tiny plan catalog sync inline.
 *
 * Configuration:
 *   DATABASE_URL              required
 *   JWT_SECRET                required (used to mint the first-run session)
 *   S3_ENDPOINT, S3_REGION,
 *   S3_ACCESS_KEY, S3_SECRET_KEY,
 *   S3_BUCKET                 required
 *   AURORA_DEMO_OUT           default `/shared/.demo.json`
 *   AURORA_DEMO_WEBHOOK_URL   default `http://inspector:4040/hook`
 *   AURORA_SKIP_SEED          set to "true" to skip the demo seed
 */
import { resolve } from 'node:path';
import { schema, createDb } from '@aurora/db';
import { PLANS } from '@aurora/shared';
import { log } from './log.js';
import { applyMigrations } from './steps/apply-migrations.js';
import { ensureBucket } from './steps/ensure-bucket.js';
import { ensureSchemas } from './steps/ensure-schemas.js';
import { seedDemo } from './steps/seed-demo.js';
import { waitForPostgres } from './steps/wait-for-postgres.js';

interface Required {
  databaseUrl: string;
  jwtSecret: string;
  s3Endpoint: string;
  s3Region: string;
  s3AccessKey: string;
  s3SecretKey: string;
  s3Bucket: string;
  demoOut: string;
  demoWebhookUrl: string;
  skipSeed: boolean;
}

function readEnv(): Required {
  const need = (k: string): string => {
    const v = process.env[k];
    if (!v) {
      log.fail(`${k} is required for bootstrap. Add it to .env or pass via -e.`);
      process.exit(78); // EX_CONFIG
    }
    return v;
  };
  return {
    databaseUrl: need('DATABASE_URL'),
    jwtSecret: need('JWT_SECRET'),
    s3Endpoint: need('S3_ENDPOINT'),
    s3Region: process.env.S3_REGION ?? 'us-east-1',
    s3AccessKey: need('S3_ACCESS_KEY'),
    s3SecretKey: need('S3_SECRET_KEY'),
    s3Bucket: process.env.S3_BUCKET ?? 'aurora-recordings',
    demoOut: process.env.AURORA_DEMO_OUT ?? '/shared/.demo.json',
    demoWebhookUrl: process.env.AURORA_DEMO_WEBHOOK_URL ?? 'http://inspector:4040/hook',
    skipSeed: process.env.AURORA_SKIP_SEED === 'true',
  };
}

/**
 * Plan catalog seed.
 *
 * Normally the api does this at boot via syncPlanCatalog(). The demo seed
 * needs `core.plans` to exist before inserting workspace_plans; running it
 * here means bootstrap doesn't depend on the api having booted.
 */
async function syncPlans(databaseUrl: string): Promise<void> {
  const { db, sql } = createDb(databaseUrl, { max: 1 });
  try {
    for (const p of PLANS) {
      await db
        .insert(schema.plans)
        .values({ key: p.key, name: p.name, tier: p.tier, isPublic: p.isPublic })
        .onConflictDoUpdate({
          target: schema.plans.key,
          set: { name: p.name, tier: p.tier, isPublic: p.isPublic, updatedAt: new Date() },
        });
    }
    log.ok(`plan catalog synced (${PLANS.length} plans)`);
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
}

async function main(): Promise<void> {
  const env = readEnv();
  const startedAt = Date.now();

  log.step('bootstrap starting');

  await waitForPostgres(env.databaseUrl);
  await ensureSchemas(env.databaseUrl);
  await applyMigrations(env.databaseUrl);
  await syncPlans(env.databaseUrl);

  await ensureBucket({
    endpoint: env.s3Endpoint,
    region: env.s3Region,
    accessKey: env.s3AccessKey,
    secretKey: env.s3SecretKey,
    bucket: env.s3Bucket,
  });

  if (env.skipSeed) {
    log.warn('AURORA_SKIP_SEED=true — skipping demo workspace seed');
  } else {
    await seedDemo({
      databaseUrl: env.databaseUrl,
      jwtSecret: env.jwtSecret,
      workspaceSlug: process.env.AURORA_DEMO_WORKSPACE_SLUG ?? 'demo',
      workspaceName: process.env.AURORA_DEMO_WORKSPACE_NAME ?? 'Demo Workspace',
      ownerEmail: process.env.AURORA_DEMO_OWNER_EMAIL ?? 'owner@demo.local',
      ownerPassword: process.env.AURORA_DEMO_OWNER_PASSWORD ?? 'aurora-demo-12chars',
      projectName: process.env.AURORA_DEMO_PROJECT ?? 'Default',
      roomExternalId: process.env.AURORA_DEMO_ROOM ?? 'hello-room',
      webhookUrl: env.demoWebhookUrl,
      outFile: resolve(env.demoOut),
    });
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  log.banner([
    `bootstrap complete in ${elapsed}s`,
    '',
    `→ Dashboard       http://localhost:5173`,
    `→ Reference apps  http://localhost:5180/`,
    `→ Webhook view    http://localhost:4040/`,
    `→ API health      http://localhost:3000/system/status`,
  ]);
}

main().catch((err) => {
  log.fail(`bootstrap failed: ${err instanceof Error ? err.message : String(err)}`);
  if (err instanceof Error && err.stack) {
    process.stderr.write(`\n${err.stack}\n`);
  }
  process.exit(1);
});
