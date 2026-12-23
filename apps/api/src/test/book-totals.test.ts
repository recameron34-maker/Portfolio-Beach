import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookFile, problemDetails } from '@pb/contracts';
import type { BookFile, BookTotalGiven, BookTotalsBody, BookValues } from '@pb/contracts';
import { ControlTotals } from '@pb/validation';
import {
  CO_INVEST,
  bookAs,
  countOf,
  eventsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What the totals of a file should be, by the source it was made from (decision 0041, D23): kept
 * with the file for everyone who opens it, held against what goes into the book when rows are
 * approved, and never guessed at for a person who is not shown every row of it (SEC-5.3).
 */

let h: Harness;
let ops: BookAs;
let head: BookAs;
/** Operations inside the wall of the last tests. */
let inside: BookAs;
/** What the two are called. */
let OPS = '';
let HEAD = '';
const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      {
        id: INSIDER_ID,
        externalId: INSIDER,
        displayName: 'Test inside',
        email: 'inside@portfolio-beach.example',
        roles: ['operations' as const],
        clientIds: [],
      },
    ],
  });
  ops = bookAs(h, 'ops.one');
  head = bookAs(h, 'head.one');
  inside = bookAs(h, INSIDER);
  [OPS, HEAD] = ['ops.one', 'head.one'].map(
    (id) => h.dataset.users.find(({ externalId }) => externalId === id)?.displayName ?? '',
  ) as [string, string];
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const SHEET = 'Values';
let day = 1;
/** Two values of a date nobody has given yet, so every file is one of its own: 4.0m and 5.5m. */
const values = (): GivenRow[] => {
  day += 1;
  const asOf = `2024-${String(Math.ceil(day / 28)).padStart(2, '0')}-${String((day % 28) + 1).padStart(2, '0')}`;
  const mark = (more: BookValues): GivenRow => ({
    kind: 'mark',
    sheet: SHEET,
    values: { asOf, currency: 'USD', ...more },
  });
  return [
    mark({ investmentNumber: 'SB-002', value: '4000000.00' }),
    mark({ investmentNumber: 'SB-003', value: '5500000.00' }),
  ];
};
const value = (given: string, more: Partial<BookTotalGiven> = {}): BookTotalGiven => ({
  sheet: SHEET,
  measure: 'value',
  currency: 'USD',
  given,
  ...more,
});
const rows = (given: string): BookTotalGiven => ({ sheet: SHEET, measure: 'rows', given });

const takeWith = async (
  who: BookAs,
  given: readonly GivenRow[],
  expected: BookTotalGiven[],
): Promise<BookFile> =>
  bookFile.parse(
    (await who.post('files', { ...who.upload(given), expected }).expect(201)).body as unknown,
  );
const give = async (who: BookAs, id: string, totals: BookTotalsBody['totals']): Promise<BookFile> =>
  bookFile.parse((await who.post(`files/${id}/totals`, { totals }).expect(200)).body as unknown);
const refused = async (
  who: BookAs,
  path: string,
  body: object,
): Promise<{ status: number; detail: string; at: string[] }> => {
  const { status, body: said } = await who.post(path, body);
  const problem = problemDetails.parse(said);
  return {
    status,
    detail: problem.detail ?? '',
    at: (problem.errors ?? []).map((error) => error.path),
  };
};
const givenIn = (file: BookFile): string[] =>
  (file.expected ?? []).map(({ measure, given, by }) => `${measure} ${given}, ${by ?? 'nobody'}`);
/** What the trail keeps of a file under one action, oldest first. */
const kept = async (id: string, action: string): Promise<Record<string, unknown>[]> =>
  (await eventsOf(h, id)).filter((e) => e.action === action).map(({ details }) => details);

