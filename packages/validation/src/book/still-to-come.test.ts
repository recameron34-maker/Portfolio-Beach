import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';
import { timeAhead } from './still-to-come.js';

/*
 * What is dated after today (decision 0041, D51): a payment of next month, a value at a day that
 * has not come, a period that has not ended. Today is December 23, 2026 here. Every name and
 * figure is invented.
 */

const TODAY = '2026-12-23';
const read = (
  name: string,
  lines: readonly string[],
  choice?: Omit<BookSheetChoice, 'sheet'>,
  today: string | undefined = TODAY,
): BookFileReading =>
  readSheets(
    drawnSheet(name, `\n${lines.join('\n')}\n`),
    choice === undefined ? [] : [{ sheet: name, ...choice }],
    'Book.xlsx',
    today,
  );
/** What each record holds in some of its fields. */
const values = ({ rows }: BookFileReading, ...fields: string[]): string[] =>
  rows.map((row) => fields.map((field) => row.values[field] ?? 'none').join(' | '));
const asks = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field, reason }) => `${field}: ${reason}`);
const left = (reading: BookFileReading): string[] =>
  skippedLines(sheetOf(reading)).filter((line) => /has not come|has not ended/.test(line));

const PAID = [
  'Sample Beach Fund of Funds I, USD',
  '',
  'Date | Fund | Type | Amount',
  '2026-06-18 | Example Growth Partners IV | Capital call | 2000000',
  '2026-09-24 | Example Buyout Fund V | Capital call | 3500000',
];
const NEXT = [
  '2027-01-29 | Trial Secondaries II | Capital call | 3000000',
  '2027-03-31 | Example Growth Partners IV | Distribution | 2500000',
];

describe('payments of a day that has not come', () => {
  it('are none yet, and the ones that were made are read', () => {
    const reading = read('Payments', [...PAID, ...NEXT, 'Total | | | 11000000']);
    expect(values(reading, 'date', 'amount')).toEqual([
      '2026-06-18 | 2000000.00',
      '2026-09-24 | 3500000.00',
    ]);
    expect(left(reading)).toEqual([
      '6: It is dated Jan 29, 2027, which has not come yet, so nothing was paid.',
      '7: It is dated Mar 31, 2027, which has not come yet, so nothing was paid.',
    ]);
    // A total of both is no sum of the ones that were made.
    expect(sheetOf(reading).totals).toEqual([]);
  });

  it('leave the total of the ones that were made as it is', () => {
    const reading = read('Payments', [...PAID, 'Total paid | | | 5500000', ...NEXT]);
    expect(sheetOf(reading).totals.map(({ stated, agrees }) => `${stated} ${agrees}`)).toEqual([
      '5500000.00 true',
    ]);
  });

  it('are in a total that does not say what it is, and that is no payment either', () => {
    const reading = read('Payments', [
      'Fund | Vehicle | Due | Called | Distributed | Net',
      'Example Growth Partners IV | Sample Beach Fund of Funds I | 2026-02-12 | 1400000 | | 1400000',
      'Example Buyout Fund V | Sample Beach Fund of Funds I | 2026-04-30 | | 700000 | (700,000)',
      'Trial Secondaries II | Sample Beach Fund of Funds I | 2026-12-29 | 700000 | | 700000',
      ' | | | 2100000 | 700000 | 1400000',
    ]);
    expect(reading.rows.map(({ row }) => row)).toEqual([2, 3]);
    expect(skippedLines(sheetOf(reading))).toContain(
      '5: It is a total of other rows, and is not compared with them here.',
    );
  });

  it('are nothing to read when there are no others, and the sheet says so', () => {
    const reading = read('Payments', [...PAID.slice(0, 3), ...NEXT]);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading).use).toBe(false);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: All there is to read on it is dated after today, the first on Jan 29, 2027, so none of it has happened yet and nothing is read. If a date is wrong, correct it in the file and add the file again.',
    ]);
  });

  it.each(['Due 2026-12-29', 'A day in a column of its own'])(
    'are so whatever the sheet is called: %s',
    (title) => {
      const reading = read('Open', [title, ...PAID.slice(1, 3), NEXT[0] ?? '']);
      expect(reading.rows).toEqual([]);
      expect(sheetOf(reading).use).toBe(false);
    },
  );

  it('are as they are where nobody says what day it is', () => {
    const reading = read('Payments', [...PAID, ...NEXT], undefined, '2027-12-31');
    expect(reading.rows).toHaveLength(4);
    const unsaid = readSheets(drawnSheet('Payments', `\n${[...PAID, ...NEXT].join('\n')}\n`));
    expect(unsaid.rows).toHaveLength(4);
  });

  it('are made on the day itself', () => {
    expect(read('Payments', [...PAID, ...NEXT], undefined, '2027-01-29').rows).toHaveLength(3);
  });
});

