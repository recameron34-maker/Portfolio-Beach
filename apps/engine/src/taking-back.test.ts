import { gunzipSync, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '@pb/api/dist/common/logging.js';
import { bookFile, bookRecordCounts, takeBack } from '@pb/contracts';
import type { BookFile, TakeBack } from '@pb/contracts';
import { loadMigrations } from '@pb/db';
import { generateDataset } from '@pb/synthetic';
import { openBook, writeBook } from './book-file.js';
import type { BookEnvelope } from './book-file.js';
import { Engine } from './engine.js';
import type { EngineParts } from './engine.js';
import { makeReadyMade, readyMadeOr } from './ready-made.js';
import { configFolder } from './test/configured.js';
import { ask } from './test/walk.js';
import type { Who } from './test/walk.js';

/*
 * A book that was saved before anything could be taken back (migration 0092, decision 0041 D39): it
 * is what a team has when this version reaches them. It opens with every row as it was, and a file
 * that went in before is taken back like one that comes after.
 */

const THIS = '0092';
const ITS_TABLES = ['core.book_correction', 'core.book_correction_history'];
const ITS_COLUMNS = ['taken_out_by', 'set_aside_at', 'set_aside_by', 'replaced_by_file_id'];

const unpacked = (book: Uint8Array): BookEnvelope =>
  JSON.parse(gunzipSync(book).toString('utf8')) as BookEnvelope;

/** The same book as a version without this step had saved it: without its tables and its columns. */
function savedBefore(book: Uint8Array): BookEnvelope {
  const { tables, ...rest } = unpacked(book);
  const lines = (copy: string): string[] => (copy === '' ? [] : copy.slice(0, -1).split('\n'));
  const joined = (all: readonly string[]): string => all.map((line) => `${line}\n`).join('');
  const earlier = tables
    .filter(({ schema, name }) => !ITS_TABLES.includes(`${schema}.${name}`))
    .map((table) => {
      const kept = table.columns.flatMap((column, at) =>
        ITS_COLUMNS.includes(column) ? [] : [at],
      );
      let rows = lines(table.copy).map((line) => {
        const values = line.split('\t');
        // An image of a row in a history has a word for each column its table had then.
        return kept
          .map((at) =>
            (values[at] ?? '').replace(/"taken_out_by": null, |, "taken_out_by": null/, ''),
          )
          .join('\t');
      });
      if (table.name === 'schema_migration')
        rows = rows.filter((line) => !line.split('\t').includes(THIS));
      const columns = kept.map((at) => table.columns[at] ?? '');
      return { ...table, columns, rows: rows.length, copy: joined(rows) };
    });
  const last = loadMigrations()
    .map(({ id }) => id)
    .filter((id) => id !== THIS)
    .at(-1);
  return { ...rest, migration: last ?? '', tables: earlier };
}
const packed = (book: BookEnvelope): Uint8Array => new Uint8Array(gzipSync(JSON.stringify(book)));

describe('a book saved before anything could be taken back', () => {
  let parts: EngineParts;
  let removeConfig: () => void;
  const running: Engine[] = [];

  beforeAll(async () => {
    const migrations = loadMigrations();
    const config = configFolder();
    removeConfig = config.remove;
    parts = {
      configDir: config.path,
      migrations,
      createDatabase: readyMadeOr(await makeReadyMade(migrations), migrations),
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

  const start = async (book: Uint8Array | null): Promise<Engine> => {
    const seat = { id: 'trial-owner', name: 'Alex Example', role: 'owner' as const };
    const engine = await Engine.start(
      { seat, organization: 'Example Capital', book, filesUrl: '/files' },
      parts,
    );
    running.push(engine);
    return engine;
  };
  const at = (engine: Engine, who: Who = 'seat') => ({
    get: async (path: string): Promise<unknown> =>
      (await ask(engine.request.bind(engine), who, 'GET', `/api/v1/book/${path}`, 200)).json(),
    post: async (path: string, status: number, body: unknown): Promise<unknown> =>
      (
        await ask(engine.request.bind(engine), who, 'POST', `/api/v1/book/${path}`, status, body)
      ).json(),
  });
  const load = async (
    engine: Engine,
    fileName: string,
    lines: readonly string[],
  ): Promise<BookFile> => {
    const contentBase64 = Buffer.from(lines.join('\n')).toString('base64');
    const file = bookFile.parse(await at(engine).post('files', 201, { fileName, contentBase64 }));
    expect(
      file.rows.flatMap(({ findings }) => findings.filter(({ severity }) => severity === 'error')),
    ).toEqual([]);
    return bookFile.parse(
      await at(engine).post(`files/${file.id}/commands`, 200, { command: 'approve' }),
    );
  };
  const onRecord = async (engine: Engine): Promise<Record<string, number>> =>
    Object.fromEntries(
      bookRecordCounts
        .parse(await at(engine).get('records'))
        .kinds.flatMap(({ kind, count }) => (count === 0 ? [] : [[kind, count] as const])),
    );

  it('opens with every row of every table as it was', async () => {
    const dataset = generateDataset({ profile: 'small', seed: 42 });
    const seat = { id: 'trial-owner', name: 'Alex Example', role: 'owner' as const };
    const made = await Engine.start(
      { seat, organization: 'Example Capital', book: null, filesUrl: '/files', dataset },
      parts,
    );
    running.push(made);
    const before = savedBefore(await made.book());
    expect(before.tables.find(({ name }) => name === 'valuation')?.rows).toBeGreaterThan(10);
    expect(JSON.stringify(before)).not.toContain('taken_out_by');

    const opened = await openBook(packed(before), parts);
    const after = savedBefore(await writeBook(opened));
    for (const table of before.tables)
      expect(
        after.tables.find(({ schema, name }) => schema === table.schema && name === table.name),
        `${table.schema}.${table.name}`,
      ).toEqual(table);
    expect(after.sequences).toEqual(before.sequences);
    // Nothing of it is out of the book, and the step is on record.
    const [state] = await opened.query<{ out: number; step: number }>(
      `select (select count(*)::int from core.investment where taken_out_by is not null) as out,
              (select count(*)::int from ops.schema_migration where id = '${THIS}') as step`,
    );
    expect(state).toEqual({ out: 0, step: 1 });
    await opened.close();
  });

  it('has its wrong file taken back, by the owner from both seats, and the right one goes in', async () => {
    const first = await start(null);
    await load(first, 'Sponsors.csv', ['Name,Headquarters', 'Sample Manager One,North America']);
    const right = await onRecord(first);
    const wrong = [
      'Company,Vehicle,Sponsor,Fund,Type,Investment date,As of,Cost,Value',
      'Trial Cedar Holdings,Sample Beach Co-Invest I,Sample Manager One,Sample Fund II,Co-invest,2022-05-31,2025-03-31,10000000,13000000',
      'Trial Harbor Foods,Sample Beach Co-Invest I,Sample Manager Two,Sample Fund IX,Co-invest,2023-02-28,2025-03-31,8000000,9000000',
    ];
    const file = await load(first, 'Holdings.csv', wrong);
    expect(await onRecord(first)).toMatchObject({ holding: 2, vehicle: 1, sponsor: 2, mark: 2 });

    // What the team has: the same book, saved by the version before this one.
    const engine = await start(packed(savedBefore(await first.book())));
    expect(await onRecord(engine)).toEqual(await onRecord(first));
    const back = `files/${file.id}/take-back`;
    const show = async (who: Who): Promise<TakeBack> =>
      takeBack.parse(await at(engine, who).get(back));
    const shown = await show('seat');
    expect(shown).toMatchObject({ stops: null, stays: [], open: null });
    const reason = 'The wrong file was loaded';
    await at(engine).post(`${back}/commands`, 200, {
      command: 'ask',
      reason,
      digest: shown.digest,
    });
    // The owner asked in one seat, and only the other one decides.
    const { digest } = await show('second-look');
    const refused = await at(engine).post(`${back}/commands`, 422, { command: 'approve', digest });
    expect(refused).toMatchObject({
      detail: expect.stringContaining(
        'whoever asked to take it back cannot decide on it',
      ) as string,
    });
    await at(engine, 'second-look').post(`${back}/commands`, 200, { command: 'approve', digest });
    expect(await onRecord(engine)).toEqual(right);

    // Saved and opened again it is still so, the page of the file says it, and the file is new.
    const again = await start(await engine.book());
    expect(await onRecord(again)).toEqual(right);
    expect(bookFile.parse(await at(again).get(`files/${file.id}`)).takenBack).toMatchObject({
      by: 'Alex Example',
      reason,
    });
    expect((await load(again, 'Holdings.csv', wrong)).id).not.toBe(file.id);
    expect(await onRecord(again)).toMatchObject({ holding: 2, vehicle: 1, sponsor: 2, mark: 2 });
  });
});
