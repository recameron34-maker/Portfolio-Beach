import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  analyticsSummary,
  clientList,
  commitmentList,
  investmentDetail,
  investmentPage,
  sponsorDetail,
  underwritingRead,
  valueCreation,
  vehicleDetail,
  watchlist,
  weeklyReport,
} from '@pb/contracts';
import type { FundCommitmentRow, InvestmentDetail } from '@pb/contracts';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A book that comes in from schedules and statements (docs/08 section 18, decision 0041 D8): what
 * was paid in and received is stated as totals, and often no payment is on record. Every page that
 * shows a multiple reads the stated totals, says so, and shows no IRR; a payment on record that
 * holds them takes over; and a value nobody gives the cost of has no multiple in any pool.
 *
 * The figures are worked out by hand. Two co-investments of one vehicle and one manager:
 *   Trial Alder    8,000,000 paid in, nothing back, 9,100,000 on 2025-03-31, as a schedule states
 *   Trial Birch    10,000,000 paid on 2023-04-01 and 14,400,000 on 2025-03-31, 730 days: 20%
 * together 23,500,000 / 18,000,000 = 1.3055555556, where Birch's payment alone would read 2.35x.
 */

const CO_INVEST = 'Sample Beach Co-Invest I';
const PROGRAM = 'Trial Beach Primary Program';
const MANAGER = 'Example Growth Partners';
const FUND = 'Example Growth Partners IV';
const CLIENT_FUND = 'Sample Harvest Fund II';
const CLIENT = 'Example Pension Plan';
const AS_OF = '2025-06-30';
const Q1 = '2025-03-31';

const alder = {
  investmentNumber: 'ST-001',
  company: 'Trial Alder Holdings',
  vehicle: CO_INVEST,
  sponsor: MANAGER,
  dealType: 'deal_type.co_invest_equity',
  entryDate: '2022-11-02',
};
const birch = {
  ...alder,
  investmentNumber: 'ST-002',
  company: 'Trial Birch Clinics',
  entryDate: '2023-04-01',
};
const paid = { flowType: 'flow_type.contribution', date: '2023-04-01', amount: '10000000.00' };

const book: readonly GivenRow[] = [
  { kind: 'vehicle', values: { vehicle: CO_INVEST, vehicleType: 'vehicle_type.co_invest' } },
  { kind: 'vehicle', values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program' } },
  {
    kind: 'holding',
    values: {
      ...alder,
      asOf: Q1,
      cost: '8000000.00',
      paidIn: '8000000.00',
      distributions: '0.00',
      value: '9100000.00',
    },
  },
  { kind: 'holding', values: { ...birch, asOf: Q1, value: '14400000.00' } },
  { kind: 'cash_flow', values: { investmentNumber: 'ST-002', ...paid } },
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: FUND,
      sponsor: MANAGER,
      committed: '40000000.00',
      commitmentDate: '2022-02-15',
    },
  },
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: CLIENT_FUND,
      sponsor: 'Sample Harvest Partners',
      client: CLIENT,
      committed: '10000000.00',
      commitmentDate: '2023-02-28',
    },
  },
  {
    kind: 'statement',
    values: {
      vehicle: PROGRAM,
      fund: FUND,
      asOf: Q1,
      paidIn: '31500000.00',
      distributions: '9250000.00',
      recallable: '1200000.00',
      unfunded: '9700000.00',
      value: '36800000.00',
    },
  },
  {
    kind: 'statement',
    values: {
      vehicle: PROGRAM,
      fund: CLIENT_FUND,
      client: CLIENT,
      asOf: Q1,
      paidIn: '4000000.00',
      distributions: '0.00',
      unfunded: '6000000.00',
      value: '4300000.00',
    },
  },
];

let h: Harness;
let ops: BookAs;

const get = async (path: string, asOf = AS_OF, who = 'ops.one'): Promise<unknown> =>
  (
    await h
      .http()
      .get(`/api/v1${path}${path.includes('?') ? '&' : '?'}asOf=${asOf}`)
      .set('authorization', h.as(who))
      .expect(200)
  ).body;