describe('a row of a day that has not come', () => {
  it.each([
    [
      'values',
      ['Company | Valuation date | NAV | Method', 'Trial Cedar Holdings | 2026-09-30 | 14.0 | GP'],
      'Trial Oak Holdings | 2026-12-31 | 15.0 | GP',
      '3: Its figures are of Dec 31, 2026, which has not come yet.',
    ],
    [
      'companies',
      [
        'Company | Quarter end | Revenue LTM | EBITDA LTM',
        'Trial Cedar Holdings | 2026-09-30 | 110.0 | 22.0',
      ],
      'Trial Oak Holdings | 2026-12-31 | 90.0 | 15.0',
      '3: Its period ends on Dec 31, 2026, and has not ended yet.',
    ],
    [
      'statements',
      [
        'Fund | Statement date | Contributions to date | Distributions to date | NAV',
        'Example Growth Partners IV | 2026-09-30 | 11.0 | 2.0 | 14.0',
      ],
      'Example Buyout Fund V | 2026-12-31 | 6.0 | 0 | 6.5',
      '3: Its figures are of Dec 31, 2026, which has not come yet.',
    ],
    [
      'fund holdings',
      [
        'Fund | Company | As of | Cost | Fair value',
        'Example Growth Partners IV | Trial Cedar Holdings | 2026-09-30 | 11.0 | 14.0',
      ],
      'Example Growth Partners IV | Trial Oak Holdings | 2026-12-31 | 6.0 | 6.5',
      '3: Its figures are of Dec 31, 2026, which has not come yet.',
    ],
    [
      'positions',
      [
        'Company | Investment date | Cost | Fair value | As of',
        'Trial Cedar Holdings | 2024-03-15 | 11.0 | 14.0 | 2026-09-30',
      ],
      'Trial Oak Holdings | 2027-01-29 | 6.0 | 6.0 | 2026-09-30',
      '3: Its investment date is Jan 29, 2027, which has not come yet, so it is not held.',
    ],
    [
      'commitments',
      [
        'Fund | Vehicle | Date signed | Commitment',
        'Example Growth Partners IV | Sample Beach Fund of Funds I | 2024-03-15 | 20.0',
      ],
      'Example Buyout Fund V | Sample Beach Fund of Funds I | 2027-01-29 | 15.0',
      '3: It is dated Jan 29, 2027, which has not come yet, so nothing is committed.',
    ],
    [
      'client commitments',
      [
        'Client | Vehicle | Commitment | Commitment date',
        'Sample Retirement Plan | Sample Beach Co-Invest I | 25.0 | 2024-03-15',
      ],
      'Demo Teachers Pension Fund | Sample Beach Co-Invest I | 15.0 | 2027-01-29',
      '3: It is dated Jan 29, 2027, which has not come yet, so nothing is committed.',
    ],
  ])('is left out of a list of %s, with the day', (_, first, later, reason) => {
    const reading = read('List', [...first, later]);
    expect(reading.rows).toHaveLength(1);
    expect(left(reading)).toEqual([reason]);
  });

  it('is left out under the row above that gives its day', () => {
    const reading = read('Payments', [
      'Date | Company | Type | Amount (USD)',
      '2026-09-30 | Trial Cedar Holdings | Capital call | 1000000',
      ' | Trial Elm Holdings | Capital call | 500000',
      '2027-01-29 | Trial Oak Holdings | Capital call | 2000000',
      ' | Trial Fir Holdings | Capital call | 750000',
    ]);
    expect(values(reading, 'date', 'company')).toEqual([
      '2026-09-30 | Trial Cedar Holdings',
      '2026-09-30 | Trial Elm Holdings',
    ]);
    expect(left(reading)).toEqual([
      '4: It is dated Jan 29, 2027, which has not come yet, so nothing was paid.',
      '5: It is dated Jan 29, 2027, which has not come yet, so nothing was paid.',
    ]);
  });

  it('is left out alone where a list of quarters has one of a wrong year', () => {
    const reading = read('KPIs', [
      'Company | Quarter end | Revenue LTM | EBITDA LTM',
      'Trial Cedar Holdings | 2026-06-30 | 100.0 | 20.0',
      'Trial Cedar Holdings | 2027-09-30 | 110.0 | 22.0',
      'Trial Oak Holdings | 2026-06-30 | 80.0 | 12.0',
      'Trial Oak Holdings | 2026-09-30 | 90.0 | 15.0',
      'Trial Elm Holdings | 2026-09-30 | 70.0 | 11.0',
    ]);
    expect(reading.rows).toHaveLength(4);
    expect(left(reading)).toEqual(['3: Its period ends on Sep 30, 2027, and has not ended yet.']);
  });
});

