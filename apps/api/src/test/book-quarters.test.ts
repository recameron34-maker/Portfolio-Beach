import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { investmentPerformance, problemDetails } from '@pb/contracts';
import type { BookRow, BookValues, InvestmentPerformance } from '@pb/contracts';
import {
  CONTINUATION,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  changesOf,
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
 * What a company itself reports for a quarter (decision 0041, D6): it belongs to the company, so
 * it is recorded for every vehicle that holds it, through the one promotion quarters are written
 * by, and never over the quarter an investment is measured from.
 */

let h: Harness;
let ops: BookAs;
let head: BookAs;

const LENDER = 'Placeholder Private Credit I';
const QUARRY = 'Sample Quarry Supplies';
const FERN = 'Trial Fern Logistics';
const BIRCH = 'Trial Birch Clinics';

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  head = bookAs(h, 'head.one');
  const loan = (investmentNumber: string, company: string): GivenRow => ({
    kind: 'holding',
    values: {
      investmentNumber,
      company,
      vehicle: LENDER,
      sponsor: 'Placeholder Capital',
      dealType: 'deal_type.private_credit',
      entryDate: '2024-01-31',
      asOf: '2025-03-31',
      cost: '7000000.00',
    },
  });
  await takeAndApprove(ops, [
    ...smallBook,
    { kind: 'vehicle', values: { vehicle: LENDER, vehicleType: 'vehicle_type.private_credit' } },
    loan('SB-006', QUARRY),
    loan('SB-007', BIRCH),
  ]);
});
afterAll(async () => {
  await h.close();
});

const quarter = (values: BookValues): GivenRow => ({ kind: 'quarter', values });
const Q1 = {
  company: FERN,
  periodEnd: '2025-03-31',
  revenueLtm: '80000000.00',
  ebitdaLtm: '16000000.00',
  ev: '176000000.00',
  netDebt: '64000000.00',
  cash: '3000000.00',
  totalEquity: '112000000.00',
  commentary: 'Volumes held up in the north.',
};

const codesOf = (row: BookRow | undefined): string[] => (row?.findings ?? []).map((f) => f.code);
const saysOf = (row: BookRow | undefined, code: string): string | undefined =>
  row?.findings.find((f) => f.code === code)?.message;
const idOf = async (number: string): Promise<string> =>
  (await ops.records('holding', `?q=${number}`)).items[0]?.id ?? '';
/** The company's quarters of an investment, as its page shows them. */
const quartersOf = async (number: string): Promise<InvestmentPerformance['quarters']> =>
  investmentPerformance.parse(
    (
      await h
        .http()
        .get(`/api/v1/investments/${await idOf(number)}/performance`)
        .set('authorization', h.as('ops.one'))
        .expect(200)
    ).body,
  ).quarters;
const listed = async (q: string) =>
  (await ops.records('quarter', `?q=${encodeURIComponent(q)}`)).items;

