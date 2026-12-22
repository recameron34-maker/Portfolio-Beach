import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commitmentList, investmentPage, vehicleDetail, vehicleList } from '@pb/contracts';
import type { BookFile, BookRow, BookValues } from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  FUND_THREE,
  PROGRAM,
  bookAs,
  problemsOf,
  rowsReader,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * One made-up book over three quarters, as a team keeps one: a workbook each quarter with the
 * schedule as it now stands, the ledger from the first day on, and what was wrong the time before
 * put right. Every total below was added up by hand from the rows of the files, and the pages
 * must show it to the cent.
 */

let h: Harness;
let ops: BookAs;
let head: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  head = bookAs(h, 'head.one');
});
afterAll(async () => {
  await h.close();
});

const GROWTH = 'Example Growth Partners';
const PLACEHOLDER = 'Placeholder Capital';
const Q3 = '2024-09-30';
const Q4 = '2024-12-31';
const Q1 = '2025-03-31';

const on =
  (sheet: string, kind: GivenRow['kind']) =>
  (values: BookValues): GivenRow => ({ sheet, kind, values });
const holding = on('Holdings', 'holding');
const commitment = on('Commitments', 'commitment');
const mark = on('Values', 'mark');
const statement = on('Statements', 'statement');
const flow = on('Ledger', 'cash_flow');

const alder = { investmentNumber: 'TQ-01', company: 'Trial Alder Foods', vehicle: CO_INVEST };
const brook = { investmentNumber: 'TQ-02', company: 'Sample Brook Dairies', vehicle: CO_INVEST };
const alderTwo = { ...alder, investmentNumber: 'TQ-03', vehicle: CO_INVEST_TWO };
const cove = {
  investmentNumber: 'TQ-04',
  company: 'Example Cove Robotics',
  vehicle: CO_INVEST_TWO,
};
const equity = { dealType: 'deal_type.co_invest_equity' };
const four = { vehicle: PROGRAM, fund: FUND_FOUR };
const clients = { vehicle: PROGRAM, fund: CLIENT_FUND, client: CLIENT };

/* ---- The files ---- */

const wrongCall = flow({ ...four, date: '2023-10-16', contribution: '3000000.00' });
const wrongDay = flow({ ...alder, date: '2024-06-28', distribution: '500000.05' });
const paidOnce = flow({ ...brook, date: '2024-03-29', distribution: '100000.00' });
/** What the ledger gives from the first day on, and nobody ever corrects. */
const settled = [
  flow({ ...four, date: '2023-01-15', contribution: '5000000.00' }),
  flow({ ...clients, date: '2023-02-15', contribution: '2500000.00' }),
  flow({ ...alder, date: '2023-03-31', contribution: '9500000.10' }),
  flow({ ...alderTwo, date: '2023-03-31', contribution: '4000000.00' }),
  flow({ ...alder, date: '2023-06-30', contribution: '500000.00', fee: '15000.00' }),
  flow({ ...brook, date: '2023-09-29', contribution: '7250000.00' }),
  flow({ ...four, date: '2024-08-15', distribution: '750000.00', recallable: '250000.00' }),
];
const first: GivenRow[] = [
  holding({
    ...alder,
    ...equity,
    sponsor: GROWTH,
    fund: FUND_THREE,
    entryDate: '2023-03-31',
    asOf: Q3,
    committed: '12000000.00',
    cost: '10000000.10',
    paidIn: '10000000.10',
    distributions: '500000.05',
    unfunded: '1999999.90',
    value: '11500000.25',
  }),
  holding({
    ...brook,
    ...equity,
    sponsor: PLACEHOLDER,
    entryDate: '2023-09-29',
    asOf: Q3,
    cost: '7250000.00',
    value: '7000000.00',
  }),
  holding({
    ...alderTwo,
    ...equity,
    sponsor: GROWTH,
    fund: FUND_THREE,
    entryDate: '2023-03-31',
    asOf: Q3,
    cost: '4000000.00',
    value: '4600000.00',
  }),
  commitment({
    ...four,
    sponsor: GROWTH,
    committed: '20000000.00',
    commitmentDate: '2022-12-15',
    asOf: Q3,
    paidIn: '8000000.00',
    distributions: '1000000.00',
    recallable: '250000.00',
    unfunded: '12250000.00',
    value: '8400000.00',
  }),
  commitment({
    ...clients,
    sponsor: PLACEHOLDER,
    committed: '10000000.00',
    commitmentDate: '2023-01-31',
    asOf: Q3,
    paidIn: '2500000.00',
    value: '2600000.00',
  }),
  ...settled,
  wrongCall,
  paidOnce,
  paidOnce,
  wrongDay,
];

