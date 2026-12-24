import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What an investment is worth under or beside its payments is a value of that day, and an entry of
 * its own (decision 0041, D51).
 */

const TODAY = '2026-12-23';
const read = (lines: string, choices: BookSheetChoice[] = [], today = TODAY): BookFileReading =>
  readSheets(drawnSheet('Sheet1', `\n${lines.trim()}\n`), choices, 'Book.xlsx', today);
/** The sheets of one file. */
const readAll = (sheets: Record<string, string>): BookFileReading =>
  readSheets(
    Object.entries(sheets).map(([name, lines]) => drawnSheet(name, `\n${lines.trim()}\n`)),
    [],
    'Book.xlsx',
    TODAY,
  );
/** Each entry with what it holds: "Sheet1, our value: mark, 2". */
const entries = ({ sheets, rows }: BookFileReading): string[] =>
  sheets.map(
    ({ name, use, kind }) =>
      `${name}: ${use ? (kind ?? 'nothing') : 'left out'}, ${rows.filter((row) => row.sheet === name).length}`,
  );
const values = (reading: BookFileReading): string[] =>
  rowLines(reading).filter((line) => line.includes(' mark: '));
const asked = ({ sheets }: BookFileReading): string[] =>
  sheets.flatMap(({ needs }) => needs.map(({ field }) => field));
/** What is said of the values, on their lines and beside the sheet. */
const said = ({ sheets }: BookFileReading, name = 'Sheet1'): string => {
  const [sheet] = sheets.filter((one) => one.name === name);
  if (sheet === undefined) return '';
  const left = skippedLines(sheet).filter(
    (line) => line.includes('worth') || /\bvalue\b/.test(line),
  );
  return [...left, ...sheet.findings.map(({ message }) => message)].join('\n');
};

const NAMED = `
Trial Cedar Holdings - investment cash flows (USD)

Date | Amount | Comment
2022-04-14 | (18,500,000) | First payment
2023-06-30 | 925,000 | Dividend
2025-03-28 | 3,400,000 | Partial sale
2026-09-30 | 29,800,000 | Fair value`;