describe('a quarter of a company', () => {
  it('is recorded for every vehicle that holds it, and each investment page shows it', async () => {
    const reading = await ops.read([quarter(Q1)]);
    expect(problemsOf(reading.rows)).toEqual([]);
    const [row] = reading.rows;
    expect(row).toMatchObject({ title: `${FERN}, Mar 31, 2025`, effect: 'new', changes: [] });
    expect(row?.links.map((link) => `${link.party}: ${link.recordName ?? 'none'}`)).toEqual([
      `company: ${FERN}`,
      `vehicle: ${CO_INVEST}`,
      `investment: SB-003 ${FERN} in ${CO_INVEST}`,
      `vehicle: ${CO_INVEST_TWO}`,
      `investment: SB-004 ${FERN} in ${CO_INVEST_TWO}`,
    ]);
    expect(saysOf(row, 'every_holder')).toBe(
      `This is about the company, so it is recorded for each vehicle that holds it: ${CO_INVEST} and ${CO_INVEST_TWO}.`,
    );
    await takeAndApprove(ops, [quarter(Q1)]);
    for (const number of ['SB-003', 'SB-004'])
      expect(await quartersOf(number)).toEqual([
        expect.objectContaining({
          periodEnd: '2025-03-31',
          status: 'record_status.approved',
          isEntrySnapshot: false,
          revenueLtm: '80000000.00',
          ebitdaLtm: '16000000.00',
          ev: '176000000.00',
          netDebt: '64000000.00',
          cash: '3000000.00',
          totalEquity: '112000000.00',
          evToEbitda: '11',
          netDebtToEbitda: '4',
          ebitdaMargin: '0.2',
        }),
      ]);
    // The same file again says nothing new.
    expect(effectsOf((await ops.read([quarter(Q1)])).rows)).toEqual(['unchanged']);
  });

  it('is listed for each of them, with its audit trail', async () => {
    const [one, two] = await listed('fern');
    expect(one).toMatchObject({
      title: `${FERN} in ${CO_INVEST}, Mar 31, 2025`,
      source: 'holdings.xlsx, row 2 of Sheet 1',
      values: { ...Q1, investmentNumber: 'SB-003', vehicle: CO_INVEST, currency: 'USD' },
    });
    expect(two?.values).toMatchObject({ investmentNumber: 'SB-004', vehicle: CO_INVEST_TWO });
    const events = await eventsOf(h, one?.id);
    expect(events.map((e) => e.action)).toEqual(['quarterly_performance.promote']);
    expect(events[0]).toMatchObject({
      reason: 'taken in from holdings.xlsx',
      details: {
        about: `${FERN} in ${CO_INVEST}`,
        periodEnd: '2025-03-31',
        before: { revenueLtm: null, ebitdaLtm: null },
        after: { revenueLtm: '80000000.00', ebitdaLtm: '16000000.00' },
        narrative: ['commentary'],
        fileName: 'holdings.xlsx',
        sheet: 'Sheet 1',
        row: 2,
      },
    });
    // What the company said is in the record and its history, not in the trail.
    expect(JSON.stringify(events[0]?.details)).not.toContain('Volumes');
  });

  it('is one investment alone when the row names its vehicle or its number', async () => {
    const at = { periodEnd: '2024-12-31', revenueLtm: '78000000.00' };
    const rows = [
      quarter({ company: FERN, vehicle: CO_INVEST, ...at }),
      quarter({ investmentNumber: 'SB-004', ...at, revenueLtm: '77000000.00' }),
    ];
    const reading = await ops.read(rows);
    expect(reading.rows.map((row) => row.title)).toEqual([
      `${FERN} in ${CO_INVEST}, Dec 31, 2024`,
      `${FERN} in ${CO_INVEST_TWO}, Dec 31, 2024`,
    ]);
    expect(reading.rows.map(codesOf)).toEqual([[], []]);
    await takeAndApprove(ops, rows);
    expect((await quartersOf('SB-003'))[0]).toMatchObject({ revenueLtm: '78000000.00', ev: null });
    expect((await quartersOf('SB-004'))[0]).toMatchObject({ revenueLtm: '77000000.00' });
  });

  it('names the one vehicle that holds the company, when it is one', async () => {
    const [row] = (
      await ops.read([
        quarter({ company: 'Trial Cedar Holdings', periodEnd: '2025-03-31', ev: '90000000.00' }),
      ])
    ).rows;
    expect(row?.values.vehicle).toBe(CO_INVEST);
    expect(codesOf(row)).toEqual(['vehicle_found']);
    expect(row?.title).toBe(`Trial Cedar Holdings in ${CO_INVEST}, Mar 31, 2025`);
  });

  it('changes figure by figure, and leaves alone what the row does not say', async () => {
    const staged = await ops.take([
      quarter({
        company: FERN,
        periodEnd: '2025-03-31',
        revenueLtm: '81000000.00',
        ebitdaLtm: '16000000.00',
      }),
    ]);
    expect(staged.rows[0]?.effect).toBe('changed');
    expect(changesOf(staged.rows[0])).toEqual([
      'Revenue, last twelve months at Mar 31, 2025: 80000000.00 to 81000000.00',
    ]);
    await ops.command(staged.id, { command: 'approve' });
    for (const number of ['SB-003', 'SB-004'])
      expect((await quartersOf(number)).at(-1)).toMatchObject({
        revenueLtm: '81000000.00',
        ebitdaLtm: '16000000.00',
        totalEquity: '112000000.00',
      });
    const last = (await eventsOf(h, (await listed('fern')).at(1)?.id)).at(-1);
    expect(last?.details).toMatchObject({
      before: { revenueLtm: '80000000.00' },
      after: { revenueLtm: '81000000.00' },
    });
    expect((last?.details.after as object | undefined) ?? {}).not.toHaveProperty('ebitdaLtm');
  });

  it('says for which vehicle each change is when they differ, and adds the one that is missing', async () => {
    const at = { company: FERN, revenueLtm: '79000000.00' };
    const [differs] = (await ops.read([quarter({ ...at, periodEnd: '2024-12-31' })])).rows;
    expect(changesOf(differs)).toEqual([
      `Revenue, last twelve months at Dec 31, 2024 for ${CO_INVEST}: 78000000.00 to 79000000.00`,
      `Revenue, last twelve months at Dec 31, 2024 for ${CO_INVEST_TWO}: 77000000.00 to 79000000.00`,
    ]);
    await takeAndApprove(ops, [quarter({ ...at, vehicle: CO_INVEST, periodEnd: '2024-09-30' })]);
    const [rest] = (await ops.read([quarter({ ...at, periodEnd: '2024-09-30' })])).rows;
    // Equal for one vehicle and missing for the other: it is added there, and nothing changes.
    expect(rest).toMatchObject({ effect: 'new', changes: [] });
    expect(saysOf(rest, 'new_for_some')).toBe(
      `It is not on record for ${CO_INVEST_TWO} yet, and is added there.`,
    );
  });
});