describe('one line of a wrong year', () => {
  it('loses its own figures alone where the companies stand across', () => {
    const reading = read('EBITDA', [
      'LTM EBITDA, $m',
      '',
      'Quarter end | Trial Cedar Holdings | Trial Oak Holdings',
      '2026-06-30 | 27.0 | 33.0',
      '2026-09-30 | 28.4 | 34.2',
      '2027-12-31 | 35.0 | 49.0',
    ]);
    expect(values(reading, 'periodEnd', 'company')).toEqual([
      '2026-06-30 | Trial Cedar Holdings',
      '2026-09-30 | Trial Cedar Holdings',
      '2026-06-30 | Trial Oak Holdings',
      '2026-09-30 | Trial Oak Holdings',
    ]);
    expect(left(reading)).toEqual(['6: Its period ends on Dec 31, 2027, and has not ended yet.']);
  });
});

describe('the one day of a whole sheet', () => {
  const LINES = [
    'Sample Beach Co-Invest I, portfolio as of 31 December 2026, USD in millions',
    '',
    'Company | Cost | Fair value',
    'Trial Cedar Holdings | 11.0 | 14.0',
    'Trial Oak Holdings | 6.0 | 6.5',
  ];
  it('is asked for where the title gives one that has not come', () => {
    const reading = read('Portfolio', LINES);
    expect(asks(reading)).toEqual([
      'asOf: The title in A1 says Dec 31, 2026, which has not come yet. Which day are the figures of? If it is that one, give it here again.',
    ]);
    expect(values(reading, 'asOf')).toEqual(['none', 'none']);
  });

  it.each(['30 Sep 2026', '31 Dec 2026'])(
    'is the one a person gives, whatever it is: %s',
    (day) => {
      const reading = read('Portfolio', LINES, { use: true, fixed: { asOf: day } });
      expect(asks(reading)).toEqual([]);
      const taken = day.startsWith('30') ? '2026-09-30' : '2026-12-31';
      expect(values(reading, 'asOf')).toEqual([taken, taken]);
    },
  );

  it.each([
    [
      'a column gives it',
      'Company | Cost | Fair value | As of',
      ' | 2026-12-31',
      'Column D, "As of",',
    ],
    [
      'the heading of the value does',
      'Company | Cost | Fair value 12/31/2026',
      '',
      'The heading in C2',
    ],
  ])('is asked for where %s', (_, headings, end, from) => {
    const lines = [
      'Sample Beach Co-Invest I, USD in millions',
      headings,
      `Trial Cedar Holdings | 11.0 | 14.0${end}`,
      `Trial Oak Holdings | 6.0 | 6.5${end}`,
    ];
    const reading = read('Portfolio', lines);
    expect(asks(reading)).toEqual([
      `asOf: ${from} says Dec 31, 2026, which has not come yet. Which day are the figures of? If it is that one, give it here again.`,
    ]);
    expect(values(reading, 'asOf')).toEqual(['none', 'none']);
    for (const day of ['2026-09-30', '2026-12-31'])
      expect(values(read('Portfolio', lines, { use: true, fixed: { asOf: day } }), 'asOf')).toEqual(
        [day, day],
      );
  });

  it('is the one that has come, where the titles give two', () => {
    const reading = read('Portfolio', [
      'Sample Beach Co-Invest I, L.P.: portfolio for the meeting of 31 March 2027, USD in millions',
      'Values as of 30 September 2026',
      ...LINES.slice(1),
    ]);
    expect(asks(reading)).toEqual([]);
    expect(values(reading, 'asOf')).toEqual(['2026-09-30', '2026-09-30']);
  });

  it('says which of the two it took', () => {
    const reading = readSheets(
      drawnSheet('Portfolio', `\n${LINES.join('\n')}\n`),
      [],
      'Portfolio at 30 September 2026.xlsx',
      TODAY,
    );
    expect(values(reading, 'asOf')).toEqual(['2026-09-30', '2026-09-30']);
    expect(saidLines(sheetOf(reading)).filter((line) => line.includes('has not come'))).toEqual([
      'warning: The title in A1 says Dec 31, 2026, which has not come yet, and the name of the file says Sep 30, 2026. The second is taken.',
    ]);
  });

  it('is asked for once for the lines of one account', () => {
    const LINE = 'Quarter ended December 31, 2026';
    const lines = [
      'Example Growth Partners III, L.P.',
      'Partner: Sample Beach Fund of Funds I',
      LINE,
      'Opening balance | 9000000',
      'Contributions | 1000000',
      'Closing balance | 10000000',
    ];
    const reading = read('Statement', lines);
    expect(asks(reading).join()).toMatch(/^asOf: .* says Dec 31, 2026, which has not come yet/);
    expect(values(reading, 'asOf', 'value')).toEqual(['none | 10000000.00']);
  });

  it('is the earlier of two over the values where the later has not come', () => {
    const reading = read('Portfolio', [
      'Sample Beach Co-Invest I, USD',
      '',
      'Company | Cost | FMV 9/30/2026 | FMV 12/31/2026',
      'Trial Cedar Holdings | 11.0 | 14.0 | 15.0',
      'Trial Oak Holdings | 6.0 | 6.5 | 7.0',
    ]);
    expect(values(reading, 'asOf', 'value')).toEqual(['2026-09-30 | 14.00', '2026-09-30 | 6.50']);
    expect(saidLines(sheetOf(reading))).toContain(
      'note D3: Column D, "FMV 12/31/2026", is not read: it is of Dec 31, 2026, which has not come yet.',
    );
  });
});

