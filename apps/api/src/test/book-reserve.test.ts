import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails } from '@pb/contracts';
import type { BookRecord, BookRow } from '@pb/contracts';
import {
  CO_INVEST,
  PROGRAM,
  bookAs,
  changesOf,
  countOf,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What a vehicle keeps back and does not invest, from a file or a form (docs/08 rule 27.4,
 * decision 0041, D27): one amount in force for a vehicle and a day, with what it is for, and the
 * one before it kept.
 */

let h: Harness;
let ops: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const reserveOf = (
  asOf: string,
  reserve: string,
  reason: string,
  values: GivenRow['values'] = {},
): GivenRow => ({
  kind: 'reserve',
  sheet: 'Reserves',
  values: { vehicle: CO_INVEST, asOf, reserve, reason, ...values },
});
const said = (row: BookRow | undefined, severity: string): string[] =>
  (row?.findings ?? []).filter((f) => f.severity === severity).map((f) => f.message);
interface Kept {
  id: string;
  day: string;
  amount: string;
  reason: string;
  vehicle: string;
}
const inForce = (): Promise<Kept[]> =>
  h.runtime.db.query(
    `select r.id, r.as_of::text as day, r.amount::text as amount, r.reason, v.name as vehicle
       from mon.vehicle_reserve r join core.vehicle v on v.id = r.vehicle_id
      where r.status = 'record_status.approved' order by v.name, r.as_of`,
  );
const kept = async (): Promise<string[]> =>
  (await inForce()).map(({ day, amount, reason }) => `${day}: ${amount}, ${reason}`);
/** What a refused form says, by its field. */
const refusedBy = async (body: object): Promise<unknown> =>
  problemDetails.parse((await ops.post('entries', { kind: 'reserve', ...body }).expect(400)).body)
    .errors;

describe('a reserve from a file', () => {
  it('is one amount for a vehicle from a day on, with what it is for', async () => {
    const file = [
      reserveOf('2025-01-01', '5000000.00', 'Follow-on for Trial Cedar Holdings'),
      reserveOf('2025-06-30', '0.00', 'Released'),
    ];
    const staged = await ops.take(file, undefined, 'opening.xlsx');
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(effectsOf(staged.rows)).toEqual(['new', 'new']);
    expect(staged.rows.map((row) => row.title)).toEqual([
      `${CO_INVEST}, Jan 1, 2025`,
      `${CO_INVEST}, Jun 30, 2025`,
    ]);
    await ops.command(staged.id, { command: 'approve' });
    expect(await kept()).toEqual([
      '2025-01-01: 5000000.00, Follow-on for Trial Cedar Holdings',
      '2025-06-30: 0.00, Released',
    ]);
    expect((await ops.records('reserve')).items).toMatchObject([
      {
        title: `${CO_INVEST}, Jan 1, 2025`,
        source: 'opening.xlsx, row 2 of Reserves',
        values: {
          vehicle: CO_INVEST,
          asOf: '2025-01-01',
          reserve: '5000000.00',
          currency: 'USD',
          reason: 'Follow-on for Trial Cedar Holdings',
        },
      },
      { title: `${CO_INVEST}, Jun 30, 2025`, values: { reserve: '0.00' } },
    ]);
    expect(await eventsOf(h, (await inForce())[0]?.id)).toMatchObject([
      {
        action: 'vehicle_reserve.create',
        entity: 'mon.vehicle_reserve',
        details: {
          about: CO_INVEST,
          asOf: '2025-01-01',
          amount: { before: null, after: '5000000.00' },
          reason: { before: null, after: 'Follow-on for Trial Cedar Holdings' },
          fileName: 'opening.xlsx',
          sheet: 'Reserves',
          row: 2,
        },
      },
    ]);
    expect(effectsOf((await ops.read(file)).rows)).toEqual(['unchanged', 'unchanged']);
  });

  it('takes the place of the one of its day, which stays as it was', async () => {
    const [before] = await inForce();
    const staged = await ops.take([
      reserveOf('2025-01-01', '6000000.00', 'Follow-on for Trial Cedar Holdings'),
    ]);
    expect(effectsOf(staged.rows)).toEqual(['changed']);
    expect(changesOf(staged.rows[0])).toEqual(['Reserve: 5000000.00 to 6000000.00']);
    await ops.command(staged.id, { command: 'approve' });
    const [now] = await inForce();
    expect(now?.amount).toBe('6000000.00');
    expect(await countOf(h, 'mon.vehicle_reserve')).toBe(3);
    const [event] = await eventsOf(h, now?.id);
    expect(event).toMatchObject({
      details: {
        amount: { before: '5000000.00', after: '6000000.00' },
        supersedes: before?.id,
      },
    });
    // What did not change is not told as a change.
    expect(event?.details).not.toHaveProperty('reason');
  });

  it('asks about two amounts from one day, and counts one given twice once', async () => {
    const read = await ops.read([
      reserveOf('2025-03-31', '1000000.00', 'Costs'),
      reserveOf('2025-03-31', '1000000.00', 'Costs of the vehicle'),
      reserveOf('2025-03-31', '2000000.00', 'Costs'),
      reserveOf('2025-04-30', '1000000.00', 'Costs', { currency: 'EUR' }),
    ]);
    expect(effectsOf(read.rows)).toEqual(['new', 'new', 'problem', 'problem']);
    expect(said(read.rows[1], 'note')).toEqual([
      `Row 2 gives another reason for ${CO_INVEST} from Mar 31, 2025: that one is kept.`,
      'Row 2 is about the same reserve: the two are kept as one.',
    ]);
    expect(problemsOf(read.rows)).toEqual([
      `Reserves 4: Row 2 gives another reserve for ${CO_INVEST} from Mar 31, 2025. Correct one of the two.`,
      'Reserves 5: This is in EUR. The book holds USD only for now, so the row cannot be taken in yet.',
    ]);
    const both = await ops.take([
      reserveOf('2025-03-31', '1000000.00', 'Costs'),
      reserveOf('2025-03-31', '1000000.00', 'Costs of the vehicle'),
    ]);
    await ops.command(both.id, { command: 'approve' });
    expect(await kept()).toContain('2025-03-31: 1000000.00, Costs');
  });

  it('says what one is for, and is never below zero', async () => {
    const read = await ops.read([
      { kind: 'reserve', sheet: 'Reserves', values: { vehicle: PROGRAM, asOf: '2025-01-01' } },
      reserveOf('2025-02-28', '-1.00', 'Costs'),
    ]);
    expect(effectsOf(read.rows)).toEqual(['problem', 'problem']);
  });
});

describe('the form of a reserve', () => {
  const own = async (day: string): Promise<BookRecord | undefined> =>
    (await ops.records('reserve')).items.find(({ values }) => values.asOf === day);

  it('changes the amount, what it is for and its day, and keeps what it said before', async () => {
    const record = await own('2025-03-31');
    const changed = await ops.enter({
      kind: 'reserve',
      recordId: record?.id ?? '',
      values: { asOf: '2025-04-30', reserve: '1500000.00', reason: 'Costs and fees' },
    });
    expect(changesOf(changed.rows[0])).toEqual([
      'Kept from: 2025-03-31 to 2025-04-30',
      'Reserve: 1000000.00 to 1500000.00',
      'Reason: Costs to Costs and fees',
    ]);
    // The one it was is no longer in force: the day was wrong, and nothing counts from it.
    expect(await kept()).toEqual([
      '2025-01-01: 6000000.00, Follow-on for Trial Cedar Holdings',
      '2025-04-30: 1500000.00, Costs and fees',
      '2025-06-30: 0.00, Released',
    ]);
    const now = await own('2025-04-30');
    expect(now).toMatchObject({ source: 'Entered in the Reserve form' });
    expect(await eventsOf(h, now?.id)).toMatchObject([
      {
        action: 'vehicle_reserve.create',
        details: {
          asOf: { before: '2025-03-31', after: '2025-04-30' },
          supersedes: record?.id,
        },
      },
    ]);
  });

  it('changes why alone, and nothing when it says the same', async () => {
    const record = await own('2025-04-30');
    const changed = await ops.enter({
      kind: 'reserve',
      recordId: record?.id ?? '',
      values: { reason: 'Costs' },
    });
    expect(changesOf(changed.rows[0])).toEqual(['Reason: Costs and fees to Costs']);
    expect(await kept()).toContain('2025-04-30: 1500000.00, Costs');
  });

  it('leaves another vehicle, and a day that has one, to that one', async () => {
    const record = await own('2025-04-30');
    expect(await refusedBy({ recordId: record?.id, values: { vehicle: PROGRAM } })).toEqual([
      {
        path: 'values.vehicle',
        message: `This form is about a reserve of ${CO_INVEST}. Add the one of another vehicle as a new one.`,
      },
    ]);
    expect(await refusedBy({ recordId: record?.id, values: { asOf: '2025-06-30' } })).toEqual([
      {
        path: 'values.asOf',
        message: `${CO_INVEST} has another reserve from Jun 30, 2025. Change that one, or give this one its own day.`,
      },
    ]);
    expect(await refusedBy({ values: { vehicle: CO_INVEST, asOf: '2025-07-31' } })).toMatchObject([
      { path: 'values.reserve' },
      { path: 'values.reason' },
    ]);
  });

  it('stands on the pages of the records for the team, and for nobody else', async () => {
    for (const persona of ['deal.one', 'head.one'])
      expect((await bookAs(h, persona).records('reserve')).items).toHaveLength(3);
    for (const persona of ['viewer.one', 'ir.one'])
      await h
        .http()
        .get('/api/v1/book/records/reserve')
        .set('authorization', h.as(persona))
        .expect(403);
  });
});
