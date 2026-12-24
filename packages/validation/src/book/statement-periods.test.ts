import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  readSheets,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * An account statement as administrators send it (decision 0041, D7): a row for each line of the
 * account, and a column for the quarter, for the year so far and for all since the start. It is
 * one statement. What moved is of the column that says how long, and a balance is the same in
 * each. Every name and figure is invented.
 */

const read = (...lines: string[]): BookFileReading =>
  readSheets(drawnSheet('Statement', `\n${lines.join('\n')}\n`));

/** What each row of the reading holds, with the cell of every value that has one. */
const records = ({ rows }: BookFileReading): Record<string, string>[] =>
  rows.map(({ values, cells }) =>
    Object.fromEntries(
      Object.entries(values).flatMap(([key, value]) => {
        const cell = cells[key];
        return value === null ? [] : [[key, cell === undefined ? value : `${value} ${cell}`]];
      }),
    ),
  );
const said = (reading: BookFileReading): string[] =>
  saidLines(sheetOf(reading)).filter((line) => !line.includes('currency of the book'));

const [FUND, OURS, OF_THE_DAY] = [
  'Example Growth Partners III, L.P.',
  'Investor: Sample Beach Fund of Funds I',
  'Capital account statement as of September 30, 2026',
];
const OF_IT = {
  fund: FUND,
  vehicle: 'Sample Beach Fund of Funds I',
  asOf: '2026-09-30',
  currency: 'USD',
};

describe('a statement with a column for the quarter, the year so far and all since the start', () => {
  const reading = read(
    FUND,
    OURS,
    OF_THE_DAY,
    ' | Quarter to date | Year to date | Since inception',
    'Beginning balance | 9000000 | 8000000 | 0',
    'Contributions | 1000000 | 3000000 | 13000000',
    'Distributions | -200000 | -500000 | -1300000',
    'Management fees | -50000 | -150000 | -700000',
    'Net gain | 250000 | -350000 | -1000000',
    'Ending balance | 10000000 | 10000000 | 10000000',
    'Commitment | 20000000 | 20000000 | 20000000',
    'Unfunded commitment | 7000000 | 7000000 | 7000000',
  );

  it('is one statement: what moved in the quarter, and what was paid since the start', () => {
    expect(records(reading)).toEqual([
      {
        ...OF_IT,
        opening: '9000000.00 B5',
        contributionsInPeriod: '1000000.00 B6',
        distributionsInPeriod: '-200000.00 B7',
        feesInPeriod: '-50000.00 B8',
        gainInPeriod: '250000.00 B9',
        value: '10000000.00 B10',
        committed: '20000000.00 B11',
        unfunded: '7000000.00 B12',
        paidIn: '13000000.00 D6',
        distributions: '1300000.00 D7',
      },
    ]);
  });

  it('says what each column was taken for, and what is not read of it', () => {
    expect(said(reading)).toEqual([
      'note A4: It has a row for each figure: the figures of one sponsor fund are read together, as one row.',
      'note B4: Column B, "Quarter to date", gives what moved in the period, and the balances.',
      'note D4: Column D, "Since inception", gives what moved since the start. It is not read in rows 5, 8 and 9: the record keeps those figures for the period alone.',
      'note C4: Column C, "Year to date", is not read: it covers the year so far, and column B gives the period.',
      'note: Every amount in row 7, "Distributions", is written with a minus. They are read as amounts without it.',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '2: It stands over the table.',
      '3: It stands over the table.',
    ]);
    expect(columnLines(sheetOf(reading))).toEqual([
      'A : none',
      'B Quarter to date: none',
      'C Year to date: none',
      'D Since inception: none',
    ]);
  });
});

/** The lines of a short account, with an amount for each of its columns. */
const LINES = [
  'Beginning balance | 9000000 | 8000000 | 0',
  'Contributions | 1000000 | 3000000 | 13000000',
  'Distributions | 200000 | 500000 | 1300000',
  'Net gain | 200000 | -500000 | -1700000',
  'Ending balance | 10000000 | 10000000 | 10000000',
];
/** The same lines with the amounts of some columns, by where they stand. */
const withColumns = (...columns: number[]): string[] =>
  LINES.map((line) => {
    const cells = line.split(' | ');
    return [0, ...columns].map((at) => cells[at] ?? '').join(' | ');
  });