describe('periods across the top that have not all ended', () => {
  const ACROSS = [
    'EBITDA by company ($m)',
    '',
    'Company | FY24 | FY25 | FY26 | FY27',
    'Trial Cedar Holdings | 24.0 | 27.5 | 31.0 | 35.0',
    'Trial Oak Holdings | 14.8 | 17.0 | 20.5 | 24.0',
  ];
  const NONE_TOLD =
    'warning: Its figures run past today, to Dec 31, 2027, and nothing says which of them are actual and which are planned, so none is read. If the ones up to today are actual, say what its rows are and those are read.';

  it('are read in none of them where no heading says which are actual', () => {
    const reading = read('EBITDA', ACROSS);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading).use).toBe(false);
    expect(saidLines(sheetOf(reading))).toEqual([NONE_TOLD]);
  });

  it('are read where they have ended once a person says what the rows are', () => {
    const reading = read('EBITDA', ACROSS, { use: true, kind: 'quarter' });
    expect(values(reading, 'company', 'periodEnd')).toEqual([
      'Trial Cedar Holdings | 2024-12-31',
      'Trial Cedar Holdings | 2025-12-31',
      'Trial Oak Holdings | 2024-12-31',
      'Trial Oak Holdings | 2025-12-31',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note D3: Column D, "FY26", is not read: it ends on Dec 31, 2026, and has not ended yet.',
    );
  });

  it.each([
    'Company | FY24A | FY25A | FY26E | FY27E',
    'Company | FY24A | FY25A | FY26 | FY27',
    'Company | FY24 | FY25 | FY26E | FY27E',
    'Company | FY24 | FY25 | FY26B | FY27B',
    'Company | FY24 Actual | FY25 Actual | FY26 Plan | FY27 Plan',
  ])('are read where the headings say which are actual: %s', (headings) => {
    const reading = read('EBITDA', [...ACROSS.slice(0, 2), headings, ...ACROSS.slice(3)]);
    expect(values(reading, 'periodEnd', 'ebitdaLtm')).toEqual([
      '2024-12-31 | 24000000.00',
      '2025-12-31 | 27500000.00',
      '2024-12-31 | 14800000.00',
      '2025-12-31 | 17000000.00',
    ]);
  });

  it('are read where the column for the quarter to come waits to be filled in', () => {
    const reading = read('NAV', [
      'Sample Beach Fund of Funds I: NAV by fund',
      '',
      'Fund | 6/30/2026 | 9/30/2026 | 12/31/2026',
      'Example Growth Partners IV | 13.0 | 14.0 |',
      'Example Buyout Fund V | 6.0 | 6.5 |',
    ]);
    expect(values(reading, 'asOf', 'value')).toEqual([
      '2026-06-30 | 13.00',
      '2026-09-30 | 14.00',
      '2026-06-30 | 6.00',
      '2026-09-30 | 6.50',
    ]);
  });

  it.each([
    [
      'values',
      ['NAV by fund', '', 'Fund | 9/30/2026 | 12/31/2026 | 3/31/2027'],
      'Example Growth Partners IV | 14.0 | 15.0 | 16.0',
    ],
    [
      'payments',
      [
        'Sample Beach Fund of Funds I: capital calls',
        '',
        'Fund | 2026-11-15 | 2027-02-10 | 2027-03-26',
      ],
      'Example Growth Partners IV | 1.5 | 2.0 | 1.0',
    ],
    [
      'the figures of one company',
      ['Trial Cedar Holdings', '', 'USD in thousands | FY2025 | FY2026 | FY2027'],
      'Revenue | 100000 | 110000 | 120000',
    ],
  ])('are read in none of them for %s', (_, headings, row) => {
    const reading = read('Sheet', [
      ...headings,
      row,
      row
        .replace('Example Growth Partners IV', 'Example Buyout Fund V')
        .replace('Revenue', 'EBITDA'),
    ]);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading).use).toBe(false);
    expect(saidLines(sheetOf(reading)).join()).toMatch(
      /run past today, to Mar 31, 2027|run past today, to Mar 26, 2027|run past today, to Dec 31, 2027/,
    );
  });

  it('are left out for what the title says where it says that they are planned', () => {
    const reading = read('EBITDA', ['EBITDA in the lender case ($m)', ...ACROSS.slice(1)]);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading)).join()).toMatch(
      /^warning A1: The title in A1 says "EBITDA in the lender case \(\$m\)"/,
    );
  });

  it('are nothing to read when none has ended', () => {
    const reading = read('EBITDA', [
      ...ACROSS.slice(0, 2),
      'Company | FY26 | FY27 | FY28 | FY29',
      ...ACROSS.slice(3),
    ]);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: All there is to read on it is dated after today, the first on Dec 31, 2026, so none of it has happened yet and nothing is read. If a date is wrong, correct it in the file and add the file again.',
    ]);
  });

  it('are planned as much where they stand in a column', () => {
    const reading = read('EBITDA', [
      'Company | Year end | EBITDA',
      'Trial Cedar Holdings | 2025-12-31 | 27.5',
      'Trial Cedar Holdings | 2026-12-31 | 31.0',
      'Trial Cedar Holdings | 2027-12-31 | 35.0',
      'Trial Oak Holdings | 2025-12-31 | 17.0',
      'Trial Oak Holdings | 2026-12-31 | 20.5',
      'Trial Oak Holdings | 2027-12-31 | 24.0',
    ]);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([NONE_TOLD]);
  });
});

