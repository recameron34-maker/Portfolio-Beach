import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commitmentList } from '@pb/contracts';
import type { FundCommitmentRow } from '@pb/contracts';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * One book with a position of every kind docs/08 section 18 tells apart, side by side, read
 * through every place that shows or pools a figure: the same position is the same number
 * everywhere on the same date, and a figure that leaves a position out says so.
 *
 * As of 2025-06-30, each value Locked for 2025-03-31 (in millions, worked out by hand):
 *
 *   Sample Beach Co-Invest I
 *     EV-001  paid from the start    10.0 in on 2023-04-01     14.4   1.44x, 20%
 *     EV-002  totals only             8.0 in, 1.0 back          9.0   1.25x, no IRR
 *     EV-003  totals, then payments   6.0 in; 0.5 in and 0.3 back since: 6.5, 0.3, 7.2
 *     EV-008  a value alone, behind a wall                      2.5   payments missing
 *   Sample Beach Co-Invest II
 *     EV-004  paid in, received not stated   4.0 in             5.0   no multiple
 *     EV-005  a value alone                                     3.0   payments missing
 *     EV-006  sold, paid from the start   2.0 in, 5.0 back      0     2.50x
 *     EV-007  sold, totals only           3.0 in, 4.5 back      0     1.50x, no IRR
 *     EV-009  its cost alone          7.0 in                    no value
 *   Trial Beach Primary Program
 *     a pooled commitment of 40.0, by statement: 31.5 called, 9.25 back, 9.7 unfunded, 36.8
 *     a client's own of 10.0, paid 5.0 on 2023-01-15 and 3.0 on 2023-11-15, and stated since
 */

const ONE = 'Sample Beach Co-Invest I';
const TWO = 'Sample Beach Co-Invest II';
const PROGRAM = 'Trial Beach Primary Program';
const GROWTH = 'Example Growth Partners';
const CAPITAL = 'Placeholder Capital';
const FUND = 'Example Growth Partners IV';
const CLIENT_FUND = 'Sample Harvest Fund II';
const PENSION = 'Example Pension Plan';
const ENDOWMENT = 'Trial Endowment Fund';
const AS_OF = '2025-06-30';
const Q1 = '2025-03-31';
const INSIDER_ID = randomUUID();

const vehicle = (name: string, vehicleType: string): GivenRow => ({
  kind: 'vehicle',
  values: { vehicle: name, vehicleType },
});
const holding = (values: GivenRow['values']): GivenRow => ({
  kind: 'holding',
  values: { dealType: 'deal_type.co_invest_equity', sponsor: GROWTH, asOf: Q1, ...values },
});
const paid = (values: GivenRow['values']): GivenRow => ({ kind: 'cash_flow', values });
const IN = 'flow_type.contribution';
const BACK = 'flow_type.distribution';

