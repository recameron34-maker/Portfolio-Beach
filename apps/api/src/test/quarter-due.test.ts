import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FixedClock } from '@pb/adapters';
import { dataHealth, valuationPage, watchlist } from '@pb/contracts';
import type { BookValues, DataHealth, Watchlist } from '@pb/contracts';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A team's first book, loaded on December 22 with the quarter to September 30 (docs/04 M9,
 * decision 0041 D15). There is no newer quarter to have on that day, so nothing in it is flagged,
 * that day and every day until the year end's quarter is due on March 16; and the one position
 * without a quarter of its company is named apart, for nobody could look at it. Asked the way a
 * reader asks: the watchlist, which Home shows as well, and Data health.
 */

const CO_INVEST = 'Sample Beach Co-Invest I';
const PROGRAM = 'Trial Beach Primary Program';
const FUND = 'Example Growth Partners IV';
const LOADED = '2026-12-22';

const holding = (investmentNumber: string, values: BookValues): GivenRow => ({
  kind: 'holding',
  values: {
    investmentNumber,
    vehicle: CO_INVEST,
    sponsor: 'Example Growth Partners',
    dealType: 'deal_type.co_invest_equity',
    asOf: '2026-09-30',
    paidIn: '10000000.00',
    distributions: '0.00',
    value: '12500000.00',
    ...values,
  },
});
const FIGURES: BookValues = { revenueLtm: '80000000.00', ebitdaLtm: '16000000.00' };
const quarter = (company: string, periodEnd: string, values = FIGURES): GivenRow => ({
  kind: 'quarter',
  values: { company, periodEnd, ...values },
});

const BOOK: readonly GivenRow[] = [
  { kind: 'vehicle', values: { vehicle: CO_INVEST, vehicleType: 'vehicle_type.co_invest' } },
  { kind: 'vehicle', values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program' } },
  holding('DU-001', { company: 'Trial Cedar Holdings', entryDate: '2022-05-31' }),
  // Its sponsor closes its books three days before the quarter ends.
  holding('DU-002', {
    company: 'Sample Harbor Foods',
    entryDate: '2023-02-17',
    asOf: '2026-09-27',
  }),
  // Entered in the quarter that is due, on the figures of the quarter before it.
  holding('DU-003', { company: 'Trial Fern Logistics', entryDate: '2026-08-12' }),
  // A value, and not one quarter of the company.
  holding('DU-004', { company: 'Trial Birch Clinics', entryDate: '2021-11-03' }),
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: FUND,
      sponsor: 'Example Growth Partners',
      committed: '20000000.00',
      commitmentDate: '2023-01-15',
      asOf: '2026-09-30',
      paidIn: '8000000.00',
      distributions: '0.00',
      value: '8600000.00',
    },
  },
  quarter('Trial Cedar Holdings', '2026-09-30'),
  quarter('Sample Harbor Foods', '2026-09-27'),
  quarter('Trial Fern Logistics', '2026-06-30'),
];

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  (h.runtime.adapters.clock as FixedClock).set(`${LOADED}T15:00:00Z`);
  await takeAndApprove(bookAs(h, 'ops.one'), BOOK);
}, 60_000);
afterAll(async () => {
  await h.close();
});

const get = async (path: string): Promise<unknown> =>
  (await h.http().get(`/api/v1/${path}`).set('authorization', h.as('ops.one')).expect(200)).body;
const listOn = async (asOf?: string): Promise<Watchlist> =>
  watchlist.parse(await get(`monitoring/watchlist${asOf === undefined ? '' : `?asOf=${asOf}`}`));
const healthOn = async (asOf?: string): Promise<DataHealth> =>
  dataHealth.parse(await get(`data-health${asOf === undefined ? '' : `?asOf=${asOf}`}`));
const flagsOf = ({ items }: Watchlist): Record<string, string[]> =>
  Object.fromEntries(items.map((i) => [i.companyName, i.flags.map((f) => f.code)]));
const withoutFigures = (list: Watchlist): string[] => list.withoutFigures.map((p) => p.companyName);

