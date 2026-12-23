import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  analyticsSummary,
  commitmentList,
  investmentDetail,
  problemDetails,
  workPage,
} from '@pb/contracts';
import type { BookEntryBody, BookFile, BookRecord, BookRow, BookValues } from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CONTINUATION,
  CONTINUATION_FUND,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  FUND_THREE,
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
 * Cash flows from the ledgers a team keeps (decision 0041, D6 and D7): whatever columns and signs
 * a ledger uses, each flow is kept once, on the investment or the fund account it belongs to, with
 * the sign its type has in the record. What a ledger does not say is asked, never guessed.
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

const flow = (values: BookValues, sheet?: string): GivenRow => ({
  kind: 'cash_flow',
  values,
  ...(sheet === undefined ? {} : { sheet }),
});
const IN = 'flow_type.distribution';
const OUT = 'flow_type.contribution';
const FEE = 'flow_type.fee';

interface Kept {
  day: string;
  type: string;
  amount: string;
  status: string;
}
/** The flows on record of an investment, or of what a vehicle committed to a fund, as the table keeps them. */
const kept = async (what: { number?: string; fund?: string }): Promise<string[]> =>
  (
    await h.runtime.db.query<Kept>(
      `select f.flow_date::text as day, f.flow_type as type, f.amount::text as amount, f.status
         from mon.cash_flow f
         left join core.investment i on i.id = f.investment_id
         left join core.commitment c on c.id = f.commitment_id
         left join core.sponsor_fund sf on sf.id = c.sponsor_fund_id
        where i.investment_number = $1 or (f.investment_id is null and sf.name = $2)
        order by f.flow_date, f.flow_type, f.amount`,
      [what.number ?? '', what.fund ?? ''],
    )
  )
    .filter((f) => f.status === 'record_status.approved')
    .map((f) => `${f.day} ${f.type.replace('flow_type.', '')} ${f.amount}`);

const codesOf = (row: BookRow | undefined): string[] => (row?.findings ?? []).map((f) => f.code);
const saysOf = (row: BookRow | undefined, code: string): string | undefined =>
  row?.findings.find((f) => f.code === code)?.message;
/** What is wrong with one flow read alone. */
const wrong = async (values: BookValues): Promise<string[]> =>
  problemsOf((await ops.read([flow({ date: '2024-01-31', ...values })])).rows);

const began = async (number: string): Promise<string | undefined> =>
  (
    await h.runtime.db.query<{ day: string }>(
      'select entry_date::text as day from core.investment where investment_number = $1',
      [number],
    )
  )[0]?.day;

const page = async (number: string) => {
  const [found] = (await ops.records('holding', `?q=${number}`)).items;
  return investmentDetail.parse(
    (
      await h
        .http()
        .get(`/api/v1/investments/${found?.id ?? ''}`)
        .set('authorization', h.as('ops.one'))
        .expect(200)
    ).body,
  );
};
const flowsListed = async (q: string): Promise<BookRecord[]> =>
  (await ops.records('cash_flow', `?q=${encodeURIComponent(q)}`)).items;

const ledger: GivenRow[] = [
  flow({ date: '2022-05-31', investmentNumber: 'SB-001', flowType: OUT, amount: '10000000.00' }),
  flow({ date: '2022-06-30', investmentNumber: 'SB-001', flowType: FEE, amount: '25000.00' }),
  flow({
    date: '2024-03-15',
    company: 'trial cedar holdings',
    vehicle: CO_INVEST,
    flowType: IN,
    amount: '1500000.00',
  }),
];