/** What the short account holds when the quarter is in one column and all since the start in another. */
const account = (row: number, quarter: string, start: string | null): Record<string, string> => ({
  ...OF_IT,
  opening: `9000000.00 ${quarter}${row}`,
  contributionsInPeriod: `1000000.00 ${quarter}${row + 1}`,
  distributionsInPeriod: `200000.00 ${quarter}${row + 2}`,
  gainInPeriod: `200000.00 ${quarter}${row + 3}`,
  value: `10000000.00 ${quarter}${row + 4}`,
  ...(start === null
    ? {}
    : {
        paidIn: `13000000.00 ${start}${row + 1}`,
        distributions: `1300000.00 ${start}${row + 2}`,
      }),
});

describe('the words over such columns', () => {
  it.each([
    ' | QTD | YTD | ITD',
    ' | Current Quarter | Year-to-Date | Inception-to-Date',
    ' | Three months ended | Nine months ended | Inception to date',
    ' | Quarter | Year | Inception',
    ' | Quarter to date | Fiscal year to date | Cumulative',
    ' | This quarter | Six months | Life to date',
  ])('are read in%s', (headings) => {
    expect(records(read(FUND, OURS, OF_THE_DAY, headings, ...LINES))).toEqual([
      account(5, 'B', 'D'),
    ]);
  });

  it.each([
    ' | Q3 2026 | YTD 2026 | ITD',
    ' | For the quarter ended 9/30/2026 | For the nine months ended 9/30/2026 | Cumulative',
    ' | Three months ended September 30, 2026 | Nine months ended September 30, 2026 | Inception to September 30, 2026',
  ])('give the day too in%s', (headings) => {
    const day = { asOf: '2026-09-30 B3' };
    expect(records(read(FUND, OURS, headings, ...LINES))).toEqual([
      { ...account(4, 'B', 'D'), ...day },
    ]);
  });

  it('can be the first and the last day, and the first is where the period begins', () => {
    const reading = read(
      FUND,
      OURS,
      ' | 7/1/2026 - 9/30/2026 | 1/1/2026 - 9/30/2026 | 5/1/2019 - 9/30/2026',
      ...LINES,
    );
    expect(records(reading)).toEqual([
      { ...account(4, 'B', 'D'), asOf: '2026-09-30 B3', periodStart: '2026-07-01' },
    ]);
    expect(sheetOf(reading).fixed).toContainEqual({
      field: 'periodStart',
      value: '2026-07-01',
      from: 'the heading in B3',
    });
  });

  it('can have their days under them', () => {
    const days = ' | 7/1/2026 to 9/30/2026 | 1/1/2026 to 9/30/2026 | 5/1/2019 to 9/30/2026';
    const reading = read(
      FUND,
      OURS,
      ' | Current quarter | Year to date | Inception to date',
      days,
      ...LINES,
    );
    expect(records(reading)).toEqual([
      { ...account(5, 'B', 'D'), asOf: '2026-09-30 B4', periodStart: '2026-07-01' },
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '2: It stands over the table.',
    ]);
  });

  it('are the same in any order', () => {
    const reading = read(
      FUND,
      OURS,
      OF_THE_DAY,
      ' | Inception to date | Quarter to date',
      ...withColumns(3, 1),
    );
    expect(records(reading)).toEqual([account(5, 'C', 'B')]);
  });
});

describe('a statement for one time only', () => {
  it('has no more than what is kept since the start under those words', () => {
    const reading = read(FUND, OURS, OF_THE_DAY, ' | Since inception', ...withColumns(3));
    expect(records(reading)).toEqual([
      {
        ...OF_IT,
        paidIn: '13000000.00 B6',
        distributions: '1300000.00 B7',
        value: '10000000.00 B9',
      },
    ]);
    expect(skippedLines(sheetOf(reading)).slice(3)).toEqual([
      '5: The record keeps those figures for the period alone.',
      '8: The record keeps those figures for the period alone.',
    ]);
  });

  it('takes the year so far for its period, and says so', () => {
    const reading = read(FUND, OURS, OF_THE_DAY, ' | Year to date', ...withColumns(2));
    expect(records(reading)[0]).toMatchObject({
      opening: '8000000.00 B5',
      contributionsInPeriod: '3000000.00 B6',
    });
    expect(said(reading)).toContain(
      'note B4: Column B, "Year to date", covers the year so far, which is taken for the period of the statement.',
    );
  });
});

