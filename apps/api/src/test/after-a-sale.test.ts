import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ZERO } from '@pb/calc';
import {
  analyticsSummary,
  clientList,
  investmentDetail,
  investmentPage,
  pacingView,
  reportPackageDetail,
  sponsorDetail,
  vehicleDetail,
  watchlist,
  weeklyReport,
} from '@pb/contracts';
import type { ExposureBucket, InvestmentDetail, ReportPackageDetail } from '@pb/contracts';
import { bookAs, problemsOf, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What is still owed after a sale (docs/08 section 2, "After a sale", decision 0041 D16): put in by
 * file and by form, and read on every page that shows a value or adds one up.
 *
 * The whole book is four co-investments of one vehicle, the figures worked out by hand:
 *   Trial Cedar   10,000,000 paid in, 14,000,000 on 2023-06-30, sold on 2023-09-28; 14,400,000 is
 *                 owed on 2023-09-30 and comes in on 2023-10-10
 *   Trial Birch   8,000,000 paid in, 9,000,000 on 2023-06-30, sold on 2023-09-20; 9,500,000 comes in
 *                 on 2023-11-15
 *   Trial Fern    3,000,000 paid in, 1,000,000 on 2023-06-30, sold on 2023-08-31 for nothing
 *   Trial Alder   5,000,000 paid in, held, 6,000,000 on 2023-06-30 and 6,200,000 on 2023-09-30
 */

const VEHICLE = 'Trial Harbor Co-Invest';
const SPONSOR = 'Example Growth Partners';
const CLIENT = 'Example Pension Plan';
/** Written before the book, so the person who prepares its packages can be entitled to it. */
const CLIENT_ID = '5f000000-0000-4000-8000-0000000000c1';
const PREPARER = 'ir.trial';
const Q2 = '2023-06-30';
const Q3 = '2023-09-30';
const Q4 = '2023-12-31';

const position = (
  investmentNumber: string,
  company: string,
  entryDate: string,
  exitDate: string | null,
  paidIn: string,
  value: string,
): GivenRow[] => [
  {
    kind: 'holding',
    values: {
      investmentNumber,
      company,
      vehicle: VEHICLE,
      sponsor: SPONSOR,
      dealType: 'deal_type.co_invest_equity',
      entryDate,
      exitDate,
      asOf: Q2,
      value,
    },
  },
  {
    kind: 'cash_flow',
    values: {
      investmentNumber,
      date: entryDate,
      flowType: 'flow_type.contribution',
      amount: paidIn,
    },
  },
];

const book: readonly GivenRow[] = [
  { kind: 'vehicle', values: { vehicle: VEHICLE, vehicleType: 'vehicle_type.co_invest' } },
  ...position(
    'AS-001',
    'Trial Cedar Holdings',
    '2021-06-30',
    '2023-09-28',
    '10000000.00',
    '14000000.00',
  ),
  ...position(
    'AS-002',
    'Trial Birch Clinics',
    '2021-03-31',
    '2023-09-20',
    '8000000.00',
    '9000000.00',
  ),
  ...position('AS-003', 'Trial Fern Logistics', '2021-12-31', null, '3000000.00', '1000000.00'),
  ...position('AS-004', 'Trial Alder Works', '2022-01-31', null, '5000000.00', '6000000.00'),
  {
    kind: 'client_commitment',
    values: {
      client: CLIENT,
      vehicle: VEHICLE,
      committed: '20000000.00',
      commitmentDate: '2021-01-15',
      ownership: '0.4',
    },
  },
];

describe('what is still owed after a sale', () => {
  let h: Harness;
  let ops: BookAs;

  const get = async (path: string, asOf: string, who = 'ops.one'): Promise<unknown> =>
    (
      await h
        .http()
        .get(`/api/v1${path}${path.includes('?') ? '&' : '?'}asOf=${asOf}`)
        .set('authorization', h.as(who))
        .expect(200)
    ).body;
  const idOf = async (number: string): Promise<string> =>
    investmentPage
      .parse(await get('/investments?limit=200', Q2))
      .items.find((i) => i.investmentNumber === number)!.id;
  const pageOf = async (number: string, asOf: string): Promise<InvestmentDetail> =>
    investmentDetail.parse(await get(`/investments/${await idOf(number)}`, asOf));
  const figuresOf = async (number: string, asOf: string) => {
    const { nav, grossMoic, payments, irrFlag, reported } = await pageOf(number, asOf);
    return { nav, grossMoic, payments, irrFlag, valuedOn: reported?.date ?? null };
  };
  const sum = (amounts: readonly (string | null)[]): string =>
    amounts.reduce((all, amount) => all.plus(amount ?? '0'), ZERO).toFixed();

  beforeAll(async () => {
    h = await startHarness({
      emptyBook: true,
      bookReader: rowsReader,
      extraUsers: () => [
        {
          id: '5f000000-0000-4000-8000-000000000001',
          externalId: PREPARER,
          displayName: 'Test ir trial',
          email: 'ir.trial@portfolio-beach.example',
          roles: ['investor_relations'],
          clientIds: [CLIENT_ID],
        },
      ],
    });
    await h.runtime.db.query('insert into core.client (id, name) values ($1, $2)', [
      CLIENT_ID,
      CLIENT,
    ]);
    ops = bookAs(h, 'ops.one');
    await takeAndApprove(ops, book);
  });
  afterAll(async () => {
    await h.close();
  });

  it('lets the last value stand until the sale is paid: an exit date alone makes no gain and no loss', async () => {
    expect(await figuresOf('AS-001', Q3)).toEqual({
      nav: '14000000',
      grossMoic: '1.4',
      payments: 'dated',
      irrFlag: null,
      valuedOn: Q2,
    });
    expect((await pageOf('AS-001', Q3)).isActive).toBe(false);
  });

  it('takes a value dated after the exit from a file, by number or by name', async () => {
    const taken = await takeAndApprove(ops, [
      {
        kind: 'mark',
        values: {
          company: 'Trial Cedar Holdings',
          vehicle: VEHICLE,
          asOf: Q3,
          value: '14400000.00',
        },
      },
      { kind: 'mark', values: { investmentNumber: 'AS-004', asOf: Q3, value: '6200000.00' } },
    ]);
    expect(taken.rows.map((row) => [row.status, row.effect])).toEqual([
      ['promoted', 'new'],
      ['promoted', 'new'],
    ]);
    expect(await figuresOf('AS-001', Q3)).toMatchObject({ nav: '14400000', valuedOn: Q3 });
  });

  it('takes an exit date and a value of zero after it from the forms: a sale for nothing is a loss somebody stated', async () => {
    const fern = await idOf('AS-003');
    const exit = await ops.enter({
      kind: 'holding',
      recordId: fern,
      values: { exitDate: '2023-08-31' },
    });
    expect(problemsOf(exit.rows)).toEqual([]);
    // Sold and nothing said of the money: its last value stands.
    expect(await figuresOf('AS-003', Q3)).toMatchObject({ nav: '1000000', valuedOn: Q2 });
    const zero = await ops.enter({
      kind: 'mark',
      values: { investmentNumber: 'AS-003', asOf: '2023-09-15', value: '0.00' },
    });
    expect(problemsOf(zero.rows)).toEqual([]);
    expect(await figuresOf('AS-003', Q3)).toMatchObject({
      nav: '0',
      grossMoic: '0',
      payments: 'dated',
    });
  });

  it('counts it on every page that adds values up, and each of them is still the sum of its parts', async () => {
    // 14.4 owed for Cedar, 9.0 for Birch, nothing for Fern, and Alder held at 6.2.
    const NAV = '29600000';
    const vehicleId = (await pageOf('AS-001', Q3)).vehicleId;
    const vehicle = vehicleDetail.parse(await get(`/vehicles/${vehicleId}`, Q3));
    expect(vehicle.metrics.nav).toBe(NAV);
    expect(vehicle.navSeries.at(-1)).toEqual({ periodEnd: Q3, value: NAV });
    const sponsorId = (await pageOf('AS-001', Q3)).sponsorId;
    expect(sponsorDetail.parse(await get(`/sponsors/${sponsorId}`, Q3)).metrics.nav).toBe(NAV);
    const client = clientList
      .parse(await get('/clients', Q3))
      .items.find((c) => c.name === CLIENT)!;
    expect(client.vehicles[0]!.nav).toBe('11840000');

    const summary = analyticsSummary.parse(await get('/analytics/summary', Q3));
    expect(summary.totals.nav).toBe(NAV);
    expect(summary.active.nav).toBe('6200000');
    expect(summary.realized.nav).toBe('23400000');
    expect(summary.navSeries.at(-1)).toEqual({ periodEnd: Q3, value: NAV });
    // One position is still held; what was paid in for it is what the cuts call invested.
    expect(summary.activeInvestments).toBe(1);
    // A book in dollars has no cut by currency.
    const { vehicleByDealType, currency, ...cuts } = summary.exposures;
    expect(currency).toBeUndefined();
    for (const [cut, buckets] of Object.entries<ExposureBucket[]>(cuts)) {
      expect(sum(buckets.map((b) => b.nav)), cut).toBe(NAV);
      expect(sum(buckets.map((b) => b.invested)), cut).toBe('5000000');
      expect(
        buckets.reduce((n, b) => n + b.count, 0),
        cut,
      ).toBe(1);
    }
    const segments = vehicleByDealType.flatMap((v) => v.segments);
    expect(sum(segments.map((s) => s.nav))).toBe(NAV);
    expect(summary.topPositions.map((p) => [p.investmentNumber, p.nav])).toEqual([
      ['AS-001', '14400000'],
      ['AS-002', '9000000'],
      ['AS-004', '6200000'],
    ]);
    const pacing = pacingView.parse(await get('/analytics/pacing', Q3));
    expect(pacing.exposure.heldNav).toBe(NAV);
    expect(pacing.exposure.activePositions).toBe(1);
  });

  it('keeps "held" for what is held: no sold position is on the watchlist or in the figures of the weekly report, which name each one still owed', async () => {
    const flagged = watchlist
      .parse(await get('/monitoring/watchlist', Q3))
      .items.map((i) => i.companyName);
    for (const company of ['Trial Cedar Holdings', 'Trial Birch Clinics', 'Trial Fern Logistics'])
      expect(flagged).not.toContain(company);

    const weekly = weeklyReport.parse(await get('/reports/weekly', Q3));
    expect(weekly.summary).toMatchObject({ activeInvestments: 1, nav: '6200000' });
    expect(weekly.schedule.flatMap((v) => v.lines).map((l) => l.investmentNumber)).not.toContain(
      'AS-001',
    );
    expect(weekly.footnotes).toContain(
      'AS-001 Trial Cedar Holdings was sold on Sep 28, 2023 and is not in these figures: $14.4M is still owed on it.',
    );
    expect(weekly.footnotes).toContain(
      'AS-002 Trial Birch Clinics was sold on Sep 20, 2023 and is not in these figures: $9.0M is still owed on it.',
    );
    expect(weekly.footnotes.filter((n) => n.includes('AS-003'))).toEqual([]);
    // An issue lists every position it names, so the wall on one is the wall on the issue.
    expect(weekly.positions.find((p) => p.ref === 'AS-001')).toMatchObject({ held: false });
    expect(weekly.positions.find((p) => p.ref === 'AS-003')).toBeUndefined();
  });

  it('says that the money of a sale is not on record once a quarter has passed, and is settled by the payment', async () => {
    const LATER = '2024-03-31';
    expect(await figuresOf('AS-002', LATER)).toEqual({
      nav: '0',
      grossMoic: null,
      payments: 'missing',
      irrFlag: 'payments_missing',
      valuedOn: null,
    });
    for (const [investmentNumber, date, amount] of [
      ['AS-001', '2023-10-10', '14400000.00'],
      ['AS-002', '2023-11-15', '9500000.00'],
    ] as const) {
      const saved = await ops.enter({
        kind: 'cash_flow',
        values: { investmentNumber, date, flowType: 'flow_type.distribution', amount },
      });
      expect(problemsOf(saved.rows)).toEqual([]);
    }
    expect(await figuresOf('AS-001', LATER)).toMatchObject({ nav: '0', grossMoic: '1.44' });
    expect(await figuresOf('AS-002', LATER)).toMatchObject({
      nav: '0',
      grossMoic: '1.1875',
      payments: 'dated',
      irrFlag: null,
    });
    // What was known at the end of the quarter of the sale has not changed.
    expect(await figuresOf('AS-001', Q3)).toMatchObject({ nav: '14400000' });
    expect(await figuresOf('AS-002', Q3)).toMatchObject({ nav: '9000000' });
  });

  it('gives a sale its lines in the client packages: worth what is owed at the end of its quarter, received in the next, and one gain over the two', async () => {
    await approveStatistic(h, Q2);
    const post = (path: string, body: object) =>
      h
        .http()
        .post(`/api/v1/report-packages${path}`)
        .set('authorization', h.as(PREPARER))
        .set('idempotency-key', randomUUID())
        .send(body);
    const generated = async (periodEnd: string): Promise<ReportPackageDetail> => {
      const draft = reportPackageDetail.parse(
        (
          await post('', {
            clientId: CLIENT_ID,
            periodEnd,
            asOf: h.dataset.asOf,
            basis: 'gross',
            label: 'preliminary',
          }).expect(201)
        ).body,
      );
      return reportPackageDetail.parse(
        (await post(`/${draft.id}/commands`, { command: 'generate' }).expect(200)).body,
      );
    };
    const linesOf = (d: ReportPackageDetail) =>
      (d.content?.lines ?? []).map((l) => [
        l.ref,
        l.beginNav,
        l.contributions,
        l.distributions,
        l.gainLoss,
        l.endNav,
      ]);
    expect(linesOf(await generated(Q3))).toEqual([
      ['AS-001', '14000000', '0', '0', '400000', '14400000'],
      ['AS-002', '9000000', '0', '0', '0', '9000000'],
      ['AS-003', '1000000', '0', '0', '-1000000', '0'],
      ['AS-004', '6000000', '0', '0', '200000', '6200000'],
    ]);
    // Fern was settled in its own quarter, so the next package has no line for it.
    expect(linesOf(await generated(Q4)).slice(0, 2)).toEqual([
      ['AS-001', '14400000', '0', '14400000', '0', '0'],
      ['AS-002', '9000000', '0', '9500000', '500000', '0'],
    ]);
  });
});
