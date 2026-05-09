/**
 * One-shot script that boots the Fastify app, extracts the OpenAPI 3.1
 * spec, and writes it to `docs/api/openapi.json` (relative to the monorepo
 * root).
 *
 * Run it inside the api container so it has DB + Redis reachable:
 *   docker compose exec api pnpm openapi:export
 *
 * Or via make:
 *   make openapi
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv } from '@aurora/shared';
import { buildApp } from './app.js';

async function main() {
  const env = loadEnv();
  const app = await buildApp(env);
  await app.ready();

  const spec = app.swagger();
  // Walk up from /app/apps/api → /app, then docs/api/openapi.json.
  const outDir = path.resolve(process.cwd(), '..', '..', 'docs', 'api');
  await mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, 'openapi.json');
  await writeFile(outPath, JSON.stringify(spec, null, 2));
  app.log.info({ outPath }, 'openapi spec written');

  await app.close();
}

main().catch((err) => {
  console.error('[openapi] failed', err);
  process.exit(1);
});