describe('balances', () => {
  it('that two columns give differently are said, and the first is read', () => {
    const reading = read(
      FUND,
      OURS,
      OF_THE_DAY,
      ' | QTD | ITD',
      'Contributions | 1000000 | 13000000',
      'Distributions | 200000 | 1300000',
      'Ending balance | 10000000 | 10400000',
    );
    expect(records(reading)[0]?.value).toBe('10000000.00 B7');
    expect(said(reading)).toContain(
      'warning C7: Row 7 ("Ending balance") says 10000000 in B7 and 10400000 in C7, and a balance is the same in each column. B7 is read.',
    );
  });

  it('are read from another column where the one of the period has none', () => {
    const reading = read(
      FUND,
      OURS,
      OF_THE_DAY,
      ' | QTD | ITD',
      'Contributions | 1000000 | 13000000',
      'Ending balance | 10000000 | 10000000',
      'Commitment | | 20000000',
      'Unfunded commitment | | 7000000',
    );
    expect(records(reading)[0]).toMatchObject({
      value: '10000000.00 B6',
      committed: '20000000.00 C7',
      unfunded: '7000000.00 C8',
    });
  });
});

describe('several accounts, or several dates, on one statement', () => {
  it('reads our share, and not the whole fund beside it', () => {
    const reading = read(
      FUND,
      'Sample Beach Fund of Funds I',
      OF_THE_DAY,
      " | LP #5's Allocation of Total Fund | | Total Fund (incl. GP Allocation) |",
      ' | QTD | Since inception | QTD | Since inception',
      'Beginning balance | 9000000 | 0 | 90000000 | 0',
      'Contributions | 1000000 | 13000000 | 10000000 | 130000000',
      'Distributions | 200000 | 1300000 | 2000000 | 13000000',
      'Net gain | 200000 | -1700000 | 2000000 | -17000000',
      'Ending balance | 10000000 | 10000000 | 100000000 | 100000000',
    );
    expect(records(reading)).toEqual([account(6, 'B', 'C')]);
    expect(said(reading).slice(-2)).toEqual([
      'note D5: Column D, "Total Fund (incl. GP Allocation) QTD", is not read: it is of the whole fund, and the record keeps our own account.',
      'note E5: Column E, "Total Fund (incl. GP Allocation) Since inception", is not read: it is of the whole fund, and the record keeps our own account.',
    ]);
  });

  it('reads the account of each of our vehicles', () => {
    const reading = read(
      FUND,
      'Capital accounts as of September 30, 2026',
      ' | Sample Beach Fund of Funds I | | Sample Beach Co-Invest I |',
      ' | Quarter to date | Since inception | Quarter to date | Since inception',
      'Beginning balance | 9000000 | 0 | 900000 | 0',
      'Contributions | 1000000 | 13000000 | 100000 | 1300000',
      'Distributions | 200000 | 1300000 | 20000 | 130000',
      'Net gain | 200000 | -1700000 | 20000 | -170000',
      'Ending balance | 10000000 | 10000000 | 1000000 | 1000000',
    );
    expect(records(reading)).toEqual([
      { ...account(5, 'B', 'C'), vehicle: 'Sample Beach Fund of Funds I B4' },
      {
        ...OF_IT,
        vehicle: 'Sample Beach Co-Invest I D4',
        opening: '900000.00 D5',
        contributionsInPeriod: '100000.00 D6',
        distributionsInPeriod: '20000.00 D7',
        gainInPeriod: '20000.00 D8',
        value: '1000000.00 D9',
        paidIn: '1300000.00 E6',
        distributions: '130000.00 E7',
      },
    ]);
  });

  it('gives what was paid since the start to the last of its quarters', () => {
    const reading = read(
      FUND,
      OURS,
      ' | Q2 2026 | Q3 2026 | Since inception',
      'Contributions | 2000000 | 1000000 | 13000000',
      'Ending balance | 9000000 | 10000000 | 10000000',
    );
    expect(records(reading)).toEqual([
      {
        ...OF_IT,
        asOf: '2026-06-30 B3',
        contributionsInPeriod: '2000000.00 B4',
        value: '9000000.00 B5',
      },
      {
        ...OF_IT,
        asOf: '2026-09-30 C3',
        contributionsInPeriod: '1000000.00 C4',
        paidIn: '13000000.00 D4',
        value: '10000000.00 C5',
      },
    ]);
  });
});

