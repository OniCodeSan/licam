/**
 * Apply Drizzle migrations against DATABASE_URL.
 * Run via `pnpm --filter @aurora/db db:migrate`,
 * or inside the api container: `make exec SERVICE=api CMD="pnpm db:migrate"`.
 */
import 'dotenv/config';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from './client.js';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  const { db, sql } = createDb(url, { max: 1 });
  console.log('[db:migrate] applying migrations…');
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('[db:migrate] done');
  await sql.end({ timeout: 5 });
}

main().catch((err) => {
  console.error('[db:migrate] failed', err);
  process.exit(1);
});
