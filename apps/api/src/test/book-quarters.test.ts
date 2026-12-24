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
/** What the page of an investment shows of its company. */
const performanceOf = async (number: string): Promise<InvestmentPerformance> =>
  investmentPerformance.parse(
    (
      await h
        .http()
        .get(`/api/v1/investments/${await idOf(number)}/performance`)
        .set('authorization', h.as('ops.one'))
        .expect(200)
    ).body,
  );
const quartersOf = async (number: string): Promise<InvestmentPerformance['quarters']> =>
  (await performanceOf(number)).quarters;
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
  it('is another currency than the quarter on record is in', async () => {
    const reading = await ops.read([
      quarter({ ...Q1, currency: 'EUR' }),
      quarter({ ...Q1, currency: 'USD' }),
    ]);
    expect(effectsOf(reading.rows)[0]).toBe('problem');
    expect(saysOf(reading.rows[0], 'currency')).toBe(
      'This is in EUR, and the quarter at Mar 31, 2025 is on record in USD. Nothing is converted on the way in: give the figures in USD, or put the currency right in the form of that quarter.',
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
      'Mar 31, 2024 is the quarter this investment is measured from. Answer Yes under "At entry" to fill in what its record lacks.',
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

describe('the figures at entry', () => {
  const CEDAR = 'Trial Cedar Holdings';
  const at = { investmentNumber: 'SB-001', periodEnd: '2022-06-30' };
  const atEntry = (values: BookValues): GivenRow => quarter({ ...values, atEntry: 'true' });
  const entryOf = async (number: string): Promise<InvestmentPerformance['entry']> =>
    (await performanceOf(number)).entry;

  it('are a quarter with Yes under "At entry", apart from the quarters after it', async () => {
    const added = await ops.enter({
      kind: 'quarter',
      values: { ...at, revenueLtm: '50000000', ebitdaLtm: '10000000', atEntry: 'true' },
    });
    expect(added.rows[0]).toMatchObject({
      title: `${CEDAR} in ${CO_INVEST}, Jun 30, 2022`,
      effect: 'new',
      status: 'promoted',
    });
    const { entry, quarters } = await performanceOf('SB-001');
    expect(entry).toMatchObject({
      periodEnd: '2022-06-30',
      isEntrySnapshot: true,
      revenueLtm: '50000000.00',
      ebitdaLtm: '10000000.00',
      ev: null,
    });
    expect(quarters).toEqual([]);
    const [record] = await listed('cedar');
    expect(record).toMatchObject({
      source: 'The quarter the investment is measured from',
      values: { atEntry: 'true' },
    });
    expect((await eventsOf(h, record?.id))[0]?.details).toMatchObject({
      before: { revenueLtm: null, isEntrySnapshot: false },
      after: { revenueLtm: '50000000.00', isEntrySnapshot: true },
    });
  });

  it('are filled in where they have a gap, and never written over', async () => {
    const reading = await ops.read([
      atEntry({ ...at, revenueLtm: '50000000.00', ebitdaLtm: '10000000.00' }),
      quarter({ ...at, revenueLtm: '50000000.00' }),
      quarter({ ...at, ev: '95000000.00' }),
      atEntry({ ...at, ev: '95000000.00' }),
      atEntry({ ...at, ev: '95000000.00', ebitdaLtm: '10500000.00' }),
    ]);
    expect(effectsOf(reading.rows.slice(0, 4))).toEqual([
      'unchanged',
      'unchanged',
      'problem',
      'changed',
    ]);
    expect(saysOf(reading.rows[2], 'entry_quarter')).toBe(
      'Jun 30, 2022 is the quarter this investment is measured from. Answer Yes under "At entry" to fill in what its record lacks.',
    );
    expect(changesOf(reading.rows[3])).toEqual([
      'Enterprise value at Jun 30, 2022: none to 95000000.00',
    ]);
    const over = await ops.read([atEntry({ ...at, ev: '95000000.00', ebitdaLtm: '10500000.00' })]);
    expect(problemsOf(over.rows)).toEqual([
      'Sheet 1 2: Jun 30, 2022 is the quarter this investment is measured from. Its figures are not changed here: an approver puts them right in its own form, under Records.',
    ]);
    await takeAndApprove(ops, [atEntry({ ...at, ev: '95000000.00' })]);
    // Its own form fills in the rest without saying again which quarter it is.
    const [record] = await listed('cedar');
    const saved = await ops.enter({
      kind: 'quarter',
      recordId: record?.id ?? '',
      values: { netDebt: '38000000', commentary: 'Figures of the closing statement.' },
    });
    expect(changesOf(saved.rows[0])).toEqual([
      'Net debt at Jun 30, 2022: none to 38000000.00',
      'Commentary at Jun 30, 2022: none to Figures of the closing statement.',
    ]);
    expect(await entryOf('SB-001')).toMatchObject({
      isEntrySnapshot: true,
      revenueLtm: '50000000.00',
      ebitdaLtm: '10000000.00',
      ev: '95000000.00',
      netDebt: '38000000.00',
    });
  });

  it('are put right in their own form, by an approver who says why', async () => {
    const [record] = await listed('cedar');
    const change = { kind: 'quarter', recordId: record?.id ?? '', values: { netDebt: '39000000' } };
    const refused = await ops.post('entries', change).expect(403);
    expect(problemDetails.parse(refused.body).detail).toBe(
      'Row 1 of Company quarter form changes the quarter an investment is measured from. An approver does that, with a reason.',
    );
    const unsaid = await head.post('entries', change).expect(422);
    expect(problemDetails.parse(unsaid.body).errors).toEqual([
      { path: 'reason', message: 'Say why the figures at entry change.' },
    ]);
    const reason = 'The closing statement was restated.';
    const saved = await head.enter({
      kind: 'quarter',
      recordId: record?.id ?? '',
      values: { netDebt: '39000000' },
      reason,
    });
    expect(changesOf(saved.rows[0])).toEqual([
      'Net debt at Jun 30, 2022: 38000000.00 to 39000000.00',
    ]);
    expect((await eventsOf(h, record?.id)).at(-1)).toMatchObject({
      reason,
      details: {
        before: { netDebt: '38000000.00', isEntrySnapshot: true },
        after: { netDebt: '39000000.00', isEntrySnapshot: true },
      },
    });
    // The same goes for which quarter it is, with a figure left empty or the answer taken back.
    for (const values of [{ ev: null }, { atEntry: 'false' }, { atEntry: null }])
      await ops
        .post('entries', { kind: 'quarter', recordId: record?.id ?? '', values })
        .expect(403);
    const back = await head.enter({
      kind: 'quarter',
      recordId: record?.id ?? '',
      values: { atEntry: 'false' },
      reason: 'It was the quarter after closing.',
    });
    expect(changesOf(back.rows[0])).toEqual(['Quarter at entry, Jun 30, 2022: true to none']);
    const now = await performanceOf('SB-001');
    expect(now.entry).toBeNull();
    expect(now.quarters).toEqual([
      expect.objectContaining({ periodEnd: '2022-06-30', netDebt: '39000000.00' }),
    ]);
    // And it may be the one again.
    await ops.enter({
      kind: 'quarter',
      recordId: record?.id ?? '',
      values: { atEntry: 'true' },
    });
    expect((await entryOf('SB-001'))?.periodEnd).toBe('2022-06-30');
  });

  it('stay with their quarter whatever a file says: No is not taken for a word against it', async () => {
    const [held, later] = (
      await ops.read([
        quarter({ ...at, ebitdaLtm: '10000000.00', atEntry: 'false' }),
        quarter({ ...at, periodEnd: '2024-12-31', ev: '110000000.00', atEntry: 'false' }),
      ])
    ).rows;
    expect(held).toMatchObject({ effect: 'unchanged', changes: [] });
    expect(saysOf(held, 'entry_kept')).toBe(
      'Jun 30, 2022 stays the quarter this investment is measured from. An approver takes that back in its own form, under Records.',
    );
    // On a quarter that is not the one, No says nothing at all.
    expect(later).toMatchObject({ effect: 'new' });
    expect(codesOf(later)).toEqual([]);
  });

  it('are of one quarter: another is told which one it is', async () => {
    const other = { ...at, periodEnd: '2022-09-30', ev: '99000000.00' };
    const [taken] = (await ops.read([atEntry(other)])).rows;
    expect(problemsOf([taken!])).toEqual([
      'Sheet 1 2: Jun 30, 2022 is already the quarter this investment is measured from. Leave "At entry" empty, or have an approver take it back from that quarter first, in its own form under Records.',
    ]);
    // Nor do two rows of one file give two.
    const willow = { investmentNumber: 'SB-008', revenueLtm: '9000000.00' };
    const reading = await ops.read([
      atEntry({ ...willow, periodEnd: '2023-12-31' }),
      atEntry({ ...willow, periodEnd: '2024-03-31' }),
    ]);
    expect(effectsOf(reading.rows)).toEqual(['new', 'problem']);
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 3: Row 2 gives another quarter at entry for Sample Willow Bakeries in ${CO_INVEST}. Correct one of the two.`,
    ]);
  });

  it('may be a quarter that is on record already, or be told by two rows', async () => {
    const [record] = await listed('birch');
    const before = (await performanceOf('SB-005')).quarters.length;
    const saved = await ops.enter({
      kind: 'quarter',
      recordId: record?.id ?? '',
      values: { atEntry: 'true' },
    });
    expect(saved.rows[0]?.effect).toBe('changed');
    expect(saved.rows[0]?.changes).toEqual([
      expect.objectContaining({
        label: 'Quarter at entry, Dec 31, 2024',
        field: 'atEntry',
        before: null,
        after: 'true',
      }),
    ]);
    const now = await performanceOf('SB-005');
    expect(now.entry).toMatchObject({ periodEnd: '2024-12-31', revenueLtm: '60000000.00' });
    expect(now.quarters).toHaveLength(before - 1);
    expect((await eventsOf(h, record?.id)).at(-1)?.details).toMatchObject({
      before: { isEntrySnapshot: false },
      after: { isEntrySnapshot: true },
    });
    const willow = { investmentNumber: 'SB-008', periodEnd: '2023-12-31' };
    await takeAndApprove(ops, [
      quarter({ ...willow, revenueLtm: '9000000.00' }),
      atEntry({ ...willow, ebitdaLtm: '1800000.00' }),
      quarter({ ...willow, netDebt: '4000000.00' }),
    ]);
    expect(await entryOf('SB-008')).toMatchObject({
      isEntrySnapshot: true,
      revenueLtm: '9000000.00',
      ebitdaLtm: '1800000.00',
      netDebt: '4000000.00',
    });
  });

  it('are recorded for every holder that came in on one day, and ask for the vehicle otherwise', async () => {
    const together = { company: FERN, periodEnd: '2023-09-30', revenueLtm: '66000000.00' };
    const [both] = (await ops.read([atEntry(together)])).rows;
    expect(both).toMatchObject({ effect: 'new' });
    expect(codesOf(both)).toEqual(['every_holder']);
    const aspen = (investmentNumber: string, vehicle: string, entryDate: string): GivenRow => ({
      kind: 'holding',
      values: {
        investmentNumber,
        company: 'Trial Aspen Dental',
        vehicle,
        sponsor: 'Placeholder Capital',
        dealType: 'deal_type.co_invest_equity',
        entryDate,
        asOf: '2025-03-31',
        cost: '1000000.00',
      },
    });
    await takeAndApprove(ops, [
      aspen('SB-009', CO_INVEST, '2022-01-31'),
      aspen('SB-010', CO_INVEST_TWO, '2023-06-30'),
    ]);
    const apart = { company: 'Trial Aspen Dental', periodEnd: '2021-12-31', ev: '40000000.00' };
    const reading = await ops.read([atEntry(apart), atEntry({ ...apart, vehicle: CO_INVEST })]);
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 2: ${CO_INVEST} and ${CO_INVEST_TWO} are not on record as investing in Trial Aspen Dental on one day, and each is measured from its own entry. Give the vehicle or the investment number this row is for.`,
    ]);
    expect(reading.rows[1]).toMatchObject({ effect: 'new' });
  });

  it('are asked about when they are of a quarter after the one the investment was made in', async () => {
    const asked = async (...rows: GivenRow[]): Promise<string[]> =>
      (await ops.read(rows)).rows
        .flatMap(({ findings }) => findings)
        .flatMap(({ code, message }) => (code === 'entry_is_late' ? [message] : []));
    // Made on Jan 31, 2022: what the company did until Dec 31, 2024 would be in no growth since entry.
    const aspen = { investmentNumber: 'SB-009', ebitdaLtm: '6000000.00' };
    expect(await asked(atEntry({ ...aspen, periodEnd: '2024-12-31' }))).toEqual([
      'Dec 31, 2024 is after the quarter in which this investment was made, on Jan 31, 2022. Growth since entry would leave out what came before. Check the two dates.',
    ]);
    // That quarter, or the last figures known before it, are what it is measured from.
    for (const periodEnd of ['2021-09-30', '2021-12-31', '2022-03-31'])
      expect(await asked(atEntry({ ...aspen, periodEnd })), periodEnd).toEqual([]);
    expect(await asked(quarter({ ...aspen, periodEnd: '2024-12-31' }))).toEqual([]);
    // A file may say when it was made beside it. While nobody has, there is nothing to hold it against.
    const alder = (entryDate: string | null): Promise<string[]> => {
      const company = 'Trial Alder Metals';
      const terms = { vehicle: CO_INVEST, sponsor: 'Placeholder Capital', asOf: '2025-03-31' };
      return asked(
        { kind: 'holding', values: { company, ...terms, entryDate, cost: '1000000.00' } },
        atEntry({ company, periodEnd: '2023-09-30', ebitdaLtm: '1000000.00' }),
      );
    };
    expect(await alder('2023-06-30')).toEqual([
      expect.stringContaining('this investment was made, on Jun 30, 2023'),
    ]);
    expect(await alder(null)).toEqual([]);
  });

  it('are checked once more when they are approved', async () => {
    const aspen = { investmentNumber: 'SB-009', ev: '40000000.00' };
    const first = await ops.take([atEntry({ ...aspen, periodEnd: '2021-12-31' })]);
    const second = await ops.take([atEntry({ ...aspen, periodEnd: '2022-03-31' })]);
    await ops.command(first.id, { command: 'approve' });
    const refused = await ops.post(`files/${second.id}/commands`, { command: 'approve' });
    expect(refused.status).toBe(422);
    expect(problemDetails.parse(refused.body).detail).toContain(
      'Dec 31, 2021 is already the quarter this investment is measured from.',
    );
    expect(await entryOf('SB-009')).toMatchObject({ periodEnd: '2021-12-31' });
  });
});
