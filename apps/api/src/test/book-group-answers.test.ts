import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BookChoices, BookKind, BookReading, BookRow, BookValues } from '@pb/contracts';
import {
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  bookAs,
  effectsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * One answer for many rows (decision 0041, D52). A first load of some thousand rows is held up in
 * a few ways, each of them on many rows: payments with the other sign, investments that have
 * payments and no row in any list, and one figure given twice. Each is asked once, with the rows
 * it is about, and the answer holds for all of them.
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

const row = (kind: BookKind, sheet: string, values: BookValues): GivenRow => ({
  kind,
  sheet,
  values,
});
const payment = (values: BookValues): GivenRow =>
  row('cash_flow', 'Cash flows', {
    investmentNumber: 'SB-001',
    date: '2023-02-28',
    flowType: 'flow_type.contribution',
    amount: '100000.00',
    ...values,
  });
const value = (values: BookValues): GivenRow =>
  row('mark', 'Values', { asOf: '2025-03-31', value: '7000000.00', ...values });
const said = (fixed: Record<string, string>, sheet = 'Cash flows'): BookChoices => ({
  sheets: [{ sheet, use: true, fixed }],
});
const askedOf = (reading: BookReading): string[] =>
  reading.sheets.flatMap(({ name, needs }) =>
    needs.map(({ field, rows }) => `${name} ${field} ${(rows ?? []).join(',')}`),
  );
const reasonOf = (reading: BookReading): string | undefined =>
  reading.sheets.flatMap(({ needs }) => needs)[0]?.reason;
const flowOf = ({ values }: BookRow): string => `${values.flowType ?? ''} ${values.amount ?? ''}`;
const saidOf = (read: BookRow | undefined, code: string): string | undefined =>
  read?.findings.find((one) => one.code === code)?.message;
const askedAsOf = (read: BookRow, code: string): string | undefined =>
  read.findings.find((one) => one.code === code)?.askedAs;

describe('payments with the other sign', () => {
  const paid = (day: string, amount: string, flowType = 'flow_type.contribution'): GivenRow =>
    payment({ date: `2023-05-${day}`, amount, flowType });
  const others = ['01', '02', '03'].map((day) => paid(day, '250000.00'));
  const given = [...others, paid('04', '-40000.00'), paid('05', '-60000.00')];

  it('are asked about once for their sheet', async () => {
    const reading = await ops.read(given);
    expect(effectsOf(reading.rows)).toEqual(['new', 'new', 'new', 'problem', 'problem']);
    expect(askedOf(reading)).toEqual(['Cash flows paidOtherWay 5,6']);
    expect(reasonOf(reading)).toBe(
      '2 contributions are negative, and the 3 others of this sheet are positive.',
    );
    // What holds each of them back says which question settles it.
    expect(reading.rows.map((read) => askedAsOf(read, 'sign_differs'))).toEqual([
      ...Array<undefined>(3),
      'paidOtherWay',
      'paidOtherWay',
    ]);
  });

  it('are money that came back when the person says so', async () => {
    const { rows, sheets } = await ops.read(given, said({ paidOtherWay: 'recallable' }));
    expect(problemsOf(rows)).toEqual([]);
    expect(rows.slice(3).map(flowOf)).toEqual([
      'flow_type.recallable 40000.00',
      'flow_type.recallable 60000.00',
    ]);
    // It is a line of the file as before, and no payment that the answer made.
    expect(saidOf(rows[3], 'read_as_said')).toBe(
      'From the answer given for this sheet: read as a recallable distribution, without the sign.',
    );
    expect(sheets.flatMap(({ needs }) => needs)).toEqual([]);
  });

  it('stay what they are, without the sign, when it is a slip', async () => {
    const { rows } = await ops.read(given, said({ paidOtherWay: 'asType' }));
    expect(problemsOf(rows)).toEqual([]);
    expect(rows.slice(3).map(flowOf)).toEqual([
      'flow_type.contribution 40000.00',
      'flow_type.contribution 60000.00',
    ]);
  });

  it('keep the answer when they are approved, and wait where it does not hold', async () => {
    const staged = await ops.take(given, {
      sheets: [
        {
          sheet: 'Cash flows',
          use: true,
          fixed: { paidOtherWay: 'distribution' },
          except: { paidOtherWay: [6] },
        },
      ],
    });
    expect(effectsOf(staged.rows)).toEqual(['new', 'new', 'new', 'new', 'problem']);
    const ready = staged.rows.slice(0, 4).map(({ id }) => id ?? '');
    const done = await ops.command(staged.id, { command: 'approve', rowIds: ready });
    expect(done.rows.slice(0, 4).map(({ status }) => status)).toEqual(Array(4).fill('promoted'));
    const { items } = await ops.records('cash_flow', '?q=cedar');
    expect(items.map(({ values }) => `${values.flowType ?? ''} ${values.amount ?? ''}`)).toContain(
      'flow_type.distribution 40000.00',
    );
  });

  it('are asked about in a column of their own type too, and among distributions', async () => {
    const inColumns = ['01', '02', '03'].map((day, at) =>
      row('cash_flow', 'Cash flows', {
        investmentNumber: 'SB-001',
        date: `2023-06-${day}`,
        distribution: at === 2 ? '-5000.00' : '9000.00',
      }),
    );
    const asked = await ops.read(inColumns);
    expect(askedOf(asked)).toEqual(['Cash flows receivedOtherWay 4']);
    const { rows } = await ops.read(inColumns, said({ receivedOtherWay: 'contribution' }));
    expect(problemsOf(rows)).toEqual([]);
    expect(rows[2]?.values).toMatchObject({ contribution: '5000.00', distribution: null });
  });
});

describe('investments that have payments and no row in any list', () => {
  const given = [
    payment({ investmentNumber: 'OLD-1', company: 'Trial Linden Mills', vehicle: CO_INVEST }),
    payment({
      investmentNumber: 'OLD-1',
      company: 'Trial Linden Mills',
      vehicle: CO_INVEST,
      flowType: 'flow_type.distribution',
      date: '2024-11-30',
    }),
    payment({ investmentNumber: null, company: 'Sample Alder Press', vehicle: CO_INVEST_TWO }),
    value({ company: 'Sample Alder Press', vehicle: CO_INVEST_TWO }),
    value({ company: 'Trial Cedar Holdings', vehicle: CO_INVEST }),
  ];

  it('are asked about once, by name', async () => {
    const reading = await ops.read(given);
    expect(effectsOf(reading.rows)).toEqual(['problem', 'problem', 'problem', 'problem', 'new']);
    expect(askedOf(reading)).toEqual(['Cash flows openHeld 2,3,4']);
    // The value on the other sheet is settled by the same answer.
    expect(reading.rows.map((read) => askedAsOf(read, 'no_investment'))).toEqual([
      ...Array<string>(4).fill('openHeld'),
      undefined,
    ]);
    expect(reasonOf(reading)).toBe(
      `4 rows are about 2 investments that no list of holdings has: Trial Linden Mills in ${CO_INVEST} and Sample Alder Press in ${CO_INVEST_TWO}.`,
    );
  });

  it('wait after a no, and one that is taken out of a yes waits alone', async () => {
    const no = await ops.read(given, said({ openHeld: 'no' }));
    expect(askedOf(no)).toEqual([]);
    expect(effectsOf(no.rows)).toEqual(['problem', 'problem', 'problem', 'problem', 'new']);
    expect(no.rows.map((read) => askedAsOf(read, 'no_investment'))).toEqual(
      Array(5).fill(undefined),
    );
    // Row 4 stands for the second of them.
    const but = await ops.read(given, {
      sheets: [
        { sheet: 'Cash flows', use: true, fixed: { openHeld: 'yes' }, except: { openHeld: [4] } },
      ],
    });
    expect(askedOf(but)).toEqual([]);
    expect(problemsOf(but.rows)).toHaveLength(2);
  });

  it('are opened by a yes, each by a row of its own that says so', async () => {
    const yes = said({ openHeld: 'yes' });
    const reading = await ops.read(given, yes);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.sheets.flatMap(({ needs }) => needs)).toEqual([]);
    const opened = reading.rows.filter(({ kind }) => kind === 'holding');
    expect(opened.map(({ values }) => [values.investmentNumber ?? null, values.company])).toEqual([
      ['OLD-1', 'Trial Linden Mills'],
      [null, 'Sample Alder Press'],
    ]);
    expect(saidOf(opened[0], 'opened_by_answer')).toBe(
      'From the answer given for this file: opened because its payments, values or other figures name it and no list of holdings has it.',
    );
    const done = await takeAndApprove(ops, given, yes);
    expect(done.rows.map(({ status }) => status)).toEqual(Array(7).fill('promoted'));
    const { items } = await ops.records('holding', '?q=linden');
    // Nobody has said when it was made: the first payment counts until somebody does.
    expect(items.map(({ values }) => values)).toMatchObject([
      { investmentNumber: 'OLD-1', vehicle: CO_INVEST, entryDate: null },
    ]);
    // The next file finds them.
    expect(effectsOf((await ops.read(given)).rows)).toEqual(Array(5).fill('unchanged'));
  });

  it('are not offered where a name is asked about, or only a number is given', async () => {
    const reading = await ops.read([
      payment({ investmentNumber: 'OLD-7', company: null, vehicle: null }),
      payment({ investmentNumber: null, company: 'Trial Cedar Holding', vehicle: CO_INVEST }),
      payment({ investmentNumber: null, fund: 'Sample Meadow Fund I', vehicle: CO_INVEST }),
    ]);
    expect(askedOf(reading)).toEqual([]);
    expect(effectsOf(reading.rows)).toEqual(Array(3).fill('problem'));
  });

  it('wait until it is said whether their name is another one written differently', async () => {
    const two = [
      row('holding', 'Holdings', {
        company: 'Trial Tamarack Foods',
        vehicle: CO_INVEST,
        asOf: '2025-03-31',
        cost: '6000000.00',
        distributions: '0.00',
      }),
      payment({ investmentNumber: null, company: 'Trial Tamarac Foods', vehicle: CO_INVEST }),
    ];
    expect(askedOf(await ops.read(two))).toEqual([]);
    const names = [{ party: 'company' as const, name: 'Trial Tamarac Foods', recordId: null }];
    expect(askedOf(await ops.read(two, { names }))).toEqual(['Cash flows openHeld 2']);
  });

  it('wait where one number stands for two companies', async () => {
    const reading = await ops.read([
      payment({ investmentNumber: 'OLD-9', company: 'Trial Hazel Works', vehicle: CO_INVEST }),
      payment({ investmentNumber: 'OLD-9', company: 'Sample Quince Labs', vehicle: CO_INVEST }),
    ]);
    expect(askedOf(reading)).toEqual([]);
  });

  it('do not take the place of a fund a vehicle committed to', async () => {
    const reading = await ops.read([
      payment({ investmentNumber: null, company: FUND_FOUR, vehicle: CO_INVEST }),
    ]);
    expect(askedOf(reading)).toEqual([]);
  });
});

describe('one figure given twice', () => {
  it('says which other row gives it', async () => {
    const { rows } = await ops.read([
      value({ investmentNumber: 'SB-001', value: '7000000.00' }),
      value({ investmentNumber: 'SB-001', value: '7500000.00' }),
    ]);
    expect(rows[1]?.findings.find(({ code }) => code === 'rows_disagree')).toMatchObject({
      otherRow: { sheet: 'Values', row: 2 },
    });
  });
});
