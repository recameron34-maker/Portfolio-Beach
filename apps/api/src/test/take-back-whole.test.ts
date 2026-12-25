import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BookKind, BookValues } from '@pb/contracts';
import { withUserContext } from '@pb/db';
import { correctionStep } from '../common/correction-step.js';
import { NOT_ASKED, namingOf } from '../take-back/catalog.js';
import { OUT_TABLE_NAMES } from '../take-back/tables.js';
import { bookAs, confirmCases, rowsReader } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { clientRows } from './client-rows.js';
import { doublesAs } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { askedBy } from './statements.js';
import { differences, takeBackAs, takeItBack, wholeBook } from './take-back-kit.js';
import { everythingOf, startEmpty } from './whole-kit.js';

/*
 * A file of every kind of record taken back (decision 0041 D39): the whole database is compared,
 * table by table, with what it was before the file came.
 */

let h: Harness;
let book: BookAs;
let given: GivenRow[] = [];

const by = { asker: 'owner.one' };
const DAY = '2025-06-30';

/** A statement of each fund commitment: the first book was written before statements were kept. */
const statementsOf = (rows: readonly GivenRow[]): GivenRow[] =>
  rows
    .filter(({ kind }) => kind === 'commitment')
    .map(({ values: { vehicle, fund, client, committed } }) => ({
      kind: 'statement',
      sheet: 'statement',
      values: {
        vehicle: vehicle ?? null,
        fund: fund ?? null,
        client: client ?? null,
        asOf: DAY,
        committed: committed ?? null,
        paidIn: '1000000.00',
        distributions: '100000.00',
        value: '1200000.00',
      },
    }));

/** What two currencies were worth in US dollars on that day: the first book is in dollars alone. */
const RATES: readonly GivenRow[] = [
  ['EUR', '1.1720'],
  ['GBP', '1.3705'],
].map(([currency = null, dollars = null]) => ({
  kind: 'exchange_rate',
  sheet: 'exchange_rate',
  values: { date: DAY, currency, dollars },
}));

beforeAll(async () => {
  const full = await startHarness({ bookReader: rowsReader });
  given = await everythingOf(bookAs(full, 'ops.one'));
  given.push(
    ...statementsOf(given),
    ...RATES,
    ...clientRows.map((row) => ({ ...row, sheet: row.kind })),
  );
  await full.close();
  h = await startEmpty();
  book = bookAs(h, 'owner.one');
}, 180_000);
afterAll(async () => {
  await h.close();
});

