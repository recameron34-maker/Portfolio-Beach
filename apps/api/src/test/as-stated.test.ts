import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  clientList,
  commitmentList,
  investmentDetail,
  investmentPage,
  vehicleDetail,
} from '@pb/contracts';
import type { FundCommitmentRow, InvestmentDetail, StatementBeside } from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  FUND_FOUR,
  FUND_THREE,
  PROGRAM,
  bookAs,
  rowsReader,
  takeAndApprove,
} from './book-kit.js';
import type { GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What a source states of a position beside what the record gives on the same date (docs/08
 * section 18, decision 0041 D17). Its totals are never set beside themselves: where the payments
 * on record do not add up to them, the record's own line shows what is on record and the answer
 * names the difference. A client's own commitment shows the value its statement gives, and by
 * which source, and counts in no total.
 */

const Q4 = '2024-12-31';
const Q1 = '2025-03-31';
const AS_OF = '2025-06-30';
const OTHER_CLIENT = 'Sample Foundation';
const ORCHARD = 'Sample Orchard Fund I';

const holding = (number: string, company: string, values: GivenRow['values']): GivenRow => ({
  kind: 'holding',
  values: {
    investmentNumber: number,
    company,
    vehicle: CO_INVEST,
    sponsor: 'Example Growth Partners',
    dealType: 'deal_type.co_invest_equity',
    entryDate: '2022-11-02',
    ...values,
  },
});
const flow = (type: string, date: string, amount: string, of: GivenRow['values']): GivenRow => ({
  kind: 'cash_flow',
  values: { flowType: `flow_type.${type}`, date, amount, ...of },
});
const called = (number: string, date: string, amount: string): GivenRow =>
  flow('contribution', date, amount, { investmentNumber: number });
const ours = { vehicle: PROGRAM, fund: FUND_FOUR };

const book: readonly GivenRow[] = [
  { kind: 'vehicle', values: { vehicle: CO_INVEST, vehicleType: 'vehicle_type.co_invest' } },
  { kind: 'vehicle', values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program' } },
  // Six million on record: the schedule of the year end holds with it, the next one counts eight.
  holding('AS-001', 'Trial Alder Holdings', {
    asOf: Q4,
    paidIn: '6000000.00',
    distributions: '1000000.00',
    value: '8800000.00',
  }),
  holding('AS-001', 'Trial Alder Holdings', {
    asOf: Q1,
    committed: '10000000.00',
    cost: '7500000.00',
    paidIn: '8000000.00',
    distributions: '1000000.00',
    unfunded: '2000000.00',
    value: '9100000.00',
    ownership: '0.045',
    statedMultiple: '1.3',
    statedIrr: '0.11',
    note: 'Made up for a test',
  }),
  called('AS-001', '2022-11-02', '6000000.00'),
  flow('distribution', '2024-06-28', '1000000.00', { investmentNumber: 'AS-001' }),
  // Its statement counts a call that is paid ten days after it.
  holding('AS-002', 'Trial Birch Clinics', {
    asOf: '2023-09-30',
    paidIn: '10000000.00',
    distributions: '0.00',
    value: '14000000.00',
  }),
  called('AS-002', '2022-11-02', '9000000.00'),
  called('AS-002', '2023-10-10', '1000000.00'),
  // A manager that states calls net of what it gave back: more is on record than it says.
  holding('AS-003', 'Trial Cedar Foods', {
    asOf: Q1,
    paidIn: '5000000.00',
    distributions: '0.00',
    value: '7000000.00',
  }),
  called('AS-003', '2022-11-02', '6000000.00'),
  flow('distribution', '2024-06-28', '1000000.00', { investmentNumber: 'AS-003' }),
  // Fees counted as paid in, and a schedule that gives the cost of what nothing came back from.
  holding('AS-004', 'Trial Dune Logistics', {
    asOf: Q1,
    paidIn: '10500000.00',
    distributions: '0.00',
    value: '12000000.00',
  }),
  called('AS-004', '2022-11-02', '10000000.00'),
  flow('fee', '2022-11-02', '500000.00', { investmentNumber: 'AS-004' }),
  holding('AS-005', 'Trial Elder Software', {
    asOf: Q1,
    cost: '8000000.00',
    distributions: '0.00',
    value: '9000000.00',
  }),
  // Sold after the date of its schedule.
  holding('AS-006', 'Trial Fern Dental', {
    asOf: Q1,
    paidIn: '10000000.00',
    distributions: '0.00',
    value: '20000000.00',
    exitDate: '2025-05-15',
  }),
  called('AS-006', '2022-11-02', '10000000.00'),
  flow('distribution', '2025-05-15', '21000000.00', { investmentNumber: 'AS-006' }),
  // The call it counted ahead is on record, and what it says came back is not.
  holding('AS-008', 'Trial Hazel Bakeries', {
    asOf: '2023-09-30',
    paidIn: '10000000.00',
    distributions: '3000000.00',
    value: '12000000.00',
  }),
  called('AS-008', '2022-11-02', '9000000.00'),
  called('AS-008', '2023-10-05', '1000000.00'),
  // Given a value and nothing else: a Locked mark, and no statement.
  holding('AS-007', 'Trial Grove Packaging', { asOf: Q1, value: '11000000.00' }),
  called('AS-007', '2022-11-02', '10000000.00'),
  // A fund of ours: one statement the record holds, and an earlier one that says more was called.
  {
    kind: 'commitment',
    values: {
      ...ours,
      sponsor: 'Example Growth Partners',
      committed: '40000000.00',
      commitmentDate: '2022-02-15',
    },
  },
  {
    kind: 'statement',
    values: { ...ours, asOf: Q4, paidIn: '33000000.00', unfunded: '7000000.00' },
  },
  {
    kind: 'statement',
    values: {
      ...ours,
      asOf: Q1,
      committed: '40000000.00',
      paidIn: '31500000.00',
      distributions: '9250000.00',
      recallable: '1200000.00',
      unfunded: '9700000.00',
      value: '36800000.00',
    },
  },
  flow('contribution', '2022-03-31', '31500000.00', ours),
  flow('distribution', '2024-03-28', '8050000.00', ours),
  flow('recallable', '2024-03-28', '1200000.00', ours),
  // A fund sold three months and more before its manager still says nothing of what it brought.
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: FUND_THREE,
      sponsor: 'Example Growth Partners',
      committed: '12000000.00',
      commitmentDate: '2022-02-15',
    },
  },
  {
    kind: 'statement',
    values: { vehicle: PROGRAM, fund: FUND_THREE, asOf: Q1, paidIn: '10000000.00' },
  },
  flow('contribution', '2022-03-31', '10000000.00', { vehicle: PROGRAM, fund: FUND_THREE }),
  // Two accounts of clients of their own: one stated by its manager, one from a schedule.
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
      fund: CLIENT_FUND,
      client: CLIENT,
      asOf: Q1,
      paidIn: '4000000.00',
      distributions: '0.00',
      unfunded: '6000000.00',
      value: '4300000.00',
    },
  },
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: ORCHARD,
      sponsor: 'Sample Orchard Partners',
      client: OTHER_CLIENT,
      committed: '8000000.00',
      commitmentDate: '2023-06-30',
      asOf: Q4,
      paidIn: '2000000.00',
      distributions: '0.00',
      value: '2100000.00',
    },
  },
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
const pageOf = async (number: string, asOf = AS_OF): Promise<InvestmentDetail> => {
  const { items } = investmentPage.parse(await get('/investments?limit=100', AS_OF));
  const found = items.find((i) => i.investmentNumber === number || i.sponsorFundName === number)!;
  return investmentDetail.parse(await get(`/investments/${found.id}`, asOf));
};
const statedOf = async (number: string, asOf?: string): Promise<StatementBeside[]> =>
  (await pageOf(number, asOf)).statements;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  const ops = bookAs(h, 'ops.one');
  // The later date of one position is a file of its own: a file gives a position one row a date.
  await takeAndApprove(ops, book);
  await h.runtime.db.query(
    `update core.investment set exit_date = '2024-12-16', is_active = false
      where id = (select c.position_id from core.commitment c
        join core.sponsor_fund f on f.id = c.sponsor_fund_id where f.name = $1)`,
    [FUND_THREE],
  );
}, 60_000);
afterAll(async () => {
  await h.close();
});

