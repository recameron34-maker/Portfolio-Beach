import { gunzipSync, gzipSync } from 'node:zlib';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDb, loadMigrations, loadSyntheticDataset, migrate, withUserContext } from '@pb/db';
import type { DbHandle, Migration, SyntheticDataset } from '@pb/db';
import { generateDataset } from '@pb/synthetic';
import { BookRefusal, openBook, writeBook } from './book-file.js';
import type { OpenBookOptions } from './book-file.js';
import { DatabaseStopped, clientOf } from './database.js';
import { makeReadyMade, readyMadeOr } from './ready-made.js';
import { loseCopies, noMoreMemory } from './test/failures.js';

/*
 * A saved book is the whole record of the team, so what is written is read back exactly
 * (decision 0041, D2): not a sample of it, every table of the database.
 */

const all = loadMigrations();
const latest = all.at(-1)!.id;

/** Making a database takes most of a second or two, so the tests open one made once. */
let ready: OpenBookOptions;
let fresh: () => Promise<DbHandle>;
beforeAll(async () => {
  const createDatabase = readyMadeOr(await makeReadyMade(), all);
  ready = { createDatabase };
  fresh = () => createDatabase(all);
});

const open: DbHandle[] = [];
const keep = <T extends DbHandle>(handle: T): T => {
  open.push(handle);
  return handle;
};
afterEach(async () => {
  vi.restoreAllMocks();
  for (const handle of open.splice(0)) await handle.close();
});

const envelopeOf = (book: Uint8Array): Record<string, unknown> =>
  JSON.parse(gunzipSync(book).toString('utf8')) as Record<string, unknown>;
const packed = (envelope: unknown): Uint8Array =>
  new Uint8Array(gzipSync(typeof envelope === 'string' ? envelope : JSON.stringify(envelope)));

/** Every table of the database with all of its rows as text, generated columns included, and every sequence. */
async function contentOf(db: DbHandle): Promise<Map<string, string>> {
  const tables = await db.query<{ name: string }>(
    `select format('%I.%I', schemaname, tablename) as name from pg_tables
      where schemaname not in ('pg_catalog', 'information_schema') order by 1`,
  );
  const content = new Map<string, string>();
  for (const { name } of tables) {
    const rows = await db.query<{ row: string }>(`select t::text as row from ${name} t order by 1`);
    content.set(name, rows.map((r) => r.row).join('\n'));
  }
  const sequences = await db.query<{ line: string }>(
    `select format('%s.%s %s', schemaname, sequencename, last_value) as line from pg_sequences order by 1`,
  );
  content.set('the sequences', sequences.map((s) => s.line).join('\n'));
  return content;
}

/** Where a book keeps its records. */
const SCHEMAS = ['audit', 'core', 'deal', 'doc', 'mon', 'ops', 'rel', 'rpt', 'stg'];

/**
 * Loads the made-up dataset into a book of an earlier version. The loader writes the columns of
 * today, so each table has the ones it lacks while it runs.
 */
async function loadInto(db: DbHandle, dataset: SyntheticDataset): Promise<void> {
  const columnsOf = (of: DbHandle): Promise<{ table: string; column: string; type: string }[]> =>
    of.query(`select a.attrelid::regclass::text as table, quote_ident(a.attname) as column,
        format_type(a.atttypid, a.atttypmod) as type
      from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
        and c.relnamespace::regnamespace::text not in ('pg_catalog', 'information_schema')
      order by a.attrelid, a.attnum`);
  const held = await columnsOf(db);
  const tables = new Set(held.map(({ table }) => table));
  const names = new Set(held.map(({ table, column }) => `${table}.${column}`));
  const later = (await columnsOf(keep(await fresh()))).filter(
    ({ table, column }) => tables.has(table) && !names.has(`${table}.${column}`),
  );
  await db.exec(later.map((c) => `alter table ${c.table} add ${c.column} ${c.type};`).join('\n'));
  await loadSyntheticDataset(db, dataset);
  await db.exec(later.map((c) => `alter table ${c.table} drop ${c.column};`).join('\n'));
}

/**
 * What the tables of these schemas hold, by the columns they have in `db`: a later version may have
 * given them more. The lists are not among them, since a version may add a term to one, and neither
 * are the steps the book went through.
 */
async function byColumnsOf(
  db: DbHandle,
  schemas: readonly string[],
): Promise<(book: DbHandle) => Promise<Map<string, unknown[]>>> {
  const columns = await db.query<{ name: string; list: string }>(
    `select format('%I.%I', table_schema, table_name) as name,
            string_agg(format('%I::text', column_name), ', ' order by ordinal_position) as list
       from information_schema.columns
      where table_schema = any($1) and table_name not like '%\\_v'
        and table_name not in ('taxonomy_term', 'schema_migration')
      group by 1 order by 1`,
    [schemas],
  );
  return async (book) => {
    const held = new Map<string, unknown[]>();
    for (const { name, list } of columns)
      held.set(name, await book.query(`select ${list} from ${name} order by ${list}`));
    return held;
  };
}

