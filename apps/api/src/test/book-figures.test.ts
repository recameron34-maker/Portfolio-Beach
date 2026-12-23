import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyticsSummary, vehicleDetail } from '@pb/contracts';
import type { BookFile, BookPool, BookValues, PooledMetrics } from '@pb/contracts';
import { CONTINUATION, CO_INVEST, bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What the book says once a file is in it (decision 0041, D23): what the vehicles held, had paid
 * in, had received and were worth before the first of its rows was added and after the last, as
 * the pages of the portal say it, and to each reader what their own pages say.
 */

let h: Harness;
let ops: BookAs;
/** The file that fills the book, as it was answered when its rows were added. */
let opening: BookFile;
const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();

const holding = (values: BookValues): GivenRow => ({
  kind: 'holding',
  sheet: 'Holdings',
  values: {
    dealType: 'deal_type.co_invest_equity',
    sponsor: 'Example Growth Partners',
    asOf: '2025-03-31',
    ...values,
  },
});
/** Three in one vehicle, one of them sold and one without a value, and one in another. */
const HELD: readonly GivenRow[] = [
  holding({
    investmentNumber: 'SB-101',
    company: 'Trial Cedar Holdings',
    vehicle: CO_INVEST,
    entryDate: '2022-05-31',
    paidIn: '10000000.00',
    distributions: '2000000.00',
    value: '14000000.00',
  }),
  holding({
    investmentNumber: 'SB-102',
    company: 'Sample Harbor Foods',
    vehicle: CO_INVEST,
    entryDate: '2023-02-28',
    paidIn: '5000000.00',
    distributions: '0.00',
  }),
  holding({
    investmentNumber: 'SB-103',
    company: 'Trial Fern Logistics',
    vehicle: CO_INVEST,
    entryDate: '2020-01-31',
    exitDate: '2024-12-31',
    paidIn: '4000000.00',
    distributions: '9000000.00',
  }),
  holding({
    investmentNumber: 'SB-104',
    company: 'Trial Birch Clinics',
    vehicle: CONTINUATION,
    dealType: 'deal_type.cv_single_asset',
    entryDate: '2023-12-15',
    paidIn: '30000000.00',
    distributions: '0.00',
    value: '36000000.00',
  }),
];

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
  opening = await takeAndApprove(ops, HELD);
});
afterAll(async () => {
  await h.close();
});

const read = async (who: string, path: string): Promise<unknown> =>
  (await h.http().get(`/api/v1/${path}`).set('authorization', h.as(who)).expect(200)).body;

/** Pooled figures of a page as a file's page shows them: it has no IRR. */
const asPooled = (metrics: PooledMetrics, held: number): BookPool => {
  const { count, invested, distributions, nav, grossMoic, coverage } = metrics;
  return {
    count,
    held,
    invested,
    distributions,
    nav,
    grossMoic,
    coverage: coverage === null ? null : { ...coverage, irrOver: null },
  };
};
/** What the page of a vehicle says of it now, to one person. */
const vehicleNow = async (who: string, id: string): Promise<BookPool> => {
  const { metrics, activeInvestments } = vehicleDetail.parse(await read(who, `vehicles/${id}`));
  return asPooled(metrics, activeInvestments);
};
/** What Analytics says of every position now, and Home of those held. */
const bookNow = async (who: string): Promise<{ all: BookPool; held: BookPool }> => {
  const { totals, active, activeInvestments } = analyticsSummary.parse(
    await read(who, 'analytics/summary'),
  );
  return { all: asPooled(totals, activeInvestments), held: asPooled(active, activeInvestments) };
};
const NOTHING: BookPool = {
  count: 0,
  held: 0,
  invested: null,
  distributions: null,
  nav: null,
  grossMoic: null,
  coverage: null,
};
/** What a file did to one vehicle. */
const vehicleIn = (file: BookFile, name: string) =>
  file.figures?.vehicles.find((vehicle) => vehicle.name === name);

const value = (investmentNumber: string, asOf: string, amount: string): GivenRow => ({
  kind: 'mark',
  sheet: 'Values',
  values: { investmentNumber, asOf, value: amount },
});