const NOTE = 'Said otherwise by a test file';
/** What a later file says otherwise of a record of each kind. */
const OTHERWISE: Readonly<Partial<Record<BookKind, BookValues>>> = {
  vehicle: { termEnd: '2041-12-31', vintage: '2016' },
  sponsor: { description: NOTE },
  fund: {
    managementFee: '0.0111',
    sizeFinal: '987654321.00',
    nextRaise: '2031-03-31',
    investedShare: '0.0123',
    investedAsOf: DAY,
    decidedBy: NOTE,
    wantedToSee: NOTE,
  },
  company: { description: NOTE, headOfficeCity: 'Oslo' },
  client_commitment: { committed: '7654321.00' },
  contact: { title: NOTE },
  holding: { asOf: DAY, ownership: '0.0123', value: null, paidIn: '7654321.00' },
  commitment: { commitmentDate: '2016-05-31' },
  quarter: { revenueLtm: '7654321.00', ebitdaLtm: '765432.00', commentary: NOTE },
  statement: { value: '7654321.00' },
  fund_holding: { asOf: DAY, value: '7654321.00', ownership: '0.0123' },
  base_case: { exitMultiple: '7.7', note: NOTE },
  base_case_year: { revenueLtm: '76543210.00' },
  commitment_plan: { planned: '7654321.00' },
  exchange_rate: { dollars: '1.2345' },
  security: { votesPerShare: '2', sharesOutstanding: '7625000' },
  security_right: { summary: NOTE },
  client: { howTheyDecide: NOTE },
  client_person: { title: NOTE },
  client_meeting: { nextStep: NOTE },
  client_request: { handledBy: NOTE },
  client_report: { goesTo: NOTE },
  client_term: { toDo: NOTE },
  client_interest: { likelyAmount: '7654321.00' },
  client_date: { note: NOTE },
  client_answer: { answer: NOTE },
};
/** What a later file says otherwise of a deal: of one that is still open, or of how one ended. */
const otherwiseOfADeal = ({ outcome = null, fund = null }: BookValues): BookValues => ({
  source: NOTE,
  targetCommitment: '7654321.00',
  roundSize: '87654321.00',
  offeredAmount: '7654321.00',
  offeredFee: '0.0123',
  offeredCarry: '0.0987',
  offeredCostShare: '0.0456',
  termsFrom: NOTE,
  ...(outcome === null
    ? {
        answerBy: '2025-07-15',
        expectedClose: '2025-08-29',
        nextStep: NOTE,
        parkedUntil: '2025-07-10',
        strategy: 'strategy.growth',
        ...(fund === null ? {} : { previousFund: fund }),
      }
    : { askedAmount: '6543210.00' }),
});
const otherwise = ({ kind, values }: GivenRow): BookValues => ({
  ...values,
  ...(kind === 'deal' ? otherwiseOfADeal(values) : OTHERWISE[kind]),
});
/** A payment and a notice of an investment that are not on record yet. */
const added = (of: GivenRow | undefined): GivenRow[] => {
  const { investmentNumber = null, company = null, vehicle = null } = of?.values ?? {};
  const position = { investmentNumber, company, vehicle };
  return [
    {
      kind: 'cash_flow',
      sheet: 'cash_flow',
      values: {
        ...position,
        date: '2025-07-15',
        flowType: 'flow_type.distribution',
        amount: '123456.00',
      },
    },
    {
      kind: 'notice',
      sheet: 'notice',
      values: {
        ...position,
        noticeType: 'notice_type.capital_call',
        issueDate: '2026-01-05',
        dueDate: '2026-01-20',
        amount: '654321.00',
      },
    },
  ];
};

const kindsOf = (rows: readonly { kind: string }[]): string[] =>
  [...new Set(rows.map(({ kind }) => kind))].sort();

