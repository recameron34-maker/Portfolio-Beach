import type { DbHandle } from '@pb/db';
import { clientOf } from './database.js';

/*
 * What Postgres knows of its tables: how many rows each has, and how they differ. It chooses by
 * that how to answer. A server looks at a table again by itself once enough of it has changed
 * (autovacuum). The database in a page never does, takes every table for one of a few rows, and
 * in a book of a real size goes through the whole of one for each row of another: the statements
 * of 240 periods took four seconds to count, and take a tenth of one now.
 */

/** Enough has changed as a server judges it: fifty rows and a tenth of the table. */
const CHANGED = `select format('%I.%I', schemaname, relname) as name from pg_stat_user_tables
  where n_mod_since_analyze > 50 + 0.1 * n_live_tup`;

/** It publishes what it counted once a second at most; asked, it does so after this statement. */
const COUNT_NOW = 'select pg_stat_force_next_flush()';

/** Has the database look again at the tables that have changed enough since it last did. */
export async function lookAtTables(db: DbHandle): Promise<void> {
  const client = clientOf(db);
  await client.exec(COUNT_NOW);
  const changed = await client.query<{ name: string }>(CHANGED);
  const names = changed.rows.map((table) => table.name);
  if (names.length > 0) await client.exec(`analyze ${names.join(', ')}`);
}
