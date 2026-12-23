import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations } from '@pb/db';
import type { DbHandle } from '@pb/db';
import { openBook, readBook, writeBook } from './book-file.js';
import { DatabaseStopped, clientOf, letGo, stopOf } from './database.js';
import { makeReadyMade, readyMadeOr } from './ready-made.js';
import { noMemoryFrom, useUpTheStack } from './test/failures.js';

/*
 * PGlite passes over a failure of the database program and lets the statement answer that there
 * is nothing. A list that is empty because the memory ran out, or a row that was never written,
 * must not look like an answer.
 */

describe('a database that fails', () => {
  let createDatabase: () => Promise<DbHandle>;
  beforeAll(async () => {
    const all = loadMigrations();
    const ready = readyMadeOr(await makeReadyMade(all), all);
    createDatabase = () => ready(all);
  });
  const open: DbHandle[] = [];
  const opened = async (): Promise<DbHandle> => {
    const db = await openBook(null, { createDatabase });
    open.push(db);
    return db;
  };
  afterEach(async () => {
    for (const db of open.splice(0)) await letGo(db);
  });
  const terms = 'select count(*)::int as n from core.taxonomy_term';

  it('goes on after a statement that is refused, as it always did', async () => {
    const db = await opened();
    await expect(db.query('select nothing from nowhere')).rejects.toThrow('does not exist');
    await expect(db.exec('select 1; select nothing; select 2')).rejects.toThrow('does not exist');
    const refused = clientOf(db).transaction((tx) => tx.query('select 1 / 0'));
    await expect(refused).rejects.toThrow('division by zero');
    expect(stopOf(db)).toBeUndefined();
    expect(await db.query(terms)).toEqual([{ n: expect.any(Number) as number }]);
  });

  it('ends with the statement it failed in: that one and every one after it is an error', async () => {
    const db = await opened();
    await expect(useUpTheStack(db)).rejects.toBeInstanceOf(DatabaseStopped);
    await expect(db.query(terms)).rejects.toThrow('The portal stopped working in this page');
    await expect(db.exec('create table core.trial (n integer)')).rejects.toBe(stopOf(db));
    await expect(clientOf(db).transaction((tx) => tx.query(terms))).rejects.toBe(stopOf(db));
    await expect(readBook(db)).rejects.toBe(stopOf(db));
  });

  /** The first file write, one in the middle and the last of so many. */
  const someOf = (writes: number): number[] => [1, Math.ceil(writes / 2), writes];
  const failing = (number: number) => async (): Promise<DbHandle> => {
    const db = await createDatabase();
    noMemoryFrom(db, number);
    return db;
  };

  // Not ended, the program would be asked the same for ever, and this test would never end.
  it('ends when the browser has no memory for its files, wherever in a book that is', async () => {
    const whole = await opened();
    const writes = noMemoryFrom(whole, Number.POSITIVE_INFINITY);
    await writeBook(whole);
    expect(writes()).toBeGreaterThan(20);
    for (const number of someOf(writes())) {
      const db = await opened();
      noMemoryFrom(db, number);
      await expect(writeBook(db), `write ${number}`).rejects.toBeInstanceOf(DatabaseStopped);
      expect((stopOf(db)?.cause as Error).message).toBe('Array buffer allocation failed');
    }
  });

  it('is no fault of the book that was being opened', async () => {
    const book = await writeBook(await opened());
    let writes = (): number => 0;
    const whole = async (): Promise<DbHandle> => {
      const db = await createDatabase();
      writes = noMemoryFrom(db, Number.POSITIVE_INFINITY);
      return db;
    };
    open.push(await openBook(book, { createDatabase: whole }));
    // An opening writes little, since it makes no table anew: these are still three places.
    expect(new Set(someOf(writes())).size).toBe(3);
    for (const number of someOf(writes()))
      await expect(
        openBook(book, { createDatabase: failing(number) }),
        `write ${number}`,
      ).rejects.toBeInstanceOf(DatabaseStopped);
  });
});