const idOf = async (number: string): Promise<string> =>
  investmentPage
    .parse(await get('/investments?limit=200'))
    .items.find((i) => i.investmentNumber === number)!.id;
const pageOf = async (number: string, asOf = AS_OF): Promise<InvestmentDetail> =>
  investmentDetail.parse(await get(`/investments/${await idOf(number)}`, asOf));
const commitmentTo = async (fund: string, asOf = AS_OF): Promise<FundCommitmentRow> =>
  commitmentList
    .parse(await get('/commitments', asOf))
    .items.find((c) => c.sponsorFundName === fund)!;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, book);
});
afterAll(async () => {
  await h.close();
});

describe('a holding given as totals', () => {
  it('shows what is stated, its multiple, no IRR and why, and how long it was held', async () => {
    const page = await pageOf('ST-001');
    expect(page).toMatchObject({
      invested: '8000000',
      distributions: '0',
      nav: '9100000',
      grossMoic: '1.1375',
      grossIrr: null,
      irrFlag: 'undated_flows',
      payments: 'stated',
      stated: { asOf: Q1, source: 'schedule', paidIn: '8000000', distributions: '0' },
      // From the investment date the file gives: 971 days to the as-of date.
      holdingPeriodYears: '2.6602739726',
    });
    // The position beside it has its payment on record, and nothing is stated of it.
    expect(await pageOf('ST-002')).toMatchObject({
      grossMoic: '1.44',
      grossIrr: '0.2',
      payments: 'dated',
      stated: null,
    });
  });

  it('counts in every pool that holds it, which says what it leaves open', async () => {
    const pool = {
      count: 2,
      invested: '18000000',
      distributions: '0',
      nav: '23500000',
      grossMoic: '1.3055555556',
      grossIrr: null,
      irrFlag: 'undated_flows',
      coverage: {
        withoutValue: 0,
        withoutPayments: 0,
        withoutDistributions: 0,
        withoutDates: 1,
        multiplesOver: null,
        irrOver: { count: 1, grossIrr: '0.2', irrFlag: null },
      },
    };
    const page = await pageOf('ST-001');
    const vehicle = vehicleDetail.parse(await get(`/vehicles/${page.vehicleId}`));
    expect(vehicle.metrics).toMatchObject(pool);
    const created = valueCreation.parse(await get('/analytics/value-creation'));
    const band = created.cohorts.byEntryMultiple.find((c) => c.count > 0)!;
    expect(band).toMatchObject({ count: 2, invested: '18000000', grossMoic: '1.3055555556' });
    expect(created.positions.find((p) => p.id === page.id)).toMatchObject({
      payments: 'stated',
      invested: '8000000',
      gain: '1100000',
    });
    const weekly = weeklyReport.parse(await get('/reports/weekly'));
    expect(weekly.byVehicle.find((v) => v.vehicleId === page.vehicleId)).toMatchObject({
      invested: '18000000',
      nav: '23500000',
      grossMoic: '1.3055555556',
    });
    const fund = (await commitmentTo(FUND)).investmentNumber!;
    expect(weekly.footnotes).toEqual(
      expect.arrayContaining([
        `Invested and distributions of ${fund} and ST-001 are the totals of the latest schedule or capital account statement, with the payments recorded since.`,
        // 730 days from 10.0 to 14.4 million.
        'The gross IRR of the 1 position with a Locked valuation and every payment on record is 20.0%.',
      ]),
    );
    expect(weekly.summary).not.toHaveProperty('coverage');
    // The manager also runs the fund: 31.5 more paid in, 9.25 back and 36.8 held.
    const sponsor = sponsorDetail.parse(await get(`/sponsors/${page.sponsorId}`));
    expect(sponsor.metrics).toMatchObject({
      count: 3,
      invested: '49500000',
      distributions: '9250000',
      nav: '60300000',
      grossMoic: '1.4050505051',
      coverage: { withoutDates: 2, irrOver: { count: 1, grossIrr: '0.2' } },
    });
    const { totals, active } = analyticsSummary.parse(await get('/analytics/summary'));
    expect(totals).toEqual(active);
    expect(totals).toMatchObject({ invested: '49500000', grossMoic: '1.4050505051' });
  });

  it('is not on the watchlist for payments a schedule states', async () => {
    const list = watchlist.parse(await get('/monitoring/watchlist'));
    expect(list.items.flatMap((i) => i.flags.map((f) => f.code))).not.toContain('payments_missing');
  });

  it('has no base case path: each payment would be compounded from its own day', async () => {
    const id = await idOf('ST-001');
    const send = async (who: string, path: string, body: object): Promise<{ id: string }> =>
      (
        await h
          .http()
          .post(`/api/v1/${path}`)
          .set('authorization', h.as(who))
          .set('idempotency-key', randomUUID())
          .send(body)
          .expect((res) => {
            if (res.status >= 300) throw new Error(JSON.stringify(res.body));
          })
      ).body as { id: string };
    const drafted = await send('deal.one', `investments/${id}/underwriting`, {
      caseDate: '2022-11-02',
      plannedExitDate: '2027-11-02',
      exitMultiple: '11',
      grossMoic: '2.5',
      grossIrr: '0.2',
      sourceNote: 'Made up for a test',
      points: ['2022-11-02', '2027-11-02'].map((periodEnd, i) => ({
        periodEnd,
        revenueLtm: null,
        ebitdaLtm: ['9000000.00', '15000000.00'][i],
        netDebt: null,
      })),
    });
    await send('head.one', `underwriting-cases/${drafted.id}/commands`, { command: 'confirm' });
    const { comparison } = underwritingRead.parse(await get(`/investments/${id}/underwriting`));
    expect(comparison!.returns).toMatchObject({
      grossMoic: '1.1375',
      irrFlag: 'undated_flows',
      moicOnPath: null,
      moicGap: null,
      pathNotCalculable: 'undated_flows',
    });
  });

  it('says nothing for a date before the statement', async () => {
    const page = await pageOf('ST-001', '2025-03-30');
    expect(page).toMatchObject({
      invested: null,
      nav: null,
      grossMoic: null,
      stated: null,
      irrFlag: 'no_valuation',
    });
  });

  it('adds a payment made after the statement to the totals and to the value', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'cash_flow',
        values: {
          investmentNumber: 'ST-001',
          ...paid,
          date: '2025-05-15',
          amount: '500000.00',
        },
      },
    ]);
    const page = await pageOf('ST-001');
    expect(page).toMatchObject({
      invested: '8500000',
      nav: '9600000',
      grossMoic: '1.1294117647',
      payments: 'stated',
      reported: { amount: '9100000', date: Q1, paidInSince: '500000', receivedSince: '0' },
    });
    // On the day of the statement it is what the statement says.
    expect(await pageOf('ST-001', Q1)).toMatchObject({ invested: '8000000', nav: '9100000' });
  });

  it('reads the payments themselves once they hold what was stated, the IRR with them', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'cash_flow',
        values: {
          investmentNumber: 'ST-001',
          ...paid,
          date: '2022-11-02',
          amount: '8000000.00',
        },
      },
    ]);
    const page = await pageOf('ST-001');
    expect(page).toMatchObject({
      invested: '8500000',
      nav: '9600000',
      grossMoic: '1.1294117647',
      payments: 'dated',
      stated: { paidIn: '8000000', source: 'schedule' },
      irrFlag: null,
    });
    // 8,000,000 to 9,100,000 over 880 days.
    expect(Number(page.grossIrr)).toBeCloseTo(1.1375 ** (365 / 880) - 1, 9);
    const { coverage, invested } = vehicleDetail.parse(
      await get(`/vehicles/${page.vehicleId}`),
    ).metrics;
    expect([invested, coverage]).toEqual(['18500000', null]);
  });
});