describe('a ledger with a type for each amount', () => {
  it('says each flow it would add, and writes nothing until it is approved', async () => {
    const reading = await ops.read(ledger);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.counts).toEqual({ new: 3, changed: 0, unchanged: 0, problem: 0 });
    expect(reading.opens).toEqual([]);
    expect(reading.rows[0]).toMatchObject({
      title: `Trial Cedar Holdings in ${CO_INVEST}, Contribution, May 31, 2022`,
      changes: [],
      links: [
        {
          party: 'investment',
          state: 'found',
          recordName: `SB-001 Trial Cedar Holdings in ${CO_INVEST}`,
        },
      ],
    });
    expect(await countOf(h, 'mon.cash_flow')).toBe(0);
  });

  it('is kept with the sign each type has, and the investment page reads from it', async () => {
    await takeAndApprove(ops, ledger);
    expect(await kept({ number: 'SB-001' })).toEqual([
      '2022-05-31 contribution -10000000.00',
      '2022-06-30 fee -25000.00',
      '2024-03-15 distribution 1500000.00',
    ]);
    const cedar = await page('SB-001');
    expect(cedar.cashFlows).toHaveLength(3);
    expect(cedar).toMatchObject({ invested: '10000000', distributions: '1500000' });
  });

  it('shows a year without a payment as a year of nothing, so that no chart skips it', async () => {
    const { flowsByYear } = analyticsSummary.parse(
      (
        await h
          .http()
          .get('/api/v1/analytics/summary')
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    expect(
      flowsByYear.map((y) => [y.period, y.contributions, y.distributions, y.cumulativeNet]),
    ).toEqual([
      ['2022', '10025000', '0', '-10025000'],
      ['2023', '0', '0', '-10025000'],
      ['2024', '0', '1500000', '-8525000'],
    ]);
  });

  it('changes nothing when it comes again in another file', async () => {
    const again = await ops.read([...ledger, flow({ ...ledger[2]?.values, date: '2025-01-15' })]);
    expect(effectsOf(again.rows)).toEqual(['unchanged', 'unchanged', 'unchanged', 'new']);
    await takeAndApprove(ops, ledger, { sheets: [{ sheet: 'Sheet 1', use: true }] });
    expect(await countOf(h, 'mon.cash_flow')).toBe(3);
  });

  it('waits in My work for the rows it would add, never for those on record already', async () => {
    const waiting = async () =>
      workPage.parse(
        (
          await h
            .http()
            .get('/api/v1/work?who=everyone&kind=file')
            .set('authorization', h.as('ops.one'))
            .expect(200)
        ).body,
      ).lines;
    // Not the whole ledger: the same file sent twice is one file, approved long ago.
    const known = await ops.take(ledger.slice(0, 2), undefined, 'a part of the ledger.xlsx');
    expect(effectsOf(known.rows)).toEqual(['unchanged', 'unchanged']);
    expect(await waiting()).toEqual([]);
    const later = flow({ ...ledger[2]?.values, date: '2025-01-15' });
    const more = await ops.take([...ledger, later], undefined, 'the next ledger.xlsx');
    expect(await waiting()).toMatchObject([
      {
        id: more.id,
        step: 'approve_rows',
        about: null,
        facts: { text: 'the next ledger.xlsx', code: 'book', count: 1 },
        with: { person: null, roles: ['operations', 'deal_team', 'approver'] },
        mine: 'role',
        due: null,
      },
    ]);
    for (const { id } of [known, more])
      await ops.command(id, { command: 'reject', reason: 'Only a test of what waits' });
    expect(await waiting()).toEqual([]);
  });

  it('has an audit event for each flow: the amount, the file, the sheet and the row', async () => {
    const [first] = await flowsListed('SB-001');
    const events = await eventsOf(h, first?.id);
    expect(events.map((e) => e.action)).toEqual(['cash_flow.create']);
    expect(events[0]).toMatchObject({
      entity: 'mon.cash_flow',
      reason: expect.stringContaining('holdings.xlsx') as string,
      details: {
        about: `Trial Cedar Holdings in ${CO_INVEST}`,
        date: { before: null, after: '2022-05-31' },
        flowType: { before: null, after: OUT },
        amount: { before: null, after: '-10000000.00' },
        fileName: 'holdings.xlsx',
        sheet: 'Sheet 1',
        row: 2,
      },
    });
  });
});

describe('the columns and signs ledgers use', () => {
  it('takes a column for each type, and one row may hold several flows', async () => {
    const staged = await takeAndApprove(ops, [
      flow({
        date: '2024-06-28',
        investmentNumber: 'SB-003',
        contribution: '-5000000.00',
        fee: '-10000.00',
        distribution: '0.00',
      }),
      flow({
        date: '2025-01-31',
        investmentNumber: 'SB-003',
        distribution: '700000.00',
        recallable: '300000.00',
      }),
    ]);
    expect(await kept({ number: 'SB-003' })).toEqual([
      '2024-06-28 contribution -5000000.00',
      '2024-06-28 fee -10000.00',
      '2025-01-31 distribution 700000.00',
      '2025-01-31 recallable 300000.00',
    ]);
    // A total may stand beside its part: both are counted, and the row says so.
    expect(saysOf(staged.rows[1], 'counted_apart')).toContain('1,000,000 in all');
    expect(staged.rows[0]?.title).toBe(
      `Trial Fern Logistics in ${CO_INVEST}, Contribution and Fee, Jun 28, 2024`,
    );
  });

  it('turns the signs of a ledger kept from the other side', async () => {
    await takeAndApprove(ops, [
      flow({ date: '2023-09-29', investmentNumber: 'SB-004', flowType: OUT, amount: '900.00' }),
      flow({ date: '2024-09-30', investmentNumber: 'SB-004', flowType: IN, amount: '-100.00' }),
      flow({ date: '2024-12-31', investmentNumber: 'SB-004', flowType: IN, amount: '-50.00' }),
    ]);
    expect(await kept({ number: 'SB-004' })).toEqual([
      '2023-09-29 contribution -900.00',
      '2024-09-30 distribution 100.00',
      '2024-12-31 distribution 50.00',
    ]);
  });

  it('stops at an amount whose sign is not the one the others of its type have', async () => {
    const of = (date: string, amount: string): GivenRow =>
      flow({ date, investmentNumber: 'SB-001', flowType: OUT, amount });
    const reading = await ops.read([
      of('2024-01-31', '100.00'),
      of('2024-02-29', '200.00'),
      of('2024-03-28', '-30.00'),
    ]);
    expect(effectsOf(reading.rows)).toEqual(['new', 'new', 'problem']);
    expect(problemsOf(reading.rows)).toEqual([
      'Sheet 1 4: The contribution is negative, and 2 other contributions of this sheet are positive. If it takes another row back, leave both out. If the money was given back, record it as a distribution or a recallable distribution.',
    ]);
    // With as many of each, neither can be read.
    const even = await ops.read([of('2024-01-31', '100.00'), of('2024-02-29', '-200.00')]);
    expect(effectsOf(even.rows)).toEqual(['problem', 'problem']);
  });

  it('does not take money paid back for money received', async () => {
    const of = (flowType: string, ...amounts: string[]): GivenRow[] =>
      amounts.map((amount, n) =>
        flow({ date: `2024-0${n + 1}-28`, investmentNumber: 'SB-001', flowType, amount }),
      );
    // Money paid is negative here, so a distribution that is negative too was paid as well.
    const paid = await ops.read([...of(OUT, '-100.00', '-200.00'), ...of(IN, '-30.00')]);
    expect(problemsOf(paid.rows)).toEqual([
      'Sheet 1 4: The distribution is negative, and so are the contributions of this sheet, so it reads as money paid. If it was received, give it without the sign. If it was paid back, record it as a contribution.',
    ]);
    // Every sort of receipt is written one way, and so is every sort of cost.
    const receipts = await ops.read([
      ...of(OUT, '100.00'),
      ...of(IN, '30.00', '40.00'),
      ...of('flow_type.recallable', '-5.00'),
      ...of(FEE, '-1.00', '-2.00'),
    ]);
    expect(problemsOf(receipts.rows)).toEqual([
      'Sheet 1 5: The recallable distribution is negative, and 2 other amounts received of this sheet are positive. If it takes another row back, leave both out. If the money was paid back, record it as a contribution.',
    ]);
  });

  it('reads one signed column when the sheet shows money going both ways', async () => {
    const reading = await ops.read([
      flow({ date: '2024-01-31', investmentNumber: 'SB-001', amount: '-100.00' }),
      flow({ date: '2024-02-29', investmentNumber: 'SB-001', amount: '40.00' }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.rows.map((row) => row.values.flowType)).toEqual([OUT, IN]);
    expect(saysOf(reading.rows[0], 'type_from_sign')).toBe(
      'No type is given: read as a contribution, because the amount is negative.',
    );
  });

  it('turns such a column round when an investment made that day proves it', async () => {
    const of = (investmentNumber: string, date: string, amount: string): GivenRow =>
      flow({ date, investmentNumber, amount });
    // SB-004 was made on Sep 29, 2023: what is written for that day is what was paid.
    const fundSide = [
      of('SB-004', '2023-09-29', '5000000.00'),
      of('SB-004', '2024-06-28', '-250000.00'),
      of('SB-002', '2025-01-31', '-75000.00'),
    ];
    const reading = await ops.read(fundSide);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.rows.map((row) => row.values.flowType)).toEqual([OUT, IN, IN]);
    expect(saysOf(reading.rows[1], 'type_from_sign')).toBe(
      `No type is given: read as a distribution. This sheet writes what is paid in as positive: its first amount for Trial Fern Logistics in ${CO_INVEST_TWO}, on the day of the investment, is positive.`,
    );
    // Two investments that say the opposite prove nothing.
    const both = await ops.read([...fundSide, of('SB-005', '2023-12-15', '-30000000.00')]);
    expect(new Set(effectsOf(both.rows))).toEqual(new Set(['problem']));
    expect(problemsOf(both.rows)[0]).toContain('Give the type');
  });

  it('asks whether the signs are the other way round when the first flow known comes in', async () => {
    const reading = await ops.read([
      flow({ date: '2024-01-31', fund: CLIENT_FUND, amount: '1000000.00' }),
      flow({ date: '2024-05-31', fund: CLIENT_FUND, amount: '-40000.00' }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(saysOf(reading.rows[0], 'comes_in_first')).toBe(
      `This is the first flow known for ${CLIENT_FUND} for ${PROGRAM}, ${CLIENT}, and it is read as money coming in. If this sheet writes what is paid in as positive, give the type of each amount.`,
    );
    expect(codesOf(reading.rows[1])).not.toContain('comes_in_first');
  });

  it('asks for the type when nothing tells money in from money out', async () => {
    const amount = (date: string, value: string, flowType: string | null = null): GivenRow =>
      flow({ date, investmentNumber: 'SB-001', amount: value, flowType });
    const positive = await ops.read([
      amount('2024-01-31', '100.00'),
      amount('2024-02-29', '40.00'),
    ]);
    expect(effectsOf(positive.rows)).toEqual(['problem', 'problem']);
    expect(problemsOf(positive.rows)[0]).toContain('nothing tells money in from money out');
    expect(positive.rows[0]?.findings[0]?.field).toBe('flowType');
    // Beside rows that name one, a sign alone says too little.
    const mixed = await ops.read([
      amount('2024-01-31', '100.00', OUT),
      amount('2024-02-29', '-40.00'),
    ]);
    expect(effectsOf(mixed.rows)).toEqual(['new', 'problem']);
    expect(problemsOf(mixed.rows)).toEqual([
      'Sheet 1 3: The type is missing, and other rows of this sheet have one. Give the type of this amount.',
    ]);
  });

  it('does not count a total beside its parts, and stops at one that does not add up', async () => {
    const of = (amount: string): GivenRow =>
      flow({
        date: '2024-01-31',
        investmentNumber: 'SB-001',
        contribution: '100.00',
        distribution: '30.00',
        amount,
      });
    const staged = await ops.read([of('-70.00')]);
    expect(codesOf(staged.rows[0])).toEqual(['amount_is_total']);
    expect(problemsOf((await ops.read([of('130.00')])).rows)).toEqual([]);
    expect(problemsOf((await ops.read([of('75.00')])).rows)).toEqual([
      'Sheet 1 2: The amount, 75, is not the total of the others in the row. Correct one of them, or leave the amount out.',
    ]);
  });

  it('records nothing for a row of zeros, and says so', async () => {
    const before = await countOf(h, 'mon.cash_flow');
    const staged = await takeAndApprove(ops, [
      flow({ date: '2021-01-31', investmentNumber: 'SB-002', flowType: OUT, amount: '0.00' }),
    ]);
    expect(effectsOf(staged.rows)).toEqual(['unchanged']);
    expect(codesOf(staged.rows[0])).toEqual(['no_amount']);
    expect(await countOf(h, 'mon.cash_flow')).toBe(before);
    // And a day on which nothing moved is not the day an investment began.
    expect((await page('SB-002')).entryDate).toBe('2025-03-31');
  });
});

describe('the same money twice', () => {
  const twice = (n: number): GivenRow[] =>
    Array.from({ length: n }, () =>
      flow({
        date: '2025-02-14',
        investmentNumber: 'SB-001',
        flowType: IN,
        amount: '250000.00',
      }),
    );

  it('is two flows in one file, pointed out, and as many on record when it comes again', async () => {
    const staged = await takeAndApprove(ops, twice(2));
    expect(staged.counts.new).toBe(2);
    expect(codesOf(staged.rows[0])).toEqual([]);
    expect(saysOf(staged.rows[1], 'same_flow')).toBe(
      'Row 2 gives the same flow, and both are counted. Reject one of the two if it is the same money.',
    );
    const again = await ops.read(twice(3));
    expect(effectsOf(again.rows)).toEqual(['unchanged', 'unchanged', 'new']);
    expect(saysOf(again.rows[2], 'same_flow')).toBeDefined();
  });

  it('is asked about when a flow on record reads like a slip of this one', async () => {
    const reading = await ops.read([
      // The same amount two days later, and the same day with another amount.
      flow({ date: '2024-03-17', investmentNumber: 'SB-001', flowType: IN, amount: '1500000.00' }),
      flow({ date: '2022-05-31', investmentNumber: 'SB-001', flowType: OUT, amount: '9900000.00' }),
      flow({ date: '2022-06-30', investmentNumber: 'SB-001', flowType: FEE, amount: '25000.00' }),
    ]);
    expect(effectsOf(reading.rows)).toEqual(['new', 'new', 'unchanged']);
    expect(saysOf(reading.rows[0], 'same_money')).toBe(
      'On record for Mar 15, 2024: distribution, 1,500,000. If this is the same money, keep one of the two, because both count.',
    );
    expect(saysOf(reading.rows[1], 'same_money')).toContain(
      'May 31, 2022: contribution, 10,000,000',
    );
  });
});

describe('which investment or fund a flow belongs to', () => {
  it('is the commitment, for a flow of a fund', async () => {
    await takeAndApprove(ops, [
      flow({ date: '2023-03-31', fund: FUND_FOUR, flowType: OUT, amount: '8000000.00' }),
      // Many ledgers list a fund in the column of the investments.
      flow({
        date: '2024-12-31',
        company: FUND_FOUR,
        vehicle: PROGRAM,
        flowType: 'flow_type.recallable',
        amount: '500000.00',
      }),
      flow({ date: '2023-04-28', fund: CLIENT_FUND, flowType: OUT, amount: '1000000.00' }),
      flow({
        date: '2023-05-31',
        fund: CLIENT_FUND,
        vehicle: PROGRAM,
        client: CLIENT,
        flowType: OUT,
        amount: '2000000.00',
      }),
    ]);
    expect(await kept({ fund: FUND_FOUR })).toEqual([
      '2023-03-31 contribution -8000000.00',
      '2024-12-31 recallable 500000.00',
    ]);
    expect(await kept({ fund: CLIENT_FUND })).toHaveLength(2);
    const rows = commitmentList.parse(
      (await h.http().get('/api/v1/commitments').set('authorization', h.as('ops.one')).expect(200))
        .body,
    ).items;
    expect(rows.find((row) => row.sponsorFundName === FUND_FOUR)).toMatchObject({
      called: '8000000',
      distributed: '500000',
      unfunded: '12500000',
    });
  });

  it('is the asset, for a flow that names its continuation fund', async () => {
    const staged = await takeAndApprove(ops, [
      flow({ date: '2023-12-15', fund: CONTINUATION_FUND, flowType: OUT, amount: '30000000.00' }),
    ]);
    expect(saysOf(staged.rows[0], 'read_as_investment')).toContain('Trial Birch Clinics');
    expect(await kept({ number: 'SB-005' })).toEqual(['2023-12-15 contribution -30000000.00']);
    // A co-investment is not its sponsor's fund: which of the two is meant is asked.
    expect(await wrong({ fund: FUND_THREE, flowType: OUT, amount: '1.00' })).toEqual([
      `Sheet 1 2: No commitment to ${FUND_THREE} is on record. Trial Cedar Holdings in ${CO_INVEST} is held through it: if this is about that investment, name the company or its number.`,
    ]);
  });

  it('is the company when a row names it beside the fund, and the fund when the vehicle holds no such company', async () => {
    const reading = await ops.read([
      flow({
        date: '2024-05-31',
        company: 'Trial Cedar Holdings',
        fund: FUND_THREE,
        vehicle: CO_INVEST,
        flowType: OUT,
        amount: '5.00',
      }),
      flow({
        date: '2024-05-31',
        company: 'Trial Cedar Holdings',
        fund: 'Some Other Fund',
        vehicle: CO_INVEST,
        flowType: OUT,
        amount: '6.00',
      }),
      flow({
        date: '2024-05-31',
        company: 'A company the fund bought',
        fund: FUND_FOUR,
        vehicle: PROGRAM,
        flowType: OUT,
        amount: '7.00',
      }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.opens).toEqual([]);
    expect(reading.rows.map((row) => row.links.at(-1)?.party)).toEqual([
      'investment',
      'investment',
      'commitment',
    ]);
    expect(codesOf(reading.rows[0])).toEqual([]);
    expect(codesOf(reading.rows[1])).toEqual(['fund_differs']);
    expect(saysOf(reading.rows[2], 'read_as_fund')).toContain(`the commitment to ${FUND_FOUR}`);
  });

  it('is found without the vehicle when only one holds it, and asked when several do', async () => {
    const reading = await ops.read([
      flow({ date: '2024-05-31', company: 'Trial Cedar Holdings', flowType: OUT, amount: '5.00' }),
      flow({ date: '2024-05-31', company: 'Trial Fern Logistics', flowType: OUT, amount: '5.00' }),
    ]);
    expect(reading.rows[0]?.values.vehicle).toBe(CO_INVEST);
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 3: Trial Fern Logistics is held by ${CO_INVEST} and ${CO_INVEST_TWO}. Say which vehicle this is for.`,
    ]);
  });

  it('is said to be missing when nothing on record goes by the name', async () => {
    const some = { flowType: OUT, amount: '1.00' };
    expect(await wrong({ ...some, company: 'Placeholder Widgets', vehicle: CO_INVEST })).toEqual([
      `Sheet 1 2: Placeholder Widgets is not on record as an investment of ${CO_INVEST}. Add it as a holding first, or put the holding in the same file.`,
    ]);
    expect(await wrong({ ...some, investmentNumber: 'SB-999' })).toEqual([
      'Sheet 1 2: Investment number SB-999 is not on record. Correct it, or add the investment as a holding first.',
    ]);
    expect(await wrong({ ...some, investmentNumber: 'SB-001', fund: FUND_FOUR })).toEqual([
      `Sheet 1 2: Investment number SB-001 is Trial Cedar Holdings in ${CO_INVEST}, not ${FUND_FOUR}. Correct the number or the name.`,
    ]);
    expect(
      await wrong({ ...some, fund: FUND_FOUR, vehicle: PROGRAM, client: 'Example Pension Plan' }),
    ).toEqual([
      `Sheet 1 2: No commitment to ${FUND_FOUR} for ${CLIENT} through ${PROGRAM} is on record. Add it as a fund commitment first, or put it in the same file.`,
    ]);
    // A name close to a fund's is asked about as the fund, in whichever column it stands. One that
    // differs only by its legal form is that fund.
    expect(
      await wrong({ ...some, company: 'Example Growth Partner IV', vehicle: PROGRAM }),
    ).toEqual([
      `Sheet 1 2: "Example Growth Partner IV" is close to ${FUND_FOUR}. Say whether it is the same fund or a new one.`,
    ]);
    expect(
      await wrong({ ...some, company: 'Example Growth Partners IV, L.P.', vehicle: PROGRAM }),
    ).toEqual([]);
    // None of these opened anything on the way.
    expect(await countOf(h, 'core.portfolio_company')).toBe(5);
  });

  it('keeps the flow of one client for the vehicle as a whole, and says so', async () => {
    const reading = await ops.read([
      flow({
        date: '2024-05-31',
        investmentNumber: 'SB-001',
        client: 'A client nobody has added',
        flowType: OUT,
        amount: '5.00',
      }),
    ]);
    expect(codesOf(reading.rows[0])).toEqual(['client_not_kept']);
    expect(reading.opens).toEqual([]);
  });

  it('is an investment the same file adds, once that row is taken in with it', async () => {
    const staged = await ops.take([
      flow({
        date: '2024-10-31',
        company: 'Sample Reef Dental',
        vehicle: CO_INVEST,
        flowType: OUT,
        amount: '3000000.00',
      }),
      {
        kind: 'holding',
        sheet: 'Holdings',
        values: {
          company: 'Sample Reef Dental',
          vehicle: CO_INVEST,
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.co_invest_equity',
          asOf: '2025-03-31',
          value: '3100000.00',
        },
      },
    ]);
    expect(problemsOf(staged.rows)).toEqual([]);
    const refused = problemDetails.parse(
      (
        await ops
          .post(`files/${staged.id}/commands`, {
            command: 'approve',
            rowIds: [staged.rows.find((row) => row.kind === 'cash_flow')?.id],
          })
          .expect(422)
      ).body,
    );
    expect(refused.detail).toContain('Row 2 of Holdings opens Sample Reef Dental');
    await ops.command(staged.id, { command: 'approve' });
    // Nobody gives a date for it: it began on the earliest one known, the day the money left.
    const [added] = (await ops.records('holding', '?q=reef')).items;
    expect((await page(added?.values.investmentNumber ?? '')).entryDate).toBe('2024-10-31');
    // The form leaves the date open: that one is only the first known.
    expect(added?.values.entryDate).toBeNull();
  });
});

describe('when an investment began', () => {
  it('moves back to the first flow while nobody has stated a date', async () => {
    const staged = await takeAndApprove(ops, [
      flow({ date: '2024-08-30', investmentNumber: 'SB-002', flowType: OUT, amount: '100.00' }),
      flow({ date: '2024-04-30', investmentNumber: 'SB-002', flowType: OUT, amount: '200.00' }),
    ]);
    expect(changesOf(staged.rows[1])).toEqual(['Investment date: 2025-03-31 to 2024-04-30']);
    expect(effectsOf(staged.rows)).toEqual(['new', 'new']);
    expect((await page('SB-002')).entryDate).toBe('2024-04-30');
  });

  it('follows the first flow when that is put right, also once the investment has ended', async () => {
    const mills = { investmentNumber: 'SB-060', company: 'Trial Gull Mills', vehicle: CO_INVEST };
    const paid = (date: string): GivenRow =>
      flow({ date, investmentNumber: 'SB-060', flowType: OUT, amount: '100.00' });
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          ...mills,
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.co_invest_equity',
          exitDate: '2025-04-30',
          asOf: '2025-03-31',
          cost: '200.00',
        },
      },
      paid('2023-01-31'),
      paid('2023-06-30'),
    ]);
    expect((await page('SB-060')).entryDate).toBe('2023-01-31');
    const [first] = await flowsListed('SB-060');
    const saved = await ops.enter({
      kind: 'cash_flow',
      recordId: first?.id ?? '',
      values: { date: '2023-02-28' },
    });
    expect(changesOf(saved.rows[0])).toContain('Investment date: 2023-01-31 to 2023-02-28');
    expect((await page('SB-060')).entryDate).toBe('2023-02-28');
  });

  it('is not moved by a flow before a stated date, which is pointed out', async () => {
    const reading = await ops.read([
      flow({ date: '2022-05-02', investmentNumber: 'SB-001', flowType: OUT, amount: '1.00' }),
      flow({ date: '2099-01-31', investmentNumber: 'SB-001', flowType: OUT, amount: '2.00' }),
    ]);
    expect(saysOf(reading.rows[0], 'before_it_began')).toBe(
      'May 2, 2022 is before the investment date, May 31, 2022. Check the two dates.',
    );
    expect(codesOf(reading.rows[1])).toContain('date_ahead');
    expect(reading.rows[0]?.changes).toEqual([]);
  });
});

describe('the form of a cash flow', () => {
  const edit = (recordId: string | undefined, values: BookValues): BookEntryBody => ({
    kind: 'cash_flow',
    recordId: recordId ?? '',
    values,
  });
  const refused = async (body: BookEntryBody, status = 400) =>
    problemDetails.parse((await ops.post('entries', body).expect(status)).body);

  it('adds a flow, turned to the sign of its type', async () => {
    const saved = await ops.enter({
      kind: 'cash_flow',
      values: {
        date: '2025-05-30',
        fund: FUND_FOUR,
        vehicle: PROGRAM,
        flowType: OUT,
        amount: '-1250000.50',
        note: 'Second call',
      },
    });
    expect(saved.rows[0]).toMatchObject({ status: 'promoted', effect: 'new' });
    expect(saved.rows[0]?.findings).toEqual([]);
    const [listed] = (await flowsListed(FUND_FOUR)).slice(-1);
    expect(saved.rows[0]?.recordId).toBe(listed?.id);
    expect(listed).toMatchObject({
      title: `${FUND_FOUR} for ${PROGRAM}, Contribution, May 30, 2025`,
      source: 'Entered in the Cash flow form',
      values: {
        date: '2025-05-30',
        company: null,
        fund: FUND_FOUR,
        vehicle: PROGRAM,
        client: null,
        flowType: OUT,
        amount: '1250000.50',
        currency: 'USD',
        note: 'Second call',
      },
    });
    expect((await eventsOf(h, listed?.id))[0]?.details).toMatchObject({ note: 'Second call' });
  });

  it('shows the note of the row it came from, and changes it by the row of its form', async () => {
    await takeAndApprove(ops, [
      flow({
        date: '2025-06-10',
        investmentNumber: 'SB-001',
        contribution: '40000.00',
        fee: '500.00',
        note: 'Ledger.xlsx, row 212',
      }),
    ]);
    const ofDay = async (): Promise<BookRecord[]> =>
      (await flowsListed('SB-001'))
        .filter(({ values }) => values.date === '2025-06-10')
        .sort((a, b) => (a.values.flowType ?? '').localeCompare(b.values.flowType ?? ''));
    // One row of the ledger gave both, and both show what it says.
    expect((await ofDay()).map(({ values }) => [values.flowType, values.note])).toEqual([
      [OUT, 'Ledger.xlsx, row 212'],
      [FEE, 'Ledger.xlsx, row 212'],
    ]);
    const [paid] = await ofDay();
    const from = paid?.source;
    const edit = (values: BookValues): Promise<BookFile> =>
      ops.enter({ kind: 'cash_flow', recordId: paid?.id ?? '', values });
    const noted = await edit({ note: 'Call 3' });
    expect(changesOf(noted.rows[0])).toEqual(['Note: Ledger.xlsx, row 212 to Call 3']);
    expect(effectsOf(noted.rows)).toEqual(['changed']);
    // The figure still says where it came from: only its note was given anew.
    expect((await ofDay()).map(({ values, source }) => [values.note, source])).toEqual([
      ['Call 3', from],
      ['Ledger.xlsx, row 212', from],
    ]);
    expect((await eventsOf(h, paid?.id)).at(-1)).toMatchObject({
      action: 'cash_flow.update',
      details: { note: { before: 'Ledger.xlsx, row 212', after: 'Call 3' } },
    });
    // A correction of something else keeps it, and a form that empties it takes it off.
    await edit({ amount: '41000.00' });
    expect((await ofDay())[0]?.values).toMatchObject({ amount: '41000.00', note: 'Call 3' });
    await edit({ note: null });
    expect((await ofDay())[0]?.values.note).toBeNull();
    expect(effectsOf((await edit({ note: null })).rows)).toEqual(['unchanged']);
  });

  it('says beside each field what a new flow lacks', async () => {
    const asked = await refused({
      kind: 'cash_flow',
      values: { date: '2025-05-30', investmentNumber: 'SB-001', amount: '100.00' },
    });
    expect(asked.errors).toEqual([
      { path: 'values.flowType', message: expect.stringContaining('Give the type') as string },
    ]);
  });

  it('corrects the date, the type and the amount of one on record, each before and after', async () => {
    const [first] = await flowsListed('SB-002');
    const saved = await ops.enter(
      edit(first?.id, { date: '2024-05-01', amount: '210.00', flowType: FEE }),
    );
    expect(changesOf(saved.rows[0])).toEqual([
      'Date: 2024-04-30 to 2024-05-01',
      `Type: ${OUT} to ${FEE}`,
      'Amount: 200.00 to 210.00',
      'Investment date: 2024-04-30 to 2024-05-01',
    ]);
    // Only the last one follows from another: the person said the other three.
    expect(saved.rows[0]?.changes.map(({ derived }) => derived)).toEqual([
      undefined,
      undefined,
      undefined,
      true,
    ]);
    expect(await kept({ number: 'SB-002' })).toEqual([
      '2024-05-01 fee -210.00',
      '2024-08-30 contribution -100.00',
    ]);
    // The date it began was the date of this flow, so it moves with it. Nobody gave a date, so the
    // page shows the day of the first payment, a fee as well (docs/08 rule 18.8).
    expect(await began('SB-002')).toBe('2024-05-01');
    expect((await page('SB-002')).entryDate).toBe('2024-05-01');
    const events = await eventsOf(h, first?.id);
    expect(events.at(-1)).toMatchObject({
      action: 'cash_flow.update',
      details: {
        date: { before: '2024-04-30', after: '2024-05-01' },
        amount: { before: '-200.00', after: '-210.00' },
      },
    });
    const same = await ops.enter(edit(first?.id, { amount: '210.00' }));
    expect(effectsOf(same.rows)).toEqual(['unchanged']);
  });

  it('moves a flow to the investment it belongs to', async () => {
    const [first] = await flowsListed('SB-002');
    const saved = await ops.enter(
      edit(first?.id, { company: 'Trial Birch Clinics', vehicle: CONTINUATION }),
    );
    expect(changesOf(saved.rows[0])).toEqual([
      'Investment number: SB-002 to SB-005',
      'Company: Sample Harbor Foods to Trial Birch Clinics',
      `Sponsor fund: none to ${CONTINUATION_FUND}`,
      `Vehicle: ${CO_INVEST} to ${CONTINUATION}`,
      `Investment date of Sample Harbor Foods in ${CO_INVEST}: 2024-05-01 to 2024-08-30`,
    ]);
    expect(await kept({ number: 'SB-005' })).toContain('2024-05-01 fee -210.00');
    expect(await kept({ number: 'SB-002' })).toEqual(['2024-08-30 contribution -100.00']);
    // Back by its number alone.
    await ops.enter(edit(first?.id, { investmentNumber: 'SB-002' }));
    expect(await kept({ number: 'SB-002' })).toHaveLength(2);
  });

  it('takes a flow out when its amount is set to zero', async () => {
    const [first] = await flowsListed('SB-002');
    const saved = await ops.enter(edit(first?.id, { amount: '0' }));
    expect(changesOf(saved.rows[0])[0]).toBe('Amount: 210.00 to 0.00');
    expect(saysOf(saved.rows[0], 'flow_taken_out')).toBeDefined();
    expect(await kept({ number: 'SB-002' })).toEqual(['2024-08-30 contribution -100.00']);
    expect((await eventsOf(h, first?.id)).at(-1)?.action).toBe('cash_flow.supersede');
    await ops.post('entries', edit(first?.id, { amount: '5.00' })).expect(404);
  });

  it('keeps a type that is emptied, and refuses two flows in one', async () => {
    const [first] = await flowsListed('SB-002');
    const kept_ = await ops.enter(edit(first?.id, { flowType: null, amount: '120.00' }));
    expect(changesOf(kept_.rows[0])).toEqual(['Amount: 100.00 to 120.00']);
    expect(codesOf(kept_.rows[0])).toEqual(['type_kept']);
    const asked = await refused(edit(first?.id, { contribution: '100.00', fee: '20.00' }));
    expect(asked.detail).toContain('one flow');
  });

  it('asks which of two amounts a form means, and says when its type is not the one', async () => {
    const [first] = await flowsListed('SB-002');
    const asked = await refused(edit(first?.id, { amount: '130.00', contribution: '120.00' }));
    expect(asked.detail).toBe(
      'The amount, 130, is not the total of the others in the row. Correct one of them, or leave the amount out.',
    );
    const saved = await ops.enter(
      edit(first?.id, { flowType: 'flow_type.fee', contribution: '125.00' }),
    );
    expect(changesOf(saved.rows[0])).toEqual(['Amount: 120.00 to 125.00']);
    expect(saysOf(saved.rows[0], 'type_differs')).toBe(
      'The type says fee, and the amount stands under contribution: it is kept as that.',
    );
    await ops.enter(edit(first?.id, { amount: '120.00' }));
  });

  it('warns that a notice keeps its own amount when the flow it booked is changed', async () => {
    const [first] = await flowsListed('SB-005');
    await h.runtime.db.query(
      `insert into mon.capital_notice (id, notice_type, vehicle_id, investment_id, issue_date, due_date, amount, state)
       select 'aaaaaaaa-0000-4000-8000-00000000000a', 'notice_type.capital_call', i.vehicle_id, i.id, '2023-12-01', '2023-12-15', 30000000, 'Reconciled'
         from core.investment i where i.investment_number = 'SB-005'`,
      [],
    );
    await h.runtime.db.query('update mon.cash_flow set source_notice_id = $1 where id = $2', [
      'aaaaaaaa-0000-4000-8000-00000000000a',
      first?.id,
    ]);
    const saved = await ops.enter(edit(first?.id, { amount: '30000001.00' }));
    expect(codesOf(saved.rows[0])).toEqual(['from_notice']);
  });
});

describe('a ledger that comes back corrected', () => {
  const RECALLABLE = 'flow_type.recallable';
  const reef = `Trial Kelp Marine in ${CO_INVEST}`;
  const of = (
    date: string,
    flowType: string,
    amount: string,
    number = 'SB-070',
    sheet?: string,
  ): GivenRow => flow({ date, investmentNumber: number, flowType, amount }, sheet);
  const first = [
    of('2023-01-31', OUT, '4000000.00'),
    of('2023-07-31', FEE, '20000.00'),
    of('2024-03-15', IN, '600000.00'),
    of('2024-11-29', OUT, '750000.00'),
    of('2023-01-31', OUT, '9000000.00', 'SB-071'),
  ];
  const [paid, fee, received, followOn, other] = first as [
    GivenRow,
    GivenRow,
    GivenRow,
    GivenRow,
    GivenRow,
  ];
  const LEFT = 'left_out_of_sheet';

  beforeAll(async () => {
    await takeAndApprove(ops, [
      ...['Trial Kelp Marine', 'Sample Kelp Foods'].map((company, i): GivenRow => ({
        kind: 'holding',
        values: {
          investmentNumber: `SB-07${i}`,
          company,
          vehicle: CO_INVEST,
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.co_invest_equity',
          entryDate: '2023-01-31',
          asOf: '2025-03-31',
          cost: '1.00',
        },
      })),
      ...first,
    ]);
  });

  it('asks about a flow whose type is put right, because both would count', async () => {
    const { rows } = await ops.read([
      paid,
      of('2023-07-31', 'flow_type.expense', '20000.00'),
      of('2024-03-15', RECALLABLE, '600000.00'),
      followOn,
    ]);
    expect(effectsOf(rows)).toEqual(['unchanged', 'new', 'new', 'unchanged']);
    expect(saysOf(rows[1], 'same_money')).toBe(
      'On record for Jul 31, 2023: fee, 20,000. If this is the same money, keep one of the two, because both count.',
    );
    expect(saysOf(rows[2], 'same_money')).toContain('Mar 15, 2024: distribution, 600,000');
  });

  it('asks about a flow that is moved to another investment', async () => {
    const { rows } = await ops.read([
      paid,
      fee,
      of('2024-03-15', IN, '600000.00', 'SB-071'),
      followOn,
      other,
    ]);
    expect(effectsOf(rows)).toEqual(['unchanged', 'unchanged', 'new', 'unchanged', 'unchanged']);
    expect(saysOf(rows[2], 'same_money')).toBe(
      `On record for Mar 15, 2024 under ${reef}: distribution, 600,000. If this is the same money, keep one of the two, because both count.`,
    );
    // Two investments may well pay the same amount on one day: with a row for each, nothing is asked.
    const both = await ops.read([...first, of('2024-03-15', IN, '600000.00', 'SB-071')]);
    expect(both.rows.flatMap(codesOf)).toEqual([]);
  });

  it('asks about it too when nothing else of the investment it stood under is in the file', async () => {
    const moved = of('2024-03-15', IN, '600000.00', 'SB-071');
    const { rows } = await ops.read([other, moved]);
    expect(saysOf(rows[1], 'same_money')).toContain(`Mar 15, 2024 under ${reef}: distribution`);
    // What another vehicle received is not in a file that says nothing of that vehicle.
    const elsewhere = await ops.read([of('2024-03-15', IN, '600000.00', 'SB-004')]);
    expect(elsewhere.rows.flatMap(codesOf)).toEqual([]);
    // What one investment paid out may well be put into another the same day: both count.
    const rolled = await ops.read([of('2024-03-15', OUT, '600000.00', 'SB-071')]);
    expect(rolled.rows.flatMap(codesOf)).toEqual([]);
  });

  it('asks about the first and the last flow it gives, when their day is put right by weeks', async () => {
    const late = await ops.read([of('2023-03-15', OUT, '4000000.00'), fee, received, followOn]);
    expect(saysOf(late.rows[0], 'same_money')).toContain('Jan 31, 2023: contribution, 4,000,000');
    const early = await ops.read([paid, fee, received, of('2024-10-15', OUT, '750000.00')]);
    expect(saysOf(early.rows[3], 'same_money')).toContain('Nov 29, 2024: contribution, 750,000');
    // The fee of another year, in a ledger of that year alone, is another fee.
    const [next] = (await ops.read([of('2024-07-31', FEE, '20000.00')])).rows;
    expect(codesOf(next)).toEqual([]);
  });

  it('says which flow on record it does not give any more', async () => {
    // The follow-on is put right by a month and by its amount, and the fee is gone.
    const { rows } = await ops.read([
      paid,
      received,
      of('2024-12-31', OUT, '700000.00'),
      of('2025-01-31', FEE, '1.00'),
      other,
    ]);
    expect(rows.map(codesOf)).toEqual([[], [], [], [LEFT], []]);
    expect(saysOf(rows[3], LEFT)).toBe(
      `The record has 2 flows of ${reef} that this sheet does not give: fee, 20,000, Jul 31, 2023; contribution, 750,000, Nov 29, 2024. They still count, which is right if this sheet only adds what was missing. If the ledger was corrected, correct them in their form, or set their amount to zero to take them out.`,
    );
    // A ledger of one quarter, or of calls alone, says nothing of the others.
    const later = await ops.read([
      of('2025-04-30', IN, '5.00'),
      of('2025-05-30', OUT, '6.00'),
      of('2025-06-13', FEE, '7.00'),
    ]);
    expect(later.rows.flatMap(codesOf)).toEqual([]);
    expect((await ops.read([paid, followOn, other])).rows.flatMap(codesOf)).toEqual([]);
  });

  it('leaves the flow on record to the row that reads well, whichever comes first', async () => {
    const { rows } = await ops.read([
      of('2023-01-31', OUT, '-4000000.00'),
      paid,
      followOn,
      other,
      received,
    ]);
    expect(effectsOf(rows)).toEqual([
      'problem',
      'unchanged',
      'unchanged',
      'unchanged',
      'unchanged',
    ]);
  });

  it('asks about a flow that somebody took out, when a file gives it again', async () => {
    const [fees] = (await flowsListed('SB-070')).filter((f) => f.values.flowType === FEE);
    await ops.enter({ kind: 'cash_flow', recordId: fees?.id ?? '', values: { amount: '0' } });
    const { rows } = await ops.read(first);
    expect(effectsOf(rows)).toEqual(['unchanged', 'new', 'unchanged', 'unchanged', 'unchanged']);
    expect(saysOf(rows[1], 'taken_out')).toBe(
      'This flow was on record and somebody took it out. Reject this row if it is not to count again.',
    );
    expect(rows.map(codesOf)).toEqual([[], ['taken_out'], [], [], []]);
  });

  it('is shown again when another file wrote the same money meanwhile', async () => {
    const [mine, theirs] = [
      await ops.take([of('2025-02-14', IN, '80000.00')]),
      await ops.take([of('2025-02-17', IN, '80000.00')]),
    ];
    expect(codesOf(theirs.rows[0])).toEqual([]);
    await ops.command(mine.id, { command: 'approve' });
    const refusal = problemDetails.parse(
      (await ops.post(`files/${theirs.id}/commands`, { command: 'approve' }).expect(422)).body,
    );
    expect(refusal.detail).toContain('has changed since the file was read');
    const again = await ops.file(theirs.id);
    expect(saysOf(again.rows[0], 'same_money')).toContain('Feb 14, 2025: distribution, 80,000');
    // Told of it, the person decides.
    await ops.command(theirs.id, { command: 'approve' });
    expect(await kept({ number: 'SB-070' })).toHaveLength(5);
  });
});