describe('the same words over some of the rows', () => {
  it('say how long the rows under them run, at every date', () => {
    const reading = read(
      FUND,
      OURS,
      'USD | Q2 2026 | Q3 2026',
      'Quarter to date',
      'Beginning balance | 8000000 | 9000000',
      'Contributions | 2000000 | 1000000',
      'Management fees | 50000 | 50000',
      'Ending balance | 9000000 | 10000000',
      'Since inception',
      'Contributions | 12000000 | 13000000',
      'Management fees | 650000 | 700000',
    );
    expect(records(reading)).toEqual([
      {
        ...OF_IT,
        asOf: '2026-06-30 B3',
        opening: '8000000.00 B5',
        contributionsInPeriod: '2000000.00 B6',
        feesInPeriod: '50000.00 B7',
        value: '9000000.00 B8',
        paidIn: '12000000.00 B10',
      },
      {
        ...OF_IT,
        asOf: '2026-09-30 C3',
        opening: '9000000.00 C5',
        contributionsInPeriod: '1000000.00 C6',
        feesInPeriod: '50000.00 C7',
        value: '10000000.00 C8',
        paidIn: '13000000.00 C10',
      },
    ]);
    expect(skippedLines(sheetOf(reading)).slice(2)).toEqual([
      '4: It is a heading over the rows under it.',
      '9: It is a heading over the rows under it.',
      '11: The record keeps those figures for the period alone.',
    ]);
  });
});

describe('a statement with a label and one amount on each row', () => {
  it('needs no headings over it', () => {
    const reading = read(FUND, OURS, OF_THE_DAY, ...withColumns(1), 'Commitment | 20000000');
    expect(records(reading)).toEqual([{ ...account(4, 'B', null), committed: '20000000.00 B9' }]);
    expect(said(reading).slice(1)).toEqual([
      'note B3: Column B holds the figures that column A names.',
    ]);
  });

  it('can have the words for a time over its first row, or a currency over the amounts', () => {
    const blocks = read(
      FUND,
      OURS,
      OF_THE_DAY,
      'Current quarter',
      ...withColumns(1),
      'Inception to date',
      'Contributions | 13000000',
      'Distributions | 1300000',
    );
    expect(records(blocks)).toEqual([
      { ...account(5, 'B', null), paidIn: '13000000.00 B11', distributions: '1300000.00 B12' },
    ]);
    const inEuro = read(FUND, OURS, OF_THE_DAY, ' | EUR', ...withColumns(1));
    expect(records(inEuro)).toEqual([{ ...account(5, 'B', null), currency: 'EUR' }]);
    expect(sheetOf(inEuro).fixed).toContainEqual({
      field: 'currency',
      value: 'EUR',
      from: 'the heading in B4',
    });
  });

  it('can have the names of the funds between the time over the amounts and the first line', () => {
    const lines = (fund: string): string[] => [
      fund,
      'Contributions | 1000000',
      'Distributions | 200000',
      'Ending balance | 10000000',
    ];
    const over = (time: string, ...funds: string[]): BookFileReading =>
      read('Statements as of September 30, 2026', ` | ${time}`, ...funds.flatMap(lines));
    const IV = 'Example Growth Partners IV, L.P.';
    const inPeriod = {
      contributionsInPeriod: '1000000.00',
      distributionsInPeriod: '200000.00',
      value: '10000000.00',
    };
    const toDate = { paidIn: '1000000.00', distributions: '200000.00', value: '10000000.00' };
    for (const [time, given] of [
      ['Quarter to date', inPeriod],
      ['Since inception', toDate],
    ] as const) {
      const [one, two] = [over(time, FUND), over(time, FUND, IV)];
      expect(one.rows.map(({ values }) => values)).toEqual([
        expect.objectContaining({ ...given, fund: FUND, asOf: '2026-09-30' }),
      ]);
      expect(two.rows.map(({ values }) => values)).toEqual([
        expect.objectContaining({ ...given, fund: FUND, asOf: '2026-09-30' }),
        expect.objectContaining({ ...given, fund: IV, asOf: '2026-09-30' }),
      ]);
      expect(sheetOf(two).columns[1]?.heading).toBe(time);
    }
  });

  it('is read for a company as well', () => {
    const reading = read(
      'Trial Cedar Holdings',
      'USD in thousands',
      ' | LTM Q3 2026',
      'Revenue | 99000',
      'EBITDA | 19000',
      'Net debt | 40000',
    );
    expect(records(reading)).toEqual([
      {
        company: 'Trial Cedar Holdings',
        periodEnd: '2026-09-30 B3',
        revenueLtm: '99000000.00 B4',
        ebitdaLtm: '19000000.00 B5',
        netDebt: '40000000.00 B6',
        currency: 'USD',
      },
    ]);
  });

  it.each(['Summary', 'Details', 'Terms'])(
    'is not read when it adds up a whole book and is of nobody: %s',
    (title) => {
      const reading = read(
        title,
        'Total commitments | 500000000',
        'Total contributions | 300000000',
        'NAV | 320000000',
        'Unfunded | 200000000',
      );
      expect(reading.rows).toEqual([]);
      expect(said(reading)).toEqual([
        'note: It has one amount on each row and nothing says whose they are, so nothing on it is read. Put the name of the fund or the company over them to have them read.',
      ]);
    },
  );
});