describe('a commitment given as a statement', () => {
  it('shows the statement, on the commitments, the fund and its position', async () => {
    const row = await commitmentTo(FUND);
    expect(row).toMatchObject({
      called: '31500000',
      distributed: '9250000',
      recallable: '1200000',
      unfunded: '9700000',
      nav: '36800000',
      payments: 'stated',
      stated: {
        asOf: Q1,
        source: 'capital_account',
        paidIn: '31500000',
        distributions: '9250000',
      },
      markReason: null,
      // (9,250,000 + 36,800,000) / 31,500,000; an IRR needs the day of each call.
      dpi: '0.2936507937',
      tvpi: '1.4619047619',
      irr: null,
      irrFlag: 'undated_flows',
    });
    expect(await pageOf(row.investmentNumber!)).toMatchObject({
      invested: '31500000',
      distributions: '9250000',
      grossMoic: '1.4619047619',
      irrFlag: 'undated_flows',
    });
  });

  it("shows a client's own account as its statement gives it, outside the vehicle's figures", async () => {
    const row = await commitmentTo(CLIENT_FUND);
    expect(row).toMatchObject({
      clientName: CLIENT,
      positionId: null,
      called: '4000000',
      distributed: '0',
      unfunded: '6000000',
      nav: '4300000',
      navDate: Q1,
      payments: 'stated',
      markReason: null,
      dpi: '0',
      tvpi: '1.075',
      irr: null,
    });
    const vehicle = vehicleDetail.parse(await get(`/vehicles/${row.vehicleId}`));
    expect(vehicle.metrics).toMatchObject({ count: 1, nav: '36800000' });
    // Nobody states anything of it before the statement.
    expect(await commitmentTo(CLIENT_FUND, '2025-03-30')).toMatchObject({
      called: null,
      unfunded: null,
      nav: null,
      markReason: 'client_directed',
    });
  });

  it('is brought to a later day by what was called and paid out since', async () => {
    const more = (fund: string, client: string | null, amount: string): GivenRow => ({
      kind: 'cash_flow',
      values: {
        vehicle: PROGRAM,
        fund,
        ...(client === null ? {} : { client }),
        ...paid,
        date: '2025-05-20',
        amount,
      },
    });
    await takeAndApprove(ops, [
      more(FUND, null, '2000000.00'),
      more(CLIENT_FUND, CLIENT, '500000.00'),
    ]);
    expect(await commitmentTo(FUND)).toMatchObject({
      called: '33500000',
      unfunded: '7700000',
      nav: '38800000',
    });
    expect(await commitmentTo(CLIENT_FUND)).toMatchObject({
      called: '4500000',
      unfunded: '5500000',
      nav: '4800000',
    });
  });
});