describe('what a source states of a position, beside what is on record', () => {
  it('is there for every date, the newest first, with what is stated beside ours on that date', async () => {
    const [latest, before, ...rest] = await statedOf('AS-001');
    expect(rest).toEqual([]);
    expect(latest).toEqual({
      asOf: Q1,
      source: 'schedule',
      currency: 'USD',
      stated: {
        committed: '10000000',
        paidIn: '8000000',
        cost: '7500000',
        distributions: '1000000',
        recallable: null,
        unfunded: '2000000',
        value: '9100000',
        ownership: '0.045',
        multiple: '1.3',
        irr: '0.11',
      },
      ours: {
        committed: null,
        // What is on record, and not the eight million of the schedule again.
        paidIn: '6000000',
        distributions: '1000000',
        unfunded: null,
        value: '9100000',
        // (1.0 + 9.1) / 8.0: what is stated was paid in, over which our multiple runs.
        multiple: '1.2625',
        irr: null,
        irrFlag: 'undated_flows',
      },
      payments: 'stated',
      apart: [{ figure: 'paid_in', by: '2000000', onRecord: 'less', heldOn: null }],
      note: 'Made up for a test',
    });
    // On the day before, the record holds it: ours is what the page showed on that day.
    const then = await pageOf('AS-001', Q4);
    expect(before).toMatchObject({
      asOf: Q4,
      stated: { paidIn: '6000000', distributions: '1000000', value: '8800000', multiple: null },
      ours: {
        paidIn: '6000000',
        distributions: '1000000',
        value: '8800000',
        multiple: '1.6333333333',
        irr: then.grossIrr,
      },
      payments: 'dated',
      apart: [],
      note: null,
    });
    expect(then.grossIrr).not.toBeNull();
  });

  it('shows on a day only what was stated by then', async () => {
    expect((await statedOf('AS-001', '2025-03-30')).map((s) => s.asOf)).toEqual([Q4]);
    expect(await statedOf('AS-001', '2024-12-30')).toEqual([]);
  });

  it('says from which day the record holds one that counts a payment made after it', async () => {
    const [said] = await statedOf('AS-002');
    expect(said).toMatchObject({
      stated: { paidIn: '10000000' },
      ours: { paidIn: '9000000', value: '14000000' },
      apart: [{ figure: 'paid_in', by: '1000000', onRecord: 'later', heldOn: '2023-10-10' }],
    });
    // Asked before that payment was made, nothing makes up for it yet.
    expect((await statedOf('AS-002', '2023-10-09'))[0]).toMatchObject({
      apart: [{ figure: 'paid_in', by: '1000000', onRecord: 'less', heldOn: null }],
    });
  });

  it('says so of the one total that is held, where the other is not on record', async () => {
    expect((await statedOf('AS-008'))[0]).toMatchObject({
      ours: { paidIn: '9000000', distributions: null },
      payments: 'stated',
      apart: [
        { figure: 'paid_in', by: '1000000', onRecord: 'later', heldOn: '2023-10-05' },
        { figure: 'received', by: '3000000', onRecord: 'less', heldOn: null },
      ],
    });
  });

  it('names what is on record above what is stated, and what is on record as fees', async () => {
    expect((await statedOf('AS-003'))[0]).toMatchObject({
      ours: { paidIn: '6000000', distributions: '1000000' },
      payments: 'dated',
      apart: [
        { figure: 'paid_in', by: '1000000', onRecord: 'more' },
        { figure: 'received', by: '1000000', onRecord: 'more' },
      ],
    });
    expect((await statedOf('AS-004'))[0]).toMatchObject({
      stated: { paidIn: '10500000' },
      ours: { paidIn: '10000000' },
      apart: [{ figure: 'paid_in', by: '500000', onRecord: 'as_fees', heldOn: Q1 }],
    });
  });

  it('reads the cost as paid in where nothing came back, and shows no zero for no payment', async () => {
    expect((await statedOf('AS-005'))[0]).toMatchObject({
      stated: { paidIn: '8000000', cost: '8000000', distributions: '0' },
      ours: { paidIn: null, distributions: null, value: '9000000', multiple: '1.125' },
      payments: 'stated',
      apart: [{ figure: 'paid_in', by: '8000000', onRecord: 'less' }],
    });
  });

  it('is held on its date, whatever was sold since', async () => {
    const page = await pageOf('AS-006');
    expect(page).toMatchObject({ isActive: false, nav: '0', grossMoic: '2.1' });
    expect(page.statements[0]!.ours).toMatchObject({ value: '20000000', multiple: '2' });
  });

  it('is not there for a position that nothing but a value was given of', async () => {
    expect(await statedOf('AS-007')).toEqual([]);
  });

  it('reads those of a fund from its commitment, with what may still be called', async () => {
    const [latest, before] = await statedOf(FUND_FOUR);
    expect(latest).toMatchObject({
      asOf: Q1,
      source: 'capital_account',
      stated: { committed: '40000000', recallable: '1200000', unfunded: '9700000' },
      ours: {
        committed: '40000000',
        paidIn: '31500000',
        distributions: '9250000',
        // 40.0 less 31.5, with the 1.2 that may be called again.
        unfunded: '9700000',
        value: '36800000',
        // (9.25 + 36.8) / 31.5
        multiple: '1.4619047619',
      },
      payments: 'dated',
      apart: [],
    });
    // Short of what it states, the record says nothing of its own of what may still be called.
    expect(before).toMatchObject({
      asOf: Q4,
      stated: { paidIn: '33000000', distributions: null, unfunded: '7000000', value: null },
      ours: { committed: '40000000', paidIn: '31500000', unfunded: null, value: null },
      payments: 'stated',
      apart: [{ figure: 'paid_in', by: '1500000', onRecord: 'less' }],
    });
  });
});