const newInSecond = [
  flow({ ...cove, date: '2024-10-31', contribution: '3000000.00' }),
  flow({ ...alder, date: '2024-11-29', contribution: '1000000.00' }),
  flow({ ...four, date: '2024-12-16', distribution: '400000.00' }),
  flow({ ...alderTwo, date: '2024-12-20', distribution: '60000.00', expense: '1250.50' }),
];
const rightCall = flow({ ...four, date: '2023-10-16', contribution: '3100000.00' });
const rightDay = flow({ ...alder, date: '2024-06-27', distribution: '500000.05' });
const second: GivenRow[] = [
  holding({ ...alder, asOf: Q4, cost: '11000000.10', value: '12900000.75' }),
  holding({ ...brook, asOf: Q4, cost: '7250000.00', value: '6500000.00' }),
  // The quarter before, restated.
  holding({ ...brook, asOf: Q3, cost: '7250000.00', value: '6900000.00' }),
  holding({ ...alderTwo, asOf: Q4, value: '4750000.00' }),
  holding({
    ...cove,
    ...equity,
    sponsor: PLACEHOLDER,
    entryDate: '2024-10-31',
    asOf: Q4,
    cost: '3000000.00',
    value: '3000000.00',
  }),
  commitment({ ...four, committed: '22000000.00', asOf: Q4, value: '8900000.00' }),
  commitment({ ...clients, committed: '10000000.00', asOf: Q4, value: '2650000.00' }),
  ...settled,
  rightCall,
  paidOnce,
  paidOnce,
  rightDay,
  ...newInSecond,
];

const third: GivenRow[] = [
  holding({ ...alder, asOf: Q1, cost: '11000000.10', value: '13400000.00' }),
  holding({
    ...brook,
    exitDate: '2025-02-28',
    asOf: Q1,
    distributions: '8100000.00',
    value: '0.00',
  }),
  holding({ ...cove, asOf: Q1, cost: '3150000.25', value: '3150000.25' }),
  mark({ ...alderTwo, asOf: Q1, value: '4900000.00' }),
  statement({
    ...four,
    periodStart: '2025-01-01',
    asOf: Q1,
    opening: '8900000.00',
    contributionsInPeriod: '2000000.00',
    distributionsInPeriod: '300000.00',
    gainInPeriod: '250000.00',
    value: '10850000.00',
    paidIn: '10100000.00',
    distributions: '1700000.00',
  }),
  statement({ ...clients, asOf: Q1, paidIn: '2500000.00', value: '2750000.00' }),
  on(
    'Quarters',
    'quarter',
  )({
    company: 'Trial Alder Foods',
    periodEnd: Q1,
    revenueLtm: '80000000.00',
    ebitdaLtm: '12500000.00',
    ev: '150000000.00',
    netDebt: '40000000.00',
  }),
  on(
    'Notices',
    'notice',
  )({
    ...four,
    noticeType: 'notice_type.capital_call',
    issueDate: '2025-03-03',
    dueDate: '2025-03-17',
    amount: '2000000.00',
  }),
  ...settled,
  rightCall,
  // Paid once after all: the second one is gone from the ledger.
  paidOnce,
  rightDay,
  ...newInSecond,
  flow({ ...brook, date: '2025-02-28', distribution: '8000000.00' }),
  flow({ ...four, date: '2025-03-17', contribution: '2000000.00' }),
  flow({ ...four, date: '2025-03-28', distribution: '300000.00' }),
  flow({ ...cove, date: '2025-03-28', contribution: '150000.25', fee: '2000.00' }),
];

/* ---- What the pages show ---- */

const page = async (path: string): Promise<unknown> =>
  (await h.http().get(`/api/v1/${path}`).set('authorization', h.as('ops.one')).expect(200)).body;