describe('what an investment is worth under its payments', () => {
  it('is an entry of its own, with the company, the day and the currency of the payments', () => {
    const reading = read(NAMED);
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 3', 'Sheet1, our value: mark, 1']);
    expect(values(reading)).toEqual([
      '7 mark: asOf 2026-09-30 A7, value 29800000.00 B7, company Trial Cedar Holdings, currency USD',
    ]);
    expect(asked(reading)).toEqual([]);
    expect(said(reading)).toContain(
      '7: It gives a value at a date, which is no cash flow. "Sheet1, our value" reads it.',
    );
    expect(said(reading, 'Sheet1, our value')).toBe(
      'It has what the investments on "Sheet1" are worth: that entry has the payments, and this one has our value.',
    );
    const [, own] = reading.sheets;
    expect(own?.columns.map(({ letter, field }) => `${letter} ${field ?? ''}`)).toEqual([
      'A asOf',
      'B value',
    ]);
    expect(own?.fixed.map(({ field, from }) => `${field}: ${from}`)).toEqual([
      'company: the title in A1',
      'currency: the title in A1',
    ]);
  });

  it('is found by the return under the list, with no word of a value', () => {
    const reading = read(`
Trial Cedar Holdings (USD)

Date | Amount
2022-04-14 | -18500000
2023-06-30 | 925000
2025-03-28 | 3400000
2026-09-30 | 29800000

XIRR | 15.7%`);
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 3', 'Sheet1, our value: mark, 1']);
    expect(said(reading)).toContain('"Sheet1, our value" reads it.');
  });

  it('is read from a column of its own, in the unit of the title', () => {
    const reading = read(`
Demo Quill Software, flows ($m)

Date | Paid in | Received | Fair value
30-Jun-23 | 7.5 | |
14-Nov-25 | | 6.1 |
30-Sep-26 | | | 5.6`);
    expect(values(reading)).toEqual([
      '6 mark: asOf 2026-09-30 A6, value 5600000.00 D6, company Demo Quill Software, currency USD',
    ]);
    expect(said(reading)).toContain(
      'Column D, "Fair value", gives what the investment is worth, and no money that moved. "Sheet1, our value" reads it.',
    );
  });

  it('is read for each name over a column, from the last line', () => {
    const reading = read(`
Gross IRR by investment - Sample Beach Co-Invest II, L.P.
USD, money paid in is negative. Last line = fair value at 30 September 2026.

 | Trial Cedar Holdings | Trial Larkspur Software
2022-04-14 | -18500000 |
2022-11-03 | | -12000000
2025-03-28 | 3400000 |
2026-09-30 | 29800000 | 21450000

XIRR | 15.7% | 11.2%`);
    expect(values(reading)).toEqual([
      '8 mark: company Trial Cedar Holdings B4, asOf 2026-09-30 A8, value 29800000.00 B8, vehicle Sample Beach Co-Invest II, L.P., currency USD',
      '8 mark: company Trial Larkspur Software C4, asOf 2026-09-30 A8, value 21450000.00 C8, vehicle Sample Beach Co-Invest II, L.P., currency USD',
    ]);
    expect(said(reading)).toContain(
      'Row 8, 2026-09-30, gives what each company is worth and is no money received, as the title in A2 says. "Sheet1, our value" reads them.',
    );
  });

  it('is read under each of several lists side by side', () => {
    const reading = read(`
XIRR by deal (USD)

Trial Cedar Holdings | | | Trial Larkspur Software |
Date | Amount | | Date | Amount
2022-04-14 | -18500000 | | 2022-11-03 | -12000000
2025-03-28 | 3400000 | | 2026-09-30 | 21450000
2026-09-30 | 29800000 | | |

IRR | 15.7% | | IRR | 11.2%`);
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 3', 'Sheet1, our value: mark, 2']);
    expect(values(reading).map((line) => /\d mark.*value \S+ \S+/.exec(line)?.[0])).toEqual([
      '7 mark: company Trial Cedar Holdings A3, asOf 2026-09-30 A7, value 29800000.00 B7,',
      '6 mark: company Trial Larkspur Software D3, asOf 2026-09-30 D6, value 21450000.00 E6,',
    ]);
    expect(said(reading)).toMatch(/are no payments: a return .* "Sheet1, our value" reads them\./);
  });

  it('is read from the last of the days across', () => {
    const reading = read(`
Investment | 2022-04-14 | 2022-11-03 | 2025-03-28 | 2026-09-30
Trial Cedar Holdings | -18500000 | | 3400000 | 29800000
Trial Larkspur Software | | -12000000 | | 21450000
Demo Foundry Group | | -9000000 | 3050000 | 16900000`);
    expect(values(reading)).toEqual([
      '2 mark: company Trial Cedar Holdings A2, asOf 2026-09-30 E1, value 29800000.00 E2, currency USD',
      '3 mark: company Trial Larkspur Software A3, asOf 2026-09-30 E1, value 21450000.00 E3, currency USD',
      '4 mark: company Demo Foundry Group A4, asOf 2026-09-30 E1, value 16900000.00 E4, currency USD',
    ]);
    expect(asked(reading)).toEqual([]);
  });

  it('is of the investment on its line, and has the currency there', () => {
    const reading = read(`
Sample Cove Co-Invest III: all flows

Investment | Date | Type | Amount | Ccy
Demo Quill Software | 2023-06-30 | Capital call | (7,500,000) | EUR
Demo Quill Software | 2025-11-14 | Distribution | 6,100,000 | EUR
Demo Quill Software | 2026-09-30 | NAV | 5,600,000 | EUR
Sample Copperleaf Dental | 2022-03-15 | Capital call | (10,000,000) | USD
Sample Copperleaf Dental | 2026-09-30 | NAV | 12,250,000 | USD`);
    expect(values(reading).map((line) => line.replace(/, vehicle.*/, ''))).toEqual([
      '6 mark: company Demo Quill Software A6, currency EUR E6, asOf 2026-09-30 B6, value 5600000.00 D6',
      '8 mark: company Sample Copperleaf Dental A8, currency USD E8, asOf 2026-09-30 B8, value 12250000.00 D8',
    ]);
  });

  it('is of none where its line names another investment, vehicle or currency than the payments', () => {
    const list = (heading: string, paid: string, valued: string): string => `
Flows by deal

Deal | ${heading} | Date | Type | Amount
Demo Quill Software | ${paid} | 2023-06-30 | Contribution | 7500000
Demo Quill Software | ${paid} | 2025-11-14 | Distribution | 6100000
${valued} | 2026-09-30 | NAV | 5600000`;
    const VEHICLE = 'Sample Cove Co-Invest III';
    for (const lines of [
      list('Vehicle', VEHICLE, `Trial Larch Foods | ${VEHICLE}`),
      list('Vehicle', VEHICLE, 'Demo Quill Software | Sample Cove Co-Invest II'),
      list('Vehicle', '', 'Demo Quill Software | Sample Cove Co-Invest II'),
      list('Currency', 'USD', 'Demo Quill Software | EUR'),
    ]) {
      const reading = read(lines);
      expect(values(reading), lines).toEqual([]);
      expect(said(reading), lines).toContain('no cash flow. Add it on a sheet of its own');
    }
    expect(values(read(list('Vehicle', VEHICLE, `Demo Quill | ${VEHICLE}`)))).toHaveLength(1);
    expect(values(read(list('Currency', '$', 'Demo Quill Software | USD')))).toHaveLength(1);
  });

  it('is none of ours in another currency, or where it is of all investors', () => {
    const called = (words: string): string[] => values(read(NAMED.replace('Fair value', words)));
    expect(called('NAV (USD)')).toHaveLength(1);
    expect(called('NAV (EUR)')).toEqual([]);
    expect(called('Equity value (100%)')).toEqual([]);
  });

  it('gets a word where it is far from what was paid in: of all of a company, or in another unit', () => {
    const valued = (amount: string): string =>
      said(read(NAMED.replace('29,800,000', amount)), 'Sheet1, our value');
    expect(valued('29,800,000')).not.toContain('Check');
    expect(valued('185,000,000')).not.toContain('Check');
    expect(valued('450,000,000')).toContain(
      'Row 7: 450,000,000.00 is more than 10 times what was paid in here. Check that it is what our part is worth, and not all of the investment.',
    );
    expect(valued('29.8')).toContain(
      'Row 7: 29.80 is less than a thousandth of what was paid in here. Check that it is in the same unit.',
    );
  });

  it('can be of all the investments under an empty line, and is then of none', () => {
    const list = (gap: string): string => `
Flows by deal (USD)

Deal | Date | Type | Amount
Demo Quill Software | 2023-06-30 | Contribution | 7500000
 | 2025-11-14 | Distribution | 6100000
Trial Larch Foods | 2024-06-28 | Contribution | 4500000${gap}
 | 2026-09-30 | NAV | 4900000`;
    expect(values(read(list('')))[0]).toContain('company Trial Larch Foods A6');
    const apart = read(list('\n'));
    expect(values(apart)).toEqual([]);
    expect(said(apart)).toContain('8: It gives a value at a date, which is no cash flow. Add it');
  });

  it('is read at the end of each quarter between the payments, beside what adds up and a ratio', () => {
    const reading = read(`
Example Curlew Fund VII, L.P. in Demo Headland Fund of Funds II (USD)

Date | Event | Call | Back to us | NAV | Paid in, net | NAV / paid in
2025-11-20 | Call 1 | 750000 | | | 750000 |
2025-12-31 | Quarter end | | | 690000 | 750000 | 0.92x
2026-03-12 | Call 2 | 812500 | | | 1562500 |
2026-03-31 | Quarter end | | | 1455000 | 1562500 | 0.93x
2026-06-18 | Second close, money back | | 412500 | | 1150000 |
2026-06-30 | Quarter end | | | 1090000 | 1150000 | 0.95x`);
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 3', 'Sheet1, our value: mark, 3']);
    expect(
      values(reading).map((line) => /asOf (\S+) \S+, value (\S+)/.exec(line)?.slice(1)),
    ).toEqual([
      ['2025-12-31', '690000.00'],
      ['2026-03-31', '1455000.00'],
      ['2026-06-30', '1090000.00'],
    ]);
  });

  it('is of the investment that is named once over its lines, and is one of those lines', () => {
    const reading = read(`
Sample Cove Co-Invest III: all flows, USD

Investment | Date | Type | Amount
Demo Quill Software | 2023-06-30 | Capital call | (7,500,000)
 | 2025-11-14 | Distribution | 6,100,000
 | 2026-09-30 | NAV | 5,600,000
Mock Wren Logistics | 2021-11-04 | Capital call | (8,000,000)
 | 2025-12-19 | Distribution | 19,600,000
Sample Copperleaf Dental | 2022-03-15 | Capital call | (10,000,000)
 | 2026-09-30 | NAV | 12,250,000`);
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 5', 'Sheet1, our value: mark, 2']);
    const named = reading.rows.map(({ values: { company } }) => company);
    expect(named).toEqual([
      ...['Demo Quill Software', 'Demo Quill Software'],
      ...['Mock Wren Logistics', 'Mock Wren Logistics', 'Sample Copperleaf Dental'],
      ...['Demo Quill Software', 'Sample Copperleaf Dental'],
    ]);
  });
});

