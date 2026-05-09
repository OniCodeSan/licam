/**
 * Create extensions + schemas required by the Drizzle migrations.
 *
 * We used to rely on infrastructure/postgres/init.sql being mounted into the
 * postgres container, but compose path resolution differs across hosts (Linux
 * vs macOS, with vs without --project-directory). Doing it from a Node step
 * means the bootstrap container is the single source of truth and doesn't
 * depend on postgres-side init scripts running.
 *
 * All operations are IF NOT EXISTS — safe to run on every boot.
 */
import postgres from 'postgres';
import { log } from '../log.js';

const STATEMENTS = [
  `CREATE EXTENSION IF NOT EXISTS "pgcrypto"`,
  `CREATE EXTENSION IF NOT EXISTS "citext"`,
  `CREATE SCHEMA IF NOT EXISTS core`,
  `CREATE SCHEMA IF NOT EXISTS events`,
];

export async function ensureSchemas(databaseUrl: string): Promise<void> {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    for (const stmt of STATEMENTS) {
      await sql.unsafe(stmt);
    }
    log.ok('postgres schemas + extensions ensured (core, events, pgcrypto, citext)');
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {});
  }
}
