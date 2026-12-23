import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '@pb/api/dist/common/logging.js';
import { loadMigrations } from '@pb/db';
import type { DbHandle } from '@pb/db';
import { generateDataset } from '@pb/synthetic';
import { openBook } from './book-file.js';
import { Engine } from './engine.js';
import type { EngineParts } from './engine.js';
import { lookAtTables } from './planner.js';
import { makeReadyMade, readyMadeOr } from './ready-made.js';
import { configFolder } from './test/configured.js';
import { ask } from './test/walk.js';

/*
 * Postgres chooses how to answer by what it knows of its tables. A server looks at them by itself;
 * the database in a page has to be told to, or a book of a real size is slow.
 */

describe('what the database knows of its tables', () => {
  let parts: EngineParts;
  let removeConfig: () => void;
  /** The database last opened. */
  let db: DbHandle;
  const running: Engine[] = [];

  beforeAll(async () => {
    const migrations = loadMigrations();
    const config = configFolder();
    removeConfig = config.remove;
    const make = readyMadeOr(await makeReadyMade(migrations), migrations);
    parts = {
      configDir: config.path,
      migrations,
      createDatabase: async (steps) => (db = await make(steps)),
      files: {
        get: () => Promise.reject(new Error('This file is not kept here.')),
        put: () => Promise.resolve(),
      },
      logger: createLogger('silent'),
    };
  });
  afterAll(async () => {
    for (const engine of running) await engine.close();
    removeConfig();
  });

  /** How many rows it takes a table for; -1 as long as it never looked. */
  const rowsKnown = async (table: string): Promise<number | undefined> => {
    const found = await db.query<{ rows: number }>(
      `select reltuples::int as rows from pg_class where oid = '${table}'::regclass`,
    );
    return found[0]?.rows;
  };

  it('is brought up to date once enough of a table has changed, as a server does it', async () => {
    db = await openBook(null, parts);
    await db.exec('create table core.trial (n integer)');
    await db.exec('insert into core.trial select generate_series(1, 1000)');
    expect(await rowsKnown('core.trial')).toBe(-1);
    await lookAtTables(db);
    expect(await rowsKnown('core.trial')).toBe(1000);

    // Fifty rows and a tenth of the table: with fewer it is left as it is.
    await db.exec('insert into core.trial select generate_series(1, 100)');
    await lookAtTables(db);
    expect(await rowsKnown('core.trial')).toBe(1000);
    await db.exec('insert into core.trial select generate_series(1, 100)');
    await lookAtTables(db);
    expect(await rowsKnown('core.trial')).toBe(1200);
    await db.close();
  });

  it('is there for a book that was just opened, and after a file with many rows', async () => {
    const seat = { id: 'trial-owner', name: 'Alex Example', role: 'owner' as const };
    const input = { seat, organization: 'Example Capital', book: null, filesUrl: '/files' };
    const dataset = generateDataset({ profile: 'small', seed: 42 });
    const first = await Engine.start({ ...input, dataset }, parts);
    running.push(first);
    const engine = await Engine.start({ ...input, book: await first.book() }, parts);
    running.push(engine);
    expect(await rowsKnown('mon.valuation')).toBe(dataset.valuations.length);

    const rows = Array.from({ length: 80 }, (_, i) => `Sample Manager ${i + 1},North America`);
    const file = {
      fileName: 'Sponsors.csv',
      contentBase64: Buffer.from(['Name,Headquarters', ...rows].join('\n')).toString('base64'),
    };
    // The book has rows of its own, too few of them for anybody to have looked.
    const [there] = await db.query<{ rows: number }>(
      'select count(*)::int as rows from stg.intake_row',
    );
    await ask(engine.request.bind(engine), 'seat', 'POST', '/api/v1/book/files', 201, file);
    expect(await rowsKnown('stg.intake_row')).toBe((there?.rows ?? 0) + rows.length);
  });
});