const book: readonly GivenRow[] = [
  vehicle(ONE, 'vehicle_type.co_invest'),
  vehicle(TWO, 'vehicle_type.co_invest'),
  vehicle(PROGRAM, 'vehicle_type.primary_program'),
  holding({
    investmentNumber: 'EV-001',
    company: 'Trial Alder Holdings',
    vehicle: ONE,
    entryDate: '2023-04-01',
    sector: 'sector.software',
    geography: 'geography.north_america',
    value: '14400000.00',
  }),
  paid({ investmentNumber: 'EV-001', flowType: IN, date: '2023-04-01', amount: '10000000.00' }),
  holding({
    investmentNumber: 'EV-002',
    company: 'Trial Birch Clinics',
    vehicle: ONE,
    entryDate: '2022-11-02',
    paidIn: '8000000.00',
    distributions: '1000000.00',
    value: '9000000.00',
  }),
  holding({
    investmentNumber: 'EV-003',
    company: 'Trial Cedar Logistics',
    vehicle: ONE,
    entryDate: '2023-01-15',
    paidIn: '6000000.00',
    distributions: '0.00',
    value: '7000000.00',
  }),
  paid({ investmentNumber: 'EV-003', flowType: IN, date: '2025-05-15', amount: '500000.00' }),
  paid({ investmentNumber: 'EV-003', flowType: BACK, date: '2025-06-10', amount: '300000.00' }),
  holding({
    investmentNumber: 'EV-004',
    company: 'Trial Dune Foods',
    vehicle: TWO,
    sponsor: CAPITAL,
    entryDate: '2023-06-01',
    paidIn: '4000000.00',
    value: '5000000.00',
  }),
  holding({
    investmentNumber: 'EV-005',
    company: 'Trial Elm Software',
    vehicle: TWO,
    sponsor: CAPITAL,
    entryDate: '2024-01-31',
    value: '3000000.00',
  }),
  holding({
    investmentNumber: 'EV-006',
    company: 'Trial Fern Care',
    vehicle: TWO,
    entryDate: '2021-06-30',
    exitDate: '2024-06-30',
    value: '0.00',
  }),
  paid({ investmentNumber: 'EV-006', flowType: IN, date: '2021-06-30', amount: '2000000.00' }),
  paid({ investmentNumber: 'EV-006', flowType: BACK, date: '2024-06-30', amount: '5000000.00' }),
  holding({
    investmentNumber: 'EV-007',
    company: 'Trial Gorse Media',
    vehicle: TWO,
    entryDate: '2020-02-01',
    exitDate: '2024-09-30',
    paidIn: '3000000.00',
    distributions: '4500000.00',
    value: '0.00',
  }),
  holding({
    investmentNumber: 'EV-008',
    company: 'Trial Heath Energy',
    vehicle: ONE,
    entryDate: '2024-02-01',
    value: '2500000.00',
  }),
  holding({
    investmentNumber: 'EV-009',
    company: 'Trial Iris Tools',
    vehicle: TWO,
    entryDate: '2025-01-15',
    paidIn: '7000000.00',
    distributions: '0.00',
  }),
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: FUND,
      sponsor: GROWTH,
      committed: '40000000.00',
      commitmentDate: '2022-02-15',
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
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: CLIENT_FUND,
      sponsor: 'Sample Harvest Partners',
      client: PENSION,
      committed: '10000000.00',
      commitmentDate: '2022-12-31',
    },
  },
  ...(
    [
      ['2023-01-15', '5000000.00'],
      ['2023-11-15', '3000000.00'],
    ] as const
  ).map(([date, amount]) =>
    paid({ vehicle: PROGRAM, fund: CLIENT_FUND, client: PENSION, flowType: IN, date, amount }),
  ),
  {
    kind: 'statement',
    values: {
      vehicle: PROGRAM,
      fund: CLIENT_FUND,
      client: PENSION,
      asOf: '2023-12-31',
      paidIn: '8000000.00',
      distributions: '0.00',
      unfunded: '2000000.00',
      value: '8600000.00',
    },
  },
  ...(
    [
      [PENSION, ONE, '30000000.00', '0.6'],
      [ENDOWMENT, ONE, '20000000.00', '0.4'],
      [ENDOWMENT, TWO, '20000000.00', '1'],
      [PENSION, PROGRAM, '20000000.00', '0.5'],
    ] as const
  ).map(([client, name, committed, ownership]): GivenRow => ({
    kind: 'client_commitment',
    values: { client, vehicle: name, committed, commitmentDate: '2022-01-31', ownership },
  })),
];

let h: Harness;

const get = async (path: string, asOf = AS_OF, who = 'ops.one'): Promise<unknown> =>
  (
    await h
      .http()
      .get(`/api/v1${path}${path.includes('?') ? '&' : '?'}asOf=${asOf}`)
      .set('authorization', h.as(who))
      .expect(200)
  ).body;

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      {
        id: INSIDER_ID,
        externalId: 'ops.inside',
        displayName: 'Test inside the wall',
        email: 'inside@portfolio-beach.example',
        roles: ['operations' as const],
        clientIds: [],
      },
    ],
  });
  await takeAndApprove(bookAs(h, 'ops.one'), book);
}, 120_000);
afterAll(async () => {
  await h.close();
});

describe("a client's own commitment, before its latest payment", () => {
  const own = async (asOf: string): Promise<FundCommitmentRow> =>
    commitmentList
      .parse(await get('/commitments', asOf))
      .items.find((c) => c.sponsorFundName === CLIENT_FUND)!;

  it('says what was called by then: the payments and the statement after it are whole', async () => {
    // Both payments are on record and the statement of 2023-12-31 says as much, so nothing is
    // missing on a day between them: 5,000,000 was called, and 5,000,000 may still be.
    expect(await own('2023-06-30')).toMatchObject({
      payments: 'dated',
      called: '5000000',
      distributed: '0',
      unfunded: '5000000',
    });
    expect(await own('2023-12-31')).toMatchObject({ payments: 'dated', called: '8000000' });
  });
});