describe('the accounts of a company for several times that end on one day', () => {
  const [COMPANY, UNIT] = ['Trial Cedar Holdings', 'USD in thousands'];

  it('are read for twelve months, and for the balances', () => {
    const reading = read(
      COMPANY,
      UNIT,
      ' | Three months ended 9/30/2026 | Nine months ended 9/30/2026 | Twelve months ended 9/30/2026',
      'Revenue | 25000 | 74000 | 99000',
      'EBITDA | 5000 | 14000 | 19000',
      'Net debt | 40000 | 40000 | 40000',
    );
    expect(records(reading)).toEqual([
      {
        company: COMPANY,
        periodEnd: '2026-09-30 B3',
        revenueLtm: '99000000.00 D4',
        ebitdaLtm: '19000000.00 D5',
        netDebt: '40000000.00 D6',
        currency: 'USD',
      },
    ]);
    expect(said(reading).slice(1, 4)).toEqual([
      'note D3: Column D, "Twelve months ended 9/30/2026", gives the figures of twelve months.',
      'note B3: Column B, "Three months ended 9/30/2026", is not read: it covers one quarter, and the record keeps the last twelve months.',
      'note C3: Column C, "Nine months ended 9/30/2026", is not read: it covers part of a year, and the record keeps the last twelve months.',
    ]);
  });

  it('give no revenue of a year without a column for one', () => {
    const reading = read(
      COMPANY,
      UNIT,
      ' | Q3 2026 | YTD 2026',
      'Revenue | 25000 | 74000',
      'EBITDA | 5000 | 14000',
      'Net debt | 40000 | 40000',
    );
    expect(records(reading)).toEqual([
      {
        company: COMPANY,
        periodEnd: '2026-09-30 B3',
        netDebt: '40000000.00 B6',
        currency: 'USD',
      },
    ]);
    expect(skippedLines(sheetOf(reading)).slice(2)).toEqual([
      '4: It covers one quarter, and the record keeps the last twelve months.',
      '5: It covers one quarter, and the record keeps the last twelve months.',
    ]);
  });
});

describe('a time between two days', () => {
  it('is of the day it ends on', () => {
    const lines = [
      'Company | Cost | Fair value',
      'Trial Cedar Holdings | 9000000 | 12000000',
      'Trial Oak Holdings | 5000000 | 6000000',
    ];
    const dayOf = (title: string): (string | null | undefined)[] => {
      const { rows, sheets } = read('Sample Beach Co-Invest I', title, ...lines);
      return [rows[0]?.values.asOf, sheets[0]?.needs.map(({ field }) => field).join()];
    };
    expect(dayOf('For the period 7/1/2026 to 9/30/2026')).toEqual(['2026-09-30', '']);
    expect(dayOf('July 2026 to September 2026')).toEqual(['2026-09-30', '']);
    // A year at each end is no day of a schedule.
    expect(dayOf('Track record 2019 - 2026')).toEqual([undefined, 'asOf']);
  });

  it('in a heading is the time of what moved, and no date of its own', () => {
    const reading = read(
      'Fund | Vehicle | Commitment | Contributions 1/1/2026 - 9/30/2026 | NAV 9/30/2026',
      'Example Growth Partners III, L.P. | Sample Beach Fund of Funds I | 20000000 | 1000000 | 10000000',
      'Trial Buyout Fund IV, L.P. | Sample Beach Fund of Funds I | 10000000 | 500000 | 7000000',
    );
    expect(reading.rows.map(({ values: { asOf } }) => asOf)).toEqual(['2026-09-30', '2026-09-30']);
  });
});