describe('a time that names no day', () => {
  it.each([
    ['Q1 2027', '2027-01-01'],
    ['expected Q1 2027', '2027-01-01'],
    ['Q2 2027 (tbc)', '2027-04-01'],
    ['Q1 2027E', '2027-01-01'],
    ["Q3'27", '2027-07-01'],
    ['3Q27', '2027-07-01'],
    ['H2 2027', '2027-07-01'],
    ['1H27', '2027-01-01'],
    ['March 2027', '2027-03-01'],
    ['by March 2027', '2027-03-01'],
    ['early 2027', '2027-01-01'],
    ['2028', '2028-01-01'],
    ['15 January 2027 (tbc)', '2027-01-15'],
  ])('has not come: %s', (text, day) => {
    expect(timeAhead(text, TODAY)).toEqual({ day, said: text });
  });

  it.each([
    'Q4 2026',
    'December 2026',
    'Dec-26',
    'H2 2026',
    '2026',
    '2016',
    'tbc',
    'n/a',
    'Closed',
    'Not yet',
    'Exit Q1 2027',
    'Q1/Q2 2027',
    '2027-2028',
    '3.5',
    '100',
    '2,027',
    '',
  ])('may have come, or is no time: %s', (text) => {
    expect(timeAhead(text, TODAY)).toBeNull();
  });

  it('is of nobody where nothing says what day it is', () => {
    expect(timeAhead('Q1 2027', undefined)).toBeNull();
  });

  const LIST = [
    'Company | Vehicle | Investment date | Cost | Fair value',
    'Trial Cedar Holdings | Sample Beach Co-Invest I | 2024-03-15 | 20000000 | 28000000',
    'Demo Quartz Coatings | Sample Beach Co-Invest I | Q4 2026 | 12000000 | 12000000',
    'Example Granite Foods | Sample Beach Co-Invest I | expected Q1 2027 | 15000000 | ',
  ];

  it('leaves out the investment that is to close then, and no other', () => {
    const reading = read('Investments', LIST);
    expect(values(reading, 'company')).toEqual(['Trial Cedar Holdings', 'Demo Quartz Coatings']);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '4: Its investment date is "expected Q1 2027", which has not come yet, so it is not held.',
    ]);
  });

  it('leaves out a page of one that is to close', () => {
    const reading = read('Overview', [
      'Trial Water Testing',
      '',
      'Company | Trial Water Testing',
      'Vehicle | Sample Beach Co-Invest I',
      'Investment date | Q1 2027',
      'Cost | $15.0m',
    ]);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'All there is to read on it is dated after today, the first in "Q1 2027", so none of it has happened yet and nothing is read.',
    );
  });
});