/**
 * Where the steps begin that rest on all before them, so that no book has one of these without the
 * others: what My work reads (0096) follows the papers of a deal and the walls as they are asked
 * since 0068.
 */
const LATER = '0092';

/** Every column of a table, with its type. */
const columnsOf = (db: DbHandle): Promise<{ table: string; column: string; type: string }[]> =>
  db.query(`select a.attrelid::regclass::text as "table", a.attname as "column",
        format_type(a.atttypid, a.atttypmod) as type
      from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relkind = 'r' and a.attnum > 0 and not a.attisdropped order by 1, 2`);

/**
 * A book with these rows as a version saved it that had none of the steps `without`, and none of
 * the later ones either. The loader writes the columns of today, so the tables are lent those of the
 * missing steps while it runs.
 */
async function earlierBook(
  without: readonly string[],
  rows: Parameters<typeof loadSyntheticDataset>[1],
): Promise<DbHandle> {
  const db = keep(await createDb({ kind: 'pglite' }));
  await migrate(
    db,
    all.filter((m) => m.id < LATER && !without.includes(m.id)),
  );
  const tables = new Set((await contentOf(db)).keys());
  const had = new Set((await columnsOf(db)).map(({ table, column }) => `${table}.${column}`));
  const columns = (await columnsOf(keep(await fresh()))).filter(
    ({ table, column }) => tables.has(table) && !had.has(`${table}.${column}`),
  );
  expect(columns.length).toBeGreaterThan(20);
  const each = (change: (of: (typeof columns)[number]) => string): Promise<void> =>
    db.exec(columns.map((of) => `alter table ${of.table} ${change(of)};`).join('\n'));
  await each(({ column, type }) => `add column ${column} ${type}`);
  await loadSyntheticDataset(db, rows);
  await each(({ column }) => `drop column ${column}`);
  return db;
}

const one = async <T extends object>(db: DbHandle, sql: string, params?: unknown[]): Promise<T> =>
  (await db.query<T>(sql, params))[0]!;

const refusalOf = async (opening: Promise<DbHandle>): Promise<BookRefusal> => {
  try {
    keep(await opening);
  } catch (error) {
    if (error instanceof BookRefusal) return error;
    throw error;
  }
  throw new Error('the book was opened');
};

