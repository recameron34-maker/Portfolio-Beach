import { describe, expect, it } from 'vitest';
import {
  codesOf,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Figures that somebody plans or expects (decision 0041, D7): a budget, a forecast of cash flows,
 * next year's commitments. They look like the ones on record and must never be read as them.
 * Every name and figure is invented.
 */

const read = (name: string, ...lines: string[]): BookFileReading =>
  readSheets(drawnSheet(name, `\n${lines.join('\n')}\n`));
/** What each record holds in some of its fields. */
const values = ({ rows }: BookFileReading, ...fields: string[]): string[] =>
  rows.map((row) => fields.map((field) => row.values[field] ?? 'none').join(' | '));
const totals = (reading: BookFileReading): string[] =>
  sheetOf(reading).totals.map(
    ({ row, field, stated, added, agrees }) =>
      `${row}: ${field} ${stated} ${agrees ? 'is' : 'is not'} ${added}`,
  );
const said = (reading: BookFileReading): string[] =>
  saidLines(sheetOf(reading)).filter((line) => !/names no currency|is read as/.test(line));

const LEDGER = 'Date | Company | Type | Amount';
const FLOWS = [
  '3/31/2026 | Trial Cedar Holdings | Capital call | 1000000',
  '6/30/2026 | Trial Cedar Holdings | Distribution | 400000',
];
const LATER = [
  '3/31/2027 | Trial Cedar Holdings | Distribution | 500000',
  '6/30/2027 | Trial Oak Holdings | Capital call | 600000',
];
const QUARTERS = [' | Q1 2026 | Q2 2026', 'Revenue LTM | 110000 | 105000', 'Net debt | 39 | 40'];
const HOLDINGS = [
  'Company | Vehicle | Cost | FMV',
  'Trial Cedar Holdings | Sample Beach Co-Invest I | 1000000 | 1500000',
  'Trial Oak Holdings | Sample Beach Co-Invest I | 2000000 | 2500000',
];
const COMMITMENTS = [
  'Fund | Vehicle | Commitment',
  'Example Growth Partners IV, L.P. | Sample Beach Fund of Funds I | 20000000',
  'Example Buyout Fund V, L.P. | Sample Beach Fund of Funds I | 15000000',
];

describe('a sheet whose figures are planned', () => {
  it.each([
    ['Cash flow forecast', ['Sample Beach Co-Invest I, USD', LEDGER, ...FLOWS], 'cash_flow'],
    ['2026 Budget', ['Trial Cedar Holdings', 'USD in thousands', ...QUARTERS], 'quarter'],
    ['Commitment plan', ['USD', ...COMMITMENTS], 'commitment'],
    ['FY2027B', ['Trial Cedar Holdings', 'USD in thousands', ...QUARTERS], 'quarter'],
    ['Underwriting', ['September 30, 2026, USD', ...HOLDINGS], 'holding'],
    ['Exit scenarios', ['September 30, 2026, USD', ...HOLDINGS], 'holding'],
    ['Pending capital calls', ['Sample Beach Co-Invest I, USD', LEDGER, ...FLOWS], 'cash_flow'],
    ['Estimated distributions', ['Sample Beach Co-Invest I, USD', LEDGER, ...FLOWS], 'cash_flow'],
  ])('is known by the name of its tab: %s', (name, lines, kind) => {
    const reading = read(name, ...lines);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind, confidence: 'unsure' });
    expect(saidLines(sheetOf(reading))[0]).toBe(
      `warning: Its name is "${name}". What is planned or expected is not on record, so nothing on it is read. If these figures are the actual ones, say what its rows are and they are read.`,
    );
  });

  it.each([
    ['Trial Cedar Holdings - 2026 Budget', QUARTERS],
    ['Trial Cedar Holdings, management projections, USD in thousands', QUARTERS],
    ['Projected values at December 31, 2026, USD', HOLDINGS],
    ['Expected cash flows, USD', [LEDGER, ...LATER]],
    ['Commitment plan 2027, USD', COMMITMENTS],
    ['2027 commitment pacing, USD', COMMITMENTS],
  ])('is known by its title: %s', (title, lines) => {
    const reading = read('Sheet1', title, ...lines);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))[0]).toBe(
      `warning A1: The title in A1 says "${title}". What is planned or expected is not on record, so nothing on it is read. If these figures are the actual ones, say what its rows are and they are read.`,
    );
  });

  it('is read as the base case where it is one, and as nothing that was earned', () => {
    const reading = read('Base case', 'Trial Cedar Holdings', 'USD in thousands', ...QUARTERS);
    expect(reading.rows.map(({ kind }) => kind)).toEqual(['base_case_year', 'base_case_year']);
    expect(values(reading, 'periodEnd', 'revenueLtm', 'caseDate')).toEqual([
      '2026-03-31 | 110000000.00 | none',
      '2026-06-30 | 105000000.00 | none',
    ]);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['caseDate']);
  });

  it('is known by the name of the file, where the sheet is the only one', () => {
    const grid = drawnSheet('Sheet1', `\n${[LEDGER, ...LATER].join('\n')}\n`);
    const reading = readSheets(grid, [], 'Cash flow projections 2027.xlsx');
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))[0]).toMatch(
      /^warning: The file is called "Cash flow projections 2027"\. What is planned/,
    );
  });

  it('is read once a person says what its rows are', () => {
    const grid = drawnSheet('Cash flow forecast', `\n${[LEDGER, ...FLOWS].join('\n')}\n`);
    const choice = { sheet: 'Cash flow forecast', use: true, kind: 'cash_flow' as const };
    expect(readSheets(grid, [choice]).rows).toHaveLength(2);
  });

  it.each([
    'Sample Retirement Plan, USD',
    'Partner: Sample Teachers Investment Plan',
    'Estimated values at September 30, 2026, USD',
    'Holdings of Sample Beach Co-Invest I, without the budget, USD',
  ])('is told from one that only sounds like it: %s', (title) => {
    const reading = read('Holdings', title, ...HOLDINGS);
    expect(codesOf(reading)).not.toContain('planned');
    expect(codesOf(reading)).not.toContain('planned_among');
    expect(values(reading, 'company', 'cost')).toEqual([
      'Trial Cedar Holdings | 1000000.00',
      'Trial Oak Holdings | 2000000.00',
    ]);
  });

  it.each(['Budget and actual figures, USD', 'Performance against plan, USD'])(
    'is read with a warning where it has both and nothing tells them apart: %s',
    (title) => {
      const reading = read('Holdings', title, ...HOLDINGS);
      expect(reading.rows).toHaveLength(2);
      expect(said(reading)).toContain(
        `warning A1: The title in A1 says "${title}", and nothing on the sheet says which of its figures are planned. All of them are read: leave out the rows that are not on record.`,
      );
      // A column of the budget is told by its own heading.
      const told = read(
        'KPIs vs budget',
        'Trial Cedar Holdings, USD in thousands',
        ' | Q3 2026 | Budget',
        'Revenue LTM | 100000 | 110000',
        'Net debt | 40000 | 39000',
      );
      expect(values(told, 'periodEnd', 'revenueLtm')).toEqual(['2026-09-30 | 100000000.00']);
      expect(codesOf(told)).not.toContain('planned_among');
    },
  );

  it('is told of each sheet of a file that is called so, unless one of them is the plan', () => {
    const grids = ['Trial Cedar', 'Trial Oak'].map((name) =>
      drawnSheet(name, `\n${[`${name} Holdings`, 'USD in thousands', ...QUARTERS].join('\n')}\n`),
    );
    const told = `warning: The file is called "2027 budget", and nothing on the sheet says whether its figures are planned. They are read: leave the sheet out if they are not on record.`;
    const reading = readSheets(grids, [], '2027 budget.xlsx');
    expect(reading.rows).toHaveLength(4);
    for (const { name } of grids) expect(saidLines(sheetOf(reading, name))).toContain(told);

    const plan = drawnSheet('2027 budget', `\n${['Trial Oak Holdings', ...QUARTERS].join('\n')}\n`);
    const own = readSheets([...grids.slice(0, 1), plan], [], '2027 budget.xlsx');
    expect(own.rows).toHaveLength(2);
    expect(codesOf(own)).not.toContain('planned_file');
  });

  it('is read where its own headings say which figures are the actual ones', () => {
    const reading = read(
      '2026 Budget',
      'Trial Cedar Holdings, USD in thousands',
      ' | FY2025A | FY2026B',
      'Revenue | 90000 | 110000',
      'Net debt | 41000 | 39000',
    );
    expect(values(reading, 'periodEnd', 'revenueLtm', 'netDebt')).toEqual([
      '2025-12-31 | 90000000.00 | 41000000.00',
    ]);
  });

  it('is no list of deals, whose figures are expected by nature', () => {
    const reading = read(
      'Pipeline',
      'Expected deals 2027, USD',
      'Deal name | Company | Date received | Target commitment',
      'Project Heron | Trial Cedar Holdings | 10/1/2026 | 5000000',
      'Project Egret | Trial Oak Holdings | 10/5/2026 | 7000000',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'deal' });
    expect(reading.rows).toHaveLength(2);
  });
});