describe('a value nobody gives the cost of', () => {
  it('has no multiple, in no pool, and the pool says what the rest comes to', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          ...alder,
          investmentNumber: 'ST-003',
          company: 'Trial Cedar Logistics',
          entryDate: '2024-01-31',
          asOf: Q1,
          value: '6000000.00',
        },
      },
    ]);
    const page = await pageOf('ST-003');
    expect(page).toMatchObject({
      invested: null,
      nav: '6000000',
      grossMoic: null,
      irrFlag: 'payments_missing',
      payments: 'missing',
      stated: null,
    });
    const { metrics } = vehicleDetail.parse(await get(`/vehicles/${page.vehicleId}`));
    expect(metrics).toMatchObject({
      count: 3,
      invested: null,
      nav: '30000000',
      grossMoic: null,
      irrFlag: 'payments_missing',
      // 8.5 and 10 million paid in, 9.6 and 14.4 million held.
      coverage: {
        withoutPayments: 1,
        multiplesOver: {
          count: 2,
          invested: '18500000',
          nav: '24000000',
          grossMoic: '1.2972972973',
        },
        irrOver: { count: 2 },
      },
    });
    // The report says the same of the whole book, where the fund holds 38.8 on 33.5 million more
    // and paid 9.25 back: (9.25 + 62.8) / 52 of the three positions the figures are known of.
    expect(weeklyReport.parse(await get('/reports/weekly')).footnotes).toEqual(
      expect.arrayContaining([
        'A payment into ST-003 is not on record, so what was invested in it, its distributions and its gross MOIC are not calculable this quarter.',
        'Without ST-003 the portfolio is 3 positions with $52.0M invested, $9.3M distributed, NAV of $62.8M and a gross MOIC of 1.39x.',
      ]),
    );
    const list = watchlist.parse(await get('/monitoring/watchlist'));
    const flags = list.items.find((i) => i.investmentId === page.id)!.flags;
    expect(flags.map((f) => f.code)).toContain('payments_missing');
  });

  it('gets its multiple from what somebody states of the payments, and nothing else changes', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          investmentNumber: 'ST-003',
          company: 'Trial Cedar Logistics',
          vehicle: CO_INVEST,
          asOf: Q1,
          paidIn: '5000000.00',
          distributions: '1000000.00',
        },
      },
    ]);
    expect(await pageOf('ST-003')).toMatchObject({
      invested: '5000000',
      distributions: '1000000',
      nav: '6000000',
      grossMoic: '1.4',
      irrFlag: 'undated_flows',
      payments: 'stated',
    });
    const list = watchlist.parse(await get('/monitoring/watchlist'));
    expect(list.items.flatMap((i) => i.flags.map((f) => f.code))).not.toContain('payments_missing');
  });
});