describe('a file of every kind of record', () => {
  it('writes no table that the pages of taking back do not know', async () => {
    const marked = await h.runtime.db.query<{ table: string }>(`
      select n.nspname || '.' || c.relname as "table"
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
       where a.attname = 'taken_out_by' and c.relkind = 'r' and n.nspname <> 'stg'`);
    expect(marked.map(({ table }) => table).sort()).toEqual([...OUT_TABLE_NAMES].sort());
  });

  it('asks no table whose rows go by no id, or do not say when they were written', async () => {
    // One that lies between two others, such as who is named in a comment, is a part of the record it
    // hangs on: it joins the tables that are not asked, or gets an id and a day of its own.
    const asked = await h.runtime.db.query<{ table: string; known: boolean }>(`
      select n.nspname || '.' || c.relname as "table",
          count(*) filter (where a.attname = 'id' and a.atttypid = 'uuid'::regtype or a.attname = 'created_at'
            or c.relname = 'opportunity_stage_history' and a.attname = 'changed_at') = 2 as known
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       where c.relkind = 'r' and n.nspname in ('core', 'deal', 'doc', 'mon', 'ops', 'rel', 'rpt')
         and (c.relname not like '%\\_history' or c.relname = 'opportunity_stage_history')
       group by 1
      having bool_or(a.atttypid in ('uuid'::regtype, 'uuid[]'::regtype, 'jsonb'::regtype) and a.attname not like '%\\_by')`);
    expect(asked.filter(({ table, known }) => !known && !NOT_ASKED.has(table))).toEqual([]);
    expect(asked.length).toBeGreaterThan(OUT_TABLE_NAMES.length);
  });

  it('keeps a record that is named where rows go by no id, and says no more of it', async () => {
    const file = await book.take([
      { kind: 'sponsor', values: { sponsor: 'Sample Trial Partners' } },
    ]);
    await book.command(file.id, { command: 'approve' });
    await h.runtime.db.exec(`
      create table ops.trial_mention (sponsor_id uuid not null, user_id uuid not null, primary key (sponsor_id, user_id));
      insert into ops.trial_mention select s.id, u.id from core.sponsor s, core.app_user u where s.taken_out_by is null;
      grant select on ops.trial_mention to pb_app;`);
    const { leaves, stays } = await takeBackAs(h, 'owner.one').show(file.id);
    await h.runtime.db.exec('drop table ops.trial_mention');
    expect(leaves).toEqual([]);
    expect(
      stays.map(({ words, rows }) => [
        words,
        rows.map(({ called, count }) => `${count} ${called}`),
      ]),
    ).toEqual([['Something you do not have access to rests on them.', ['1 sponsor']]]);
    await takeItBack(h, file.id, by);
  });

  it('leaves an empty book empty, and goes in again as new', async () => {
    expect(kindsOf(given).length).toBeGreaterThan(18);
    expect(given.length).toBeGreaterThan(300);
    const before = await wholeBook(h);
    const taken = await book.take(given);
    await book.command(taken.id, { command: 'approve' });
    await confirmCases(h, 'head.one');
    const shown = await takeBackAs(h, 'owner.one').show(taken.id);
    expect(shown.stays).toEqual([]);
    expect(shown.stops).toBeNull();
    await takeItBack(h, taken.id, by);
    expect(differences(before, await wholeBook(h))).toEqual([]);

    const again = await book.take(given);
    expect(again.duplicate).toBe(false);
    expect(again.counts).toEqual(taken.counts);
    await book.command(again.id, { command: 'approve' });
    await confirmCases(h, 'head.one');
  }, 240_000);

  it('reads every row of every table it asks what rests on a record, in the book and out of it', async () => {
    // One it did not read would be passed over without a word. packages/db/src/rls/taking-back.test.ts
    // has a row of every table behind every wall; this is the book of a firm, once out and once in.
    const tables = await h.runtime.db.query<{ table: string }>(`
      select n.nspname || '.' || c.relname as "table"
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where c.relkind = 'r' and c.relname not like '%\\_history'
         and n.nspname in ('core', 'deal', 'doc', 'mon', 'ops', 'rel', 'rpt') order by 1`);
    const asked = tables.map(({ table }) => table).filter((table) => !NOT_ASKED.has(table));
    const count = (table: string): string => `select count(*)::int as n from ${table}`;
    const all = new Map<string, number>();
    for (const table of asked) {
      const [counted] = await h.runtime.db.query<{ n: number }>(count(table));
      all.set(table, counted?.n ?? -1);
    }
    const owner = h.dataset.users.find(({ externalId }) => externalId === 'owner.one');
    const who = { userId: owner?.id ?? '', roles: owner?.roles ?? [], clientIds: [] };
    const read = await withUserContext(h.runtime.db.db, who, (tx) =>
      correctionStep(tx, async () => {
        const seen = new Map<string, number>();
        for (const table of asked) {
          const counted = await tx.execute<{ n: number }>(sql.raw(count(table)));
          seen.set(table, counted.rows[0]?.n ?? -1);
        }
        return seen;
      }),
    );
    expect(read).toEqual(all);
    expect([...read.values()].filter((n) => n > 0).length).toBeGreaterThan(25);
  });

  it('goes through the records it asks about once, and not again for each row of each table', async () => {
    const owner = h.dataset.users.find(({ externalId }) => externalId === 'owner.one');
    const who = { userId: owner?.id ?? '', roles: owner?.roles ?? [], clientIds: [] };
    const companies = await h.runtime.db.query<{ id: string }>(
      'select id::text as id from core.portfolio_company where taken_out_by is null',
    );
    const plans = await withUserContext(h.runtime.db.db, who, (tx) =>
      correctionStep(tx, async () => {
        const questions: SQL[] = [];
        const heard = new Proxy(tx, {
          get: (target, key): unknown =>
            key === 'execute'
              ? (query: SQL) => {
                  questions.push(query);
                  return target.execute(query);
                }
              : Reflect.get(target, key),
        });
        const naming = await namingOf(
          heard,
          companies.map(({ id }) => id),
        );
        expect(naming.length).toBeGreaterThan(companies.length);
        const lines: string[] = [];
        for (const question of questions) {
          const plan = await tx.execute<{ 'QUERY PLAN': string }>(sql`explain ${question}`);
          lines.push(...plan.rows.map((line) => line['QUERY PLAN']));
        }
        return lines;
      }),
    );
    // As a table to join, the list was gone through again for each row: the database does not know how
    // long either is, and to look at a file of 4,000 rows took a minute.
    expect(plans.filter((line) => /Cond: .*\basked/.test(line))).toEqual([]);
    expect(plans.some((line) => line.includes('hashed SubPlan'))).toBe(true);
  });

  it('asks a few tables in one statement: the time to plan one grows much faster than its tables', async () => {
    const [file] = await h.runtime.db.query<{ id: string }>(
      "select id::text as id from stg.intake_file where source = 'book' order by created_at desc limit 1",
    );
    const sponsors = await h.runtime.db.query<{ id: string }>(
      'select id::text as id from core.sponsor where taken_out_by is null order by name limit 2',
    );
    const [stays = '', leaves = ''] = sponsors.map(({ id }) => id);
    const asked = [
      ...(await askedBy(h, () => takeBackAs(h, 'owner.one').show(file?.id ?? ''))),
      ...(await askedBy(h, () => doublesAs(h, 'owner.one').show(['sponsor', stays, leaves]))),
    ];
    const tables = asked.map((text) => text.match(/ as "table"/g)?.length ?? 0);
    expect(tables.reduce((all, n) => all + n, 0)).toBeGreaterThan(2 * OUT_TABLE_NAMES.length);
    expect(Math.max(...tables)).toBeLessThanOrEqual(12);
  });

  it('goes back to every value it had, when a later file changed records of every kind', async () => {
    const before = await wholeBook(h);
    const known = given.filter(({ kind }) => kind === 'deal' || kind in OTHERWISE);
    const rows = [
      ...known.map((row) => ({ ...row, values: otherwise(row) })),
      ...added(given.find(({ kind }) => kind === 'holding')),
    ];
    const taken = await book.take(rows, undefined, 'said-otherwise.xlsx');
    await book.command(taken.id, { command: 'approve', reason: NOTE });
    // A value that is locked waits for an approver, so the file is written at two times.
    const done = await bookAs(h, 'head.one').command(taken.id, {
      command: 'approve',
      reason: NOTE,
    });
    const wrote = done.rows.filter((r) => r.status === 'promoted' && r.effect !== 'unchanged');
    expect(kindsOf(wrote)).toEqual(kindsOf(rows));
    // The corrected base cases are confirmed as well: the ones before them are out of force.
    await confirmCases(h, 'head.one');
    expect(differences(before, await wholeBook(h)).length).toBeGreaterThan(200);
    const shown = await takeBackAs(h, 'owner.one').show(taken.id);
    expect(shown.stays).toEqual([]);
    await takeItBack(h, taken.id, by);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  }, 240_000);

  it('gives back the values that were locked before others took their place', async () => {
    const before = await wholeBook(h);
    const marks = given
      .filter(({ kind }) => kind === 'mark')
      .map((row) => ({ ...row, values: { ...row.values, value: '7654321.00' } }));
    const taken = await book.take(marks, undefined, 'other-marks.xlsx');
    const head = bookAs(h, 'head.one');
    const done = await head.command(taken.id, { command: 'approve', reason: NOTE });
    expect(done.rows.filter(({ status }) => status === 'promoted').length).toBeGreaterThan(50);
    expect(differences(before, await wholeBook(h)).length).toBeGreaterThan(50);
    await takeItBack(h, taken.id, by);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  }, 240_000);
});