/** Each investment with what was paid in, what came back and what it is worth. */
async function investments(asOf: string): Promise<Record<string, (string | null)[]>> {
  const { items } = investmentPage.parse(await page(`investments?asOf=${asOf}&limit=200`));
  return Object.fromEntries(
    items.map((i) => [
      i.commitmentId === null ? i.investmentNumber : i.companyName,
      [i.invested, i.distributions, i.nav],
    ]),
  );
}
/** Each fund account with its commitment, what was called, paid back and recallable, what is left and its value. */
async function commitments(asOf: string): Promise<Record<string, (string | null)[]>> {
  const { items } = commitmentList.parse(await page(`commitments?asOf=${asOf}`));
  return Object.fromEntries(
    items.map((c) => [
      c.clientName ?? c.sponsorFundName,
      [c.amount, c.called, c.distributed, c.recallable, c.unfunded, c.nav],
    ]),
  );
}
async function vehicles(asOf: string): Promise<Record<string, (string | null)[]>> {
  const { items } = vehicleList.parse(await page('vehicles'));
  const out: Record<string, (string | null)[]> = {};
  for (const { id, name } of items) {
    const { metrics } = vehicleDetail.parse(await page(`vehicles/${id}?asOf=${asOf}`));
    out[name] = [metrics.invested, metrics.distributions, metrics.nav];
  }
  return out;
}
/** Every flow that counts, by type: how many and what they come to. */
async function flowsByType(): Promise<Record<string, string>> {
  const rows = await h.runtime.db.query<{ type: string; n: number; total: string }>(
    `select replace(flow_type, 'flow_type.', '') as type, count(*)::int as n, sum(amount)::text as total
       from mon.cash_flow where status = 'record_status.approved' group by 1 order by 1`,
    [],
  );
  return Object.fromEntries(rows.map(({ type, n, total }) => [type, `${n}: ${total}`]));
}

const said = (file: { rows: readonly BookRow[] }, code: string): string[] =>
  file.rows.flatMap((row) =>
    row.findings.filter((f) => f.code === code).map((f) => `${row.title}: ${f.message}`),
  );
const waiting = (file: BookFile): string[] =>
  file.rows.filter((row) => row.status !== 'promoted').map((row) => row.title);
/** The form of a flow on record, found by its day. */
const correct = async (q: string, date: string, values: BookValues): Promise<void> => {
  const [found] = (await ops.records('cash_flow', `?q=${q}`)).items.filter(
    (record) => record.values.date === date,
  );
  await ops.enter({ kind: 'cash_flow', recordId: found?.id ?? '', values });
};