describe('a name given once, on a row that is not taken', () => {
  const LINES = [
    'Company | Security | Cost | FMV | Status',
    'Trial Cedar Holdings | Common stock | 1000000 | 1500000 | Final',
    ' | Preferred stock | 2000000 | 2500000 | Final',
    'Trial Oak Holdings | Common stock | 3000000 | 3500000 | Superseded',
    ' | Common stock | 3100000 | 3600000 | Final',
    ' | Preferred stock | 4000000 | 4500000 | Final',
  ];
  const TITLE = 'Sample Beach Co-Invest I, USD, as of September 30, 2026';

  it('is still the one of the rows under it, when the row was replaced', () => {
    expect(values(read('Holdings', TITLE, ...LINES), 'company', 'cost')).toEqual([
      'Trial Cedar Holdings | 3000000.00',
      'Trial Oak Holdings | 7100000.00',
    ]);
  });

  it('is so when the row is planned, or left out by a person', () => {
    const lines = LINES.map((line) => line.replace('Superseded', 'Projected'));
    expect(values(read('Holdings', TITLE, ...lines), 'company', 'cost')).toEqual([
      'Trial Cedar Holdings | 3000000.00',
      'Trial Oak Holdings | 7100000.00',
    ]);
    const all = LINES.map((line) => line.replace('Superseded', 'Final'));
    const grid = drawnSheet('Holdings', `\n${[TITLE, ...all].join('\n')}\n`);
    const choice = { sheet: 'Holdings', use: true, leaveOut: [5] };
    expect(values(readSheets(grid, [choice]), 'company', 'cost')).toEqual([
      'Trial Cedar Holdings | 3000000.00',
      'Trial Oak Holdings | 7100000.00',
    ]);
  });
});

