import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrate } from '@pb/db';
import type { DbHandle, Migration } from '@pb/db';
import { openBook, writeBook } from './book-file.js';
import { clientOf } from './database.js';
import { everyBookHas, makeReadyMade, readyMadeOr } from './ready-made.js';
import { bytesMoved } from './test/moved.js';

/*
 * What opening a book costs, counted and not timed (decision 0041, D30): it is opened by everyone,
 * on every visit, so nothing of it may grow with the rows faster than the rows do.
 */

const all = loadMigrations();
const first = everyBookHas(all);

type Create = (steps: readonly Migration[]) => Promise<DbHandle>;
let createDatabase: Create;
beforeAll(async () => {
  const earlier = readyMadeOr(await makeReadyMade(first), first);
  createDatabase = readyMadeOr(await makeReadyMade(all), all, {}, earlier);
});

const open: DbHandle[] = [];
const keep = (db: DbHandle): DbHandle => {
  open.push(db);
  return db;
};
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});

/** Opens a book, and gives every statement its database was asked for that. */
async function opened(book: Uint8Array): Promise<{ db: DbHandle; asked: string[] }> {
  const asked: string[] = [];
  const db = await openBook(book, {
    createDatabase: async (steps) => {
      const made = await createDatabase(steps);
      const client = clientOf(made);
      const send = client.execProtocolRawSync.bind(client);
      client.execProtocolRawSync = (message) => {
        // A statement comes in a message Q, or in a message P behind the name it is given.
        const kind = String.fromCharCode(message[0] ?? 0);
        const said = new TextDecoder().decode(message.subarray(5)).split('\0');
        if (kind === 'Q' || kind === 'P') asked.push(said[kind === 'Q' ? 0 : 1] ?? '');
        return send(message);
      };
      return made;
    },
  });
  return { db: keep(db), asked };
}

/** A book with this many sponsors, saved under these steps. */
async function bookOf(sponsors: number, steps: Migration[] = all): Promise<Uint8Array> {
  const db = await createDatabase(steps);
  await migrate(db, steps);
  await db.query(
    `insert into core.sponsor (name, canonical_name, tier)
      select 'Trial Sponsor ' || n, 'trial sponsor ' || n, 'sponsor_tier.core'
        from generate_series(1, $1::int) n`,
    [sponsors],
  );
  const book = await writeBook(db);
  await db.close();
  return book;
}

/** The steps among these statements: each is run in a transaction it begins itself. */
const stepsIn = (asked: readonly string[]): string[] => asked.filter((s) => s.startsWith('begin;'));

describe('what opening a book costs', () => {
  it('is as many statements for thousands of rows as for one, and no step again', async () => {
    const few = await opened(await bookOf(1));
    const many = await opened(await bookOf(3000));
    expect(many.asked).toEqual(few.asked);
    expect(stepsIn(many.asked)).toEqual([]);
  });

  it('is every row in its place, short and long ones in turn', async () => {
    // In a table that is there already Postgres fills the gap a long row left with a short one.
    const db = await createDatabase(all);
    await migrate(db, all);
    await db.exec(`insert into core.sponsor (name, canonical_name, tier)
      select 'Trial ' || n || repeat(' and more', n % 7 * 20), 'trial ' || n, 'sponsor_tier.core'
        from generate_series(1, 3000) n`);
    const book = await writeBook(db);
    await db.close();
    // Written again it is the same file: a page tells by that whether there is anything to save.
    const again = await writeBook((await opened(book)).db);
    expect(Buffer.compare(again, book)).toBe(0);
  });

  it('is only the steps that came since, for a book from before them', async () => {
    // What the first saved books had. A step that gets a lower number after them is not among it.
    expect([first.length, first.at(-1)?.id]).toEqual([42, '0055']);
    const { db, asked } = await opened(await bookOf(1, first));
    const since = all.filter((m) => !first.includes(m));
    expect(stepsIn(asked).length).toBe(since.length);
    const steps = await db.query<{ id: string }>('select id from ops.schema_migration order by 1');
    expect(steps.map(({ id }) => id)).toEqual(all.map(({ id }) => id));
    // One made step by step, by someone who has no database made beforehand, is the same.
    const from = keep(await openBook(await bookOf(1, first)));
    const shape = (of: DbHandle): Promise<unknown[]> =>
      of.query(`select table_schema, table_name, column_name, data_type, column_default
        from information_schema.columns where table_schema not in ('pg_catalog', 'information_schema')
        order by 1, 2, ordinal_position`);
    expect(await shape(db)).toEqual(await shape(from));
    expect(await migrate(db, all)).toMatchObject({ applied: [] });
  });

  it('is no copy of a whole table for each piece it grows by', async () => {
    const db = keep(await createDatabase(all));
    await db.exec(`create table core.trial (words text);
      alter table core.trial alter column words set storage plain`);
    const rows = `${'x'.repeat(999)}\n`.repeat(24_000);
    const moved = await bytesMoved(() =>
      clientOf(db).query(`copy core.trial from '/dev/blob'`, [], { blob: new Blob([rows]) }),
    );
    // Its place in memory grows by an eighth each time, so what it holds is moved eight times in
    // all, however much that is. By the piece it was thirty-five times for these 24 megabytes, and
    // twice as often for twice as many.
    expect(moved / rows.length).toBeLessThan(12);
  });
});
