import type { DbHandle } from '@pb/db';
import { clientOf } from '../database.js';

/*
 * What goes wrong with the in-process database in a browser, made to happen: its stack is used
 * up, or the browser has no memory left for one of its files or for the database itself.
 */

/** Runs a function that calls itself for ever. */
export const useUpTheStack = async (db: DbHandle): Promise<unknown> => {
  await db.exec(`create or replace function pg_temp.deeper(n integer) returns integer
    language plpgsql as $$ begin return pg_temp.deeper(n + 1); end $$`);
  return db.query('select pg_temp.deeper(1)');
};

/** What is used here of the files PGlite keeps in memory. */
interface Files {
  write: (...given: unknown[]) => number;
}

/**
 * Lets the file writes of a database fail from the one of this number on, counted from now. What
 * it returns says how many there were.
 */
export function noMemoryFrom(db: DbHandle, number: number): () => number {
  const files = clientOf(db).Module.FS as unknown as Files;
  const write = files.write.bind(files);
  let count = 0;
  files.write = (...given) => {
    count += 1;
    if (count >= number) throw new RangeError('Array buffer allocation failed');
    return write(...given);
  };
  return () => count;
}

/** Gives the database no more memory than it has: Postgres itself then says that it is out of it. */
export function noMoreMemory(db: DbHandle): void {
  clientOf(db).Module.wasmMemory.grow = () => {
    throw new RangeError('WebAssembly.Memory.grow(): Maximum memory size exceeded');
  };
}

/** Lets what the database copies out go missing on its way, and says that it arrived. */
export function loseCopies(db: DbHandle): void {
  const files = clientOf(db).Module.FS as unknown as Files;
  const write = files.write.bind(files);
  files.write = (stream, ...given) =>
    (stream as { path?: string }).path === '/dev/blob'
      ? (given[2] as number)
      : write(stream, ...given);
}