describe('a value under some payments', () => {
  const ADD = 'on a sheet of its own, with the investment, the date and the value.';
  const typed = (last: string, title = 'Demo Quill Software, flows (USD)'): BookFileReading =>
    read(`
${title}

Date | Type | Amount
2023-06-30 | Contribution | 7,500,000
2025-11-14 | Distribution | 6,100,000
${last}`);

  it('is nothing where there is none', () => {
    expect(entries(typed('2026-02-10 | Distribution | 250,000'))).toEqual(['Sheet1: cash_flow, 3']);
  });

  it.each([
    ['an amount below nought', '2026-09-30 | NAV | (5,600,000)'],
    ['two amounts on one day', '2026-09-30 | NAV | 5,600,000\n2026-09-30 | NAV | 5,900,000'],
  ])('is not read where it has %s, and says how to add it', (_, lines) => {
    const reading = typed(lines);
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 2']);
    expect(said(reading)).toContain(`which is no cash flow. Add it ${ADD}`);
    expect(asked(reading)).toEqual([]);
  });

  it('is not read where its column has another unit than the payments', () => {
    const reading = read(`
Demo Quill Software, flows (USD)

Date | Paid in | Received | Fair value ($m)
30-Jun-23 | 7,500,000 | |
14-Nov-25 | | 6,100,000 |
30-Sep-26 | | | 5.6`);
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 2']);
    expect(said(reading)).toContain(`and no money that moved. Add it ${ADD}`);
  });

  it('is not read where it is of a fund and nothing says which vehicle holds it', () => {
    const reading = typed('2026-09-30 | NAV | 5,600,000', 'Example Curlew Fund VII, L.P. (USD)');
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 2']);
    expect(asked(reading)).toEqual([]);
    expect(said(reading)).toContain(`Add it ${ADD}`);
  });

  it('is not read under what clients paid in: their shares are on their capital accounts', () => {
    const reading = read(`
Sample Cove Co-Invest III: client flows, USD

Client | Date | Type | Amount
Demo Pension Plan | 2023-06-30 | Contribution | 7,500,000
Demo Pension Plan | 2025-11-14 | Distribution | 6,100,000
Demo Pension Plan | 2026-09-30 | NAV | 5,600,000`);
    expect(reading.sheets).toHaveLength(1);
    expect(values(reading)).toEqual([]);
  });

  it('waits for what the payments are asked, and asks nothing itself', () => {
    const lines = `
XIRR by deal, Co-Invest II (USD)

Trial Cedar Holdings | | | Trial Larkspur Software |
Date | Amount | | Date | Amount
2022-04-14 | -18500000 | | 2022-11-03 | -12000000
2025-03-28 | 3400000 | | 2026-09-30 | 21450000
2026-09-30 | 29800000 | | |

IRR | 15.7% | | IRR | 11.2%`;
    const open = read(lines);
    expect(entries(open)).toEqual(['Sheet1: cash_flow, 3']);
    expect(asked(open)).toEqual(['vehicle']);
    expect(said(open)).toContain(
      'They are read as an entry of their own once what is asked here is answered.',
    );
    const vehicle = 'Sample Beach Co-Invest II, L.P.';
    const settled = read(lines, [{ sheet: 'Sheet1', use: true, fixed: { vehicle } }]);
    expect(entries(settled)).toEqual(['Sheet1: cash_flow, 3', 'Sheet1, our value: mark, 2']);
    expect(asked(settled)).toEqual([]);
    expect(values(settled).every((line) => line.includes(`vehicle ${vehicle}`))).toBe(true);
  });

  it('is read where its day is in the words that call it a value', () => {
    const reading = typed('NAV 30 September 2026 | | 5,600,000');
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 2', 'Sheet1, our value: mark, 1']);
    expect(values(reading)[0]).toContain('asOf 2026-09-30 A6, value 5600000.00 C6');
  });

  it('has a minus where money back has one, and is worth its size', () => {
    const reading = read(`
Flows by deal (USD), calls are plus and money back is minus

Deal | Date | Type | Amount
Demo Quill Software | 2023-06-30 | Contribution | 7500000
Demo Quill Software | 2025-11-14 | Distribution | -6100000
Demo Quill Software | 2026-09-30 | NAV | -5600000`);
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 2', 'Sheet1, our value: mark, 1']);
    expect(values(reading)[0]).toContain('asOf 2026-09-30 B6, value 5600000.00 D6');
  });

  it('has the currency of the book where the file names none, and says so as the payments do', () => {
    const reading = read(NAMED.replace(' (USD)', ''));
    const NONE = 'The file names no currency, so its amounts are read as USD';
    expect(said(reading)).toContain(NONE);
    expect(said(reading, 'Sheet1, our value')).toContain(NONE);
  });

  it('is none on a day that is still to come, or with what came back in it', () => {
    const rest = 'It gives a value at a date, which is no cash flow.';
    const ahead = `${rest} Its day is still to come, so nothing is worth that yet.`;
    for (const [last, reason] of [
      ['2026-12-31 | NAV | 5,600,000', ahead],
      ['2030-12-31 | Terminal value | 12,000,000', ahead],
      ['2026-09-30 | Total value | 11,700,000', rest],
      ['2026-09-30 | Balance | (1,400,000)', rest],
    ] as const) {
      const reading = typed(last);
      expect(entries(reading), last).toEqual(['Sheet1: cash_flow, 2']);
      expect(skippedLines(sheetOf(reading)).at(-1), last).toBe(`6: ${reason}`);
    }
  });

  it('is what a person makes of it', () => {
    const own = { sheet: 'Sheet1, our value', use: true };
    const without = read(NAMED, [{ ...own, use: false }]);
    expect(entries(without)).toEqual(['Sheet1: cash_flow, 3', 'Sheet1, our value: left out, 0']);
    expect(said(without)).toContain('You left it out of "Sheet1, our value".');

    const line = read(NAMED, [{ ...own, leaveOut: [7] }]);
    expect(values(line)).toEqual([]);
    expect(line.sheets.at(-1)?.skipped).toEqual([
      { row: 7, reason: 'You left it out.', text: '2026-09-30 | 29,800,000 | Fair value' },
    ]);
    expect(said(line)).toContain('You left it out of "Sheet1, our value".');

    // A person who leaves the payments out can still want the value.
    const alone = read(NAMED, [{ sheet: 'Sheet1', use: false }]);
    expect(entries(alone)).toEqual(['Sheet1: left out, 0', 'Sheet1, our value: mark, 1']);

    const other = read(NAMED, [{ ...own, fixed: { company: 'Trial Cedar Group' } }]);
    expect(values(other).join()).toContain('company Trial Cedar Group');
  });
});

