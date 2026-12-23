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
 * What a vehicle plans to commit by vintage year, from a file or a form (decision 0041, D22): one
 * amount in force for a vehicle and a year, the one before it kept, and no year made up.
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

const planOf = (year: string, planned: string, values: GivenRow['values'] = {}): GivenRow => ({
  kind: 'commitment_plan',
  sheet: 'Commitment plan',
  values: { vehicle: PROGRAM, year, planned, ...values },
});
const said = (row: BookRow | undefined, severity: string): string[] =>
  (row?.findings ?? []).filter((f) => f.severity === severity).map((f) => f.message);
const inForce = (): Promise<{ id: string; year: number; amount: string; vehicle: string }[]> =>
  h.runtime.db.query(
    `select p.id, p.year, p.target_commitments::text as amount, v.name as vehicle
       from mon.pacing_plan p join core.vehicle v on v.id = p.vehicle_id
      where p.status = 'record_status.approved' order by v.name, p.year`,
  );

describe('a commitment plan from a file', () => {
  it('is one amount for a vehicle and a year, a year with nothing planned among them', async () => {
    const file = [planOf('2026', '50000000.00'), planOf('2027', '0.00')];
    const staged = await ops.take(file, undefined, 'opening.xlsx');
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(effectsOf(staged.rows)).toEqual(['new', 'new']);
    expect(staged.rows.map((row) => row.title)).toEqual([`${PROGRAM}, 2026`, `${PROGRAM}, 2027`]);
    await ops.command(staged.id, { command: 'approve' });
    const rows = await inForce();
    expect(rows.map(({ year, amount }) => [year, amount])).toEqual([
      [2026, '50000000.00'],
      [2027, '0.00'],
    ]);
    expect((await ops.records('commitment_plan')).items).toMatchObject([
      {
        title: `${PROGRAM}, 2026`,
        source: 'opening.xlsx, row 2 of Commitment plan',
        values: { vehicle: PROGRAM, year: '2026', planned: '50000000.00', currency: 'USD' },
      },
      { title: `${PROGRAM}, 2027`, values: { planned: '0.00' } },
    ]);
    expect(await eventsOf(h, rows[0]?.id)).toMatchObject([
      {
        action: 'pacing_plan.create',
        entity: 'mon.pacing_plan',
        details: {
          about: PROGRAM,
          year: '2026',
          targetCommitments: { before: null, after: '50000000.00' },
          fileName: 'opening.xlsx',
          sheet: 'Commitment plan',
          row: 2,
        },
      },
    ]);
    expect(effectsOf((await ops.read(file)).rows)).toEqual(['unchanged', 'unchanged']);
  });

  it('takes the place of the amount on record, which stays as it was', async () => {
    const before = await inForce();
    const staged = await ops.take([planOf('2026', '60000000.00')]);
    expect(effectsOf(staged.rows)).toEqual(['changed']);
    expect(changesOf(staged.rows[0])).toEqual([
      'Planned commitments in 2026: 50000000.00 to 60000000.00',
    ]);
    await ops.command(staged.id, { command: 'approve' });
    const now = await inForce();
    expect(now.map(({ amount }) => amount)).toEqual(['60000000.00', '0.00']);
    expect(await countOf(h, 'mon.pacing_plan')).toBe(3);
    expect(await eventsOf(h, now[0]?.id)).toMatchObject([
      {
        details: {
          targetCommitments: { before: '50000000.00', after: '60000000.00' },
          supersedes: before[0]?.id,
        },
      },
    ]);
  });

  it('asks about two amounts of one year, and counts one given twice once', async () => {
    const read = await ops.read([
      planOf('2028', '70000000.00'),
      planOf('2028', '70000000.00'),
      planOf('2028', '80000000.00'),
      planOf('2029', '70000000.00', { currency: 'EUR' }),
    ]);
    expect(effectsOf(read.rows)).toEqual(['new', 'new', 'problem', 'problem']);
    expect(said(read.rows[1], 'note')).toEqual([
      'Row 2 is about the same plan: the two are kept as one.',
    ]);
    expect(problemsOf(read.rows)).toEqual([
      `Commitment plan 4: Row 2 gives another planned commitments for ${PROGRAM} in 2028. Correct one of the two.`,
      'Commitment plan 5: This is in EUR. The book holds USD only for now, so the row cannot be taken in yet.',
    ]);
  });

  it('opens a vehicle nobody has added yet as a program of fund commitments', async () => {
    const NEXT = 'Example Tide Fund Program';
    const staged = await ops.take([planOf('2027', '25000000.00', { vehicle: NEXT })]);
    expect(said(staged.rows[0], 'warning')).toEqual([
      `No type is given for the vehicle ${NEXT}: it is opened as a primary program, because what it plans is a commitment to a fund. Change it in the vehicle's form if it is another.`,
    ]);
    await ops.command(staged.id, { command: 'approve' });
    const [vehicle] = await h.runtime.db.query<{ type: string }>(
      'select vehicle_type as type from core.vehicle where name = $1',
      [NEXT],
    );
    expect(vehicle?.type).toBe('vehicle_type.primary_program');
    expect((await inForce()).map((plan) => plan.vehicle)).toContain(NEXT);
  });
});

describe('the form of a commitment plan', () => {
  it('changes its own year, and leaves another year or vehicle to a new one', async () => {
    const own = async (): Promise<BookRecord | undefined> =>
      (await ops.records('commitment_plan')).items.find(
        ({ values }) => values.vehicle === PROGRAM && values.year === '2026',
      );
    const record = await own();
    const changed = await ops.enter({
      kind: 'commitment_plan',
      recordId: record?.id ?? '',
      values: { planned: '65000000.00' },
    });
    expect(changesOf(changed.rows[0])).toEqual([
      'Planned commitments in 2026: 60000000.00 to 65000000.00',
    ]);
    const now = await own();
    expect(now).toMatchObject({
      source: 'Entered in the Commitment plan form',
      values: { year: '2026', planned: '65000000.00' },
    });
    const refusedBy = async (values: object): Promise<unknown> =>
      problemDetails.parse(
        (
          await ops
            .post('entries', { kind: 'commitment_plan', recordId: now?.id, values })
            .expect(400)
        ).body,
      ).errors;
    expect(await refusedBy({ year: '2030' })).toEqual([
      {
        path: 'values.year',
        message: `This form is about the plan of ${PROGRAM} for 2026. Add the one of another year as a new one.`,
      },
    ]);
    expect(await refusedBy({ vehicle: CO_INVEST })).toEqual([
      {
        path: 'values.vehicle',
        message: `This form is about the plan of ${PROGRAM} for 2026. Add the one of another vehicle as a new one.`,
      },
    ]);
  });
});
