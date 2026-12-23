import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { investmentDetail } from '@pb/contracts';
import type {
  BookChoices,
  BookFile,
  BookReading,
  BookRow,
  BookValues,
  InvestmentDetail,
} from '@pb/contracts';
import {
  CO_INVEST,
  CO_INVEST_TWO,
  PROGRAM,
  bookAs,
  countOf,
  eventsOf,
  problemsOf,
  rowsReader,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * One question instead of forty (decision 0041, D23): holdings with a total paid in and no payment
 * with a date are asked about together, and so is a sheet that says nothing of what came back.
 * What is answered makes ordinary rows; what the file or the record speaks against is not asked.
 */

let h: Harness;
let ops: BookAs;
const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();

const SHEET = 'Holdings';
const CONTRIBUTION = 'flow_type.contribution';

/** A holding with all it takes to be asked about: a date, a total paid in, nothing received. */
const holding = (company: string, values: BookValues = {}, vehicle = CO_INVEST): GivenRow => ({
  kind: 'holding',
  sheet: SHEET,
  values: {
    company,
    vehicle,
    sponsor: 'Example Growth Partners',
    dealType: 'deal_type.co_invest_equity',
    entryDate: '2022-05-31',
    asOf: '2025-03-31',
    paidIn: '10000000.00',
    distributions: '0.00',
    value: '14000000.00',
    ...values,
  },
});
const about = (kind: GivenRow['kind'], company: string, values: BookValues): GivenRow => ({
  kind,
  sheet: `Rows of ${kind}`,
  values: { company, vehicle: CO_INVEST, ...values },
});
const answered = (fixed: Record<string, string>, sheet = SHEET): BookChoices => ({
  sheets: [{ sheet, use: true, fixed }],
});
/** A yes that does not hold for every row the question was about. */
const allBut = (question: string, rows: number[]): BookChoices => ({
  sheets: [{ sheet: SHEET, use: true, fixed: { [question]: 'yes' }, except: { [question]: rows } }],
});
const ONCE = answered({ paidOnce: 'yes' });
const NOT_ONCE = answered({ paidOnce: 'no' });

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
  await takeAndApprove(ops, [
    { kind: 'vehicle', values: { vehicle: CO_INVEST, vehicleType: 'vehicle_type.co_invest' } },
    { kind: 'vehicle', values: { vehicle: CO_INVEST_TWO, vehicleType: 'vehicle_type.co_invest' } },
    { kind: 'vehicle', values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program' } },
  ]);
});
afterAll(async () => {
  await h.close();
});

const needsOf = (reading: BookReading, sheet = SHEET) =>
  reading.sheets.find(({ name }) => name === sheet)?.needs ?? [];
/** The rows each question of a sheet is about. */
const askedOf = (reading: BookReading, sheet = SHEET) =>
  Object.fromEntries(needsOf(reading, sheet).map(({ field, rows }) => [field, rows]));
const payments = ({ rows }: { rows: BookRow[] }): BookRow[] =>
  rows.filter(({ kind }) => kind === 'cash_flow');
const says = (row: BookRow | undefined, code: string): string | undefined =>
  row?.findings.find((f) => f.code === code)?.message;

const idOf = async (company: string): Promise<string> => {
  const [found] = await h.runtime.db.query<{ id: string }>(
    `select i.id from core.investment i join core.portfolio_company c on c.id = i.portfolio_company_id where c.name = $1`,
    [company],
  );
  return found?.id ?? '';
};
const investment = async (company: string): Promise<InvestmentDetail> =>
  investmentDetail.parse(
    (
      await h
        .http()
        .get(`/api/v1/investments/${await idOf(company)}`)
        .set('authorization', h.as('ops.one'))
        .expect(200)
    ).body,
  );

/** The same holdings a quarter later. */
const nextQuarter = (rows: readonly GivenRow[]): GivenRow[] =>
  rows.map((row) => ({ ...row, values: { ...row.values, asOf: '2025-06-30' } }));