describe('what lies ahead by its nature', () => {
  it.each([
    [
      'a notice that is due next week',
      [
        'Notice date | Due date | Fund | Vehicle | Type | Amount',
        '2026-12-15 | 2026-12-29 | Example Growth Partners IV | Sample Beach Fund of Funds I | Capital call | 1000000',
      ],
      1,
    ],
    [
      'a plan by year',
      [
        'Vehicle | Year | Planned commitments',
        'Sample Beach Fund of Funds I | 2027 | 90.0',
        'Sample Beach Fund of Funds I | 2028 | 60.0',
      ],
      2,
    ],
    [
      'the end of a term',
      [
        'Vehicle | Final close | Investment period ends | Term ends',
        'Sample Beach Co-Invest I | 2024-06-30 | 2028-06-30 | 2034-06-30',
        'Sample Beach Co-Invest II | 2027-03-31 | 2030-06-30 | 2036-06-30',
      ],
      2,
    ],
    [
      'a base case',
      [
        'Company | Case date | Planned exit | Exit multiple | MOIC | IRR',
        'Trial Cedar Holdings | 2024-03-15 | 2029-12-31 | 11.0x | 2.4x | 21.0%',
      ],
      1,
    ],
    [
      'a maturity',
      [
        'Company | Security | Type | Principal held | Terms from | Maturity date',
        'Trial Cedar Holdings | Senior note | Shareholder loan note | 5000000 | 2024-03-15 | 2031-03-15',
      ],
      1,
    ],
    [
      'an expected closing',
      [
        'Deal | Company | Sponsor | Stage | Expected close',
        'Project Cedar | Trial Cedar Holdings | Example Capital | Diligence | 2027-02-26',
      ],
      1,
    ],
  ])('stays: %s', (_, lines, count) => {
    const ahead = read('Sheet', lines);
    expect(ahead.rows).toHaveLength(count);
    // The same to the letter as on a day when all of it is past.
    expect(ahead).toEqual(read('Sheet', lines, undefined, undefined));
  });
});