describe('a value that another sheet of the file gives', () => {
  const VEHICLE = 'Sample Beach Co-Invest II, L.P.';
  const flows = (last: string): string => `
Trial Cedar Holdings - investment cash flows (USD)
${VEHICLE}

Date | Amount | Comment
2022-04-14 | (18,500,000) | First payment
2025-03-28 | 3,400,000 | Partial sale
2026-09-30 | ${last} | Fair value`;
  const schedule = (vehicle = VEHICLE): string => `
Schedule of investments - ${vehicle}
USD, as of 30 September 2026

Company | Cost | Fair value
Trial Cedar Holdings | 18,500,000 | 29,800,000
Demo Foundry Group | 15,250,000 | 16,900,000`;
  const both = (last: string, vehicle?: string): BookFileReading =>
    readAll({ Schedule: schedule(vehicle), Cedar: flows(last) });

  it('is read from there', () => {
    const reading = both('29,800,000');
    expect(entries(reading)).toEqual(['Schedule: holding, 2', 'Cedar: cash_flow, 2']);
    expect(said(reading, 'Cedar')).toContain(
      '"Schedule" gives it as well, and it is read from there.',
    );
  });

  it('is told apart where the two do not agree', () => {
    const reading = both('30,650,000');
    expect(entries(reading)).toEqual(['Schedule: holding, 2', 'Cedar: cash_flow, 2']);
    expect(said(reading, 'Cedar')).toContain(
      '"Schedule" gives it as 29,800,000.00, and that is what is read.',
    );
  });

  it('is its own where the other one is of another vehicle', () => {
    const reading = both('29,800,000', 'Sample Cove Co-Invest III, L.P.');
    expect(entries(reading)).toEqual([
      'Schedule: holding, 2',
      'Cedar: cash_flow, 2',
      'Cedar, our value: mark, 1',
    ]);
  });

  it('is read once where two sheets have the same payments', () => {
    const reading = readAll({ Gross: flows('29,800,000'), Net: flows('29,800,000') });
    expect(values(reading)).toHaveLength(1);
    expect(reading.rows.filter(({ kind }) => kind === 'cash_flow')).toHaveLength(2);
  });
});

