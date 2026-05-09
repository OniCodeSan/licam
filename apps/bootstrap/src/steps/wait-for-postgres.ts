/**
 * Poll Postgres until it accepts a trivial query.
 *
 * Why a custom poll instead of `pg_isready`: we already have postgres-js as
 * a dependency, so a single `select 1` is the smallest, most accurate signal
 * of "ready to take real work." Compose's healthcheck handles the
 * orchestration-level dependency, but we double-check because compose can
 * mark the container healthy a beat before it accepts our exact role/db.
 */
import postgres from 'postgres';
import { log } from '../log.js';

const MAX_ATTEMPTS = 60;
const DELAY_MS = 1000;

export async function waitForPostgres(databaseUrl: string): Promise<void> {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  let attempt = 0;
  while (attempt < MAX_ATTEMPTS) {
    try {
      await sql`select 1`;
      await sql.end({ timeout: 2 });
      log.ok('postgres reachable');
      return;
    } catch (err) {
      attempt += 1;
      if (attempt === 1) log.step('waiting for postgres…');
      if (attempt === MAX_ATTEMPTS) {
        await sql.end({ timeout: 2 }).catch(() => {});
        log.fail(`postgres unreachable after ${MAX_ATTEMPTS}s: ${(err as Error).message}`);
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
    }
  }
}