describe('the rows of one file', () => {
  it('add up to one quarter when they agree, and stop the later one when they do not', async () => {
    const at = { company: BIRCH, vehicle: CONTINUATION, periodEnd: '2024-12-31' };
    const rows = [
      quarter({ ...at, revenueLtm: '60000000.00', ebitdaLtm: '9000000.00' }),
      quarter({ ...at, revenueLtm: '60000000.00', netDebt: '20000000.00' }),
    ];
    const reading = await ops.read([
      ...rows,
      quarter({ ...at, revenueLtm: '61000000.00' }),
      quarter({ ...at, commentary: 'First words.' }),
      quarter({ ...at, commentary: 'Other words.' }),
    ]);
    expect(effectsOf(reading.rows)).toEqual(['new', 'new', 'problem', 'new', 'new']);
    expect(saysOf(reading.rows[1], 'same_record')).toBe(
      'Row 2 is about the same quarter: the two are kept as one.',
    );
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 4: Row 2 gives another revenue, last twelve months for ${BIRCH} in ${CONTINUATION} at Dec 31, 2024. Correct one of the two.`,
    ]);
    expect(saysOf(reading.rows[4], 'rows_differ')).toBe(
      `Row 5 gives another commentary for ${BIRCH} in ${CONTINUATION} at Dec 31, 2024: that one is kept.`,
    );
    await takeAndApprove(ops, rows);
    expect((await quartersOf('SB-005'))[0]).toMatchObject({
      revenueLtm: '60000000.00',
      ebitdaLtm: '9000000.00',
      netDebt: '20000000.00',
    });
    const [listedOne] = await listed('birch');
    // Each row writes what no other gave, and the trail says which row that was.
    expect(
      (await eventsOf(h, listedOne?.id)).map((e) => [
        e.details.row,
        Object.keys(e.details.after as object).sort(),
      ]),
    ).toEqual([
      [2, ['ebitdaLtm', 'revenueLtm']],
      [3, ['netDebt']],
    ]);
  });

  it('may add the holding and its quarter together', async () => {
    const company = 'Sample Willow Bakeries';
    const given: GivenRow[] = [
      quarter({ company, periodEnd: '2025-03-31', revenueLtm: '12000000.00' }),
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-008',
          company,
          vehicle: CO_INVEST,
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.co_invest_equity',
          asOf: '2025-03-31',
          cost: '2000000.00',
        },
      },
    ];
    const staged = await ops.take(given);
    expect(effectsOf(staged.rows)).toEqual(['new', 'new']);
    // The quarter alone has nothing to stand on yet.
    const alone = problemDetails.parse(
      (
        await ops
          .post(`files/${staged.id}/commands`, {
            command: 'approve',
            rowIds: [staged.rows[0]?.id],
          })
          .expect(422)
      ).body,
    );
    expect(alone.detail).toContain('Approve it with this one, or before it.');
    await ops.command(staged.id, { command: 'approve' });
    expect((await quartersOf('SB-008'))[0]?.revenueLtm).toBe('12000000.00');
  });
});

describe('what stops a quarter', () => {
  it('is a currency the book is not kept in', async () => {
    const reading = await ops.read([
      quarter({ ...Q1, currency: 'EUR' }),
      quarter({ ...Q1, currency: 'USD' }),
    ]);
    expect(effectsOf(reading.rows)[0]).toBe('problem');
    expect(saysOf(reading.rows[0], 'currency')).toBe(
      'This is in EUR. The book holds USD only for now, so the row cannot be taken in yet.',
    );
    expect(codesOf(reading.rows[1])).not.toContain('currency');
  });

  it('is a day that ends no quarter; a few days beside one are read as it', async () => {
    const reading = await ops.read([
      quarter({ company: BIRCH, vehicle: CONTINUATION, periodEnd: '2025-03-28', ev: '1.00' }),
      quarter({ company: BIRCH, vehicle: CONTINUATION, periodEnd: '2025-02-14', ev: '1.00' }),
    ]);
    expect(reading.rows[0]?.values.periodEnd).toBe('2025-03-31');
    expect(saysOf(reading.rows[0], 'quarter_end_taken')).toBe(
      'Mar 28, 2025 is read as the quarter that ends on Mar 31, 2025.',
    );
    expect(problemsOf(reading.rows)).toEqual([
      'Sheet 1 3: Feb 14, 2025 is not the end of a quarter. Give the last day of the quarter the figures are for, such as 2025-03-31.',
    ]);
  });

  it('is a fund commitment, which has no company', async () => {
    const [position] = await h.runtime.db.query<{ number: string }>(
      `select i.investment_number as number
         from core.commitment c join core.investment i on i.id = c.position_id`,
      [],
    );
    const reading = await ops.read([
      quarter({ investmentNumber: position?.number ?? '', periodEnd: '2025-03-31', ev: '1.00' }),
      quarter({ company: FUND_FOUR, vehicle: PROGRAM, periodEnd: '2025-03-31', ev: '1.00' }),
    ]);
    const words = `${FUND_FOUR} for ${PROGRAM} is a commitment to a fund, and a quarter holds the figures of one company. Put in what the fund is worth as a value or a capital account statement.`;
    expect(reading.rows.map((row) => saysOf(row, 'not_a_company'))).toEqual([words, words]);
  });

  it('is a loan: it is left out beside other holders, and said when there is no other', async () => {
    const reading = await ops.read([
      quarter({ company: BIRCH, periodEnd: '2025-03-31', ev: '150000000.00' }),
      quarter({ company: QUARRY, periodEnd: '2025-03-31', ev: '50000000.00' }),
    ]);
    const [birch, quarry] = reading.rows;
    expect(birch).toMatchObject({
      effect: 'new',
      title: `${BIRCH} in ${CONTINUATION}, Mar 31, 2025`,
    });
    expect(saysOf(birch, 'loan_left_out')).toBe(
      `${LENDER} holds ${BIRCH} as a loan, and a loan keeps its own quarters: this one is not recorded there.`,
    );
    expect(problemsOf([quarry!])).toEqual([
      `Sheet 1 3: ${QUARRY} in ${LENDER} is a loan. A loan keeps its own quarters, and they cannot be put in from a file or a form yet.`,
    ]);
  });

  it('is a company nobody holds', async () => {
    const reading = await ops.read([
      quarter({ company: 'Sample Unknown Industries', periodEnd: '2025-03-31', ev: '1.00' }),
      quarter({ company: FERN, vehicle: CONTINUATION, periodEnd: '2025-03-31', ev: '1.00' }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      'Sheet 1 2: No investment in Sample Unknown Industries is on record. Add it as a holding first, or put the holding in the same file.',
      `Sheet 1 3: ${FERN} is not on record as an investment of ${CONTINUATION}. Add it as a holding first, or put the holding in the same file.`,
    ]);
    expect(reading.opens).toEqual([]);
  });

  it('is the quarter an investment is measured from, unless the row agrees with it', async () => {
    await takeAndApprove(ops, [
      quarter({ investmentNumber: 'SB-002', periodEnd: '2024-03-31', ebitdaLtm: '5000000.00' }),
    ]);
    await h.runtime.db.query(
      `update mon.quarterly_performance q set is_entry_snapshot = true
         from core.investment i where i.id = q.investment_id and i.investment_number = 'SB-002'
      returning q.id`,
      [],
    );
    const at = { investmentNumber: 'SB-002', periodEnd: '2024-03-31' };
    const reading = await ops.read([
      quarter({ ...at, ebitdaLtm: '5000000.00' }),
      quarter({ ...at, netDebt: '10000000.00' }),
    ]);
    expect(effectsOf(reading.rows)).toEqual(['unchanged', 'problem']);
    expect(saysOf(reading.rows[1], 'entry_quarter')).toBe(
      'Mar 31, 2024 is the quarter this investment is measured from, and its figures are not changed here. Leave this row out.',
    );
  });

  it('is asked about when the figures cannot be in one unit, or the quarter has not ended', async () => {
    const reading = await ops.read([
      quarter({
        company: BIRCH,
        vehicle: CONTINUATION,
        periodEnd: '2025-03-31',
        revenueLtm: '60000.00',
        ebitdaLtm: '9000000.00',
        ev: '900000000.00',
      }),
      quarter({ company: BIRCH, vehicle: CONTINUATION, periodEnd: '2025-09-30', ev: '1.00' }),
    ]);
    expect(reading.rows.map(codesOf)).toEqual([['margin_high', 'multiple_high'], ['date_ahead']]);
    expect(saysOf(reading.rows[0], 'margin_high')).toBe(
      'EBITDA is 15000.0% of revenue here. Check that the two are in the same unit.',
    );
    expect(saysOf(reading.rows[0], 'multiple_high')).toBe(
      'The enterprise value is 100.0 times EBITDA here. Check that the two are in the same unit.',
    );
  });
});

describe('an investment that has ended', () => {
  it('takes no quarter after its exit while another vehicle still holds the company', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-004',
          company: FERN,
          vehicle: CO_INVEST_TWO,
          asOf: '2025-05-15',
          exitDate: '2025-05-15',
          cost: '4000000.00',
        },
      },
    ]);
    const [after, before] = (
      await ops.read([
        quarter({ company: FERN, periodEnd: '2025-06-30', revenueLtm: '82000000.00' }),
        quarter({ company: FERN, periodEnd: '2024-06-30', revenueLtm: '76000000.00' }),
      ])
    ).rows;
    expect(after?.title).toBe(`${FERN} in ${CO_INVEST}, Jun 30, 2025`);
    expect(codesOf(after)).toEqual(['vehicle_found']);
    expect(codesOf(before)).toEqual(['every_holder']);
  });
});

describe('the form of a quarter', () => {
  it('adds one, for every vehicle or for the one it names', async () => {
    const added = await ops.enter({
      kind: 'quarter',
      values: { company: FERN, periodEnd: '2023-12-31', revenueLtm: '70000000' },
    });
    expect(added.rows[0]).toMatchObject({ effect: 'new', status: 'promoted' });
    expect((await quartersOf('SB-004'))[0]).toMatchObject({
      periodEnd: '2023-12-31',
      revenueLtm: '70000000.00',
    });
    const [first] = await listed(`fern ${CO_INVEST_TWO}`);
    expect(first?.source).toBe('Entered in the Company quarter form');
  });

  it('changes the quarter of one investment, and empties what it sends empty', async () => {
    const [record] = await listed('birch');
    const saved = await ops.enter({
      kind: 'quarter',
      recordId: record?.id ?? '',
      values: { ebitdaLtm: '9100000.00', netDebt: null, commentary: 'Restated by the sponsor.' },
    });
    expect(changesOf(saved.rows[0])).toEqual([
      'EBITDA, last twelve months at Dec 31, 2024: 9000000.00 to 9100000.00',
      'Net debt at Dec 31, 2024: 20000000.00 to none',
      'Commentary at Dec 31, 2024: none to Restated by the sponsor.',
    ]);
    expect((await listed('birch'))[0]?.values).toMatchObject({
      revenueLtm: '60000000.00',
      ebitdaLtm: '9100000.00',
      netDebt: null,
      commentary: 'Restated by the sponsor.',
    });
    // A company held twice is changed where the form is, and nowhere else.
    const [fern] = await listed(`fern ${CO_INVEST_TWO}`);
    await ops.enter({
      kind: 'quarter',
      recordId: fern?.id ?? '',
      values: { company: FERN, vehicle: CO_INVEST_TWO, revenueLtm: '70500000.00' },
    });
    expect((await quartersOf('SB-004'))[0]?.revenueLtm).toBe('70500000.00');
    expect((await quartersOf('SB-003'))[0]?.revenueLtm).toBe('70000000.00');
  });

  it('stays with its investment and its quarter', async () => {
    const [record] = await listed('birch');
    const refused = async (values: BookValues) =>
      problemDetails.parse(
        (
          await head
            .post('entries', { kind: 'quarter', recordId: record?.id ?? '', values })
            .expect(400)
        ).body,
      ).detail;
    expect(await refused({ periodEnd: '2025-03-31' })).toBe(
      'This form is about the quarter at Dec 31, 2024. Add the one at Mar 31, 2025 as a new quarter.',
    );
    expect(await refused({ company: 'Trial Cedar Holdings', vehicle: CO_INVEST })).toBe(
      `This form is about ${BIRCH} in ${CONTINUATION}. Add the one of Trial Cedar Holdings in ${CO_INVEST} as a new quarter.`,
    );
    expect(
      await refused({ revenueLtm: null, ebitdaLtm: null, netDebt: null, commentary: null }),
    ).toContain('Give at least one of: revenue');
  });
});
