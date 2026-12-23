import type { PGliteOptions } from '@electric-sql/pglite';
import { createDb, loadMigrations, migrate } from '@pb/db';
import type { DbHandle, Migration } from '@pb/db';
import { clientOf } from './database.js';

/*
 * An empty database made beforehand. Most of a start is Postgres making itself and the
 * migrations building the tables, and both give the same result every time. So the build makes
 * that database once (scripts/build.mjs) and ships it as a file, and a start only unpacks it.
 */

/**
 * Takes out of the file what no start needs, three quarters of it: the two databases Postgres
 * keeps to copy new ones from, and the log of how the tables were made.
 */
const ONLY_THE_DATABASE = [
  'alter database template0 is_template false',
  'alter database template1 is_template false',
  'drop database template0',
  'drop database template1',
  'set wal_recycle = off',
  'select pg_switch_wal()',
  'checkpoint',
];

/**
 * How its files grow, which is kept in the database itself. Postgres has a disk in mind. Here a
 * file is one piece of memory, and what it holds is moved when it needs a larger one: to fill a
 * new part of the log with zeros first moves it again and again for nothing, and the call that
 * asks for the next piece of a table moves the whole table each time.
 */
const IN_MEMORY = [
  'alter system set wal_init_zero = off',
  `alter system set file_extend_method = 'write_zeros'`,
];

/** A database with these migrations and nothing else in it, as one compressed file. */
export async function makeReadyMade(migrations: Migration[] = loadMigrations()): Promise<Blob> {
  const db = await createDb({ kind: 'pglite' });
  try {
    await migrate(db, migrations);
    // One at a time: neither goes inside a transaction.
    for (const statement of [...IN_MEMORY, ...ONLY_THE_DATABASE]) await db.exec(statement);
    return await clientOf(db).dumpDataDir('gzip');
  } finally {
    await db.close();
  }
}

/** The last step of the version that saved the first books. */
const FIRST_SAVED = '0055';

/**
 * The steps every saved book has. One from before the newest step starts from a database made with
 * these, and takes only what came since: it is opened like that by everyone until somebody saves.
 */
export const everyBookHas = (migrations: readonly Migration[]): Migration[] =>
  migrations.filter(({ id }) => id <= FIRST_SAVED);

/** Makes the empty database for a book saved under these steps. */
type MakeFor = (steps: readonly Migration[]) => Promise<DbHandle>;

/**
 * Opens the ready-made database for a book that was saved under all of its migrations. A book
 * saved under fewer has to go into the tables as they were then: its database is made otherwise,
 * from nothing unless something nearer is given.
 */
export function readyMadeOr(
  file: Blob,
  migrations: readonly Migration[],
  options: Omit<PGliteOptions, 'dataDir'> = {},
  otherwise: MakeFor = () => createDb({ kind: 'pglite', options }),
): MakeFor {
  return (steps) => {
    const asked = new Set(steps.map((m) => m.hash));
    return migrations.every((m) => asked.has(m.hash))
      ? createDb({ kind: 'pglite', options: { ...options, loadDataDir: file } })
      : otherwise(steps);
  };
}
