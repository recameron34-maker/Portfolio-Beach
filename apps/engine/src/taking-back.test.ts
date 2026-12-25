import { gunzipSync, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '@pb/api/dist/common/logging.js';
import {
  bookFile,
  bookRecordCounts,
  bookRecordList,
  documentDetail,
  doublePair,
  doubles,
  takeBack,
} from '@pb/contracts';
import type {
  BookFile,
  BookKind,
  BookRecord,
  DocumentDetail,
  DoublePair,
  TakeBack,
} from '@pb/contracts';
import { loadMigrations } from '@pb/db';
import { writePdf } from '@pb/pdf';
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
 * A book that was saved before anything could be taken back (migration 0092, decision 0041 D39) or
 * joined (0095), and before two papers were compared (0099): it is what a team has when this version
 * reaches them. It opens with every row as it was, a file that went in before is taken back like one
 * that comes after, two records that are one are joined, two papers about the same name each other,
 * and a saved book keeps all of it.
 */

/** What each of these steps brought, by its number: a book saved before it has none of it. */
const STEPS: Readonly<
  Record<string, { tables: readonly string[]; columns: readonly string[]; lists?: RegExp }>
> = {
  '0092': {
    tables: ['core.book_correction', 'core.book_correction_history'],
    columns: ['taken_out_by', 'set_aside_at', 'set_aside_by', 'replaced_by_file_id'],
  },
  '0095': {
    tables: [],
    columns: [
      ...['record_kind', 'stays_id', 'leaves_id', 'takes', 'moved', 'undoes', 'apart'],
      'other_emails',
    ],
  },
  '0099': {
    tables: ['doc.paper_pair', 'doc.paper_pair_history'],
    // Of one table: the tables that came after 0092 and before this step.
    columns: ['ops.comment', 'ops.schedule_entry', 'doc.expected_reminder'].map(
      (table) => `${table}.taken_out_by`,
    ),
  },
  // Released after the three and built on them, so no book has it without them.
  '0101': { tables: ['core.exchange_rate', 'core.exchange_rate_history'], columns: [] },
  '0102': {
    tables: ['rel.client_person', 'rel.client_record', 'rel.client_answer'].flatMap((table) => [
      table,
      `${table}_history`,
    ]),
    columns: [
      ...['status_code', 'investor_type', 'city', 'country', 'looked_after_by', 'stand_in'],
      ...['consultant', 'fiscal_year_end', 'reporting_currency', 'smallest_commitment'],
      ...['largest_commitment', 'invests_in', 'how_they_decide', 'no_marketing', 'note', 'source'],
    ].map((column) => `core.client.${column}`),
    // The words a form chooses from are rows of a table that was there before.
    lists: /^(?:client_[a-z_]+|investor_type)\./,
  },
  '0108': {
    tables: [
      ...['core.restricted_name', 'deal.background_check', 'deal.paper_part'].flatMap((table) => [
        table,
        `${table}_history`,
      ]),
      ...['closing_confirmation', 'committee', 'conflict_check', 'conflict_match', 'ic_vote'].map(
        (table) => `deal.${table}`,
      ),
      ...['paper', 'pass_follow_up', 'split', 'split_line'].map((table) => `deal.${table}`),
    ],
    columns: [
      ...['next_raise_on', 'invested_share', 'invested_as_of', 'decided_by', 'wanted_to_see'].map(
        (column) => `core.sponsor_fund.${column}`,
      ),
      ...[
        ...['answer_by', 'expected_close', 'parked_until', 'next_step', 'strategy', 'round_size'],
        ...['offered_amount', 'offered_fee', 'offered_carry', 'offered_cost_share', 'terms_from'],
        ...['term_sources', 'previous_fund_id', 'outcome', 'decided_on', 'asked_amount'],
        'received_amount',
      ].map((column) => `deal.opportunity.${column}`),
      ...['deal.diligence_task.background_check_id', 'deal.ic_decision.paper_id'],
      ...['deal.ic_decision.tally', 'deal.closing_item.signed_by', 'deal.closing_item.signed_on'],
    ],
    lists: /^(?:deal_outcome\.|diligence_workstream\.background_check$)/,
  },
};
const ALL = Object.keys(STEPS);

const unpacked = (book: Uint8Array): BookEnvelope =>
  JSON.parse(gunzipSync(book).toString('utf8')) as BookEnvelope;

/** The same book as a version without these steps had saved it: without their tables and columns. */
function savedBefore(book: Uint8Array, steps: readonly string[] = ALL): BookEnvelope {
  const { tables, ...rest } = unpacked(book);
  const its = steps.flatMap((id) => STEPS[id] ?? []);
  const itsTables = its.flatMap(({ tables: names }) => names);
  const columnsOf = (table: string): string[] =>
    its.flatMap(({ columns }) =>
      columns.flatMap((column) => {
        const [, of, name] = /^(.+)\.([^.]+)$/.exec(column) ?? [undefined, table, column];
        return of === table && name !== undefined ? [name] : [];
      }),
    );
  // An image of a row in a history has a word for each column its table had then, here with nothing in it.
  const inAnImage = (columns: readonly string[]): RegExp =>
    new RegExp(
      columns
        .flatMap((name) => {
          const said = `"${name}": (?:null|false|\\[\\])`;
          return [`${said}, `, `, ${said}`];
        })
        .join('|') || '(?!)',
      'g',
    );
  const lines = (copy: string): string[] => (copy === '' ? [] : copy.slice(0, -1).split('\n'));
  const joined = (all: readonly string[]): string => all.map((line) => `${line}\n`).join('');
  const earlier = tables
    .filter(({ schema, name }) => !itsTables.includes(`${schema}.${name}`))
    .map((table) => {
      const cut = columnsOf(`${table.schema}.${table.name.replace(/_history$/, '')}`);
      const image = inAnImage(cut);
      const kept = table.columns.flatMap((column, at) => (cut.includes(column) ? [] : [at]));
      let rows = lines(table.copy).map((line) => {
        const values = line.split('\t');
        return kept.map((at) => (values[at] ?? '').replace(image, '')).join('\t');
      });
      if (table.name === 'schema_migration')
        rows = rows.filter((line) => !steps.some((id) => line.split('\t').includes(id)));
      if (table.name === 'taxonomy_term')
        rows = rows.filter(
          (line) => !its.some(({ lists }) => line.split('\t').some((cell) => lists?.test(cell))),
        );
      const columns = kept.map((at) => table.columns[at] ?? '');
      return { ...table, columns, rows: rows.length, copy: joined(rows) };
    });
  const sequences = rest.sequences.filter(
    ({ schema, name }) => !itsTables.some((table) => `${schema}.${name}`.startsWith(`${table}_`)),
  );
  const last = loadMigrations()
    .map(({ id }) => id)
    .filter((id) => !steps.includes(id))
    .at(-1);
  return { ...rest, migration: last ?? '', tables: earlier, sequences };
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
  const records = async (engine: Engine, kind: BookKind, sought: string): Promise<BookRecord[]> =>
    bookRecordList.parse(
      await at(engine).get(`records/${kind}?q=${encodeURIComponent(sought)}&limit=50`),
    ).items;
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
              (select count(*)::int from ops.schema_migration where id in ('${ALL.join("', '")}')) as step`,
    );
    expect(state).toEqual({ out: 0, step: ALL.length });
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
      detail: expect.stringContaining('whoever asked for it cannot decide on it') as string,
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

  it('has two records that are one joined from both seats, and keeps that when it is saved', async () => {
    const [ONE, TWO] = ['Sample Manager One', 'Sample Manager One, LLC'];
    const first = await start(null);
    await load(first, 'Sponsors.csv', ['Name,Headquarters', `${ONE},North America`]);
    await at(first).post('entries', 201, {
      kind: 'sponsor',
      values: { sponsor: TWO },
      names: [{ party: 'sponsor', name: TWO, recordId: null }],
    });
    await at(first).post('entries', 201, {
      kind: 'fund',
      values: { fund: 'Sample Fund II', sponsor: TWO, vintage: '2021' },
    });
    // A book that had a form taken back under the version before this one.
    const form = bookFile.parse(
      await at(first).post('entries', 201, {
        kind: 'client',
        values: { client: 'Sample Endowment' },
      }),
    );
    const back = `files/${form.id}/take-back`;
    const { digest: shown } = takeBack.parse(await at(first).get(back));
    const why = { command: 'ask', reason: 'Entered by mistake', digest: shown };
    await at(first).post(`${back}/commands`, 200, why);
    const { digest: decided } = takeBack.parse(await at(first, 'second-look').get(back));
    await at(first, 'second-look').post(`${back}/commands`, 200, {
      command: 'approve',
      digest: decided,
    });

    const engine = await start(packed(savedBefore(await first.book(), ALL.slice(1))));
    expect(bookFile.parse(await at(engine).get(`files/${form.id}`)).takenBack).toMatchObject({
      reason: 'Entered by mistake',
    });
    const [likely] = doubles.parse(await at(engine).get('doubles')).likely;
    expect(likely).toMatchObject({ kind: 'sponsor', stays: { name: ONE }, leaves: { name: TWO } });
    const pair = `doubles/sponsor/${likely?.stays.id ?? ''}/${likely?.leaves.id ?? ''}`;
    const settle = async (of: Engine): Promise<DoublePair> => {
      const { digest } = doublePair.parse(await at(of).get(pair));
      const reason = 'One and the same';
      await at(of).post(`${pair}/commands`, 200, { command: 'ask', reason, digest });
      await at(of).post(`${pair}/commands`, 422, { command: 'approve', digest });
      return doublePair.parse(
        await at(of, 'second-look').post(`${pair}/commands`, 200, { command: 'approve', digest }),
      );
    };
    expect((await settle(engine)).isJoined).toBe(true);

    const again = await start(await engine.book());
    const [fund] = await records(again, 'fund', 'Sample Fund II');
    expect(fund?.values.sponsor).toBe(ONE);
    expect(await records(again, 'sponsor', TWO)).toMatchObject([{ title: ONE, otherNames: [TWO] }]);
    // Saved and opened again, it can still be undone.
    expect((await settle(again)).isJoined).toBe(false);
    const last = await start(await again.book());
    expect((await records(last, 'fund', 'Sample Fund II'))[0]?.values.sponsor).toBe(TWO);
    expect(await onRecord(last)).toMatchObject({ sponsor: 2, fund: 1 });
  });

  it('has two statements that were added before name each other, and the next one replaces the last', async () => {
    const [FUND, INVESTOR] = ['Sample Fund II', 'Sample Beach Primary Program'];
    const statement = (value: string): string => {
      const lines = [
        [FUND],
        ['Capital Account Statement'],
        ['As of March 31, 2025'],
        [`Investor: ${INVESTOR}`],
        ['Ending balance', `$ ${value}`],
        ['Contributions since inception', '$ 1,900,000'],
      ];
      const items = lines.flatMap((columns, line) =>
        columns.map((text, column) => ({
          kind: 'text' as const,
          text,
          x: 72 + column * 300,
          y: 720 - line * 18,
          size: 10,
          font: 'Helvetica' as const,
        })),
      );
      return Buffer.from(writePdf({ pages: [{ items }] })).toString('base64');
    };
    const add = async (of: Engine, fileName: string, value: string): Promise<BookFile> => {
      const body = { fileName, contentBase64: statement(value) };
      const file = bookFile.parse(await at(of).post('files', 201, body));
      const approve = { command: 'approve', reason: 'As the manager sent it' };
      return bookFile.parse(await at(of).post(`files/${file.id}/commands`, 200, approve));
    };
    const open = async (of: Engine, { documentId }: BookFile): Promise<DocumentDetail> =>
      documentDetail.parse(
        await (
          await ask(of.request.bind(of), 'seat', 'GET', `/api/v1/documents/${documentId}`, 200)
        ).json(),
      );

    const first = await start(null);
    await load(first, 'Commitments.csv', [
      'Vehicle,Sponsor fund,Sponsor,Commitment,Commitment date',
      `${INVESTOR},${FUND},Sample Manager One,5000000,2022-05-31`,
    ]);
    const one = await add(first, 'Statement.pdf', '2,075,000');
    const two = await add(first, 'Statement corrected.pdf', '2,080,500');

    // What the team has: the same book, saved by the version before papers were compared.
    const engine = await start(packed(savedBefore(await first.book())));
    const page = await open(engine, one);
    expect(page).not.toHaveProperty('replacedById');
    expect(page.otherPapers).toMatchObject([
      {
        id: two.documentId,
        isLater: true,
        stands: 'replaced',
        figures: { given: 2, again: 2, changed: 1 },
        changes: [{ field: 'value', earlier: '2075000.00', later: '2080500.00' }],
      },
    ]);
    const three = await add(engine, 'Statement final.pdf', '2,081,000');
    const again = await start(await engine.book());
    expect(await open(again, two)).toMatchObject({ replacedById: three.documentId });
    expect(await open(again, three)).not.toHaveProperty('replacedById');
  });
});