describe('what the totals of a file should be', () => {
  it('is kept with the file from the day it is taken in, for everyone who opens it', async () => {
    const file = await takeWith(ops, values(), [value('9.5m'), rows('2')]);
    expect(givenIn(file)).toEqual([`value 9.5m, ${OPS}`, `rows 2, ${OPS}`]);
    for (const who of ['deal.one', 'head.one', 'auditor'])
      expect(givenIn(await bookAs(h, who).file(file.id)), who).toEqual(givenIn(file));
    expect(await kept(file.id, 'intake.totals')).toEqual([
      {
        fileName: 'holdings.xlsx',
        totals: [
          { ...value('9.5m'), given: undefined, before: null, after: '9.5m' },
          { ...rows('2'), given: undefined, before: null, after: '2' },
        ].map((total) => JSON.parse(JSON.stringify(total)) as unknown),
      },
    ]);
  });

  it('is changed line by line by a colleague, and taken away', async () => {
    const { id } = await takeWith(ops, values(), [value('9.5m'), rows('2')]);
    const changed = await give(head, id, [value('9,500,000'), value('4m', { vehicle: 'One' })]);
    expect(givenIn(changed).sort()).toEqual([
      `rows 2, ${OPS}`,
      `value 4m, ${HEAD}`,
      `value 9,500,000, ${HEAD}`,
    ]);
    const left = await give(ops, id, [
      { ...rows(''), given: null },
      { ...value('', { vehicle: 'One' }), given: null },
    ]);
    expect(left.expected?.map(({ given }) => given)).toEqual(['9,500,000']);
    const [, second, third] = await kept(id, 'intake.totals');
    expect(second?.totals).toMatchObject([
      { measure: 'value', before: '9.5m', after: '9,500,000' },
      { measure: 'value', vehicle: 'One', before: null, after: '4m' },
    ]);
    expect(third?.totals).toMatchObject([
      { measure: 'rows', before: '2', after: null },
      { vehicle: 'One', before: '4m', after: null },
    ]);
    // The same again changes nothing, so the trail does not say it did.
    await give(ops, id, [value('9,500,000')]);
    expect(await kept(id, 'intake.totals')).toHaveLength(3);
  });

  it('is no part of the file: the same file added again is the same one, with what was given now', async () => {
    const file = values();
    const first = await takeWith(ops, file, [rows('2')]);
    const again = await takeWith(ops, file, [value('9.5m')]);
    expect([again.id, again.duplicate]).toEqual([first.id, true]);
    expect(again.expected?.map(({ given }) => given)).toEqual(['2', '9.5m']);
    expect((await ops.take(file)).expected).toHaveLength(2);
  });

  it('is refused when it is no number, or of a sheet the file does not have', async () => {
    const { id } = await ops.take(values());
    const path = `files/${id}/totals`;
    expect(await refused(ops, path, { totals: [rows('2'), value('about nine')] })).toEqual({
      status: 400,
      detail: expect.any(String) as string,
      at: ['totals.1.given'],
    });
    expect(
      await refused(ops, path, { totals: [{ ...rows('2'), sheet: 'Holdings' }] }),
    ).toMatchObject({ status: 400, at: ['totals.0.sheet'] });
    expect((await ops.file(id)).expected).toBeUndefined();
    const upload = { ...ops.upload(values()), expected: [value('see below')] };
    expect(await refused(ops, 'files', upload)).toMatchObject({
      status: 400,
      at: ['expected.0.given'],
    });
    expect(
      await refused(ops, `files/${randomUUID()}/totals`, { totals: [rows('2')] }),
    ).toMatchObject({ status: 404 });
  });
});