describe('holdings with a total paid in and no payment with a date', () => {
  const rows = [
    holding('Trial Cedar Holdings'),
    holding('Sample Harbor Foods', { distributions: '2000000.00' }),
    holding('Trial Fern Logistics', { entryDate: null }),
    holding('Trial Birch Clinics', { distributions: null }),
    holding('Sample Dune Software', { paidIn: null }),
  ];

  it('are asked about in one question, with the rows it is about', async () => {
    const reading = await ops.read(rows);
    expect(needsOf(reading)).toEqual([
      {
        field: 'paidOnce',
        label: 'Were these paid in once, on the investment date?',
        reason:
          '2 holdings have an investment date and a total paid in, and no payment with a date, so they have no IRR. Money came back from 1 of them on days nobody gave: there is no IRR for that one until those days are on record too.',
        rows: [2, 3],
      },
    ]);
    // Nothing is assumed: no answer, no payment.
    expect(reading.rows).toHaveLength(rows.length);
    expect(payments(reading)).toEqual([]);
  });

  it('get one contribution each with a yes, as rows like any other', async () => {
    const reading = await ops.read(rows, ONCE);
    expect(needsOf(reading)).toEqual([]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(
      payments(reading).map(({ sheet, row, title, effect, values }) => ({
        sheet,
        row,
        title,
        effect,
        values,
      })),
    ).toEqual(
      [
        ['Trial Cedar Holdings', 2],
        ['Sample Harbor Foods', 3],
      ].map(([company, row]) => ({
        sheet: SHEET,
        row,
        title: `${company} in ${CO_INVEST}, Contribution, May 31, 2022`,
        effect: 'new',
        values: {
          company,
          vehicle: CO_INVEST,
          date: '2022-05-31',
          flowType: CONTRIBUTION,
          amount: '10000000.00',
          note: 'Paid in once, on the investment date: from the answer given for the file.',
        },
      })),
    );
    for (const row of payments(reading))
      expect(says(row, 'from_answer')).toBe(
        'From the answer given for this sheet: what was paid in was paid once, on the investment date.',
      );
    expect(await countOf(h, 'mon.cash_flow')).toBe(0);
  });

  it('have an IRR once those rows are approved, but for what came back without a date', async () => {
    const staged = await ops.take(rows, ONCE);
    expect(staged.rows).toHaveLength(rows.length + 2);
    expect(staged.counts).toEqual({ new: 7, changed: 0, unchanged: 0, problem: 0 });
    expect(await countOf(h, 'mon.cash_flow')).toBe(0);
    // A payment waits for the holding it is of, like every row of a file.
    const [first] = payments(staged);
    const alone = await ops.post(`files/${staged.id}/commands`, {
      command: 'approve',
      rowIds: [first?.id],
    });
    expect(alone.status).toBe(422);
    expect(alone.body.detail).toContain('Approve it with this one, or before it.');

    const file = await ops.command(staged.id, { command: 'approve' });
    expect(file.status).toBe('promoted');
    const cedar = await investment('Trial Cedar Holdings');
    expect(cedar.cashFlows).toEqual([
      { date: '2022-05-31', flowType: CONTRIBUTION, amount: '-10000000.00' },
    ]);
    expect(cedar).toMatchObject({ payments: 'dated', irrFlag: null });
    // 10 becomes 14 in the 1,035 days from May 31, 2022 to March 31, 2025.
    expect(Number(cedar.grossIrr)).toBeCloseTo(1.4 ** (365 / 1035) - 1, 8);
    expect(await investment('Sample Harbor Foods')).toMatchObject({
      payments: 'stated',
      invested: '10000000',
      distributions: '2000000',
      grossMoic: '1.6',
      grossIrr: null,
      irrFlag: 'undated_flows',
    });

    // The record says where the payment came from, and who approved it.
    const [flow] = payments(file);
    const [created] = await eventsOf(h, flow?.recordId ?? undefined);
    expect(created).toMatchObject({ action: 'cash_flow.create', entity: 'mon.cash_flow' });
    expect(JSON.stringify(created?.details)).toContain('holdings.xlsx');
    const [record] = (await ops.records('cash_flow')).items;
    expect(record?.values.note).toBe(
      'Paid in once, on the investment date: from the answer given for the file.',
    );
  });

  it('are not asked about again, nor given a second payment by the same answer', async () => {
    expect(needsOf(await ops.read(nextQuarter(rows)))).toEqual([]);
    const again = await ops.read(rows, ONCE);
    expect(needsOf(again)).toEqual([]);
    expect(payments(again)).toEqual([]);
  });

  it('stay as they are with a no, and are never asked about again', async () => {
    const those = [holding('Trial Maple Energy'), holding('Sample Pier Insurance')];
    const file = await takeAndApprove(ops, those, NOT_ONCE);
    expect(payments(file)).toEqual([]);
    expect(file.rows.map((row) => says(row, 'not_paid_once'))).toEqual(
      those.map(
        () =>
          'By the answer given for this sheet it was not paid in once, on the investment date: there is no IRR until its payments are on record.',
      ),
    );
    expect(await investment('Trial Maple Energy')).toMatchObject({
      cashFlows: [],
      payments: 'stated',
      grossMoic: '1.4',
      grossIrr: null,
    });
    const next = await ops.read(nextQuarter([...those, holding('Sample Lagoon Media')]));
    expect(askedOf(next)).toEqual({ paidOnce: [4] });
    // An answer to the question reaches the one that was asked about, and not the two it left alone.
    const yes = await ops.read(nextQuarter([...those, holding('Sample Lagoon Media')]), ONCE);
    expect(payments(yes).map(({ row }) => row)).toEqual([4]);
  });

  it('are not all of them paid in once: a yes holds for all but the rows it is taken back for', async () => {
    const those = [holding('Trial Juniper Glass'), holding('Sample Cove Dental')];
    const file = await takeAndApprove(ops, those, allBut('paidOnce', [3]));
    expect(payments(file).map(({ row }) => row)).toEqual([2]);
    expect(file.rows.slice(0, 2).map((row) => says(row, 'not_paid_once') !== undefined)).toEqual([
      false,
      true,
    ]);
    expect(needsOf(await ops.read(nextQuarter(those)))).toEqual([]);
    // Without an answer there is nothing for a row to be left out of.
    const open: BookChoices = {
      sheets: [{ sheet: SHEET, use: true, except: { paidOnce: [2] } }],
    };
    expect(askedOf(await ops.read([holding('Trial Elder Shoes')], open))).toEqual({
      paidOnce: [2],
    });
  });

  it('are not asked about again once the payment was turned down', async () => {
    const those = [holding('Trial Aspen Tiles'), holding('Sample Reef Yachts')];
    const staged = await ops.take(those, ONCE);
    const [, second] = payments(staged);
    await ops.command(staged.id, {
      command: 'reject',
      rowIds: [second?.id ?? ''],
      reason: 'It was paid in two parts',
    });
    await ops.command(staged.id, { command: 'approve' });
    expect(await investment('Trial Aspen Tiles')).toMatchObject({ payments: 'dated' });
    expect(await investment('Sample Reef Yachts')).toMatchObject({ payments: 'stated' });
    expect(needsOf(await ops.read(nextQuarter(those)))).toEqual([]);

    // It is a no for that holding alone: one the question was not about can still be asked about.
    const [paid, undated] = [holding('Trial Bramble Inns'), holding('Sample Skerry Homes')];
    const some = await ops.take(
      [paid, { ...undated, values: { ...undated.values, entryDate: null } }],
      ONCE,
    );
    await ops.command(some.id, {
      command: 'reject',
      rowIds: payments(some).flatMap(({ id }) => id ?? []),
      reason: 'It was paid in two parts',
    });
    await ops.command(some.id, { command: 'approve' });
    expect(askedOf(await ops.read(nextQuarter([paid, undated])))).toEqual({ paidOnce: [3] });

    // A file turned down as a whole says nothing of how its holdings were paid.
    const whole = [holding('Trial Elm Bakery')];
    await takeAndApprove(ops, whole);
    const refused = await ops.take(nextQuarter(whole), ONCE);
    await ops.command(refused.id, {
      command: 'reject',
      rowIds: refused.rows.flatMap(({ id }) => (id === null ? [] : [id])),
      reason: 'It is the wrong quarter',
    });
    expect(askedOf(await ops.read(nextQuarter(whole)))).toEqual({ paidOnce: [2] });
  });

  it('get one payment when two files were answered before either was approved', async () => {
    const those = [holding('Sample Quay Foods')];
    const first = await ops.take(those, ONCE);
    const second = await ops.take(nextQuarter(those), ONCE);
    expect([first, second].map((file) => payments(file).length)).toEqual([1, 1]);
    await ops.command(first.id, { command: 'approve' });
    await ops.command(second.id, { command: 'approve' });
    expect((await investment('Sample Quay Foods')).cashFlows).toHaveLength(1);
  });

  it('are asked about with the next file while nobody has answered', async () => {
    const those = [holding('Trial Hazel Optics')];
    await takeAndApprove(ops, those);
    expect(askedOf(await ops.read(nextQuarter(those)))).toEqual({ paidOnce: [2] });
    // The same file with the answer: the holding is on record as it is, and the payment is new.
    const again = await ops.take(those, ONCE);
    expect(again.duplicate).toBe(false);
    expect(again.rows.map(({ kind, effect }) => [kind, effect])).toEqual([
      ['holding', 'unchanged'],
      ['cash_flow', 'new'],
    ]);
    await ops.command(again.id, { command: 'approve' });
    expect(await investment('Trial Hazel Optics')).toMatchObject({ payments: 'dated' });
  });

  it('count at cost where nothing came back and the sheet gives no total paid in', async () => {
    const atCost = holding('Sample Tide Robotics', { paidIn: null, cost: '8000000.00' });
    // What is left at cost after a return is not what was paid in.
    const partly = holding('Trial Alder Paints', {
      paidIn: null,
      cost: '8000000.00',
      distributions: '1000000.00',
    });
    const reading = await ops.read([atCost, partly], ONCE);
    expect(payments(reading).map(({ values }) => [values.company, values.amount])).toEqual([
      ['Sample Tide Robotics', '8000000.00'],
    ]);
  });
});

describe('what speaks against one payment on the investment date', () => {
  it('in the file: a payment, a notice, another total, what may be called again, an earlier day', async () => {
    const asked = 'Trial Rowan Textiles';
    const reading = await ops.read([
      holding(asked),
      // The same total a year earlier speaks for it.
      about('statement', asked, {
        asOf: '2024-03-31',
        paidIn: '10000000.00',
        distributions: '0.00',
      }),
      holding('Sample Marsh Telecom'),
      about('cash_flow', 'Sample Marsh Telecom', {
        date: '2023-02-15',
        flowType: CONTRIBUTION,
        amount: '4000000.00',
      }),
      holding('Trial Linden Valves'),
      about('notice', 'Trial Linden Valves', {
        noticeType: 'notice_type.capital_call',
        issueDate: '2023-02-01',
        dueDate: '2023-02-15',
        amount: '4000000.00',
      }),
      holding('Sample Shoal Fitness'),
      about('statement', 'Sample Shoal Fitness', {
        asOf: '2023-12-31',
        paidIn: '6000000.00',
        distributions: '0.00',
      }),
      holding('Trial Poplar Seeds'),
      about('statement', 'Trial Poplar Seeds', {
        asOf: '2024-12-31',
        paidIn: '10000000.00',
        distributions: '500000.00',
        recallable: '500000.00',
      }),
      holding('Sample Inlet Games'),
      about('statement', 'Sample Inlet Games', {
        asOf: '2024-12-31',
        periodStart: '2024-10-01',
        contributionsInPeriod: '4000000.00',
        paidIn: '10000000.00',
      }),
      holding('Trial Hickory Pumps'),
      about('mark', 'Trial Hickory Pumps', { asOf: '2022-03-31', value: '3000000.00' }),
      holding('Sample Estuary Labs', { entryDate: '2025-05-31' }),
      // A purchase that has not been made yet has not been paid.
      holding('Trial Osier Baskets', { entryDate: '2025-08-31', asOf: '2025-09-30' }),
      holding('Trial Sycamore Mills', { paidIn: '0.00', value: '0.00' }),
    ]);
    expect(askedOf(reading)).toEqual({ paidOnce: [2] });
  });

  it('in the file too: a payment that waits for its name or its number to be put right', async () => {
    const paid = (company: string, values: BookValues): GivenRow =>
      about('cash_flow', company, {
        date: '2022-05-31',
        flowType: CONTRIBUTION,
        amount: '6000000.00',
        ...values,
      });
    const reading = await ops.read([
      holding('Trial Willow Freight'),
      // The number says which investment it is, and the vehicle beside it is spelled another way.
      holding('Sample Heron Optics', { investmentNumber: 'SB-701' }),
      paid('Sample Heron Optics', { investmentNumber: 'SB-701', vehicle: 'Sample Beach Co-Inv I' }),
      // The company is held, and not by the vehicle the payment names.
      holding('Trial Plover Media'),
      paid('Trial Plover Media', { vehicle: CO_INVEST_TWO }),
      // The company is spelled another way.
      holding('Sample Curlew Kitchens'),
      paid('Sample Curlow Kitchens', {}),
      // Two investments in one company, and the payment does not say which.
      holding('Trial Avocet Dental', { investmentNumber: 'SB-702' }),
      holding('Trial Avocet Dental', { investmentNumber: 'SB-703' }),
      paid('Trial Avocet Dental', {}),
    ]);
    expect(problemsOf(reading.rows)).toHaveLength(4);
    expect(askedOf(reading)).toEqual({ paidOnce: [2] });
  });

  it('on record: a payment, one that was taken out, a notice, a day that is only the first known, another day', async () => {
    const held = [
      'Trial Laurel Print',
      'Sample Jetty Care',
      'Trial Holly Metals',
      'Sample Wharf Data',
      'Trial Olive Transit',
    ];
    await takeAndApprove(
      ops,
      held.map((company) =>
        // One is on record with no investment date, so it began on the first day anything is known of it.
        holding(company, company === 'Sample Wharf Data' ? { entryDate: null } : {}),
      ),
    );
    await takeAndApprove(ops, [
      about('cash_flow', 'Trial Laurel Print', {
        date: '2023-01-31',
        flowType: CONTRIBUTION,
        amount: '2000000.00',
      }),
      about('cash_flow', 'Sample Jetty Care', {
        date: '2023-01-31',
        flowType: CONTRIBUTION,
        amount: '2000000.00',
      }),
      about('notice', 'Trial Holly Metals', {
        noticeType: 'notice_type.capital_call',
        issueDate: '2023-02-01',
        dueDate: '2023-02-15',
        amount: '4000000.00',
      }),
    ]);
    const flow = (await ops.records('cash_flow')).items.find(
      ({ values }) => values.company === 'Sample Jetty Care',
    );
    await ops.enter({
      kind: 'cash_flow',
      recordId: flow?.id ?? '',
      values: { amount: '0.00' },
      reason: 'It was never paid',
    });
    const next = nextQuarter(
      held.map((company) =>
        holding(company, {
          entryDate:
            company === 'Sample Wharf Data'
              ? null
              : company === 'Trial Olive Transit'
                ? '2022-06-30'
                : '2022-05-31',
        }),
      ),
    );
    expect(askedOf(await ops.read(next))).toEqual({});
    // The date on record is enough where the sheet has none.
    await takeAndApprove(ops, [holding('Sample Anchor Pets')]);
    const [undated] = nextQuarter([holding('Sample Anchor Pets', { entryDate: null })]);
    const reading = await ops.read(undated === undefined ? [] : [undated], ONCE);
    expect(payments(reading).map(({ values }) => values.date)).toEqual(['2022-05-31']);
  });

  it('asks once for a holding that two rows give, and not at all when they give two totals', async () => {
    const twice = (company: string, paidIn: string): GivenRow[] => [
      holding(company),
      holding(company, { asOf: '2025-06-30', paidIn }),
    ];
    const reading = await ops.read([
      ...twice('Trial Magnolia Air', '10000000.00'),
      ...twice('Sample Harbour Lights', '12000000.00'),
    ]);
    expect(askedOf(reading)).toEqual({ paidOnce: [2] });
  });

  it('is asked of no fund, and of no form', async () => {
    const reading = await ops.read([
      {
        kind: 'holding',
        sheet: SHEET,
        values: {
          company: 'Example Growth Partners III',
          vehicle: PROGRAM,
          sponsor: 'Example Growth Partners',
          dealType: 'deal_type.primary_fund',
          entryDate: '2022-05-31',
          asOf: '2025-03-31',
          committed: '20000000.00',
          paidIn: '10000000.00',
          distributions: '0.00',
        },
      },
    ]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(askedOf(reading)).toEqual({});
    const form = await ops.enter({
      kind: 'holding',
      values: { ...holding('Trial Spruce Tools').values },
    });
    expect(form.rows).toHaveLength(1);
    expect(form.sheets.flatMap(({ needs }) => needs)).toEqual([]);
  });
});

describe('a sheet that gives what was paid in and nothing of what came back', () => {
  const silent = (company: string, values: BookValues = {}, vehicle = CO_INVEST): GivenRow =>
    holding(company, { distributions: null, ...values }, vehicle);

  it('is asked once whether nothing was received, before anything else', async () => {
    const reading = await ops.read([silent('Trial Cypress Boats'), silent('Sample Bay Schools')]);
    expect(needsOf(reading)).toEqual([
      {
        field: 'noneReceived',
        label: 'No distributions are given: were there none?',
        reason:
          'The sheet gives what was paid in for 2 holdings and no distribution for any of them. An empty cell is not read as a zero, so they show no multiple.',
        rows: [2, 3],
      },
    ]);
  });

  it('reads an empty cell as nothing received with a yes, and then asks about the payments', async () => {
    const rows = [silent('Trial Cypress Boats'), silent('Sample Bay Schools')];
    const none = await ops.read(rows, answered({ noneReceived: 'yes' }));
    expect(none.rows.map(({ values }) => values.distributions)).toEqual(['0.00', '0.00']);
    expect(says(none.rows[0], 'from_answer')).toBe(
      'From the answer given for this sheet: nothing was received by Mar 31, 2025.',
    );
    expect(askedOf(none)).toEqual({ paidOnce: [2, 3] });
    const file = await takeAndApprove(
      ops,
      rows,
      answered({ noneReceived: 'yes', paidOnce: 'yes' }),
    );
    expect(payments(file)).toHaveLength(2);
    const boats = await investment('Trial Cypress Boats');
    expect(boats).toMatchObject({ payments: 'dated', distributions: '0', grossMoic: '1.4' });
    expect(boats.grossIrr).not.toBeNull();
    // The same sheet again is answered by the record; the next quarter is another day, and is asked.
    expect(needsOf(await ops.read(rows))).toEqual([]);
  });

  it('leaves the multiple open with a no, and does not ask about those again', async () => {
    const rows = [silent('Trial Ginkgo Water'), silent('Sample Spit Audio')];
    const file = await takeAndApprove(ops, rows, answered({ noneReceived: 'no' }));
    expect(file.rows.map(({ values }) => values.distributions ?? null)).toEqual([null, null]);
    expect(says(file.rows[0], 'some_received')).toBe(
      'By the answer given for this sheet there were distributions: there is no multiple until their total is known.',
    );
    expect(await investment('Trial Ginkgo Water')).toMatchObject({
      distributions: null,
      grossMoic: null,
    });
    const next = await ops.read(nextQuarter([...rows, silent('Trial Catalpa Tea')]));
    expect(askedOf(next)).toEqual({ noneReceived: [4] });
  });

  it('is answered for one day: not asked again about that day, and asked about the next quarter', async () => {
    const rows = [silent('Trial Larch Toys')];
    await takeAndApprove(ops, rows, answered({ noneReceived: 'yes', paidOnce: 'no' }));
    expect(needsOf(await ops.read(rows))).toEqual([]);
    expect(askedOf(await ops.read(nextQuarter(rows)))).toEqual({ noneReceived: [2] });
  });

  it('keeps a no with its row when the record moved and the row is shown once more', async () => {
    const committed = (amount: string): GivenRow[] => [
      silent('Trial Alder Ferries', { committed: amount }),
    ];
    const rows = committed('11000000.00');
    const { id } = await ops.take(rows, answered({ noneReceived: 'no' }));
    await takeAndApprove(ops, committed('12000000.00'));
    await ops.post(`files/${id}/commands`, { command: 'approve' }).expect(422);
    await ops.command(id, { command: 'approve' });
    expect(needsOf(await ops.read(nextQuarter(rows)))).toEqual([]);
  });

  it('reads a zero for all but the rows the answer is taken back for', async () => {
    const rows = [silent('Trial Tupelo Games'), silent('Sample Lock Repairs')];
    const reading = await ops.read(rows, allBut('noneReceived', [2]));
    expect(reading.rows.map(({ values }) => values.distributions ?? null)).toEqual([null, '0.00']);
    expect(says(reading.rows[0], 'some_received')).toBeDefined();
    // What was received is not known of the first, so nobody asks when it was paid in.
    expect(askedOf(reading)).toEqual({ paidOnce: [3] });
  });

  it('is not asked about a holding that something shows to have paid out, or that was sold', async () => {
    const paid = {
      date: '2024-05-31',
      flowType: 'flow_type.distribution',
      amount: '1000000.00',
    };
    const reading = await ops.read([
      silent('Trial Cypress Shoes'),
      silent('Trial Buckeye Farms'),
      about('cash_flow', 'Trial Buckeye Farms', paid),
      silent('Sample Quay Travel'),
      about('statement', 'Sample Quay Travel', {
        asOf: '2024-12-31',
        paidIn: '10000000.00',
        distributions: '250000.00',
      }),
      silent('Trial Locust Glass', { exitDate: '2024-12-31', value: '0.00' }),
    ]);
    expect(askedOf(reading)).toEqual({ noneReceived: [2] });
  });

  it('is not asked while one row of the sheet says what came back', async () => {
    const reading = await ops.read([
      silent('Trial Chestnut Bikes'),
      holding('Sample Dock Paper', { distributions: '1.00' }),
    ]);
    expect(needsOf(reading).map(({ field }) => field)).toEqual(['paidOnce']);
    // A cell that could not be read says something too.
    const unread = await ops.read([
      silent('Trial Chestnut Bikes'),
      {
        ...silent('Sample Dock Paper'),
        findings: [
          {
            code: 'not_an_amount',
            severity: 'warning',
            message: 'Cell H3 could not be read as an amount.',
            field: 'distributions',
            cell: 'H3',
          },
        ],
      },
    ]);
    expect(needsOf(unread)).toEqual([]);
  });

  it('is asked of fund commitments too, which are never asked about one payment', async () => {
    const commitment: GivenRow = {
      kind: 'commitment',
      sheet: 'Commitments',
      values: {
        vehicle: PROGRAM,
        fund: 'Sample Harvest Fund II',
        sponsor: 'Sample Harvest Partners',
        committed: '20000000.00',
        commitmentDate: '2023-01-15',
        asOf: '2025-03-31',
        paidIn: '6000000.00',
        value: '6500000.00',
      },
    };
    const reading = await ops.read([commitment]);
    expect(needsOf(reading, 'Commitments')).toEqual([
      {
        field: 'noneReceived',
        label: 'No distributions are given: were there none?',
        reason:
          'The sheet gives what was paid in for 1 fund commitment and no distribution for it. An empty cell is not read as a zero, so it shows no multiple.',
        rows: [2],
      },
    ]);
    const yes = await ops.read([commitment], answered({ noneReceived: 'yes' }, 'Commitments'));
    expect(yes.rows[0]?.values.distributions).toBe('0.00');
    expect(needsOf(yes, 'Commitments')).toEqual([]);
  });
});

describe('a person outside a wall', () => {
  it('is asked nothing of what is behind it, and answers nothing for it', async () => {
    const those = [
      holding('Trial Willow Toys', {}, CO_INVEST_TWO),
      holding('Trial Juniper Rail', {}, CO_INVEST_TWO),
    ];
    await takeAndApprove(ops, those);
    const query = (sql: string, params: unknown[]) => h.runtime.db.query(sql, params);
    const wall = randomUUID();
    await query('insert into core.wall (id, name) values ($1, $2)', [wall, 'Project Sandbar']);
    await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall,
      INSIDER_ID,
    ]);
    await query(
      `insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'investment', $2)`,
      [wall, await idOf('Trial Willow Toys')],
    );
    const next = nextQuarter(those);
    const outside = await ops.read(next);
    expect(needsOf(outside)[0]).toMatchObject({
      field: 'paidOnce',
      reason: expect.stringMatching(/^1 holding has /) as string,
      rows: [3],
    });
    const taken: BookFile = await ops.take(next, ONCE);
    expect(payments(taken).map(({ values }) => values.company)).toEqual(['Trial Juniper Rail']);
    const every = await h.runtime.db.query<{ n: number }>(
      `select count(*)::int as n from stg.intake_row where intake_file_id = $1 and target_entity = 'mon.cash_flow'`,
      [taken.id],
    );
    expect(every[0]?.n).toBe(1);

    const inside = bookAs(h, INSIDER);
    expect(askedOf(await inside.read(next))).toEqual({ paidOnce: [2, 3] });
  });
});