describe('the last amount of a list with a return under it, and no word beside it', () => {
  const list = (lines: string, title = ''): string => `
Trial Larkspur Software (USD)${title}

Date | Amount
${lines}

XIRR | 15.7%`;
  const ONE = ['2018-11-05 | -12000000', '2022-09-30 | 21450000'];

  it('is the value of today after one payment too, not long after its day', () => {
    const lines = list('2022-11-03 | -12000000\n2026-09-30 | 21450000');
    expect(entries(read(lines))).toEqual(['Sheet1: cash_flow, 1', 'Sheet1, our value: mark, 1']);
  });

  it('is asked about where it is years old, because the deal can have been sold', () => {
    const reading = read(list(ONE.join('\n')));
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 2']);
    expect(said(reading)).toContain(
      'Row 5, 2022-09-30, is the last amount of a list with a return worked out under it, on the last day of a quarter. If it is what the investment was worth and no money received, leave the row out.',
    );
  });

  it('is no value of its own then after several payments, and says how to add it', () => {
    const reading = read(list([ONE[0], '2020-02-11 | 850000', ONE[1]].join('\n')));
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 2']);
    expect(said(reading)).toMatch(/If it was received, write "Distribution" .* Add it on a sheet/);
  });

  it('is the value of the day that the title gives, however long ago', () => {
    const reading = read(list(ONE.join('\n'), ', as of 30 September 2022'));
    expect(entries(reading)).toEqual(['Sheet1: cash_flow, 1', 'Sheet1, our value: mark, 1']);
    expect(values(reading)[0]).toContain('asOf 2022-09-30');
  });

  it('is the value under each of several lists that end on the same day', () => {
    const lines = `
Two deals (USD)

Trial Cedar Holdings | | | Trial Larkspur Software |
Date | Amount | | Date | Amount
2018-04-14 | -18500000 | | 2018-11-05 | -12000000
2020-03-28 | 3400000 | | 2022-09-30 | 21450000
2022-09-30 | 29800000 | | |

IRR | 15.7% | | IRR | 11.2%`;
    expect(entries(read(lines))).toEqual(['Sheet1: cash_flow, 3', 'Sheet1, our value: mark, 2']);
  });
});