describe('an approval while a total differs', () => {
  it('asks for the reason first, says by how much, and writes nothing', async () => {
    const { id } = await takeWith(ops, values(), [value('10,000,000'), rows('2')]);
    const before = await countOf(h, 'mon.valuation');
    expect(await refused(ops, `files/${id}/commands`, { command: 'approve' })).toEqual({
      status: 422,
      detail:
        'Values, Value, USD should be 10,000,000 and is 9,500,000 in this file. Say why it goes into the book as it is.',
      at: ['reason'],
    });
    expect(await countOf(h, 'mon.valuation')).toBe(before);
    expect((await ops.file(id)).rows.map(({ status }) => status)).toEqual([
      'validated',
      'validated',
    ]);
  });

  it('keeps the total, the sum and the reason with the approval, and asks once', async () => {
    const { id, rows: staged } = await takeWith(ops, values(), [value('10,000,000'), rows('2')]);
    const [first, second] = staged.map((row) => row.id ?? '') as [string, string];
    const reason = 'The source has a position we sold';
    const file = await ops.command(id, { command: 'approve', rowIds: [first], reason });
    expect(file.expected).toMatchObject([
      { given: '10,000,000', reason: { text: reason, by: OPS, inBook: '9500000.00' } },
      { given: '2', reason: null },
    ]);
    const [event] = (await eventsOf(h, id)).filter((e) => e.action === 'intake.approve');
    expect(event?.reason).toBe(reason);
    expect(event?.details).toEqual({
      fileName: 'holdings.xlsx',
      rows: 1,
      totals: {
        agree: 1,
        differ: [
          {
            sheet: SHEET,
            measure: 'value',
            currency: 'USD',
            given: '10,000,000',
            inBook: '9500000.00',
            apart: '500000.00',
            reason,
          },
        ],
      },
    });
    // The rest of the file: the reason that was given still says it.
    const done = await head.command(id, { command: 'approve', rowIds: [second] });
    expect(done.status).toBe('promoted');
    const [, later] = (await eventsOf(h, id)).filter((e) => e.action === 'intake.approve');
    expect(later?.details).toMatchObject({ totals: { agree: 1, differ: [{ reason }] } });
  });

  it('asks why of a total in another currency, and keeps no difference of the two', async () => {
    const { id } = await takeWith(ops, values(), [value('EUR 9,500,000')]);
    expect(await refused(ops, `files/${id}/commands`, { command: 'approve' })).toEqual({
      status: 422,
      detail:
        'Values, Value, USD should be EUR 9,500,000 and is 9,500,000 in this file. Say why it goes into the book as it is.',
      at: ['reason'],
    });
    const reason = 'The source writes its totals in euros';
    await ops.command(id, { command: 'approve', reason });
    expect(await kept(id, 'intake.approve')).toMatchObject([
      {
        totals: {
          agree: 0,
          differ: [{ given: 'EUR 9,500,000', inBook: '9500000.00', givenIn: 'EUR', reason }],
        },
      },
    ]);
    expect(JSON.stringify(await kept(id, 'intake.approve'))).not.toContain('apart');
  });

  it('asks again once the total is another, or the sum is', async () => {
    const { id, rows: staged } = await takeWith(ops, values(), [value('10,000,000')]);
    const [first, second] = staged.map((row) => row.id ?? '') as [string, string];
    const command = `files/${id}/commands`;
    await ops.command(id, { command: 'approve', rowIds: [first], reason: 'Sold since' });
    await give(ops, id, [value('11,000,000')]);
    expect(await refused(ops, command, { command: 'approve' })).toMatchObject({ at: ['reason'] });
    await ops.command(id, { command: 'reject', rowIds: [second], reason: 'Not ours' });
    expect((await ops.file(id)).status).not.toBe('new');
    await give(ops, id, [value('4m')]);
    // Turned down, a row goes into no book, and then the total agrees.
    expect((await ops.file(id)).expected).toMatchObject([{ given: '4m', reason: null }]);
  });

  it('asks nothing when every total agrees, to its last digit, or none was given', async () => {
    const agreeing = await takeWith(ops, values(), [value('9.5m'), rows('2')]);
    await ops.command(agreeing.id, { command: 'approve' });
    expect(await kept(agreeing.id, 'intake.approve')).toMatchObject([
      { rows: 2, totals: { agree: 2, differ: [] } },
    ]);
    const without = await ops.take(values());
    await ops.command(without.id, { command: 'approve' });
    expect(await kept(without.id, 'intake.approve')).toEqual([
      { fileName: 'holdings.xlsx', rows: 2 },
    ]);
  });

  it('asks why when two rows are kept as one, for the book holds their amount once', async () => {
    // Two tranches of one amount under one name: the record cannot tell the second from the first.
    const tranche: GivenRow = {
      kind: 'holding',
      sheet: 'Holdings',
      values: {
        company: 'Example Fern Clinics',
        vehicle: CO_INVEST,
        sponsor: 'Placeholder Capital',
        asOf: '2025-06-30',
        currency: 'USD',
        cost: '1000000.00',
      },
    };
    const cost: BookTotalGiven = {
      sheet: 'Holdings',
      measure: 'cost',
      currency: 'USD',
      given: '2,000,000',
    };
    const { id } = await takeWith(ops, [tranche, tranche], [cost]);
    expect(await refused(ops, `files/${id}/commands`, { command: 'approve' })).toEqual({
      status: 422,
      detail:
        'Holdings, Cost, USD should be 2,000,000 and is 1,000,000 in this file. Say why it goes into the book as it is.',
      at: ['reason'],
    });
    await ops.command(id, { command: 'approve', reason: 'The second tranche follows' });
    const held = await h.runtime.db.query<{ cost: string }>(
      `select s.cost::text as cost from mon.position_statement s
         join core.investment i on i.id = s.investment_id
         join core.portfolio_company c on c.id = i.portfolio_company_id
          where c.name = 'Example Fern Clinics'`,
    );
    expect(held).toEqual([{ cost: '1000000.00' }]);
    // The page of the file says the same once its rows are in, with the reason beside it.
    const file = await ops.file(id);
    expect(new ControlTotals(file).compare(cost)).toMatchObject({
      inBook: '1000000.00',
      all: '2000000.00',
      agrees: false,
    });
    expect(file.expected?.[0]?.reason).toMatchObject({ inBook: '1000000.00' });
  });

  it('turns rows down without asking about any total', async () => {
    const { id } = await takeWith(ops, values(), [value('10,000,000')]);
    await ops.command(id, { command: 'reject', reason: 'Not ours' });
    expect((await ops.file(id)).status).toBe('rejected');
  });
});