describe('a book with the September quarter, loaded in December', () => {
  it('raises nothing on the day it is loaded, and calls no company clear that it knows nothing of', async () => {
    const list = await listOn();
    expect(list.asOf).toBe(LOADED);
    expect(list.items).toEqual([]);
    expect(list.counts).toEqual({ watch: 0, bad: 0, clear: 4, unknown: 1 });
    expect(list.withoutFigures).toEqual([
      {
        investmentId: expect.any(String),
        investmentNumber: 'DU-004',
        companyName: 'Trial Birch Clinics',
        vehicleName: CO_INVEST,
        dealType: 'deal_type.co_invest_equity',
      },
    ]);
    const september = { quarterEnd: '2026-09-30', since: '2026-12-14', days: 75 };
    expect(list.due).toEqual({ valuation: september, financials: september });
  });

  it.each(['2026-12-14', '2026-12-31', '2027-01-01', '2027-02-15', '2027-03-15'])(
    'and still is on %s',
    async (asOf) => {
      expect(flagsOf(await listOn(asOf))).toEqual({});
    },
  );

  it("is late for the year end's quarter from March 16, each position with what it owes", async () => {
    const list = await listOn('2027-03-16');
    const both = ['stale_valuation', 'late_financials'];
    expect(flagsOf(list)).toEqual({
      'Trial Cedar Holdings': both,
      'Sample Harbor Foods': both,
      'Trial Fern Logistics': both,
      // No quarter was ever given, so only the value is late: that there is none is said apart.
      'Trial Birch Clinics': ['stale_valuation'],
      // A fund commitment has a value and no figures of a company.
      [FUND]: ['stale_valuation'],
    });
    expect(withoutFigures(list)).toEqual(['Trial Birch Clinics']);
    expect(list.counts).toEqual({ watch: 5, bad: 0, clear: 0, unknown: 0 });
    const says = (company: string): string[] =>
      list.items.find((i) => i.companyName === company)?.flags.map((f) => f.message) ?? [];
    expect(says('Sample Harbor Foods')[0]).toBe(
      'The value for Dec 31, 2026 has been due since Mar 16, 2027, 75 days after the quarter ended; the latest Locked valuation is for Sep 27, 2026',
    );
    expect(says('Trial Fern Logistics')[1]).toBe(
      'The figures for Dec 31, 2026 have been due since Mar 16, 2027, 75 days after the quarter ended; the newest approved ones are for Jun 30, 2026',
    );
  });

  it('counts on Data health what is late and what was never given, and no fund', async () => {
    const loaded = await healthOn();
    expect(loaded).toMatchObject({
      asOf: LOADED,
      activeInvestments: 5,
      financialsDue: { quarterEnd: '2026-09-30', since: '2026-12-14', days: 75 },
      // Trial Birch Clinics alone.
      staleInvestments: 1,
    });
    expect((await healthOn('2027-03-15')).staleInvestments).toBe(1);
    expect((await healthOn('2027-03-16')).staleInvestments).toBe(4);
  });
});

/*
 * What a first book leaves open, added to the one above on the same day: none of it may pass for
 * good news. The September quarter has been due since December 14.
 */
describe('a book that leaves something open', () => {
  const OPEN: readonly GivenRow[] = [
    // Nobody says when it was bought: the first day the book knows of is that of its value.
    holding('DU-101', { company: 'Trial Juniper Clinics' }),
    quarter('Trial Juniper Clinics', '2026-06-30'),
    // Words were given for September, and no figure.
    holding('DU-102', { company: 'Sample Willow Foods', entryDate: '2022-02-17' }),
    quarter('Sample Willow Foods', '2026-06-30'),
    quarter('Sample Willow Foods', '2026-09-30', { commentary: 'The company reports in January.' }),
    // And words are all there is of this one.
    holding('DU-103', { company: 'Trial Alder Dental', entryDate: '2022-02-17' }),
    quarter('Trial Alder Dental', '2026-09-30', { commentary: 'No report has come yet.' }),
  ];
  beforeAll(async () => {
    await takeAndApprove(bookAs(h, 'ops.one'), OPEN);
  }, 60_000);

  it('is late where nobody gave the investment date, and where only words came', async () => {
    const list = await listOn();
    expect(list.items.map((i) => [i.companyName, i.flags.map((f) => f.message)])).toEqual(
      ['Trial Juniper Clinics', 'Sample Willow Foods'].map((company) => [
        company,
        [
          'The figures for Sep 30, 2026 have been due since Dec 14, 2026, 75 days after the quarter ended; the newest approved ones are for Jun 30, 2026',
        ],
      ]),
    );
  });

  it('names who has no figures at all, and counts them with the late ones on Data health', async () => {
    const list = await listOn();
    expect(withoutFigures(list)).toEqual(['Trial Birch Clinics', 'Trial Alder Dental']);
    expect(list.counts).toEqual({ watch: 2, bad: 0, clear: 4, unknown: 2 });
    expect((await healthOn()).staleInvestments).toBe(4);
  });
});

/*
 * A deal bought after the quarter, on record at its cost on the day it was bought. That day is no
 * quarter end: the quarter the pages count is still September's, with every mark of it.
 */
describe('a book with a deal bought and valued after the quarter', () => {
  it('counts the September marks on Data health, in the quarter the valuation board names first', async () => {
    const before = await healthOn();
    // Four positions and the fund, then the three added above; one of them is dated Sep 27.
    expect(before).toMatchObject({
      latestValuationQuarter: '2026-09-30',
      lockedValuationsLatestQuarter: 8,
      activeInvestments: 8,
    });
    await takeAndApprove(bookAs(h, 'ops.one'), [
      holding('DU-201', {
        company: 'Trial Rowan Optics',
        entryDate: '2026-10-15',
        asOf: '2026-10-15',
        value: '10000000.00',
      }),
    ]);
    expect(await healthOn()).toMatchObject({
      latestValuationQuarter: '2026-09-30',
      lockedValuationsLatestQuarter: 8,
      activeInvestments: 9,
    });
    // The board has both periods, and the day of the purchase holds the one mark.
    const board = valuationPage.parse(await get('valuations?limit=200'));
    expect(board.periods).toEqual(['2026-10-15', '2026-09-30']);
    expect(board.items.filter((r) => r.quarterEnd === '2026-09-30')).toHaveLength(8);
  });
});
