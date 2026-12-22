import type { PGliteOptions } from '@electric-sql/pglite';
import { createDb, loadMigrations, migrate } from '@pb/db';
import type { DbHandle, Migration } from '@pb/db';
import { clientOf } from './book-file.js';

/*
 * An empty database made beforehand. Most of a start is Postgres making itself and the
 * migrations building the tables, and both give the same result every time. So the build makes
 * that database once (scripts/build.mjs) and ships it as a file, and a start only unpacks it.
 */

/** A database with these migrations and nothing else in it, as one compressed file. */
export async function makeReadyMade(migrations: Migration[] = loadMigrations()): Promise<Blob> {
  const db = await createDb({ kind: 'pglite' });
  try {
    await migrate(db, migrations);
    // Without this the file is mostly the log of its own making.
    await db.exec('checkpoint');
    return await clientOf(db).dumpDataDir('gzip');
  } finally {
    await db.close();
  }
}

/**
 * Opens the ready-made database for a book that was saved under all of its migrations, and a new
 * one for a book saved under fewer: those rows have to go into the tables as they were then.
 */
export function readyMadeOr(
  file: Blob,
  migrations: readonly Migration[],
  options: Omit<PGliteOptions, 'dataDir'> = {},
): (steps: readonly Migration[]) => Promise<DbHandle> {
  return (steps) => {
    const asked = new Set(steps.map((m) => m.hash));
    const fits = migrations.every((m) => asked.has(m.hash));
    return createDb({
      kind: 'pglite',
      options: fits ? { ...options, loadDataDir: file } : options,
    });
  };
}
