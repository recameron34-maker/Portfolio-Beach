import { describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import type {
  BookEffect,
  BookFinding,
  BookRow,
  BookSheetChoice,
  BookTotalGiven,
} from '@pb/contracts';
import { CLIENT_SHEETS } from './client-sheets.js';
import { ControlTotals, readTotal } from './control-totals.js';
import type { SheetTotals, TotalLine } from './control-totals.js';
import { drawnSheet, readSheets } from './fixtures.js';
import type { BookGrid } from './reading.js';

/* The control totals of a file, and what they are held against (decision 0041, D23). */

/** A file as it is answered: every row new, but for the ones said to be something else. */
function totalsOf(
  grids: BookGrid | readonly BookGrid[],
  effects: Readonly<Record<number, BookEffect | 'rejected'>> = {},
  choices: BookSheetChoice[] = [],
): ControlTotals {
  const { sheets, rows } = readSheets(grids, choices);
  return new ControlTotals({
    sheets,
    rows: rows.map(({ sheet, row, kind, values, findings }): BookRow => {
      const said = effects[row];
      const held = findings.some(({ severity }) => severity === 'error');
      const effect = said === undefined || said === 'rejected' ? (held ? 'problem' : 'new') : said;
      return {
        id: null,
        sheet,
        row,
        kind,
        title: values.company ?? values.fund ?? '',
        values,
        links: [],
        effect,
        changes: [],
        findings,
        status: said === 'rejected' ? 'rejected' : effect === 'problem' ? 'flagged' : 'validated',
      };
    }),
  });
}

const said = ({ place, all, inBook, parts, unread }: TotalLine): string => {
  const { measure, currency, type, date, vehicle } = place;
  const of = [measure, currency, type, date, vehicle].filter((word) => word !== undefined);
  const split = Object.entries(parts).filter(([, value]) => !/^0(?:\.00)?$/.test(value));
  return [
    `${of.map((word) => (word === '' ? 'none' : word)).join(' ')}: ${all}`,
    ...(split.length > 1
      ? [`(${split.map(([part, value]) => `${part} ${value}`).join(', ')})`]
      : []),
    ...(inBook === all ? [] : [`in the book ${inBook}`]),
    ...(unread.length > 0 ? [`without rows ${unread.join(', ')}`] : []),
  ].join(' ');
};
const lines = (totals: readonly SheetTotals[]): string[] =>
  totals.flatMap(({ sheet, whole, groups }) => [
    `${sheet}`,
    ...whole.map((line) => `  ${said(line)}`),
    ...groups.flatMap((group) => group.lines.map((line) => `    ${said(line)}`)),
  ]);

const HOLDINGS = drawnSheet(
  'Holdings',
  `
  Company                 | Vehicle                   | Paid in    | Value      | As of      | Currency
  Example Cedar Holdings  | Sample Beach Co-Invest I  | 12,000,000 | 15,000,000 | 2026-09-30 | USD
  Example Birch Group     | Sample Beach Co-Invest I  | 8,000,000  | 9,250,000  | 2026-09-30 | USD
  Example Maple Partners  | Sample Beach Co-Invest II | 5,310,000  | 5,500,000  | 2026-09-30 | USD
  Example Willow Group    | Sample Beach Co-Invest II | 4,000,000  |            | 2026-09-30 | EUR
  Example Aspen Company   | Sample Beach Co-Invest II | 2,400,000  | 2,000,000  | 2026-09-30 | USD
  `,
);
const VALUES = drawnSheet(
  'Values',
  `
  Company                | Vehicle                  | As of      | NAV        | Currency
  Example Cedar Holdings | Sample Beach Co-Invest I | 2026-06-30 | 14,000,000 | USD
  Example Birch Group    | Sample Beach Co-Invest I | 2026-06-30 | 9,000,000  | USD
  Example Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 15,000,000 | USD
  `,
);
const FLOWS = drawnSheet(
  'Cash flows',
  `
  Company                | Vehicle                  | Date       | Type         | Amount     | Currency
  Example Cedar Holdings | Sample Beach Co-Invest I | 2021-03-15 | Contribution | 10,000,000 | USD
  Example Cedar Holdings | Sample Beach Co-Invest I | 2024-05-02 | Contribution | 2,000,000  | USD
  Example Cedar Holdings | Sample Beach Co-Invest I | 2024-08-20 | Distribution | 3,000,000  | USD
  `,
);

/** Values of one day, of which nobody knows yet what the second is in: its sign and its column differ. */
const UNSETTLED = drawnSheet(
  'Values',
  `
  Company                | Vehicle                  | As of      | NAV           | Currency
  Example Cedar Holdings | Sample Beach Co-Invest I | 2026-06-30 | 14,000,000    | USD
  Example Birch Group    | Sample Beach Co-Invest I | 2026-06-30 | EUR 5,000,000 | USD
  `,
);

/** One investment on two days, and on the later one in three rows: the record holds each figure once. */
const TWICE = drawnSheet(
  'Holdings',
  `
  Company              | Vehicle                  | Paid in   | Distributions | Value     | As of      | Currency
  Example Fern Clinics | Sample Beach Co-Invest I | 1,000,000 |               | 1,200,000 | 2026-06-30 | USD
  Example Fern Clinics | Sample Beach Co-Invest I | 1,000,000 |               | 1,300,000 | 2026-09-30 | USD
  Example Fern Clinics | Sample Beach Co-Invest I | 1,000,000 |               | 1,300,000 | 2026-09-30 | USD
  Example Fern Clinics | Sample Beach Co-Invest I | 1,000,000 | 500,000       |           | 2026-09-30 | USD
  `,
);
/** As the rows are answered: a row that gives a figure again carries the word that it is counted once. */
function keptOnce(
  code: 'counts_once' | 'same_record',
  numbers: readonly number[],
  effects: Readonly<Record<number, 'rejected'>> = {},
): ControlTotals {
  const { file } = totalsOf(TWICE, effects);
  const again: BookFinding = { severity: 'warning', code, message: '', field: null, cell: null };
  return new ControlTotals({
    ...file,
    rows: file.rows.map((row) => (numbers.includes(row.row) ? { ...row, findings: [again] } : row)),
  });
}

describe('the control totals of a file', () => {
  it('counts the rows of a sheet and adds up each amount in its own currency', () => {
    expect(lines(totalsOf(HOLDINGS).of())).toEqual([
      'Holdings',
      '  rows: 5',
      '  paidIn USD: 27710000.00',
      '  paidIn EUR: 4000000.00',
      '  value USD: 31750000.00',
    ]);
  });

  it('adds up what clients may commit in the currency their sheet has for it', () => {
    const { columns = [] } = CLIENT_SHEETS.find(({ name }) => name === 'Interest') ?? {};
    const headings = columns.map(({ label }) => label).join(' | ');
    const interest = drawnSheet(
      'Interest',
      `
      ${headings}
      Example Pension Plan | Sample Beach III | First talk | 30,000,000 | USD
      Sample Endowment     | Sample Beach III | First talk | 10,000,000 | EUR
      `,
    );
    expect(lines(totalsOf(interest).of())).toEqual([
      'Interest',
      '  rows: 2',
      '  likelyAmount USD: 30000000.00',
      '  likelyAmount EUR: 10000000.00',
    ]);
  });

  it('splits every sum, and misses no row that is left out or has a problem', () => {
    const totals = totalsOf(HOLDINGS, { 2: 'changed', 4: 'problem', 6: 'rejected' }, [
      { sheet: 'Holdings', use: true, leaveOut: [3] },
    ]);
    expect(lines(totals.of())).toEqual([
      'Holdings',
      '  rows: 5 (new 1, changed 1, problem 1, leftOut 2) in the book 2',
      '  paidIn USD: 27710000.00 (changed 12000000.00, problem 5310000.00, leftOut 10400000.00) in the book 12000000.00',
      '  paidIn EUR: 4000000.00',
      '  value USD: 31750000.00 (changed 15000000.00, problem 5500000.00, leftOut 11250000.00) in the book 15000000.00',
    ]);
  });

  it('adds up each date of a sheet that has more than one, the latest first', () => {
    expect(lines(totalsOf([HOLDINGS, VALUES]).of('date'))).toEqual([
      'Holdings',
      '  rows: 5',
      '  paidIn USD: 27710000.00',
      '  paidIn EUR: 4000000.00',
      '  value USD: 31750000.00',
      'Values',
      '  rows: 3',
      '  value USD: 38000000.00',
      '    rows 2026-09-30: 1',
      '    value USD 2026-09-30: 15000000.00',
      '    rows 2026-06-30: 2',
      '    value USD 2026-06-30: 23000000.00',
    ]);
  });

  it('never makes one sum of money paid in and money that came back, and adds a ledger up by year', () => {
    expect(lines(totalsOf(FLOWS).of('date'))).toEqual([
      'Cash flows',
      '  rows: 3',
      '  amount USD: 15000000.00',
      '  amount USD flow_type.contribution: 12000000.00',
      '  amount USD flow_type.distribution: 3000000.00',
      '    rows 2024: 2',
      '    amount USD flow_type.contribution 2024: 2000000.00',
      '    amount USD flow_type.distribution 2024: 3000000.00',
      '    rows 2021: 1',
      '    amount USD flow_type.contribution 2021: 10000000.00',
    ]);
  });

  it('adds a commitment plan up by its years', () => {
    const plan = drawnSheet(
      'Commitment plan',
      `
      Vehicle                      | Year | Planned commitments | Currency
      Sample Beach Primary Program | 2026 | 50,000,000          | USD
      Sample Beach Primary Program | 2027 | 55,000,000          | USD
      Sample Beach Credit Program  | 2027 | 25,000,000          | USD
      `,
    );
    expect(lines(totalsOf(plan).of('date'))).toEqual([
      'Commitment plan',
      '  rows: 3',
      '  planned USD: 130000000.00',
      '    rows 2027: 2',
      '    planned USD 2027: 80000000.00',
      '    rows 2026: 1',
      '    planned USD 2026: 50000000.00',
    ]);
  });

  it('gives each vehicle its own on request, by the name on record', () => {
    const { sheets, rows } = readSheets(HOLDINGS);
    const vehicle = 'Sample Beach Co-Invest II, L.P.';
    const link = {
      party: 'vehicle' as const,
      name: 'Sample Beach Co-Invest II',
      state: 'found' as const,
      recordId: '7d3a5f0e-0000-4000-8000-000000000001',
      recordName: vehicle,
      candidates: [],
    };
    const totals = new ControlTotals({
      sheets,
      rows: rows.map(({ cells: _cells, words: _words, ...row }): BookRow => {
        return {
          ...row,
          id: null,
          title: '',
          links: row.values.vehicle === link.name ? [link] : [],
          effect: 'new',
          changes: [],
          status: 'validated',
        };
      }),
    });
    expect(lines(totals.of('vehicle')).slice(5)).toEqual([
      '    rows Sample Beach Co-Invest I: 2',
      '    paidIn USD Sample Beach Co-Invest I: 20000000.00',
      '    value USD Sample Beach Co-Invest I: 24250000.00',
      `    rows ${vehicle}: 3`,
      `    paidIn USD ${vehicle}: 7710000.00`,
      `    paidIn EUR ${vehicle}: 4000000.00`,
      `    value USD ${vehicle}: 7500000.00`,
    ]);
  });

  it('counts a row of the sheet once, whatever number of records it gives', () => {
    const wide = drawnSheet(
      'NAV',
      `
      NAV in USD             | 2026-03-31 | 2026-06-30 | 2026-09-30
      Example Cedar Holdings | 14,000,000 | 14,500,000 | 15,000,000
      Example Birch Group    | 9,000,000  |            | 9,250,000
      `,
    );
    expect(lines(totalsOf(wide).of('date')).slice(0, 5)).toEqual([
      'NAV',
      '  rows: 2',
      '  value USD: 61750000.00',
      '    rows 2026-09-30: 2',
      '    value USD 2026-09-30: 24250000.00',
    ]);
  });

  it('says which rows give no amount that could be read, and which give no currency or date', () => {
    const totals = totalsOf(
      drawnSheet(
        'Values',
        `
        Company                | Vehicle                  | As of      | NAV        | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 2026-06-30 | 14,000,000 | USD
        Example Birch Group    | Sample Beach Co-Invest I | 2026-09-30 | nine       | USD
        Example Maple Partners | Sample Beach Co-Invest I |            | 5,000,000  | USD
        `,
      ),
    );
    expect(lines(totals.of('date'))).toEqual([
      'Values',
      '  rows: 3 (new 1, problem 2) in the book 1',
      '  value USD: 19000000.00 (new 14000000.00, problem 5000000.00) in the book 14000000.00 without rows 3',
      '    rows 2026-09-30: 1 in the book 0',
      '    value USD 2026-09-30: 0.00 without rows 3',
      '    rows 2026-06-30: 1',
      '    value USD 2026-06-30: 14000000.00',
      '    rows none: 1 in the book 0',
      '    value USD none: 5000000.00 in the book 0.00',
    ]);
  });

  it('adds an amount to no currency while it is not settled which it is in', () => {
    expect(lines(totalsOf(UNSETTLED).of())).toEqual([
      'Values',
      '  rows: 2 (new 1, problem 1) in the book 1',
      '  value USD: 14000000.00',
      '  value none: 5000000.00 in the book 0.00',
    ]);
  });

  it('counts a row left out whose amounts are not kept, and says they are in no sum', () => {
    const { sheets, rows } = readSheets(VALUES, [{ sheet: 'Values', use: true, leaveOut: [3] }]);
    const kept = sheets.map((sheet) => ({
      ...sheet,
      skipped: sheet.skipped.map((row) => ({ ...row, text: '', says: [{}] })),
    }));
    const totals = new ControlTotals({
      sheets: kept,
      rows: rows.map(({ cells: _cells, words: _words, ...row }): BookRow => {
        return {
          ...row,
          id: null,
          title: '',
          links: [],
          effect: 'new',
          changes: [],
          status: 'new',
        };
      }),
    });
    expect(lines(totals.of())).toEqual([
      'Values',
      '  rows: 3 (new 2, leftOut 1) in the book 2',
      '  value USD: 29000000.00 without rows 3',
    ]);
  });

  it('says which day the figures of a sheet are of, when all are of one', () => {
    const dayOf = (grid: BookGrid): (string | null)[] =>
      totalsOf(grid)
        .of()
        .map(({ day }) => day);
    expect(dayOf(HOLDINGS)).toEqual(['2026-09-30']);
    expect(dayOf(VALUES)).toEqual([null]);
    // Movements have no day in common, not even when there is one alone.
    expect(dayOf(FLOWS)).toEqual([null]);
  });

  it('says from which day to which one the rows of a sheet are', () => {
    const totals = totalsOf([HOLDINGS, VALUES, FLOWS]);
    expect(totals.days('Holdings')).toEqual({ first: '2026-09-30', last: '2026-09-30' });
    expect(totals.days('Values')).toEqual({ first: '2026-06-30', last: '2026-09-30' });
    expect(totals.days('Cash flows')).toEqual({ first: '2021-03-15', last: '2024-08-20' });
    expect(totals.days('No such sheet')).toBeNull();
    const undated = drawnSheet(
      'Holdings',
      `
      Company                | Vehicle                  | Commitment
      Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000
      `,
    );
    expect(totalsOf(undated).days('Holdings')).toBeNull();
  });

  it('says what the payments of a sheet are, when all of them are of one type', () => {
    // Of another company than the payments beside it: a payment on two sheets is read once.
    const calls = drawnSheet(
      'Calls',
      `
      Company             | Vehicle                  | Date       | Type         | Amount     | Currency
      Example Birch Group | Sample Beach Co-Invest I | 2021-03-15 | Contribution | 10,000,000 | USD
      Example Birch Group | Sample Beach Co-Invest I | 2024-05-02 | Contribution | 2,000,000  | USD
      `,
    );
    const totals = totalsOf([calls, FLOWS, HOLDINGS]).of();
    expect(totals.map(({ sheet, type }) => [sheet, type])).toEqual([
      ['Calls', 'flow_type.contribution'],
      ['Cash flows', null],
      ['Holdings', null],
    ]);
    // What the sheet is of is on none of its lines.
    expect(lines(totals.slice(0, 1))).toEqual(['Calls', '  rows: 2', '  amount USD: 12000000.00']);
  });

  it('says which vehicle a sheet is of, when all of it is of one, and parts no list of vehicles', () => {
    const one = drawnSheet(
      'Values',
      `
      Company                | Vehicle                  | As of      | Value
      Example Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 14,000,000
      Example Birch Group    | Sample Beach Co-Invest I | 2026-06-30 | 9,000,000
      `,
    );
    const vehicles = drawnSheet(
      'Vehicles',
      `
      Vehicle                   | Vehicle type
      Sample Beach Co-Invest I  | Co-invest fund
      Sample Beach Co-Invest II | Co-invest fund
      `,
    );
    const totals = totalsOf([one, vehicles, HOLDINGS]);
    expect(
      totals.of('vehicle').map(({ sheet, vehicle, groups }) => [sheet, vehicle, groups.length]),
    ).toEqual([
      ['Values', 'Sample Beach Co-Invest I', 0],
      ['Vehicles', null, 0],
      ['Holdings', null, 2],
    ]);
    expect(totalsOf([one, vehicles]).parts('vehicle')).toBe(false);
  });

  it('says whether a sheet can be parted at all', () => {
    const parts = (grid: BookGrid): boolean[] => {
      const totals = totalsOf(grid);
      return [totals.parts('date'), totals.parts('vehicle')];
    };
    expect(parts(HOLDINGS)).toEqual([false, true]);
    expect(parts(VALUES)).toEqual([true, false]);
    const PEOPLE = drawnSheet(
      'Clients',
      `
      Client                  | Client type
      Example Pension Reserve | Pension
    `,
    );
    expect(parts(PEOPLE)).toEqual([false, false]);
  });

  it('gives any one line, and nothing for a line that no row is of', () => {
    const totals = totalsOf(HOLDINGS, { 3: 'problem' });
    const at = (vehicle: string): string =>
      said(totals.at({ sheet: 'Holdings', measure: 'paidIn', currency: 'USD', vehicle }));
    expect(at('Sample Beach Co-Invest I')).toBe(
      'paidIn USD Sample Beach Co-Invest I: 20000000.00 (new 12000000.00, problem 8000000.00) in the book 12000000.00',
    );
    expect(at('Trial Beach Fund')).toBe('paidIn USD Trial Beach Fund: 0.00');
  });

  it('counts once what two rows of one record both give, and says how much is given again', () => {
    for (const code of ['counts_once', 'same_record'] as const)
      expect(lines(keptOnce(code, [4, 5]).of('date')), code).toEqual([
        'Holdings',
        '  rows: 4 (new 3, again 1) in the book 3',
        '  paidIn USD: 4000000.00 (new 2000000.00, again 2000000.00) in the book 2000000.00',
        '  distributions USD: 500000.00',
        '  value USD: 3800000.00 (new 2500000.00, again 1300000.00) in the book 2500000.00',
        '    rows 2026-09-30: 3 (new 2, again 1) in the book 2',
        '    paidIn USD 2026-09-30: 3000000.00 (new 1000000.00, again 2000000.00) in the book 1000000.00',
        '    distributions USD 2026-09-30: 500000.00',
        '    value USD 2026-09-30: 2600000.00 (new 1300000.00, again 1300000.00) in the book 1300000.00',
        '    rows 2026-06-30: 1',
        '    paidIn USD 2026-06-30: 1000000.00',
        '    value USD 2026-06-30: 1200000.00',
      ]);
    // Two rows that nobody said are one are two.
    expect(lines(totalsOf(TWICE).of()).slice(1, 3)).toEqual([
      '  rows: 4',
      '  paidIn USD: 4000000.00',
    ]);
  });

  it('counts the next row that gives a figure once the first of them is turned down', () => {
    expect(lines(keptOnce('counts_once', [4, 5], { 3: 'rejected' }).of()).slice(1)).toEqual([
      '  rows: 4 (new 3, leftOut 1) in the book 3',
      '  paidIn USD: 4000000.00 (new 2000000.00, leftOut 1000000.00, again 1000000.00) in the book 2000000.00',
      '  distributions USD: 500000.00',
      '  value USD: 3800000.00 (new 2500000.00, leftOut 1300000.00) in the book 2500000.00',
    ]);
  });

  it('has nothing for a sheet that is not read', () => {
    const notes = drawnSheet(
      'Notes',
      `
      Anything
      A line of words
      `,
    );
    expect(
      totalsOf([notes, VALUES])
        .of()
        .map(({ sheet }) => sheet),
    ).toEqual(['Values']);
  });
});

describe('a total as a person writes it', () => {
  it.each([
    ['412,000,000', '412000000', '1'],
    ['412000000.50', '412000000.5', '0.01'],
    ['412m', '412000000', '1000000'],
    ['$412.3 million', '412300000', '100000'],
    ['EUR 1.2bn', '1200000000', '100000000'],
    ['412.000.000,25', '412000000.25', '0.01'],
    ['(3,000)', '-3000', '1'],
    ['54', '54', '1'],
    ['0', '0', '1'],
  ])('reads %s', (text, value, step) => {
    expect(readTotal(text)).toEqual({ value, step });
  });

  it.each(['', 'about the same', '12%', '1.8x', 'n/a'])('reads no number in %j', (text) => {
    expect(readTotal(text)).toBeNull();
  });
});

const paidIn = (given: string, more: Partial<BookTotalGiven> = {}): BookTotalGiven => ({
  sheet: 'Holdings',
  measure: 'paidIn',
  currency: 'USD',
  given,
  ...more,
});

describe('a total held against what it should be', () => {
  it('agrees to the last digit that was given', () => {
    const totals = totalsOf(HOLDINGS);
    const agrees = (given: string): boolean => totals.compare(paidIn(given)).agrees;
    expect(agrees('27,710,000')).toBe(true);
    expect(agrees('27,710,001')).toBe(false);
    expect(agrees('28m')).toBe(true);
    expect(agrees('27.7m')).toBe(true);
    expect(agrees('27.6m')).toBe(false);
    expect(agrees('27m')).toBe(false);
  });

  it('is held against what goes into the book', () => {
    const totals = totalsOf(HOLDINGS, { 2: 'unchanged', 4: 'problem' });
    expect(totals.compare(paidIn('27,710,000'))).toMatchObject({
      value: '27710000',
      inBook: '22400000.00',
      all: '27710000.00',
      apart: '5310000.00',
      agrees: false,
    });
    expect(totals.compare(paidIn('22,400,000')).agrees).toBe(true);
  });

  it('counts rows exactly', () => {
    const totals = totalsOf(HOLDINGS);
    const rows = (given: string): BookTotalGiven => ({ sheet: 'Holdings', measure: 'rows', given });
    expect(totals.compare(rows('5')).agrees).toBe(true);
    expect(totals.compare(rows('6'))).toMatchObject({ apart: '1', agrees: false });
  });

  it('is of one day, one year, one type or one vehicle', () => {
    const totals = totalsOf([HOLDINGS, VALUES, FLOWS]);
    const agrees = (given: BookTotalGiven): boolean => totals.compare(given).agrees;
    expect(
      agrees({
        sheet: 'Values',
        measure: 'value',
        currency: 'USD',
        date: '2026-06-30',
        given: '23m',
      }),
    ).toBe(true);
    expect(
      agrees({
        sheet: 'Cash flows',
        measure: 'amount',
        currency: 'USD',
        type: 'flow_type.contribution',
        date: '2024',
        given: '2,000,000',
      }),
    ).toBe(true);
    expect(agrees(paidIn('20,000,000', { vehicle: 'Sample Beach Co-Invest I' }))).toBe(true);
  });

  it('is a count of the payments of one type too', () => {
    const totals = totalsOf(FLOWS);
    const rows = (type: string): string =>
      totals.at({ sheet: 'Cash flows', measure: 'rows', type: `flow_type.${type}` }).all;
    expect(['contribution', 'distribution', 'fee'].map(rows)).toEqual(['2', '1', '0']);
  });

  it('takes a few cents for rounding when each row was rounded to the cent', () => {
    const cents = drawnSheet(
      'Values',
      `
      Company                | Vehicle                  | As of      | NAV            | Currency
      Example Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 1,000,000.004  | USD
      Example Birch Group    | Sample Beach Co-Invest I | 2026-09-30 | 2,000,000.004  | USD
      Example Maple Partners | Sample Beach Co-Invest I | 2026-09-30 | 3,000,000.004  | USD
      `,
    );
    const value = (given: string): BookTotalGiven => ({
      sheet: 'Values',
      measure: 'value',
      currency: 'USD',
      given,
    });
    expect(totalsOf(cents).compare(value('6,000,000.01'))).toMatchObject({
      apart: '0.01',
      agrees: true,
    });
    expect(totalsOf(cents).compare(value('6,000,000.02')).agrees).toBe(false);
  });

  it('hides no more than rounding leaves in a long list, and never the cents of a payment', () => {
    // 1,000,000.25 to 1,059,000.25 are 61,770,000 and 60 quarters: 61,770,015.
    const lines = Array.from(
      { length: 60 },
      (_, i) =>
        `Example ${['Cedar', 'Birch', 'Maple', 'Willow', 'Aspen', 'Hazel'][i % 6] ?? ''} Company ${String(i + 1)} | Sample Beach Co-Invest I | ${String(1000 + i)}000.25 | 2026-09-30 | USD`,
    );
    const totals = totalsOf(
      drawnSheet(
        'Holdings',
        ['', 'Company | Vehicle | Paid in | As of | Currency', ...lines, ''].join('\n'),
      ),
    );
    const agrees = (given: string): boolean => totals.compare(paidIn(given)).agrees;
    expect(totals.at(paidIn('')).inBook).toBe('61770015.00');
    expect(agrees('61,770,015.00')).toBe(true);
    expect(agrees('61,770,015.05')).toBe(true);
    expect(agrees('61,770,015.10')).toBe(false);
    expect(agrees('61,770,014.75')).toBe(false);
  });

  it('is never held against a line in another currency', () => {
    const totals = totalsOf(HOLDINGS);
    const compared = (given: string, currency: string): (string | boolean | undefined)[] => {
      const { agrees, givenIn } = totals.compare(paidIn(given, { currency }));
      return [agrees, givenIn];
    };
    expect(compared('4,000,000', 'EUR')).toEqual([true, undefined]);
    expect(compared('EUR 4,000,000', 'EUR')).toEqual([true, undefined]);
    expect(compared('USD 4,000,000', 'EUR')).toEqual([false, 'USD']);
    expect(compared('$4m', 'EUR')).toEqual([false, '$']);
    expect(compared('$27,710,000', 'USD')).toEqual([true, undefined]);
    expect(compared('27.71m CAD', 'USD')).toEqual([false, 'CAD']);
    // Where the rows name no currency, nothing says that it is another.
    const undated = totalsOf(
      drawnSheet(
        'Values',
        `
        Client                  | Vehicle                  | Commitment
        Example Pension Reserve | Sample Beach Co-Invest I | 3,000,000
        `,
      ),
    );
    const [, line] = undated.of()[0]?.whole ?? [];
    expect(line?.all).toBe('3000000.00');
  });

  it('is nothing on a line the file does not have, and no number when it is none', () => {
    const totals = totalsOf(HOLDINGS);
    expect(totals.compare(paidIn('3m', { currency: 'GBP' }))).toMatchObject({
      inBook: '0.00',
      agrees: false,
    });
    expect(totals.compare(paidIn('see below'))).toMatchObject({ value: null, agrees: false });
  });
});

describe('what could explain a difference', () => {
  const why = (totals: ControlTotals, given: BookTotalGiven): string[] =>
    totals
      .whyApart(totals.compare(given))
      .map(({ because, rows = [], amount, times, to }) =>
        [
          because,
          ...(rows.length > 0 ? [`rows ${rows.map(({ row }) => row).join(', ')}`] : []),
          ...(amount === undefined ? [] : [`hold ${amount}`]),
          ...(times === undefined ? [] : [`times ${times}`]),
          ...(to === undefined ? [] : [`to ${to}`]),
        ].join(' '),
      );

  it('is a row whose currency is not settled, for a total in one it could be in', () => {
    const value = { sheet: 'Values', measure: 'value', currency: 'USD' };
    const totals = totalsOf(UNSETTLED);
    expect(why(totals, { ...value, given: '19,000,000' })).toEqual(['problem rows 3']);
    expect(why(totals, { ...value, given: '18,000,000' })).toEqual([]);
  });

  it('is nothing where they agree', () => {
    expect(why(totalsOf(HOLDINGS), paidIn('27,710,000'))).toEqual([]);
  });

  it('is the rows that are left out, or have a problem, or both', () => {
    const leaveOut: BookSheetChoice[] = [{ sheet: 'Holdings', use: true, leaveOut: [3] }];
    expect(why(totalsOf(HOLDINGS, {}, leaveOut), paidIn('27,710,000'))).toEqual([
      'left out rows 3',
    ]);
    expect(why(totalsOf(HOLDINGS, { 4: 'problem' }), paidIn('27,710,000'))).toEqual([
      'problem rows 4',
    ]);
    const both = totalsOf(HOLDINGS, { 4: 'problem' }, leaveOut);
    expect(why(both, paidIn('27,710,000'))).toEqual(['problem rows 4', 'left out rows 3']);
    // One of the two alone, and then they are no longer said together.
    expect(why(both, paidIn('22,400,000'))).toEqual(['left out rows 3']);
  });

  it('is a figure that two rows of one record give, which the book holds once', () => {
    const twice = keptOnce('counts_once', [4, 5]);
    const at = { date: '2026-09-30' };
    const [why] = twice.whyApart(twice.compare(paidIn('3,000,000', at)));
    expect(why).toMatchObject({ because: 'given again', rows: [{ row: 4 }, { row: 5 }] });
    expect(why?.amount).toBeUndefined();
    expect(twice.whyApart(twice.compare(paidIn('2,000,000', at)))).toMatchObject([
      { because: 'given again', rows: [{ row: 4 }] },
    ]);
    const count = { sheet: 'Holdings', measure: 'rows', given: '4' };
    expect(twice.whyApart(twice.compare(count))).toMatchObject([
      { because: 'given again', rows: [{ row: 4 }] },
    ]);
    // Together with a row that is left out, and as no more than a part of it.
    const both = keptOnce('counts_once', [4], { 5: 'rejected' });
    expect(both.whyApart(both.compare(paidIn('3,000,000', at)))).toMatchObject([
      { because: 'left out', rows: [{ row: 5 }] },
      { because: 'given again', rows: [{ row: 4 }] },
    ]);
    expect(both.whyApart(both.compare(paidIn('9,123,456', at)))).toMatchObject([
      { because: 'part of it', rows: [{ row: 5 }], amount: '1000000.00' },
      { because: 'given again', rows: [{ row: 4 }], amount: '1000000.00' },
    ]);
  });

  it('says what they hold when that is only a part of it', () => {
    const totals = totalsOf(HOLDINGS, { 4: 'problem' });
    expect(why(totals, paidIn('30,000,000'))).toEqual(['part of it rows 4 hold 5310000.00']);
  });

  it('is a row that holds the difference, and may be one too many or stand there once too few', () => {
    expect(why(totalsOf(HOLDINGS), paidIn('19,710,000'))).toEqual(['too many rows 3']);
    expect(why(totalsOf(HOLDINGS), paidIn('35,710,000'))).toEqual(['too few rows 3']);
  });

  it('is a row counted on another line, by its currency, its day or its vehicle', () => {
    expect(why(totalsOf(HOLDINGS), paidIn('31,710,000'))).toEqual(['elsewhere rows 5']);
    const values: BookTotalGiven = {
      sheet: 'Values',
      measure: 'value',
      currency: 'USD',
      date: '2026-09-30',
      given: '24,000,000',
    };
    expect(why(totalsOf(VALUES), values)).toEqual(['elsewhere rows 3']);
  });

  it('is that no row is of that day, that currency or that vehicle', () => {
    const value: BookTotalGiven = {
      sheet: 'Values',
      measure: 'value',
      currency: 'USD',
      date: '2025-12-31',
      given: '4,500,000',
    };
    // The difference divides by nine, and there is nothing two digits could have changed places in.
    expect(why(totalsOf(VALUES), value)).toEqual(['nothing']);
    expect(why(totalsOf(HOLDINGS), { ...paidIn('5,000,000'), currency: 'GBP' })).toEqual([
      'nothing',
    ]);
    for (const of of [{ date: '2025-12-31' }, { vehicle: 'Sample Beach Co-Invest IX' }])
      expect(
        why(totalsOf(VALUES), { sheet: 'Values', measure: 'rows', ...of, given: '2' }),
      ).toEqual(['nothing']);
    // A row that holds it on another line says more.
    expect(why(totalsOf(VALUES), { ...value, given: '9,000,000' })).toEqual(['elsewhere rows 3']);
    expect(why(totalsOf(VALUES), { ...value, given: '0' })).toEqual([]);
  });

  it('is two digits that changed places, and the row and the amount it would be are named', () => {
    // 5,310,000 for 5,130,000.
    expect(why(totalsOf(HOLDINGS), paidIn('27,530,000'))).toEqual(['digits rows 4 to 5130000.00']);
    // 12,000,000 for 21,000,000: both ends of the figure.
    expect(why(totalsOf(HOLDINGS), paidIn('36,710,000'))).toEqual(['digits rows 2 to 21000000.00']);
  });

  it('finds two digits wherever they stand in an amount, and no other difference', () => {
    const [amount, rest] = ['71,320,954.86', '5,000,000'];
    const totals = totalsOf(
      drawnSheet(
        'Holdings',
        `
        Company                | Vehicle                  | Paid in    | As of      | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | ${amount}  | 2026-09-30 | USD
        Example Birch Group    | Sample Beach Co-Invest I | ${rest}    | 2026-09-30 | USD
        `,
      ),
    );
    const text = amount.replaceAll(',', '');
    const digits = [...text].flatMap((sign, at) => (sign === '.' ? [] : [at]));
    const swapped = digits.slice(1).map((at, i) => {
      const signs = [...text];
      const before = digits[i] ?? 0;
      [signs[before], signs[at]] = [text[at] ?? '', text[before] ?? ''];
      return signs.join('');
    });
    expect(swapped).toHaveLength(9);
    for (const to of swapped) {
      const given = D(to).plus('5000000').toFixed(2);
      expect(why(totals, paidIn(given)), to).toEqual([`digits rows 2 to ${to}`]);
      // Two cents beside it, it is neither that nor another slip.
      const beside = D(given).plus('0.02').toFixed(2);
      expect(why(totals, paidIn(beside)), beside).toEqual([]);
    }
  });

  it('is worked out once for the same total', () => {
    const totals = totalsOf(HOLDINGS);
    const compared = totals.compare(paidIn('27,530,000'));
    expect(totals.compare(paidIn('27,530,000'))).toBe(compared);
    expect(totals.whyApart(compared)).toBe(totals.whyApart(compared));
    // Another line, or another figure for the same line, is another question.
    expect(totals.compare(paidIn('27,530,000', { currency: 'EUR' }))).not.toBe(compared);
    expect(totals.compare(paidIn('27.53m')).given.given).toBe('27.53m');
  });

  it('is a scale a thousand times off, of the whole line or of one row', () => {
    expect(why(totalsOf(HOLDINGS), paidIn('27,710'))).toEqual(['given in times 1000']);
    expect(why(totalsOf(HOLDINGS), paidIn('27.71'))).toEqual(['given in times 1000000']);
    const thousands = drawnSheet(
      'Holdings',
      `
      Company                | Vehicle                  | Paid in    | Value  | As of      | Currency
      Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30 | USD
      Example Birch Group    | Sample Beach Co-Invest I | 8,000      | 9,250,000  | 2026-09-30 | USD
      `,
    );
    expect(why(totalsOf(thousands), paidIn('20,000,000'))).toEqual([
      'too small rows 3 times 1000 to 8000000.00',
    ]);
    expect(why(totalsOf(thousands), paidIn('20,000'))).toEqual([
      'too large rows 2 times 1000 to 12000.00',
    ]);
    expect(why(totalsOf(thousands), paidIn('12,008,000,000'))).toEqual(['read in times 1000']);
  });

  it('is a sign, or an amount that is there twice in one', () => {
    // 2,400,000 with a minus takes 4,800,000 off.
    expect(why(totalsOf(HOLDINGS), paidIn('22,910,000'))).toEqual(['sign rows 6']);
    // Half of 12,000,000.
    expect(why(totalsOf(HOLDINGS), paidIn('21,710,000'))).toEqual(['double rows 2 to 6000000.00']);
    expect(why(totalsOf(HOLDINGS), paidIn('-27,710,000'))).toEqual(['other sign']);
  });

  it('is the currency it is given in, when that is not the one of the line', () => {
    expect(why(totalsOf(HOLDINGS), paidIn('$4,000,000', { currency: 'EUR' }))).toEqual([
      'other currency',
    ]);
  });

  it('is the total of the sheet itself, when the source has it added in with the rows', () => {
    const totals = totalsOf(
      drawnSheet(
        'Holdings',
        `
        Company                | Vehicle                  | Paid in    | Value      | As of      | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30 | USD
        Example Birch Group    | Sample Beach Co-Invest I | 8,500,000  | 9,250,000  | 2026-09-30 | USD
        Total                  |                          | 20,500,000 | 24,250,000 |            |
        `,
      ),
    );
    expect(totals.whyApart(totals.compare(paidIn('41,000,000')))).toEqual([
      { because: 'no record', numbers: [4], amount: '20500000.00' },
    ]);
    // Another difference is not the total's.
    expect(why(totals, paidIn('41,000,001'))).toEqual([]);
    const thousands = totalsOf(
      drawnSheet(
        'Holdings',
        `
        Company                | Vehicle                  | Paid in (USD 000) | Value (USD 000) | As of
        Example Cedar Holdings | Sample Beach Co-Invest I | 12,000            | 15,000          | 2026-09-30
        Example Birch Group    | Sample Beach Co-Invest I | 8,500             | 9,250           | 2026-09-30
        Total                  |                          | 20,500            | 24,250          |
        `,
      ),
    );
    expect(thousands.whyApart(thousands.compare(paidIn('41,000,000')))).toEqual([
      { because: 'no record', numbers: [4], amount: '20500000.00' },
    ]);
  });

  it('is that the rows are there twice, or are twice in the source', () => {
    const twice = totalsOf(
      drawnSheet(
        'Values',
        `
        Company                | Vehicle                  | As of      | NAV        | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 2026-06-30 | 14,100,000 | USD
        Example Birch Group    | Sample Beach Co-Invest I | 2026-06-30 | 9,000,000  | USD
        Example Maple Partners | Sample Beach Co-Invest I | 2026-06-30 | 2,300,000  | USD
        Example Cedar Holdings | Sample Beach Co-Invest I | 2026-06-30 | 14,100,000 | USD
        Example Birch Group    | Sample Beach Co-Invest I | 2026-06-30 | 9,000,000  | USD
        Example Maple Partners | Sample Beach Co-Invest I | 2026-06-30 | 2,300,000  | USD
        `,
      ),
    );
    const value = (given: string): BookTotalGiven => ({
      sheet: 'Values',
      measure: 'value',
      currency: 'USD',
      given,
    });
    expect(why(twice, value('25,400,000'))).toEqual(['twice here']);
    expect(why(twice, value('101,600,000'))).toEqual(['twice there']);
    expect(why(twice, { sheet: 'Values', measure: 'rows', given: '3' })).toEqual(['twice here']);
  });

  it('is all of another currency or type, when they were added together', () => {
    const totals = totalsOf(
      drawnSheet(
        'Holdings',
        `
        Company                | Vehicle                  | Paid in    | As of      | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000 | 2026-09-30 | USD
        Example Birch Group    | Sample Beach Co-Invest I | 8,000,000  | 2026-09-30 | USD
        Example Maple Partners | Sample Beach Co-Invest I | 4,000,000  | 2026-09-30 | EUR
        Example Willow Group   | Sample Beach Co-Invest I | 2,300,000  | 2026-09-30 | EUR
        Example Aspen Company  | Sample Beach Co-Invest I | 1,700,000  | 2026-09-30 | GBP
        `,
      ),
    );
    // 6,300,000 divides by nine, which says nothing here.
    expect(totals.whyApart(totals.compare(paidIn('26,300,000')))).toEqual([
      { because: 'added with', by: 'currency', with: ['EUR'], amount: '6300000.00' },
    ]);
    expect(totals.whyApart(totals.compare(paidIn('28,000,000')))[0]).toEqual({
      because: 'added with',
      by: 'currency',
      with: ['EUR', 'GBP'],
      amount: '8000000.00',
    });
    const flows = totalsOf(
      drawnSheet(
        'Cash flows',
        `
        Company                | Vehicle                  | Date       | Type         | Amount     | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 2021-03-15 | Contribution | 10,000,000 | USD
        Example Cedar Holdings | Sample Beach Co-Invest I | 2024-05-02 | Distribution | 2,000,000  | USD
        Example Cedar Holdings | Sample Beach Co-Invest I | 2024-08-20 | Distribution | 3,100,000  | USD
        `,
      ),
    );
    const calls: BookTotalGiven = {
      sheet: 'Cash flows',
      measure: 'amount',
      currency: 'USD',
      type: 'flow_type.contribution',
      given: '15,100,000',
    };
    expect(flows.whyApart(flows.compare(calls))).toEqual([
      { because: 'added with', by: 'type', with: ['flow_type.distribution'], amount: '5100000.00' },
    ]);
  });

  it('is an amount that could not be read, which may be any part of it', () => {
    const totals = totalsOf(
      drawnSheet(
        'Holdings',
        `
        Company                | Vehicle                  | Paid in      | Value      | As of      | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000   | 15,000,000 | 2026-09-30 | USD
        Example Birch Group    | Sample Beach Co-Invest I | 8.500.00,0   | 9,250,000  | 2026-09-30 | USD
        Example Maple Partners | Sample Beach Co-Invest I | 1,000,000    | 1,250,000  | 2026-09-30 | USD
        `,
      ),
      { 4: 'problem' },
    );
    expect(why(totals, paidIn('21,500,000'))).toEqual([
      'part of it rows 4 hold 1000000.00',
      'not read rows 3',
    ]);
  });

  it('can be rounding, in a sheet that is written in thousands', () => {
    // 60 amounts in whole thousands: rounding each leaves up to half of 13.4 thousand.
    const sheet = (unit: string, times: number): ControlTotals => {
      const lines = Array.from({ length: 60 }, (_, i) =>
        [`Example Company ${i + 1}`, 'Sample Beach Co-Invest I', (1_000 + 37 * i) * times].join(
          ' | ',
        ),
      );
      const head = `Company | Vehicle | Paid in (USD${unit}) | As of`;
      const drawn = ['', head, ...lines.map((line) => `${line} | 2026-09-30`), ''];
      return totalsOf(drawnSheet('Holdings', drawn.join('\n')));
    };
    // 60 times 1,000 and 37 times 1,770, in thousands.
    const thousands = sheet(' 000', 1);
    expect(thousands.compare(paidIn('125,490,000')).agrees).toBe(true);
    const [rounding] = thousands.whyApart(thousands.compare(paidIn('125,494,321')));
    expect(rounding).toMatchObject({ because: 'rounding', times: '1000', amount: '6708' });
    expect(rounding?.rows).toHaveLength(60);
    expect(why(thousands, paidIn('125,497,321'))).toEqual([]);
    // The same amounts written in full are what they are.
    expect(sheet('', 1_000).compare(paidIn('125,490,000')).agrees).toBe(true);
    expect(why(sheet('', 1_000), paidIn('125,494,321'))).toEqual([]);
  });

  it('is a row of the sheet that is read as no record, for a count', () => {
    const totals = totalsOf(
      drawnSheet(
        'Holdings',
        `
        Company                | Vehicle                  | Paid in    | Value      | As of      | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30 | USD
        Example Birch Group    | Sample Beach Co-Invest I | 8,000,000  | 9,250,000  | 2026-09-30 | USD
        Total                  |                          | 20,000,000 | 24,250,000 |            |
        `,
      ),
    );
    const rows: BookTotalGiven = { sheet: 'Holdings', measure: 'rows', given: '3' };
    expect(totals.whyApart(totals.compare(rows))).toEqual([{ because: 'no record', numbers: [4] }]);
  });

  it('divides by nine when nothing else explains it and two digits may have changed places', () => {
    expect(why(totalsOf(HOLDINGS), paidIn('27,719,000'))).toEqual(['nines']);
    expect(why(totalsOf(HOLDINGS), paidIn('27,717,000'))).toEqual([]);
    // To the million nothing is known of the digits.
    expect(why(totalsOf(HOLDINGS), paidIn('37m'))).toEqual([]);
  });
});