describe('a saved book', () => {
  it('gives back the made-up dataset exactly: every row, version, history row, audit event and sequence', async () => {
    const db = keep(await fresh());
    await loadSyntheticDataset(db, generateDataset({ profile: 'small', seed: 42 }));
    // Some life in it: a changed row (version and history), and a record of who did what.
    await db.exec(`update core.commitment set side_letter_flags = '{"changed": "once"}'`);
    await db.exec(
      `insert into audit.event (actor_type, action, entity) values ('service', 'made.up', 'core.sponsor')`,
    );
    const before = await contentOf(db);
    expect([...before.values()].join('').length).toBeGreaterThan(500_000);

    const book = await writeBook(db);
    const opened = keep(await openBook(book, ready));
    const after = await contentOf(opened);
    expect([...after.keys()]).toEqual([...before.keys()]);
    for (const [name, rows] of before) expect(after.get(name) === rows, name).toBe(true);
    // Written again it says the same, so saving a book nobody changed changes nothing.
    expect(envelopeOf(await writeBook(opened))).toEqual(envelopeOf(book));

    // And it goes on where it stopped: triggers are back on and the ids continue.
    const { id, row_version } = await one<{ id: string; row_version: number }>(
      opened,
      'select id, row_version from core.commitment order by id limit 1',
    );
    const history = `select count(*)::int as n from core.commitment_history where row_id = $1`;
    const { n } = await one<{ n: number }>(opened, history, [id]);
    await opened.query(
      `update core.commitment set side_letter_flags = '{"changed": "twice"}' where id = $1`,
      [id],
    );
    expect(
      await one(opened, 'select row_version from core.commitment where id = $1', [id]),
    ).toEqual({
      row_version: row_version + 1,
    });
    expect(await one(opened, history, [id])).toEqual({ n: n + 1 });
    const { last } = await one<{ last: string }>(
      opened,
      'select max(id)::text as last from audit.event',
    );
    const next = await one<{ id: string }>(
      opened,
      `insert into audit.event (actor_type, action, entity) values ('service', 'made.up', 'core.sponsor')
         returning id::text`,
    );
    expect(BigInt(next.id)).toBe(BigInt(last) + 1n);
    // A link to a record that is not there is refused again.
    await expect(
      opened.exec(
        `insert into core.fund_alias (sponsor_fund_id, alias) values (gen_random_uuid(), 'Nobody')`,
      ),
    ).rejects.toThrow('foreign key');
  });

  it('keeps every kind of text and value as it was typed', async () => {
    const db = keep(await fresh());
    const migrations = [
      ...all,
      {
        id: '9000',
        name: 'trial_values',
        hash: 'trial',
        sql: `create table core.trial_value (
          n integer primary key, words text, blank text, list text[], whole jsonb,
          amount numeric(24, 6), moment timestamptz, day date, yes boolean, bytes bytea,
          "Odd ""name""" text, doubled text generated always as (words || words) stored);
          create table core.trial_word (word text);`,
      },
    ];
    await migrate(db, migrations);
    // Unseen, and the first thing of its table: a reader of text may drop it there.
    await db.query('insert into core.trial_word values ($1)', ['\ufeffTrial Harbor']);
    const words = [
      'Société Générale, Zürich, Łódź, Ελλάδα, 東京, \u{1d11e}',
      'line one\nline two\r\nline three\rline four',
      'tab\there\tand\there',
      'back\\slash \\n \\t \\N \\. \\\\ C:\\new\\table',
      '\\N',
      '\\.',
      '\\.\n\\.\n',
      '',
      ' ',
      '"quoted", \'single\', $1, {a,b}, <b>&amp;</b>',
      '\u0001\b\f\v\u007f\u00a0\u2028\u2029\ufeff',
      'null',
    ];
    for (const [n, text] of words.entries())
      await db.query(
        `insert into core.trial_value values ($1, $2, null, $3, $4, $5, $6, $7, $8, $9, $2)`,
        [
          n,
          text,
          [text, 'x', ''],
          { text, nested: [null, { text }], big: '12345678901234567890.123456' },
          `-${n}00.120000`,
          '2025-06-30T23:59:59.123456+02:00',
          '2025-06-30',
          n % 2 === 0,
          new Uint8Array([0, 9, 10, 92, 255, n]),
        ],
      );
    const opened = keep(await openBook(await writeBook(db), { ...ready, migrations }));
    expect(await contentOf(opened)).toEqual(await contentOf(db));
    const rows = await opened.query<{ words: string; blank: null; doubled: string }>(
      'select words, blank, doubled from core.trial_value order by n',
    );
    expect(rows).toEqual(words.map((w) => ({ words: w, blank: null, doubled: w + w })));
  });

  it('leaves nothing out: the database keeps rows in ordinary tables only', async () => {
    const db = keep(await fresh());
    // A stored view or a table in parts would hold rows the book does not take.
    const others = `select relnamespace::regnamespace || '.' || relname as name, relkind as kind
      from pg_class where relkind not in ('r', 'i', 'S', 'v', 'c', 't')`;
    expect(await db.query(others)).toEqual([]);
    expect(await db.query('select count(*)::int as n from pg_largeobject_metadata')).toEqual([
      { n: 0 },
    ]);
  });

  it('is not written when a row of the database did not get into it', async () => {
    const db = keep(await openBook(null, ready));
    loseCopies(db);
    await expect(writeBook(db)).rejects.toThrow('not in the file');
  });

  it('opens one from an earlier version and brings it forward as an installation would', async () => {
    const early = all.filter((m) => m.id <= '0024');
    const db = keep(await createDb({ kind: 'pglite' }));
    await migrate(db, early);
    await db.exec(`insert into core.sponsor (name, canonical_name, tier)
      values ('Example Growth Partners', 'example growth partners', 'sponsor_tier.core')`);
    const label = `select label, row_version from core.taxonomy_term where code = 'deal_type.primary_fund'`;
    expect(await one(db, label)).toEqual({ label: 'Primary fund commitment', row_version: 1 });
    const sponsor = 'select id, name, created_at::text, row_version from core.sponsor';
    const before = await one(db, sponsor);

    const book = await writeBook(db);
    expect(envelopeOf(book)).toMatchObject({ format: 1, migration: '0024' });
    const opened = keep(await openBook(book));
    expect(await one(opened, sponsor)).toEqual(before);
    // Migration 0025 changed that label, and its change is made to the book's own row.
    expect(await one(opened, label)).toEqual({ label: 'Fund commitment', row_version: 2 });
    const ids = await opened.query<{ id: string }>(
      'select id from ops.schema_migration order by id',
    );
    expect(ids.map((r) => r.id)).toEqual(all.map((m) => m.id));
    expect(envelopeOf(await writeBook(opened))).toMatchObject({ migration: latest });
  });

  it('opens one saved before terms, plans and what a fund holds had a place, with nothing of it changed', async () => {
    const early = all.filter((m) => m.id <= '0055');
    const db = keep(await createDb({ kind: 'pglite' }));
    await migrate(db, early);
    const of = (last: string): string => `00000000-0000-4000-8000-0000000000${last}`;
    await db.exec(`
      insert into core.app_user (id, external_id, display_name, email) values
        ('${of('01')}', 'enters', 'Trial Enterer', 'enters@example.com'),
        ('${of('02')}', 'confirms', 'Trial Confirmer', 'confirms@example.com');
      insert into core.sponsor (id, name, canonical_name, tier)
        values ('${of('03')}', 'Trial Cedar Partners', 'trial cedar partners', 'sponsor_tier.core');
      insert into core.sponsor_fund (id, sponsor_id, name, canonical_name, vintage)
        values ('${of('04')}', '${of('03')}', 'Trial Cedar Fund II', 'trial cedar fund ii', 2021);
      insert into core.portfolio_company
          (id, name, canonical_name, hq_city, hq_country, hq_latitude, hq_longitude) values
        ('${of('05')}', 'Trial Cedar Holdings', 'trial cedar holdings', 'Denver', 'US', 39.74, -104.98),
        ('${of('06')}', 'Trial Maple Holdings', 'trial maple holdings', null, null, null, null);
      insert into core.fund_holding (sponsor_fund_id, portfolio_company_id)
        values ('${of('04')}', '${of('06')}');
      insert into core.vehicle (id, name, vehicle_type)
        values ('${of('07')}', 'Sample Beach Co-Invest I', 'vehicle_type.co_invest');
      insert into core.investment
          (id, investment_number, vehicle_id, portfolio_company_id, sponsor_id, deal_type, entry_date)
        values ('${of('08')}', 'INV-0001', '${of('07')}', '${of('05')}', '${of('03')}',
                'deal_type.co_invest_equity', '2023-03-31');
      insert into mon.underwriting_case
          (id, investment_id, version, form, case_date, planned_exit_date, exit_multiple, gross_moic,
           gross_irr, source_note, entered_by)
        values ('${of('09')}', '${of('08')}', 1, 'equity', '2023-03-31', '2028-03-31', 11, 2.5, 0.2,
                'Trial model', '${of('01')}');
      insert into mon.underwriting_case_point (case_id, period_end, ebitda_ltm)
        values ('${of('09')}', '2023-12-31', 1000000), ('${of('09')}', '2028-03-31', 2000000);
      update mon.underwriting_case
        set state = 'Confirmed', confirmed_by = '${of('02')}', confirmed_at = now();`);

    // What stood in a table is compared by the columns it had: some have new ones since.
    const heldBy = await byColumnsOf(db, ['core', 'mon', 'audit']);
    const before = await heldBy(db);
    expect(before.get('mon.underwriting_case_point')).toHaveLength(2);

    const opened = keep(await openBook(await writeBook(db)));
    expect(await heldBy(opened)).toEqual(before);
    // The new places are there, and nobody is said to have filled one in.
    expect(
      await one(
        opened,
        `select v.investment_period_end, v.term_end, f.management_fee, f.preferred_return,
                (select count(*)::int from mon.fund_holding_value) as figures,
                (select count(*)::int from mon.pacing_plan) as plans
           from core.vehicle v cross join core.sponsor_fund f`,
      ),
    ).toEqual({
      investment_period_end: null,
      term_end: null,
      management_fee: null,
      preferred_return: null,
      figures: 0,
      plans: 0,
    });
    // A head office without its coordinates was refused by the book as it was saved.
    const cityAlone = `update core.portfolio_company set hq_city = 'Trialville', hq_country = 'US'
      where id = '${of('06')}'`;
    await expect(db.exec(cityAlone)).rejects.toThrow('hq');
    await opened.exec(cityAlone);
  });

  it('opens one saved before the securities (0060 to 0062) with every row as it was, and their tables empty', async () => {
    // The made-up book as it was then: no company with its classes.
    const {
      intakeFiles: _files,
      securityClasses: _classes,
      classListStatements: _statements,
      ...earlier
    } = generateDataset({ profile: 'small', seed: 42 });
    const db = await earlierBook(['0060', '0061', '0062'], earlier);
    const heldBy = await byColumnsOf(db, SCHEMAS);
    const before = await heldBy(db);
    const tables = await contentOf(db);
    const opened = keep(await openBook(await writeBook(db), ready));
    expect(await heldBy(opened)).toEqual(before);
    const after = await contentOf(opened);

    // With the tables that later steps added, for what is taken back, for two papers about the same,
    // for My work, for the schedule, for the views of a list that are kept, for the clients and
    // for what a deal has beside its stage.
    const made = [...after.keys()].filter((table) => !tables.has(table));
    expect(made).toEqual([
      'core.book_correction',
      'core.book_correction_history',
      'core.exchange_rate',
      'core.exchange_rate_history',
      'core.restricted_name',
      'core.restricted_name_history',
      'deal.background_check',
      'deal.background_check_history',
      'deal.closing_confirmation',
      'deal.committee',
      'deal.conflict_check',
      'deal.conflict_match',
      'deal.ic_vote',
      'deal.paper',
      'deal.paper_part',
      'deal.paper_part_history',
      'deal.pass_follow_up',
      'deal.split',
      'deal.split_line',
      'doc.expected_reminder',
      'doc.paper_pair',
      'doc.paper_pair_history',
      'mon.capital_event',
      'mon.capital_event_history',
      'mon.capital_table',
      'mon.capital_table_history',
      'mon.capital_table_line',
      'mon.capital_table_line_history',
      'mon.class_list_statement',
      'mon.class_list_statement_history',
      'mon.holding_movement',
      'mon.holding_movement_history',
      'mon.security_class',
      'mon.security_class_history',
      'mon.security_class_version',
      'mon.security_class_version_history',
      'mon.security_right',
      'mon.security_right_history',
      'mon.vehicle_interest',
      'mon.vehicle_interest_history',
      'ops.comment',
      'ops.comment_mention',
      'ops.first_view',
      'ops.kept_view',
      'ops.schedule_entry',
      'ops.schedule_person',
      'rel.client_answer',
      'rel.client_answer_history',
      'rel.client_person',
      'rel.client_person_history',
      'rel.client_record',
      'rel.client_record_history',
    ]);
    for (const table of made) expect(after.get(table), table).toBe('');
    // Their steps are on record, and the lists of a form have the words they need.
    const types = `select count(*)::int as n from core.taxonomy_term where domain = 'security_type'`;
    expect(await one(opened, types)).toEqual({ n: 9 });
    // And it is saved again as this version saves it.
    expect(envelopeOf(await writeBook(opened))).toMatchObject({ migration: latest });
  });

  it('opens one saved before the papers of a deal and the notes by hand (0064) with nothing of it changed', async () => {
    const db = await earlierBook(['0064'], generateDataset({ profile: 'small', seed: 42 }));
    // A paper of a position, one of a fund, and one about nothing on record.
    await db.exec(`insert into doc.document (source_system, source_item_id, file_name, folder, title,
        doc_type, investment_id, sponsor_fund_id, content_hash, size_bytes, received_at)
      select 'trial', n::text, 'Trial paper ' || n || '.pdf', 'Trial', 'Trial paper ' || n,
             'doc_type.other',
             case when n = 1 then (select id from core.investment order by id limit 1) end,
             case when n = 2 then (select id from core.sponsor_fund order by id limit 1) end,
             md5(n::text) || md5(n::text), 1000, '2026-10-01T12:00:00Z'
        from generate_series(1, 3) n;
      insert into doc.extraction_run (document_id, investment_id, schema_id, prompt_id, prompt_version)
      select id, investment_id, 'trial', 'trial', '1' from doc.document;`);
    const heldBy = await byColumnsOf(db, SCHEMAS);
    const before = await heldBy(db);
    // The two tables that change have rows to lose: documents, and what a mailbox gave.
    expect(before.get('doc.document')).toHaveLength(3);
    expect(before.get('rel.interaction')!.length).toBeGreaterThan(10);

    const opened = keep(await openBook(await writeBook(db), ready));
    expect(await heldBy(opened)).toEqual(before);
    // No document became a deal's, and no captured message has the words of a person.
    expect(
      await one(
        opened,
        `select (select count(*)::int from doc.document where opportunity_id is not null) as of_deals,
                (select count(*)::int from rel.interaction
                  where note is not null or opportunity_id is not null or investment_id is not null) as noted,
                (select count(*)::int from rel.interaction_history) as kept`,
      ),
    ).toEqual({ of_deals: 0, noted: 0, kept: 0 });
    expect(envelopeOf(await writeBook(opened))).toMatchObject({ migration: latest });
  });

  it('opens one saved before the exchange rates (0101) with every row as it was, and no rate on record', async () => {
    const db = keep(await createDb({ kind: 'pglite' }));
    await migrate(
      db,
      all.filter((m) => m.id !== '0101'),
    );
    await loadSyntheticDataset(db, generateDataset({ profile: 'small', seed: 42 }));
    // A base case could be in US dollars alone, as could the terms and the movements of a class.
    const dollarsAlone = `select count(*)::int as n from pg_constraint
      where contype = 'c' and pg_get_constraintdef(oid) ~ 'currency = ''USD'''`;
    expect(await one(db, dollarsAlone)).toEqual({ n: 4 });
    const before = await contentOf(db);
    const opened = keep(await openBook(await writeBook(db), ready));
    const after = await contentOf(opened);
    const added = ['ops.schema_migration', 'the sequences'];
    for (const [table, rows] of before) {
      if (!added.includes(table)) expect(after.get(table), table).toBe(rows);
    }
    const made = [...after.keys()].filter((table) => !before.has(table));
    expect(made).toEqual(['core.exchange_rate', 'core.exchange_rate_history']);
    for (const table of made) expect(after.get(table), table).toBe('');
    // From here on it holds the currency a figure was given in, and is saved as this version saves.
    expect(await one(opened, dollarsAlone)).toEqual({ n: 0 });
    await opened.exec(`insert into core.exchange_rate (rate_date, currency, dollars)
      values ('2026-09-30', 'EUR', 1.0842)`);
    expect(envelopeOf(await writeBook(opened))).toMatchObject({ migration: latest });
    const again = keep(await openBook(await writeBook(opened), ready));
    expect(
      await one(again, 'select rate_date::text, currency, dollars::text from core.exchange_rate'),
    ).toEqual({ rate_date: '2026-09-30', currency: 'EUR', dollars: '1.08420000' });
  });

  it('opens one with walls that was saved before they were asked once for a query (migration 0068)', async () => {
    const book = generateDataset({ profile: 'small', seed: 42 });
    const db = await earlierBook(['0068'], book);
    const [wall] = book.walls;
    const kept = wall?.records.find((r) => r.entity === 'investment')?.entityId ?? '';
    /** What each of them reads of the position behind the wall, and of everything. */
    const read = async (from: DbHandle): Promise<Record<string, Record<string, unknown>>> => {
      const out: Record<string, Record<string, unknown>> = {};
      for (const { externalId, id: userId, roles, clientIds } of book.users)
        out[externalId] = await withUserContext(
          from.db,
          { userId, roles, clientIds },
          async (tx) => {
            const read = await tx.execute<Record<string, unknown>>(
              `select (select count(*)::int from mon.valuation where investment_id = '${kept}') as walled,
                    (select count(*)::int from mon.valuation) as valued,
                    (select count(*)::int from mon.cash_flow) as paid,
                    (select count(*)::int from deal.opportunity) as deals`,
            );
            return read.rows[0] ?? {};
          },
        );
      return out;
    };
    const rules = (of: DbHandle): Promise<unknown[]> =>
      of.query(`select schemaname, tablename, policyname, cmd, permissive, roles, qual, with_check
        from pg_policies order by 1, 2, 3`);
    const before = await read(db);
    const inside = book.users.filter((u) => wall?.memberUserIds.includes(u.id));
    const outside = book.users.filter((u) => !inside.includes(u));
    for (const { externalId } of inside)
      expect(before[externalId]?.walled, externalId).toBeGreaterThan(0);
    for (const { externalId } of outside) expect(before[externalId]?.walled, externalId).toBe(0);

    const opened = keep(await openBook(await writeBook(db), ready));
    expect(await read(opened)).toEqual(before);
    expect(await rules(opened)).toEqual(await rules(keep(await fresh())));
  });

  it('opens one saved before My work and the team schedule (0096 and 0097) with nothing of it changed', async () => {
    const db = await earlierBook([], generateDataset({ profile: 'small', seed: 42 }));
    // The next steps of notes, which were the only tasks then, and a paper of a position and of a fund
    // that a quarter waits for: rows of the two tables that these steps add columns to.
    await db.exec(`insert into ops.task (regarding_entity, regarding_id, title, owner_id, due_date, state)
      select 'rel.interaction', i.id, 'Trial step ' || n,
             (select id from core.app_user order by id limit 1), '2026-12-30',
             (array['open', 'done', 'cancelled'])[n]
        from generate_series(1, 3) n
        cross join lateral (select id from rel.interaction order by id offset n limit 1) i;
      insert into doc.expected_document (investment_id, sponsor_fund_id, period_end, doc_type, due_date)
      values ((select id from core.investment order by id limit 1), null, '2026-09-30',
              'doc_type.capital_account_statement', '2026-11-14'),
             (null, (select id from core.sponsor_fund order by id limit 1), '2026-09-30',
              'doc_type.capital_account_statement', '2026-11-29');`);
    const heldBy = await byColumnsOf(db, SCHEMAS);
    const before = await heldBy(db);
    expect(before.get('ops.task')).toHaveLength(3);
    expect(before.get('doc.expected_document')).toHaveLength(2);

    const opened = keep(await openBook(await writeBook(db), ready));
    expect(await heldBy(opened)).toEqual(before);
    // Nobody has said or planned anything yet, and the rules are those of a book begun today.
    expect(
      await one(
        opened,
        `select (select count(*)::int from ops.schedule_entry) as planned,
                (select count(*)::int from ops.schedule_person) as named,
                (select count(*)::int from ops.comment) as said`,
      ),
    ).toEqual({ planned: 0, named: 0, said: 0 });
    const rules = (of: DbHandle): Promise<unknown[]> =>
      of.query(`select schemaname, tablename, policyname, cmd, permissive, roles, qual, with_check
        from pg_policies order by 1, 2, 3`);
    expect(await rules(opened)).toEqual(await rules(keep(await fresh())));
    expect(envelopeOf(await writeBook(opened))).toMatchObject({ migration: latest });
  });

  it('opens one saved before views were kept (0100) with nothing of it changed, and has the views from then on', async () => {
    const db = keep(await createDb({ kind: 'pglite' }));
    await migrate(
      db,
      all.filter((m) => m.id !== '0100'),
    );
    await loadSyntheticDataset(db, generateDataset({ profile: 'small', seed: 42 }));
    const schemas = ['audit', 'core', 'deal', 'doc', 'mon', 'ops', 'rel', 'rpt', 'stg'];
    const heldBy = await byColumnsOf(db, schemas);
    const before = await heldBy(db);

    const opened = keep(await openBook(await writeBook(db), ready));
    expect(await heldBy(opened)).toEqual(before);
    expect(
      await one(
        opened,
        `select (select count(*)::int from ops.kept_view) as kept,
                (select count(*)::int from ops.first_view) as first`,
      ),
    ).toEqual({ kept: 0, first: 0 });

    await opened.exec(`with kept as (
        insert into ops.kept_view (owner_id, page, name, filters)
        select id, '/portfolio', 'What is held', '{"status": "active"}' from core.app_user
         order by id limit 1 returning id, page, owner_id)
      insert into ops.first_view (user_id, page, view_id) select owner_id, page, id from kept`);
    const again = keep(await openBook(await writeBook(opened), ready));
    expect(await contentOf(again)).toEqual(await contentOf(opened));
  });

  it('rebuilds only the steps the book was saved under, when a later version adds one before the last', async () => {
    const step = (id: string, sql: string): Migration => ({ id, name: 'trial', sql, hash: id });
    const last = step('9100', 'create table core.trial_note (n integer primary key, note text);');
    const between = step(
      '9050',
      `alter table core.sponsor add column trial_rank integer not null default 7;`,
    );
    const db = keep(await fresh());
    await migrate(db, [...all, last]);
    await db.exec(`insert into core.trial_note values (1, 'kept');
      insert into core.sponsor (name, canonical_name, tier)
        values ('Trial Cedar Partners', 'trial cedar partners', 'sponsor_tier.core');`);
    const opened = keep(
      await openBook(await writeBook(db), { ...ready, migrations: [...all, between, last] }),
    );
    expect(await one(opened, 'select note from core.trial_note')).toEqual({ note: 'kept' });
    expect(await one(opened, 'select name, trial_rank from core.sponsor')).toEqual({
      name: 'Trial Cedar Partners',
      trial_rank: 7,
    });
  });

  it('starts an empty one at the current step, with nothing in it that a migration did not write', async () => {
    // One made here step by step, one from the file made beforehand: the same.
    const empty = keep(await openBook(null));
    const made = keep(await openBook(null, ready));
    const counts = async (db: DbHandle): Promise<string[]> =>
      [...(await contentOf(db))].map(([name, rows]) =>
        name === 'the sequences' ? rows : `${name} ${rows === '' ? 0 : rows.split('\n').length}`,
      );
    expect(await counts(empty)).toEqual(await counts(made));
    // The file carries nothing that no start needs, such as what new databases are copied from.
    expect(await made.query('select datname from pg_database')).toEqual([{ datname: 'postgres' }]);
    expect(envelopeOf(await writeBook(empty))).toMatchObject({ format: 1, migration: latest });
  });
});

