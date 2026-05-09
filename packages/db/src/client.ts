import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema/index.js';

export type DbClient = ReturnType<typeof createDb>['db'];

/**
 * Create a Drizzle client + the underlying postgres-js connection.
 * Callers are responsible for `await sql.end()` on shutdown.
 */
export function createDb(databaseUrl: string, opts?: { max?: number }) {
  const sql = postgres(databaseUrl, {
    max: opts?.max ?? 10,
    prepare: false, // pgbouncer-friendly
    onnotice: () => {},
  });
  const db = drizzle(sql, { schema });
  return { db, sql };
}