describe('a person who is not shown every row of a file', () => {
  it('is shown no total, gives none, and is asked about none', async () => {
    const { id } = await takeWith(ops, values(), [value('10,000,000')]);
    const query = (sql: string, params: unknown[]) => h.runtime.db.query(sql, params);
    const wall = randomUUID();
    await query('insert into core.wall (id, name) values ($1, $2)', [wall, 'Project Sandbar']);
    await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall,
      INSIDER_ID,
    ]);
    await query(
      `insert into core.walled_record (wall_id, entity, entity_id)
       select $1, 'investment', id from core.investment where investment_number = 'SB-003'`,
      [wall],
    );
    const seen = await ops.file(id);
    expect(seen.rows).toHaveLength(1);
    expect(seen.expected).toBeUndefined();
    expect(JSON.stringify(seen)).not.toContain('10,000,000');
    expect(await refused(ops, `files/${id}/totals`, { totals: [value('4m')] })).toMatchObject({
      status: 403,
    });
    const after = await ops.command(id, { command: 'approve' });
    expect(after.expected).toBeUndefined();
    expect(await kept(id, 'intake.approve')).toEqual([
      { fileName: 'holdings.xlsx', rows: 1, totals: { notCompared: 1 } },
    ]);
    // Whoever reads every row is asked, and sees what was given.
    expect((await inside.file(id)).expected).toMatchObject([{ given: '10,000,000' }]);
    expect(await refused(inside, `files/${id}/commands`, { command: 'approve' })).toMatchObject({
      status: 422,
      at: ['reason'],
    });
  });
});
