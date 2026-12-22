import type { PGlite } from '@electric-sql/pglite';
import type { DbHandle } from '@pb/db';

/*
 * The in-process database as the engine needs it: what PGlite offers beyond the shared handle,
 * and an end to a database whose program failed.
 *
 * PGlite passes over such a failure. Where memory runs out in the middle of a statement, the
 * statement "answers" that there is nothing, those after it may answer the same, and some are
 * tried again for ever. An empty list would look like an answer, and a row that was never written
 * like one that was. So the first failure ends the database: that statement and every one after
 * it is an error, and the book is opened again from what was saved.
 */

/** COPY and reading the database as a whole are PGlite's own, which the shared handle does not offer. */
export function clientOf(db: DbHandle): PGlite {
  if (db.kind !== 'pglite') throw new Error('A book is written from an in-process database only.');
  return (db.db as unknown as { $client: PGlite }).$client;
}

/** The program of the database failed. What it was in the middle of is not known to be done. */
export class DatabaseStopped extends Error {
  override readonly name = 'DatabaseStopped';
  constructor(cause: unknown) {
    super(
      'The portal stopped working in this page: its database failed, most likely because this computer has too little memory left. Reload the page to go on.',
      { cause },
    );
  }
}

/** Whether memory ran out: the browser says so with one error, Postgres with another (SQLSTATE class 53). */
function outOfMemory(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { code } = error as { code?: unknown };
  const itself = error instanceof RangeError || (typeof code === 'string' && code.startsWith('53'));
  return itself || outOfMemory(error.cause);
}

/** An error as the person is told it: a lack of memory is that, whatever it was taken for on the way. */
export const asSaid = (error: unknown): unknown =>
  error instanceof DatabaseStopped || !outOfMemory(error) ? error : new DatabaseStopped(error);

const stops = new WeakMap<DbHandle, DatabaseStopped>();

/** Why a database stopped, once it has. */
export const stopOf = (db: DbHandle): DatabaseStopped | undefined => stops.get(db);

/** How Postgres leaves its program when a statement is refused: PGlite's POSTGRES_MAIN_LONGJMP. */
const STATEMENT_REFUSED = 100;

/** The same database, which ends at the first failure of its program. */
export function endingOnFailure(db: DbHandle): DbHandle {
  const client = clientOf(db);
  const program = client.Module;
  const step = program._PostgresMainLoopOnce;
  program._PostgresMainLoopOnce = () => {
    try {
      step();
    } catch (error) {
      // PGlite catches this one whatever it is, puts the stack back and goes on with the
      // statement. What putting the stack back throws it does not catch, so that is the way out.
      if ((error as { status?: unknown } | undefined)?.status !== STATEMENT_REFUSED)
        program.stackRestore = () => {
          throw error;
        };
      throw error;
    }
  };
  const send = client.execProtocolRawSync.bind(client);
  client.execProtocolRawSync = (message) => {
    const before = stops.get(db);
    if (before !== undefined) throw before;
    try {
      return send(message);
    } catch (error) {
      const stop = new DatabaseStopped(error);
      stops.set(db, stop);
      throw stop;
    }
  };
  return db;
}

/**
 * Does something with a database. If that stopped on the way, its stop is the outcome, whatever
 * was made of it: the API has an answer for every error, and that answer would be wrong.
 */
export async function whileRunning<T>(db: DbHandle, work: () => Promise<T>): Promise<T> {
  const result = await work().catch((error: unknown) => {
    throw stopOf(db) ?? asSaid(error);
  });
  const stop = stopOf(db);
  if (stop !== undefined) throw stop;
  return result;
}

/** Lets go of a database nothing depends on any more. One that failed may not even close. */
export const letGo = (db: DbHandle): Promise<void> => db.close().catch(() => undefined);
