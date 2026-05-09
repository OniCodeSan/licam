/**
 * Apply Drizzle migrations against the bootstrap-resolved DATABASE_URL.
 *
 * Drizzle's migrator is itself idempotent (it tracks applied migrations in
 * `drizzle.__drizzle_migrations`), so re-running across boots is a no-op
 * unless new migration files were added.
 */
import { resolve } from 'node:path';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { log } from '../log.js';

const MIGRATIONS_FOLDER = resolve(process.cwd(), 'packages/db/drizzle');

export async function applyMigrations(databaseUrl: string): Promise<void> {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    const db = drizzle(sql);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    log.ok('drizzle migrations applied');
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
}