describe('one book over three quarters', () => {
  it('holds after the first file what the file says, and nothing twice', async () => {
    const staged = await ops.take(first, undefined, 'Book Q3 2024.xlsx');
    expect(problemsOf(staged.rows)).toEqual([]);
    // Two equal payments on one day are pointed out, and both are meant.
    expect(said(staged, 'same_flow')).toHaveLength(1);
    expect(waiting(await ops.command(staged.id, { command: 'approve' }))).toEqual([]);

    expect(await investments(Q3)).toEqual({
      'TQ-01': ['10000000.1', '500000.05', '11500000.25'],
      'TQ-02': ['7250000', '200000', '7000000'],
      'TQ-03': ['4000000', '0', '4600000'],
      [FUND_FOUR]: ['8000000', '1000000', '8400000'],
    });
    expect(await commitments(Q3)).toEqual({
      [FUND_FOUR]: ['20000000.00', '8000000', '1000000', '250000', '12250000', '8400000'],
      [CLIENT]: ['10000000.00', '2500000', '0', '0', '7500000', '2600000'],
    });
    expect(await vehicles(Q3)).toEqual({
      [CO_INVEST]: ['17250000.1', '700000.05', '18500000.25'],
      [CO_INVEST_TWO]: ['4000000', '0', '4600000'],
      [PROGRAM]: ['8000000', '1000000', '8400000'],
    });
    expect(await flowsByType()).toEqual({
      contribution: '7: -31750000.10',
      distribution: '4: 1450000.05',
      fee: '1: -15000.00',
      recallable: '1: 250000.00',
    });
  });

  it('takes the second file in with two flows put right, a value restated and the ledger from the start', async () => {
    const staged = await ops.take(second, undefined, 'Book Q4 2024.xlsx');
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(said(staged, 'same_money')).toEqual([
      `${FUND_FOUR} for ${PROGRAM}, Contribution, Oct 16, 2023: On record for Oct 16, 2023: contribution, 3,000,000. If this is the same money, keep one of the two, because both count.`,
      `Trial Alder Foods in ${CO_INVEST}, Distribution, Jun 27, 2024: On record for Jun 28, 2024: distribution, 500,000.05. If this is the same money, keep one of the two, because both count.`,
    ]);
    // The two are put right where they are; the rows of the file then add nothing.
    await correct('growth', '2023-10-16', { amount: '3100000.00' });
    await correct('TQ-01', '2024-06-28', { date: '2024-06-27' });
    const byOps = await ops.command(staged.id, { command: 'approve' });
    expect(waiting(byOps)).toEqual([`Sample Brook Dairies in ${CO_INVEST}`]);
    expect((await investments(Q3))['TQ-02']?.[2]).toBe('7000000');
    const done = await head.command(staged.id, {
      command: 'approve',
      reason: 'The sponsor restated the quarter',
    });
    expect(waiting(done)).toEqual([]);

    expect(await investments(Q4)).toEqual({
      'TQ-01': ['11000000.1', '500000.05', '12900000.75'],
      'TQ-02': ['7250000', '200000', '6500000'],
      'TQ-03': ['4000000', '60000', '4750000'],
      'TQ-04': ['3000000', '0', '3000000'],
      [FUND_FOUR]: ['8100000', '1400000', '8900000'],
    });
    expect(await commitments(Q4)).toEqual({
      [FUND_FOUR]: ['22000000.00', '8100000', '1400000', '250000', '14150000', '8900000'],
      [CLIENT]: ['10000000.00', '2500000', '0', '0', '7500000', '2650000'],
    });
    expect(await vehicles(Q4)).toEqual({
      [CO_INVEST]: ['18250000.1', '700000.05', '19400000.75'],
      [CO_INVEST_TWO]: ['7000000', '60000', '7750000'],
      [PROGRAM]: ['8100000', '1400000', '8900000'],
    });
    expect(await flowsByType()).toEqual({
      contribution: '9: -35850000.10',
      distribution: '6: 1910000.05',
      expense: '1: -1250.50',
      fee: '1: -15000.00',
      recallable: '1: 250000.00',
    });
  });

  it('takes the third file in with an exit, a statement, a call and one payment that never was', async () => {
    const reading = await ops.read(third);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(said(reading, 'left_out_of_sheet')).toEqual([
      `Sample Brook Dairies in ${CO_INVEST}, Distribution, Feb 28, 2025: The record has a flow of Sample Brook Dairies in ${CO_INVEST} that this sheet does not give: distribution, 100,000, Mar 29, 2024. It still counts, which is right if this sheet only adds what was missing. If the ledger was corrected, correct it in its form, or set its amount to zero to take it out.`,
    ]);
    await correct('TQ-02', '2024-03-29', { amount: '0.00' });
    const staged = await ops.take(third, undefined, 'Book Q1 2025.xlsx');
    expect(said(staged, 'left_out_of_sheet')).toEqual([]);
    expect(waiting(await ops.command(staged.id, { command: 'approve' }))).toEqual([]);

    expect(await investments(Q1)).toEqual({
      'TQ-01': ['11000000.1', '500000.05', '13400000'],
      'TQ-02': ['7250000', '8100000', '0'],
      'TQ-03': ['4000000', '60000', '4900000'],
      'TQ-04': ['3150000.25', '0', '3150000.25'],
      [FUND_FOUR]: ['10100000', '1700000', '10850000'],
    });
    expect(await commitments(Q1)).toEqual({
      [FUND_FOUR]: ['22000000.00', '10100000', '1700000', '250000', '12150000', '10850000'],
      [CLIENT]: ['10000000.00', '2500000', '0', '0', '7500000', '2750000'],
    });
    expect(await vehicles(Q1)).toEqual({
      [CO_INVEST]: ['18250000.1', '8600000.05', '13400000'],
      [CO_INVEST_TWO]: ['7150000.25', '60000', '8050000.25'],
      [PROGRAM]: ['10100000', '1700000', '10850000'],
    });
    expect(await flowsByType()).toEqual({
      contribution: '11: -38000000.35',
      distribution: '7: 10110000.05',
      expense: '1: -1250.50',
      fee: '2: -17000.00',
      recallable: '1: 250000.00',
    });
  });

  it('shows the quarters before as they were put right, and has nothing to add when the last file comes again', async () => {
    expect(await vehicles(Q3)).toEqual({
      [CO_INVEST]: ['17250000.1', '600000.05', '18400000.25'],
      [CO_INVEST_TWO]: ['4000000', '0', '4600000'],
      [PROGRAM]: ['8100000', '1000000', '8400000'],
    });
    const again = await ops.read(third);
    expect(again.counts).toEqual({ new: 0, changed: 0, unchanged: third.length, problem: 0 });
    const kept = await h.runtime.db.query<{ line: string }>(
      `select i.investment_number || ' ' || v.period_end || ' v' || v.version || ' ' || v.state || ' ' || v.fair_value as line
         from mon.valuation v join core.investment i on i.id = v.investment_id
        where i.investment_number = 'TQ-02' order by v.period_end, v.version`,
      [],
    );
    expect(kept.map(({ line }) => line)).toEqual([
      'TQ-02 2024-09-30 v1 Reopened 7000000.00',
      'TQ-02 2024-09-30 v2 Locked 6900000.00',
      'TQ-02 2024-12-31 v1 Locked 6500000.00',
      'TQ-02 2025-03-31 v1 Locked 0.00',
    ]);
  });
});