describe('who sees what is stated', () => {
  it("follows the commitment it is about: a client's own account is not for a reader without it", async () => {
    const seen = async (who: string): Promise<string[]> =>
      commitmentList
        .parse(await get('/commitments', AS_OF, who))
        .items.map((c) => `${c.sponsorFundName}: ${c.stated?.paidIn ?? 'nothing stated'}`)
        .sort();
    expect(await seen('ops.one')).toEqual([`${FUND}: 31500000`, `${CLIENT_FUND}: 4000000`]);
    // Investor relations reads the accounts of its own clients, and this is none of theirs.
    expect(await seen('ir.one')).toEqual([`${FUND}: 31500000`]);
  });

  it("gives a client its share of what a vehicle's schedule states", async () => {
    await takeAndApprove(ops, [
      {
        kind: 'client_commitment',
        values: {
          client: CLIENT,
          vehicle: CO_INVEST,
          committed: '25000000.00',
          commitmentDate: '2022-06-30',
          ownership: '1',
        },
      },
    ]);
    const { items } = clientList.parse(await get('/clients', AS_OF, 'head.one'));
    // Both paid in 23.5 million and hold 30 million by now, and the client owns all of it.
    expect(items.find((c) => c.name === CLIENT)!.totals).toMatchObject({
      invested: '23500000',
      nav: '30000000',
    });
  });
});

describe('a commitment read on an earlier day', () => {
  it('has every payment on record, when a later statement counts a call made since', async () => {
    const fund = 'Example Orchard Fund I';
    const own = { vehicle: PROGRAM, fund, client: CLIENT };
    await takeAndApprove(ops, [
      {
        kind: 'commitment',
        values: {
          ...own,
          sponsor: 'Example Orchard Partners',
          committed: '12000000.00',
          commitmentDate: '2023-02-28',
        },
      },
      { kind: 'cash_flow', values: { ...own, ...paid, amount: '3000000.00' } },
      { kind: 'cash_flow', values: { ...own, ...paid, date: '2025-05-20', amount: '1000000.00' } },
      {
        kind: 'statement',
        values: { ...own, asOf: AS_OF, paidIn: '4000000.00', distributions: '0.00' },
      },
    ]);
    expect(await commitmentTo(fund)).toMatchObject({ called: '4000000', payments: 'dated' });
    // The record holds the statement of June: 3,000,000 and the 1,000,000 of May.
    expect(await commitmentTo(fund, Q1)).toMatchObject({
      called: '3000000',
      unfunded: '9000000',
      payments: 'dated',
    });
  });
});