describe('what the book says once a file is in it', () => {
  it('is what the pages say, vehicle by vehicle, in all and of what is held', async () => {
    const { figures } = opening;
    expect(figures?.vehicles.map(({ name }) => name)).toEqual([CO_INVEST, CONTINUATION]);
    for (const { id, before, after } of figures?.vehicles ?? []) {
      expect(before).toEqual(NOTHING);
      expect(after).toEqual(await vehicleNow('ops.one', id));
    }
    const { all, held } = await bookNow('ops.one');
    expect(figures?.all).toEqual({ before: NOTHING, after: all });
    expect(figures?.held).toEqual({ before: NOTHING, after: held });
    expect(figures).toMatchObject({ between: false, unchanged: 0 });
    expect(figures?.before.asOf).toBe(h.dataset.asOf);
    expect(figures?.after.asOf).toBe(h.dataset.asOf);
    // Spelled out once, so the comparison above cannot pass on two pages that are wrong together.
    expect(vehicleIn(opening, CONTINUATION)?.after).toMatchObject({
      count: 1,
      held: 1,
      invested: '30000000',
      distributions: '0',
      nav: '36000000',
      grossMoic: '1.2',
      coverage: { withoutDates: 1, withoutValue: 0 },
    });
    expect(vehicleIn(opening, CO_INVEST)?.after).toMatchObject({
      count: 3,
      held: 2,
      invested: '19000000',
      distributions: '11000000',
      // One position has no value yet: no value of the vehicle is made up from the others.
      nav: null,
      grossMoic: null,
      coverage: { withoutValue: 1 },
    });
  });

  it('says what a later file moved, and what stands as it did', async () => {
    const file = await takeAndApprove(ops, [value('SB-104', '2025-05-31', '39000000.00')]);
    const was = vehicleIn(opening, CONTINUATION)?.after;
    expect(file.figures?.vehicles).toEqual([
      {
        id: vehicleIn(opening, CONTINUATION)?.id,
        name: CONTINUATION,
        before: was,
        after: { ...was, nav: '39000000', grossMoic: '1.3' },
      },
    ]);
    expect(file.figures?.unchanged).toBe(1);
    expect(file.figures?.all.before).toEqual(opening.figures?.all.after);
    expect(file.figures?.held.after).toEqual((await bookNow('ops.one')).held);
    // The file that came before keeps what it did.
    expect((await ops.file(opening.id)).figures).toEqual(opening.figures);
  });

  it('says so when nothing moved', async () => {
    const file = await takeAndApprove(ops, HELD.slice(1, 3));
    expect(file.figures).toMatchObject({ vehicles: [], unchanged: 2 });
    expect(file.figures?.all.after).toEqual(file.figures?.all.before);
  });

  it('spans every row of a file that is added in more than one go', async () => {
    const two = [
      value('SB-101', '2025-05-31', '15000000.00'),
      value('SB-104', '2025-06-10', '40000000.00'),
    ];
    const staged = await ops.take(two);
    expect(staged.figures).toBeUndefined();
    const [first, second] = staged.rows.map((row) => row.id ?? '');
    const once = await ops.command(staged.id, { command: 'approve', rowIds: [first ?? ''] });
    expect(once.figures?.vehicles.map(({ name }) => name)).toEqual([CO_INVEST]);
    const twice = await ops.command(staged.id, { command: 'approve', rowIds: [second ?? ''] });
    expect(twice.figures?.vehicles.map(({ name }) => name)).toEqual([CO_INVEST, CONTINUATION]);
    expect(twice.figures?.all.before).toEqual(once.figures?.all.before);
    expect(twice.figures?.between).toBe(false);
    expect(twice.figures?.held.after).toEqual((await bookNow('ops.one')).held);
  });

  it('says when the book moved between two of its rows', async () => {
    const staged = await ops.take([
      value('SB-101', '2025-06-10', '15100000.00'),
      value('SB-104', '2025-06-11', '40100000.00'),
    ]);
    const [first, second] = staged.rows.map((row) => row.id ?? '');
    await ops.command(staged.id, { command: 'approve', rowIds: [first ?? ''] });
    await takeAndApprove(ops, [value('SB-102', '2025-06-10', '6000000.00')]);
    const { figures } = await ops.command(staged.id, {
      command: 'approve',
      rowIds: [second ?? ''],
    });
    expect(figures?.between).toBe(true);
    expect(figures?.held.after).toEqual((await bookNow('ops.one')).held);
  });

  it('is kept for a file whose rows can move a figure, and for no form', async () => {
    const people = await takeAndApprove(ops, [
      {
        kind: 'contact',
        values: {
          fullName: 'Avery Sample',
          email: 'avery.sample@growth-partners.example',
          sponsor: 'Example Growth Partners',
        },
      },
    ]);
    expect(people.figures).toBeUndefined();
    const form = await ops.enter({
      kind: 'mark',
      values: { investmentNumber: 'SB-104', asOf: '2025-06-12', value: '40200000.00' },
    });
    expect(form.status).toBe('promoted');
    expect(form.figures).toBeUndefined();
  });
});

describe('a person outside a wall', () => {
  it('is told what their own pages say, and nothing of what is behind it', async () => {
    const query = (sql: string, params: unknown[]) => h.runtime.db.query(sql, params);
    const wall = randomUUID();
    await query('insert into core.wall (id, name) values ($1, $2)', [wall, 'Project Sandbar']);
    await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall,
      INSIDER_ID,
    ]);
    await query(
      `insert into core.walled_record (wall_id, entity, entity_id)
       select $1, 'investment', id from core.investment where investment_number = 'SB-101'`,
      [wall],
    );
    // Someone inside adds a value of what is behind it, and one of what is not.
    const inside = bookAs(h, INSIDER);
    const file = await takeAndApprove(inside, [
      value('SB-101', '2025-06-13', '15200000.00'),
      value('SB-104', '2025-06-13', '40300000.00'),
    ]);
    expect(file.figures?.vehicles.map(({ name }) => name)).toEqual([CO_INVEST, CONTINUATION]);
    expect(vehicleIn(file, CO_INVEST)?.after).toEqual(
      await vehicleNow(INSIDER, vehicleIn(file, CO_INVEST)?.id ?? ''),
    );

    const seen = await ops.file(file.id);
    // To them nothing of the first vehicle moved: it stands with the ones that did not.
    expect(seen.figures?.vehicles.map(({ name }) => name)).toEqual([CONTINUATION]);
    expect(seen.figures?.unchanged).toBe(1);
    const { all, held } = await bookNow('ops.one');
    expect(seen.figures?.all.after).toEqual(all);
    expect(seen.figures?.held.after).toEqual(held);
    const before = await ops.file(opening.id);
    expect(vehicleIn(before, CO_INVEST)?.after).toMatchObject({ count: 2, held: 1 });
  });
});