describe('a position whose sale nobody put on record', () => {
  it('keeps what was paid in and what may still be called, and says no zero of what came back', async () => {
    const [said] = await statedOf(FUND_THREE);
    expect(said).toMatchObject({
      stated: { paidIn: '10000000', distributions: null },
      ours: { paidIn: '10000000', distributions: null, unfunded: '2000000', multiple: null },
      payments: 'missing',
      apart: [],
    });
  });
});

describe("a client's own commitment", () => {
  const rowOf = (items: readonly FundCommitmentRow[], fund: string): FundCommitmentRow =>
    items.find((row) => row.sponsorFundName === fund)!;

  it('shows the value its statement gives with the date and the source, and counts in no total', async () => {
    const list = commitmentList.parse(await get('/commitments'));
    expect(rowOf(list.items, CLIENT_FUND)).toMatchObject({
      clientName: CLIENT,
      nav: '4300000',
      navDate: Q1,
      navSource: 'capital_account',
    });
    expect(rowOf(list.items, ORCHARD)).toMatchObject({
      nav: '2100000',
      navDate: Q4,
      navSource: 'schedule',
    });
    // The value of a position is a Locked mark, whatever it was taken from.
    expect(rowOf(list.items, FUND_FOUR)).toMatchObject({ nav: '36800000', navSource: null });
    const vehicle = vehicleDetail.parse(
      await get(`/vehicles/${rowOf(list.items, FUND_FOUR).vehicleId}`),
    );
    expect(vehicle.metrics.nav).toBe('36800000');
  });

  it('is on the page of its client, and of no other', async () => {
    const { items } = clientList.parse(await get('/clients'));
    const own = Object.fromEntries(
      items.map((c) => [
        c.name,
        c.ownCommitments.map(({ sponsorFundName, nav, navSource }) => [
          sponsorFundName,
          nav,
          navSource,
        ]),
      ]),
    );
    expect(own).toEqual({
      [CLIENT]: [[CLIENT_FUND, '4300000', 'capital_account']],
      [OTHER_CLIENT]: [[ORCHARD, '2100000', 'schedule']],
    });
    expect(items.map((c) => c.totals.nav)).toEqual([null, null]);
  });
});