describe('rows that are planned among others', () => {
  it.each([
    ['Status', 'Actual', 'Projected'],
    ['Status', 'Settled', 'Forecast'],
    ['Actual / Forecast', 'A', 'F'],
    ['', 'Actual', 'Expected'],
    ['Comments', 'Paid', 'Projected'],
    ['Projected?', 'No', 'Yes'],
    ['Status', 'Paid', 'Pending'],
    ['Status', 'Paid', 'Not yet paid'],
    ['Paid?', 'Yes', 'No'],
  ])('are told by a column: "%s" with "%s" and "%s"', (heading, actual, planned) => {
    const reading = read(
      'Cash flows',
      'Sample Beach Co-Invest I, USD',
      `${LEDGER} | ${heading}`,
      ...FLOWS.map((line) => `${line} | ${actual}`),
      ...LATER.map((line) => `${line} | ${planned}`),
    );
    expect(values(reading, 'date', 'amount')).toEqual([
      '2026-03-31 | 1000000.00',
      '2026-06-30 | 400000.00',
    ]);
    const column = heading === '' ? 'Column E' : `Column E, "${heading}",`;
    const why = `${column} says "${planned}", and what is planned or expected is not on record.`;
    expect(skippedLines(sheetOf(reading)).slice(1)).toEqual([`5: ${why}`, `6: ${why}`]);
    expect(said(reading).filter((line) => line.startsWith('warning'))).toEqual([]);
  });

  it('are told by a word given once over its rows, and not by a remark on one of them', () => {
    const rows = [...FLOWS, ...LATER];
    const block = (heading: string, words: readonly string[]): string[] => [
      ...['Sample Beach Co-Invest I, USD', `${LEDGER} | ${heading}`],
      ...rows.map((line, i) => `${line} | ${words[i] ?? ''}`),
    ];
    const once = read('Cash flows', ...block('Status', ['Actual', '', 'Projected', '']));
    expect(values(once, 'date')).toEqual(['2026-03-31', '2026-06-30']);
    expect(skippedLines(sheetOf(once)).slice(-1)).toEqual([
      '6: Column E, "Status", says "Projected" over it, and what is planned or expected is not on record.',
    ]);
    const remark = read('Cash flows', ...block('Comments', ['Projected']));
    expect(values(remark, 'date')).toEqual(['2026-06-30', '2027-03-31', '2027-06-30']);

    const [grid] = [drawnSheet('Cash flows', `\n${block('Status', ['Projected']).join('\n')}\n`)];
    const merged = readSheets({ ...grid, merged: ['E3:E5'] });
    expect(values(merged, 'date')).toEqual(['2027-06-30']);
  });

  it('are told by their type, which is no payment then', () => {
    const reading = read(
      'Cash flows',
      'Sample Beach Co-Invest I, USD',
      LEDGER,
      ...FLOWS,
      '3/31/2027 | Trial Cedar Holdings | Projected distribution | 500000',
      '6/30/2027 | Trial Oak Holdings | Expected capital call | 600000',
    );
    expect(sheetOf(reading).needs).toEqual([]);
    expect(values(reading, 'date')).toEqual(['2026-03-31', '2026-06-30']);
    expect(skippedLines(sheetOf(reading)).slice(1)).toEqual([
      '5: Its type is "Projected distribution", and what is planned or expected is not on record.',
      '6: Its type is "Expected capital call", and what is planned or expected is not on record.',
    ]);
  });

  it('are told by a letter behind their period, which an actual one can have too', () => {
    const reading = read(
      'KPIs',
      'Company figures, USD in thousands',
      'Company | Period | Revenue LTM | EBITDA LTM',
      'Trial Cedar Holdings | FY2025A | 90000 | 18000',
      'Trial Cedar Holdings | Q3 2026A | 100000 | 20000',
      'Trial Cedar Holdings | Q4 2026F | 110000 | 22000',
      'Trial Cedar Holdings | FY2027B | 120000 | 24000',
    );
    expect(values(reading, 'periodEnd', 'revenueLtm')).toEqual([
      '2025-12-31 | 90000000.00',
      '2026-09-30 | 100000000.00',
    ]);
    expect(skippedLines(sheetOf(reading)).slice(1)).toEqual([
      '5: Column B, "Period", says "Q4 2026F", and what is planned or expected is not on record.',
      '6: Column B, "Period", says "FY2027B", and what is planned or expected is not on record.',
    ]);
  });

  it('are pending only where that is said of a payment or a commitment, and not of a value', () => {
    const status = (lines: readonly string[]): string[] =>
      lines.map((line, i) => `${line} | ${['Status', 'Closed', 'Pending'][i] ?? ''}`);
    const commitments = read('Commitments', 'USD', ...status(COMMITMENTS));
    expect(values(commitments, 'fund')).toEqual(['Example Growth Partners IV, L.P.']);
    const holdings = read('Holdings', 'September 30, 2026, USD', ...status(HOLDINGS));
    expect(holdings.rows).toHaveLength(2);
  });

  it('are read once a person leaves out the column that says so', () => {
    const lines = [...FLOWS.map((l) => `${l} | Actual`), ...LATER.map((l) => `${l} | Projected`)];
    const grid = drawnSheet('Cash flows', `\n${[`${LEDGER} | Status`, ...lines].join('\n')}\n`);
    expect(readSheets(grid).rows).toHaveLength(2);
    const choice = { sheet: 'Cash flows', use: true, columns: { E: null } };
    expect(readSheets(grid, [choice]).rows).toHaveLength(4);
  });

  it('are told by a heading over them', () => {
    const reading = read(
      'Cash flows',
      'Sample Beach Co-Invest I, USD',
      LEDGER,
      'Actual',
      ...FLOWS,
      'Projected cash flows',
      ...LATER,
    );
    expect(sheetOf(reading).needs).toEqual([]);
    expect(rowLines(reading).filter((line) => /error|warning/.test(line))).toEqual([]);
    expect(values(reading, 'date', 'amount')).toEqual([
      '2026-03-31 | 1000000.00',
      '2026-06-30 | 400000.00',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '3: It is a heading over the rows under it, and says what they are, not whose.',
      '6: It is a heading over the rows under it, and says that they are planned.',
      '7: It is planned or expected, and not on record.',
      '8: It is planned or expected, and not on record.',
    ]);
  });

  it('end with the next name where they stand under one, and go on over names where they do not', () => {
    const block = (name: string, first: string, second: string): string[] => [
      ...[name, first, ...FLOWS.slice(0, 1), second, ...LATER.slice(0, 1)],
    ];
    const under = read(
      'Cash flows',
      LEDGER,
      ...block('Sample Beach Co-Invest I', 'Actual', 'Projected'),
      'Sample Beach Co-Invest II',
      ...FLOWS.slice(1),
      ...['Projected', ...LATER.slice(1)],
    );
    expect(values(under, 'vehicle', 'date')).toEqual([
      'Sample Beach Co-Invest I | 2026-03-31',
      'Sample Beach Co-Invest II | 2026-06-30',
    ]);
    const over = read(
      'Cash flows',
      LEDGER,
      ...['Actual', 'Sample Beach Co-Invest I', ...FLOWS.slice(0, 1)],
      ...['Sample Beach Co-Invest II', ...FLOWS.slice(1)],
      ...['Projected', 'Sample Beach Co-Invest I', ...LATER.slice(0, 1)],
      ...['Sample Beach Co-Invest II', ...LATER.slice(1)],
    );
    expect(values(over, 'vehicle', 'date')).toEqual([
      'Sample Beach Co-Invest I | 2026-03-31',
      'Sample Beach Co-Invest II | 2026-06-30',
    ]);
  });

  it('are no part of a total that is compared, unless it is of the actual ones', () => {
    const reading = read(
      'Holdings',
      'Company | Cost | FMV',
      'Actual',
      ...['Trial Cedar Holdings | 100 | 150', 'Trial Oak Holdings | 200 | 250'],
      'Total | 300 | 400',
      'Planned',
      'Trial Pine Holdings | 50 | 50',
      'Total planned | 50 | 50',
      'Grand total | 350 | 450',
    );
    expect(values(reading, 'company')).toEqual(['Trial Cedar Holdings', 'Trial Oak Holdings']);
    expect(totals(reading)).toEqual(['5: cost 300.00 is 300.00', '5: value 400.00 is 400.00']);
    expect(skippedLines(sheetOf(reading)).slice(-2)).toEqual([
      '8: It is a total of other rows, and is not compared with them here.',
      '9: It is a total of other rows, and is not compared with them here.',
    ]);
  });

  it('are told for company figures too, in a list and with a row for each figure', () => {
    const listed = read(
      'KPIs',
      'Company figures, USD in thousands',
      'Company | Scenario | Quarter | Revenue LTM | EBITDA LTM',
      'Trial Cedar Holdings | Budget | Q3 2026 | 110000 | 22000',
      'Trial Cedar Holdings | Actual | Q3 2026 | 100000 | 20000',
      'Trial Oak Holdings | Base case | Q3 2026 | 90000 | 12000',
      'Trial Oak Holdings | Actual | Q3 2026 | 80000 | 10000',
    );
    expect(values(listed, 'company', 'revenueLtm')).toEqual([
      'Trial Cedar Holdings | 100000000.00',
      'Trial Oak Holdings | 80000000.00',
    ]);

    const long = read(
      'KPIs',
      'Company figures, USD in thousands',
      'Company | Scenario | Metric | Q3 2026 | Q2 2026',
      'Trial Cedar Holdings | Budget | Revenue LTM | 110000 | 108000',
      'Trial Cedar Holdings | Budget | EBITDA LTM | 22000 | 21000',
      'Trial Cedar Holdings | Actual | Revenue LTM | 100000 | 98000',
      'Trial Cedar Holdings | Actual | EBITDA LTM | 20000 | 19000',
    );
    expect(values(long, 'periodEnd', 'revenueLtm', 'ebitdaLtm')).toEqual([
      '2026-09-30 | 100000000.00 | 20000000.00',
      '2026-06-30 | 98000000.00 | 19000000.00',
    ]);
    expect(skippedLines(sheetOf(long))[1]).toBe(
      '3: Column B, "Scenario", says "Budget", and what is planned or expected is not on record.',
    );
    expect(said(long).filter((line) => line.startsWith('warning'))).toEqual([]);
    expect(said(long)).toContain(
      'note B2: Column B, "Scenario", is not read: it says which rows are planned, and those are left out.',
    );
  });

  it('go on under a heading inside them, and end with the actual ones', () => {
    const part = (name: string, revenue: number, debt: number): string[] => [
      ...[name, `Revenue LTM | ${revenue}`, 'Leverage', `Net debt | ${debt}`],
    ];
    const over = ['Trial Cedar Holdings', 'USD in thousands', ' | Q3 2026'];
    const budget = part('Budget', 110000, 39000);
    const actual = part('Actual', 100000, 40000);
    for (const parts of [
      [...budget, ...actual],
      [...actual, ...budget],
    ])
      expect(values(read('KPIs', ...over, ...parts), 'revenueLtm', 'netDebt')).toEqual([
        '100000000.00 | 40000000.00',
      ]);
    const only = read('KPIs', ...over, ...budget);
    expect(only.rows).toEqual([]);
    expect(saidLines(sheetOf(only))[0]).toBe(
      'warning A4: All its figures stand under "Budget". What is planned or expected is not on record, so nothing on it is read.',
    );
  });

  it('are told by a case over some figures of a company', () => {
    const block = (revenue: number, netDebt: number): string[] => [
      `Revenue LTM | ${revenue}`,
      `Net debt | ${netDebt}`,
    ];
    const reading = read(
      'KPIs',
      ...['Trial Cedar Holdings', 'USD in thousands', ' | Q3 2026'],
      ...['Management case', ...block(110000, 39000), 'Actual', ...block(100000, 40000)],
    );
    expect(values(reading, 'company', 'revenueLtm', 'netDebt')).toEqual([
      'Trial Cedar Holdings | 100000000.00 | 40000000.00',
    ]);
  });

  it('are deals, notices and names like any other where that is what a list holds', () => {
    const reading = read(
      'Pipeline',
      'Deal name | Company | Date received | Target commitment | Status',
      'Project Heron | Trial Cedar Holdings | 10/1/2026 | 5000000 | Expected',
      'Project Egret | Trial Oak Holdings | 10/5/2026 | 7000000 | Planned',
    );
    expect(reading.rows).toHaveLength(2);
  });
});