describe('a book that cannot be opened', () => {
  let book: Uint8Array;
  let envelope: { tables: { name: string; copy: string; rows: number; columns: string[] }[] };
  beforeAll(async () => {
    const db = await fresh();
    book = await writeBook(db);
    envelope = envelopeOf(book) as never;
    await db.close();
  });

  it('says a damaged file is damaged, whatever is wrong with it', async () => {
    const middle = Math.floor(book.length / 2);
    const altered = book.slice();
    altered[middle] = altered[middle]! ^ 0xff;
    const cut = structuredClone(envelope);
    const terms = cut.tables.find((t) => t.name === 'taxonomy_term')!;
    terms.copy = terms.copy.slice(0, terms.copy.lastIndexOf('\n', terms.copy.length - 2) + 1);
    const ended = structuredClone(envelope);
    const flags = ended.tables.find((t) => t.name === 'feature_flag')!;
    const secondLine = flags.copy.indexOf('\n') + 1;
    flags.copy = `${flags.copy.slice(0, secondLine)}\\.\n${flags.copy.slice(secondLine)}`;
    flags.rows += 1;
    const strange = structuredClone(envelope);
    strange.tables[0]!.name = 'no_such_table';
    const column = structuredClone(envelope);
    column.tables.find((t) => t.name === 'taxonomy_term')!.columns[0] = 'no_such_column';
    const damaged: [string, Uint8Array][] = [
      ['nothing', new Uint8Array(0)],
      ['not compressed', new TextEncoder().encode('{"format":1}')],
      ['cut short', book.slice(0, middle)],
      ['cut by a byte', book.slice(0, -1)],
      ['a changed byte', altered],
      ['no JSON', packed('{"format":1,')],
      ['no object', packed('7')],
      ['no tables', packed({ format: 1, migration: latest })],
      ['a table with a row less', packed(cut)],
      ['a table that ends before its rows do', packed(ended)],
      ['a table nobody knows', packed(strange)],
      ['a column nobody knows', packed(column)],
    ];
    for (const [what, bytes] of damaged) {
      const refusal = await refusalOf(openBook(bytes, ready));
      expect(refusal.reason, what).toBe('damaged');
      expect(refusal.message, what).toMatch(/damaged/);
    }
  });

  it('blames the memory, not the file, when there is too little of it', async () => {
    const db = await fresh();
    await db.exec(
      `update core.taxonomy_term set label = repeat('long words ', 3000000) where code = 'deal_type.primary_fund'`,
    );
    const large = await writeBook(db);
    await db.close();
    const createDatabase = async (): Promise<DbHandle> => {
      const made = await fresh();
      noMoreMemory(made);
      return made;
    };
    await expect(openBook(large, { createDatabase })).rejects.toBeInstanceOf(DatabaseStopped);
    keep(await openBook(large, ready));
    // Before there is a database: none can be made, or the file does not fit when it is unpacked.
    const none = new RangeError('WebAssembly.Memory(): could not allocate memory');
    await expect(
      openBook(null, { createDatabase: () => Promise.reject(none) }),
    ).rejects.toMatchObject({ name: 'DatabaseStopped', cause: none });
    vi.spyOn(JSON, 'parse').mockImplementationOnce(() => {
      throw new RangeError('Invalid string length');
    });
    await expect(openBook(large, ready)).rejects.toBeInstanceOf(DatabaseStopped);
  });

  it('says so when it was saved in a form, or by a version, this one does not know', async () => {
    const form = await refusalOf(openBook(packed({ ...envelope, format: 2 })));
    expect(form.reason).toBe('format');
    expect(form.message).toMatch(/form 2.*Reload/s);

    const older = all.slice(0, -1);
    const newer = await refusalOf(openBook(book, { migrations: older }));
    expect(newer.reason).toBe('newer');
    expect(newer.message).toContain(latest);
    expect(newer.message).toMatch(/newer version.*Reload/s);

    const edited = all.map((m) => (m.id === '0002' ? { ...m, hash: 'another' } : m));
    const other = await refusalOf(openBook(book, { migrations: edited }));
    expect(other.reason).toBe('different');
    expect(other.message).toContain('0002');
  });

  it('says so when a later step does not go through on its rows, and names no row', async () => {
    const failing: Migration = {
      id: '9000',
      name: 'trial',
      hash: 'trial',
      sql: `alter table core.taxonomy_term add constraint trial check (label = 'Trial');`,
    };
    const refusal = await refusalOf(openBook(book, { ...ready, migrations: [...all, failing] }));
    expect(refusal.reason).toBe('upgrade');
    expect(refusal.message).toMatch(/could not be brought up/);
    expect((refusal.cause as Error).message).toContain('9000_trial');
  });

  it('is written from the database of this process only', () => {
    expect(() => clientOf({ kind: 'postgres' } as DbHandle)).toThrow('in-process');
  });

  it('closes the database it had begun, and never says what was in the file', async () => {
    const secret = structuredClone(envelope);
    const terms = secret.tables.find((t) => t.name === 'taxonomy_term')!;
    terms.copy = terms.copy.replace(/^.*\n/, 'Trial Cedar Holdings\tnot enough columns\n');
    let made: DbHandle | undefined;
    const refusal = await refusalOf(
      openBook(packed(secret), {
        createDatabase: async () => (made = await fresh()),
      }),
    );
    expect(refusal.message).not.toContain('Trial Cedar');
    await expect(made!.query('select 1 as one')).rejects.toThrow();
  });
});
