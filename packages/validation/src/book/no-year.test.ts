import { describe, expect, it } from 'vitest';
import type { BookSheetChoice } from '@pb/contracts';
import type { BookFileReading } from './reading.js';
import {
  columnLines,
  drawnSheet,
  readSheets,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';

/*
 * A day named without its year (decision 0041, D7): "Q3 NAV", "September 30", "Q1" under "2026".
 * The year stands over it, in the title, in the name of the sheet or the file, or a person gives
 * it. Where nothing does, it is asked: a figure on record for the wrong year is worse than none.
 */

const drawn = (name: string, ...lines: string[]): ReturnType<typeof drawnSheet> =>
  drawnSheet(name, ['', ...lines, ''].join('\n'));
const sheet = (...lines: string[]): ReturnType<typeof drawnSheet> => drawn('Data', ...lines);
/** A sheet with some cells of a row merged, as a title over a group of columns is. */
const merged = (grid: ReturnType<typeof drawnSheet>, ...ranges: string[]): typeof grid => ({
  ...grid,
  merged: ranges,
});

/** The day and the main figure of each row. */
const days = ({ rows }: BookFileReading): string[] =>
  rows.map(({ values: { asOf, periodEnd, value, revenueLtm } }) =>
    [asOf ?? periodEnd ?? 'no day', value ?? revenueLtm ?? 'no figure'].join(' '),
  );
const asked = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field, reason }) => `${field}: ${reason}`);
const errors = (reading: BookFileReading): string[] =>
  reading.rows.flatMap((row) => saidLines(row).filter((line) => line.startsWith('error')));
const said = (reading: BookFileReading): string[] => saidLines(sheetOf(reading));
const answer = (fixed: Record<string, string>): BookSheetChoice[] => [
  { sheet: 'Data', use: true, fixed },
];

const WHO = 'Trial Cedar Holdings | Sample Beach Co-Invest I';
const ALSO = 'Trial Birch Holdings | Sample Beach Co-Invest I';

describe('a year over the quarters of it', () => {
  const FIVE = [
    '2025-09-30 104000000.00',
    '2025-12-31 106000000.00',
    '2026-03-31 110000000.00',
    '2026-06-30 115000000.00',
    '2026-09-30 120000000.00',
  ];
  const REVENUE = 'LTM Revenue | 104000000 | 106000000 | 110000000 | 115000000 | 120000000';
  const EBITDA = 'LTM EBITDA | 20000000 | 20500000 | 21000000 | 22000000 | 24000000';

  it('gives each figure of a company the end of its own quarter', () => {
    for (const [years, quarters] of [
      [' | 2025 | | 2026 | | ', ' | Q3 | Q4 | Q1 | Q2 | Q3'],
      [' | 2025 | 2025 | 2026 | 2026 | 2026', ' | Q3 | Q4 | Q1 | Q2 | Q3'],
      ['(USD) | 2025 | | 2026 | | ', 'Metric | Q3 | Q4 | Q1 | Q2 | Q3'],
      [' | FY2025 | | FY2026 | | ', ' | Q3 | Q4 | Q1 | Q2 | Q3'],
      [' | FY25 | | FY26 | | ', ' | 3Q | 4Q | 1Q | 2Q | 3Q'],
      [' | 2025A | | 2026A | | ', ' | Q3 | Q4 | Q1 | Q2 | Q3'],
      [' | 2025 | | 2026 | | ', ' | Sep | Dec | Mar | Jun | Sep'],
      [
        ' | 2025 | | 2026 | | ',
        ' | September 30 | December 31 | March 31 | June 30 | September 30',
      ],
      [' | 2025 | | 2026 | | ', ' | 9/30 | 12/31 | 3/31 | 6/30 | 9/30'],
      [
        ' | September 30, | December 31, | March 31, | June 30, | September 30,',
        ' | 2025 | 2025 | 2026 | 2026 | 2026',
      ],
    ] as const) {
      const reading = readSheets(sheet('Trial Cedar Holdings', years, quarters, REVENUE, EBITDA));
      expect(days(reading), `${years} over ${quarters}`).toEqual(FIVE);
      expect(errors(reading)).toEqual([]);
    }
  });

  it('gives it where the year is merged over them', () => {
    const grid = sheet(
      'Trial Cedar Holdings',
      ' | 2025 | | 2026 | | ',
      ' | Q3 | Q4 | Q1 | Q2 | Q3',
      REVENUE,
      EBITDA,
    );
    expect(days(readSheets(merged(grid, 'B2:C2', 'D2:F2')))).toEqual(FIVE);
  });

  it('gives each value of an investment the end of its own quarter', () => {
    const reading = readSheets(
      sheet(
        'NAV by investment',
        ' | | 2025 | | 2026 | ',
        'Investment | Vehicle | Q3 | Q4 | Q1 | Q2',
        `${WHO} | 10000000 | 11000000 | 12000000 | 13000000`,
        `${ALSO} | 7000000 | 7500000 | 8000000 | 8500000`,
      ),
    );
    expect(days(reading)).toEqual([
      '2025-09-30 10000000.00',
      '2025-12-31 11000000.00',
      '2026-03-31 12000000.00',
      '2026-06-30 13000000.00',
      '2025-09-30 7000000.00',
      '2025-12-31 7500000.00',
      '2026-03-31 8000000.00',
      '2026-06-30 8500000.00',
    ]);
  });

  it('keeps the whole year beside its quarters, and the last of them out', () => {
    const reading = readSheets(
      sheet(
        'Trial Cedar Holdings',
        ' | 2025 | | | | | 2026 | ',
        ' | Q1 | Q2 | Q3 | Q4 | FY | Q1 | Q2',
        'LTM Revenue | 100 | 102 | 104 | 106 | 106 | 110 | 115',
        'LTM EBITDA  | 19  | 20  | 21  | 22  | 22  | 23  | 24',
      ),
    );
    expect(days(reading)).toEqual([
      '2025-03-31 100.00',
      '2025-06-30 102.00',
      '2025-09-30 104.00',
      '2025-12-31 106.00',
      '2026-03-31 110.00',
      '2026-06-30 115.00',
    ]);
  });

  it('is under one day that both years share', () => {
    const grid = sheet(
      'Investment | Vehicle | Cost | NAV at September 30, | ',
      ' | | | 2026 | 2025',
      `${WHO} | 10000000 | 14000000 | 11000000`,
    );
    const reading = readSheets(merged(grid, 'D1:E1'));
    expect(days(reading)).toEqual(['2026-09-30 14000000.00']);
    expect(said(reading)).toContain(
      'note E2: Column E, "NAV at September 30, 2025", is not read: it is of an earlier date than column D.',
    );
  });
});

describe('a heading with a day and no year', () => {
  it('is of the last such day up to the one the title gives', () => {
    for (const [before, last] of [
      ['Q2 NAV', 'Q3 NAV'],
      ['NAV (Q2)', 'NAV (Q3)'],
      ['2Q NAV', '3Q NAV'],
      ['6/30 FMV', '9/30 FMV'],
      ['30/6 FMV', '30/9 FMV'],
      ['June NAV', 'Sept NAV'],
      ['June 30 NAV', 'September 30 NAV'],
      ['Fair Value 30 Jun', 'Fair Value 30 Sep'],
      ['Second Quarter NAV', 'Third Quarter NAV'],
      ['Fair Value as of 6/30', 'Fair Value as of 9/30'],
    ] as const) {
      const reading = readSheets(
        sheet(
          'Portfolio as of 30 September 2026',
          `Investment | Vehicle | Cost | ${before} | ${last}`,
          `${WHO} | 10000000 | 13000000 | 14000000`,
        ),
      );
      expect(days(reading), last).toEqual(['2026-09-30 14000000.00']);
      expect(said(reading), last).toContain(
        `note D2: Column D, "${before}", is not read: it is of an earlier date than column E.`,
      );
      expect(said(reading), last).toContain(
        `note: "${before}" in D2 and "${last}" in E2 give no year, and are read as of Jun 30, 2026 and Sep 30, 2026, because the title in A1 says Sep 30, 2026.`,
      );
    }
  });

  it('is of the year before where the day is still to come', () => {
    const reading = readSheets(
      sheet(
        'Portfolio as of 30 September 2026',
        'Investment | Vehicle | Cost | Dec NAV',
        `${WHO} | 10000000 | 13000000`,
      ),
    );
    expect(days(reading)).toEqual(['2025-12-31 13000000.00']);
    // The title is of another day, and that is said as for a heading with its year.
    expect(said(reading)).toContain(
      'warning: The heading in D2 says Dec 31, 2025 and the title in A1 says Sep 30, 2026. The first is taken.',
    );
  });

  it('is of the day of its rows, where a column gives one day for them all', () => {
    const reading = readSheets(
      sheet(
        'Investment | Vehicle | As of | Cost | Q2 NAV | Q3 NAV',
        `${WHO} | 2026-09-30 | 10000000 | 13000000 | 14000000`,
        `${ALSO} | 2026-09-30 | 7000000 | 8000000 | 9000000`,
      ),
    );
    expect(days(reading)).toEqual(['2026-09-30 14000000.00', '2026-09-30 9000000.00']);
    expect(said(reading)).toContain(
      'note: "Q2 NAV" in E1 and "Q3 NAV" in F1 give no year, and are read as of Jun 30, 2026 and Sep 30, 2026, because column C says Sep 30, 2026.',
    );
  });

  it('is of the year the title, the tab or the file gives', () => {
    const lines = [
      'Investment | Vehicle | Q1 | Q2 | Q3',
      `${WHO} | 12000000 | 13000000 | 14000000`,
    ];
    const three = ['2026-03-31 12000000.00', '2026-06-30 13000000.00', '2026-09-30 14000000.00'];
    for (const title of ['2026 valuations', 'NAV by quarter, 2026', 'NAV for 2026', 'NAV (2026)']) {
      const reading = readSheets(sheet(title, ...lines));
      expect(days(reading), title).toEqual(three);
      expect(said(reading), title).toContain(
        'note: "Q1" in C2, "Q2" in D2 and "Q3" in E2 give no year, and are read as of Mar 31, 2026, Jun 30, 2026 and Sep 30, 2026, because the title in A1 says 2026.',
      );
    }
    for (const name of ['2026', 'NAV 2026', '2026 NAV'])
      expect(days(readSheets(drawn(name, 'NAV by quarter', ...lines))), name).toEqual(three);
    for (const file of ['NAV 2026.xlsx', '2026_valuations.xlsx', 'NAV by quarter - 2026.csv'])
      expect(days(readSheets(sheet('NAV by quarter', ...lines), [], file)), file).toEqual(three);
  });

  it('is not of the year in the name of a vehicle', () => {
    const reading = readSheets(
      sheet(
        'Sample Beach Co-Invest 2021',
        'Investment | Cost | Q3 NAV',
        'Trial Cedar Holdings | 10000000 | 14000000',
      ),
    );
    expect(days(reading)).toEqual(['no day 14000000.00']);
    expect(asked(reading)).toEqual([
      'asOf: Nothing in the file says which day the figures are of. The heading in C2 says "Q3 NAV" and gives no year.',
    ]);
  });

  it('counts over New Year, back from the last one', () => {
    const lines = [
      'Investment | Vehicle | Q3 | Q4 | Q1 | Q2',
      `${WHO} | 10000000 | 11000000 | 12000000 | 13000000`,
    ];
    const four = [
      '2025-09-30 10000000.00',
      '2025-12-31 11000000.00',
      '2026-03-31 12000000.00',
      '2026-06-30 13000000.00',
    ];
    expect(days(readSheets(sheet('NAV as of June 30, 2026', ...lines)))).toEqual(four);
    expect(days(readSheets(sheet('NAV by quarter, 2026', ...lines)))).toEqual(four);
    const five = readSheets(
      sheet(
        'NAV as of September 30, 2026',
        'Investment | Vehicle | Q3 | Q4 | Q1 | Q2 | Q3',
        `${WHO} | 10000000 | 11000000 | 12000000 | 13000000 | 14000000`,
      ),
    );
    expect(days(five)).toEqual([...four, '2026-09-30 14000000.00']);
    const newestFirst = readSheets(
      sheet(
        'NAV as of March 31, 2026',
        'Investment | Vehicle | Q1 | Q4 | Q3',
        `${WHO} | 12000000 | 11000000 | 10000000`,
      ),
    );
    expect(days(newestFirst).sort()).toEqual(four.slice(0, 3));
  });

  it('goes on from the years beside it', () => {
    const reading = readSheets(
      sheet(
        'Trial Cedar Holdings',
        ' | FY24 | FY25 | Q1 | Q2 | Q3',
        'LTM Revenue | 100000000 | 106000000 | 110000000 | 115000000 | 120000000',
        'LTM EBITDA | 19000000 | 20500000 | 21000000 | 22000000 | 24000000',
      ),
    );
    expect(days(reading)).toEqual([
      '2024-12-31 100000000.00',
      '2025-12-31 106000000.00',
      '2026-03-31 110000000.00',
      '2026-06-30 115000000.00',
      '2026-09-30 120000000.00',
    ]);
    expect(said(reading)).toContain(
      'note: "Q1" in D2, "Q2" in E2 and "Q3" in F2 give no year, and are read as of Mar 31, 2026, Jun 30, 2026 and Sep 30, 2026, because they stand beside "FY25" in C2.',
    );
  });

  it('is not read where it would be after the day of the figures', () => {
    const year = 'Investment | Vehicle | Q1 | Q2 | Q3 | Q4';
    const title = 'NAV as of September 30, 2026';
    const blank = readSheets(
      sheet(title, year, `${WHO} | 12000000 | 13000000 | 14000000 | `, `${ALSO} | 1 | 2 | 3 | `),
    );
    expect(days(blank)).toEqual([
      '2026-03-31 12000000.00',
      '2026-06-30 13000000.00',
      '2026-09-30 14000000.00',
      '2026-03-31 1.00',
      '2026-06-30 2.00',
      '2026-09-30 3.00',
    ]);
    // With a value for each the four can be of last year, or the last of them a plan.
    const four = sheet(title, year, `${WHO} | 12000000 | 13000000 | 14000000 | 15000000`);
    const open = readSheets(four);
    expect(days(open).every((line) => line.startsWith('no day'))).toBe(true);
    expect(asked(open)).toEqual([
      'asOf: Nothing in the file says of which year "Q1" in C2, "Q2" in D2, "Q3" in E2 and "Q4" in F2 are. The title in A1 says Sep 30, 2026, which does not settle it. Give the day of the latest of them, and the others follow.',
    ]);
    expect(days(readSheets(four, answer({ asOf: '2025-12-31' })))).toEqual([
      '2025-03-31 12000000.00',
      '2025-06-30 13000000.00',
      '2025-09-30 14000000.00',
      '2025-12-31 15000000.00',
    ]);
  });
});

describe('a day whose year nothing gives', () => {
  const lines = ['Investment | Vehicle | Q1 | Q2 | Q3', `${WHO} | 12000000 | 13000000 | 14000000`];

  it('is asked for once, and the figures wait for it', () => {
    const reading = readSheets(sheet('NAV by quarter', ...lines));
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Investment: company',
      'B Vehicle: vehicle',
      'C Q1: value',
      'D Q2: value',
      'E Q3: value',
    ]);
    expect(days(reading)).toEqual([
      'no day 12000000.00',
      'no day 13000000.00',
      'no day 14000000.00',
    ]);
    expect(asked(reading)).toEqual([
      'asOf: Nothing in the file says of which year "Q1" in C2, "Q2" in D2 and "Q3" in E2 are. Give the day of the latest of them, and the others follow.',
    ]);
    expect(errors(reading)).toEqual([
      'error C2: "Q1" names no year. Give the day of the latest one once for the sheet.',
      'error D2: "Q2" names no year. Give the day of the latest one once for the sheet.',
      'error E2: "Q3" names no year. Give the day of the latest one once for the sheet.',
    ]);
  });

  it('is counted back from the day a person gives', () => {
    const reading = readSheets(sheet('NAV by quarter', ...lines), answer({ asOf: '2026-09-30' }));
    expect(days(reading)).toEqual([
      '2026-03-31 12000000.00',
      '2026-06-30 13000000.00',
      '2026-09-30 14000000.00',
    ]);
    expect(asked(reading)).toEqual([]);
    expect(errors(reading)).toEqual([]);
    expect(said(reading)).toContain(
      'note: "Q1" in C2, "Q2" in D2 and "Q3" in E2 give no year, and are read as of Mar 31, 2026, Jun 30, 2026 and Sep 30, 2026, because your answer says Sep 30, 2026.',
    );
  });

  it('is asked for on a sheet with a row for each figure too', () => {
    const grid = sheet(
      'Trial Cedar Holdings',
      ' | Q1 | Q2 | Q3',
      'LTM Revenue | 110000000 | 115000000 | 120000000',
      'LTM EBITDA | 21000000 | 22000000 | 24000000',
    );
    const reading = readSheets(grid);
    expect(days(reading)).toEqual([
      'no day 110000000.00',
      'no day 115000000.00',
      'no day 120000000.00',
    ]);
    expect(reading.rows.map(({ values: { company } }) => company)).toEqual([
      'Trial Cedar Holdings',
      'Trial Cedar Holdings',
      'Trial Cedar Holdings',
    ]);
    expect(asked(reading)).toEqual([
      'periodEnd: Nothing in the file says of which year "Q1" in B2, "Q2" in C2 and "Q3" in D2 are. Give the day of the latest of them, and the others follow.',
    ]);
    expect(days(readSheets(grid, answer({ periodEnd: 'Q3 2026' })))).toEqual([
      '2026-03-31 110000000.00',
      '2026-06-30 115000000.00',
      '2026-09-30 120000000.00',
    ]);
  });
});

describe('a month and its last day', () => {
  it('are that day of a year not named, and not a month of 2030 or 2031', () => {
    const lines = ['Investment | Vehicle | Cost | NAV', `${WHO} | 10000000 | 14000000`];
    for (const title of ['Portfolio as of September 30', 'As of: | September 30']) {
      const reading = readSheets(sheet(title, ...lines));
      expect(days(reading), title).toEqual(['no day 14000000.00']);
      expect(asked(reading), title).toEqual([
        `asOf: Nothing in the file says which day the figures are of. ${title.startsWith('As') ? 'B1, beside "As of:"' : 'The title in A1'} says "September 30" and gives no full date.`,
      ]);
      const named = readSheets(sheet(title, ...lines), [], 'Holdings 2026.xlsx');
      expect(days(named), title).toEqual(['2026-09-30 14000000.00']);
    }
    const heading = readSheets(
      sheet('Investment | Vehicle | Cost | Dec 31 FMV', `${WHO} | 10000000 | 14000000`),
    );
    expect(days(heading)).toEqual(['no day 14000000.00']);
  });

  it('say on the row that they name no year', () => {
    const reading = readSheets(
      sheet(
        'Date | Fund | Vehicle | Type | Amount',
        'Sep-30 | Example Growth Partners III | Sample Beach Fund of Funds I | Contribution | 1000000',
        '30 June | Example Growth Partners III | Sample Beach Fund of Funds I | Distribution | 250000',
        '12/31 | Example Growth Partners III | Sample Beach Fund of Funds I | Distribution | 250000',
      ),
    );
    expect(errors(reading)).toEqual([
      'error A2: "Sep-30" names no year. Write it as 2026-09-30 or 30 Sep 2026.',
      'error A3: "30 June" names no year. Write it as 2026-09-30 or 30 Sep 2026.',
      'error A4: "12/31" names no year. Write it as 2026-09-30 or 30 Sep 2026.',
    ]);
  });

  it('are years in a row of the same month', () => {
    const reading = readSheets(
      sheet(
        'Trial Cedar Holdings',
        ' | Dec 27 | Dec 28 | Dec 29 | Dec 30 | Dec 31',
        'LTM Revenue | 100 | 102 | 104 | 106 | 108',
        'LTM EBITDA | 19 | 20 | 21 | 22 | 23',
      ),
    );
    expect(days(reading)).toEqual([
      '2027-12-31 100.00',
      '2028-12-31 102.00',
      '2029-12-31 104.00',
      '2030-12-31 106.00',
      '2031-12-31 108.00',
    ]);
  });
});

describe('a sheet for each quarter', () => {
  it('is of the quarter its tab names, in the year the file names', () => {
    const lines = (revenue: string): string[] => [
      'Company | LTM Revenue | LTM EBITDA',
      `Trial Cedar Holdings | ${revenue} | 22000000`,
    ];
    const grids = [drawn('Q2', ...lines('115000000')), drawn('Q3', ...lines('120000000'))];
    const reading = readSheets(grids, [], 'Company KPIs 2026.xlsx');
    expect(days(reading)).toEqual(['2026-06-30 115000000.00', '2026-09-30 120000000.00']);
    const unnamed = readSheets(grids, [], 'Company KPIs.xlsx');
    expect(days(unnamed)).toEqual(['no day 115000000.00', 'no day 120000000.00']);
    expect(asked(unnamed)).toEqual([
      'periodEnd: Nothing in the file says which quarter the figures are of. The name of the sheet says "Q2" and gives no full date.',
    ]);
  });
});

describe('a day alone over a group of rows', () => {
  const lines = (first: string, second: string): string[] => [
    'Company | LTM Revenue | LTM EBITDA',
    first,
    'Trial Cedar Holdings | 115000000 | 22000000',
    'Trial Birch Holdings | 65000000 | 12000000',
    second,
    'Trial Cedar Holdings | 120000000 | 24000000',
    'Trial Birch Holdings | 66000000 | 12500000',
  ];
  const four = [
    '2026-06-30 115000000.00',
    '2026-06-30 65000000.00',
    '2026-09-30 120000000.00',
    '2026-09-30 66000000.00',
  ];

  it('is the day of the rows under it', () => {
    for (const [first, second] of [
      ['Q2 2026', 'Q3 2026'],
      ['June 30, 2026', 'September 30, 2026'],
      ['2026-06-30', '2026-09-30'],
      ['Quarter ended 30 June 2026', 'Quarter ended 30 September 2026'],
    ] as const) {
      const reading = readSheets(sheet(...lines(first, second)));
      expect(days(reading), first).toEqual(four);
      expect(asked(reading), first).toEqual([]);
      expect(errors(reading), first).toEqual([]);
      expect(skippedLines(sheetOf(reading)), first).toEqual([
        '2: It is the heading of the rows under it, and gives their quarter end.',
        '5: It is the heading of the rows under it, and gives their quarter end.',
      ]);
    }
  });

  it('takes its year from the title', () => {
    const reading = readSheets(sheet('Quarterly figures 2026', ...lines('Q2', 'Q3')));
    expect(days(reading)).toEqual(four);
    expect(asked(reading)).toEqual([]);
  });

  it('gives a schedule its days, and rows with a day of their own keep it', () => {
    const reading = readSheets(
      sheet(
        'Investment | Vehicle | Cost | NAV',
        'As of June 30, 2026',
        `${WHO} | 10000000 | 13000000`,
        'As of September 30, 2026',
        `${WHO} | 10000000 | 14000000`,
      ),
    );
    expect(days(reading)).toEqual(['2026-06-30 13000000.00', '2026-09-30 14000000.00']);
    const own = readSheets(
      sheet(
        'Investment | Vehicle | As of | Cost | NAV',
        'Q3 2026',
        `${WHO} | 2026-08-31 | 10000000 | 13000000`,
      ),
    );
    expect(days(own)).toEqual(['2026-08-31 13000000.00']);
  });
});

describe('a year in a cell', () => {
  it('is the end of that year for the figures of a company, and is one to check', () => {
    for (const [head, one, two] of [
      ['Year', '2024', '2025'],
      ['Fiscal Year', 'FY24', 'FY25'],
      ['FY', '2024', '2025'],
    ] as const) {
      const reading = readSheets(
        sheet(
          `Company | ${head} | LTM Revenue | LTM EBITDA`,
          `Trial Cedar Holdings | ${one} | 100000000 | 20000000`,
          `Trial Cedar Holdings | ${two} | 104000000 | 21000000`,
        ),
      );
      expect(days(reading), head).toEqual(['2024-12-31 100000000.00', '2025-12-31 104000000.00']);
      expect(errors(reading), head).toEqual([]);
      expect(said(reading), head).toContain(
        `warning B1: Column B, "${head}", is read as the quarter end. Check that this is right.`,
      );
    }
  });
});

describe('a quarter in a cell', () => {
  it('takes its year from the title, and says so', () => {
    const lines = [
      'Company | Quarter | LTM Revenue | LTM EBITDA',
      'Trial Cedar Holdings | Q2 | 115000000 | 22000000',
      'Trial Cedar Holdings | Q3 | 120000000 | 24000000',
    ];
    const reading = readSheets(sheet('Quarterly figures 2026', ...lines));
    expect(days(reading)).toEqual(['2026-06-30 115000000.00', '2026-09-30 120000000.00']);
    expect(said(reading)).toContain(
      'note: Column B: "Q2" names no year, and is read as Jun 30, 2026, because the title in A1 says 2026. 1 more cell is like it.',
    );
  });

  it('is asked for once where nothing gives its year, and rows with a full date keep it', () => {
    const lines = [
      'Company | Quarter | LTM Revenue | LTM EBITDA',
      'Trial Cedar Holdings | Q2 | 115000000 | 22000000',
      'Trial Cedar Holdings | Q3 | 120000000 | 24000000',
      'Trial Birch Holdings | Q3 | 66000000 | 12500000',
      'Trial Oak Group | 2026-03-31 | 45000000 | 9000000',
    ];
    const open = readSheets(sheet(...lines));
    expect(asked(open)).toEqual([
      'periodEnd: Nothing in the file says of which year "Q2" in B2 and "Q3" in B3 are. Give the day of the latest of them, and the others follow.',
    ]);
    expect(errors(open)).toEqual([
      'error B2: "Q2" names no year. Give the day of the latest one once for the sheet.',
      'error B3: "Q3" names no year. Give the day of the latest one once for the sheet.',
      'error B4: "Q3" names no year. Give the day of the latest one once for the sheet.',
    ]);
    const settled = readSheets(sheet(...lines), answer({ periodEnd: '2026-09-30' }));
    expect(asked(settled)).toEqual([]);
    expect(errors(settled)).toEqual([]);
    expect(days(settled)).toEqual([
      '2026-06-30 115000000.00',
      '2026-09-30 120000000.00',
      '2026-09-30 66000000.00',
      '2026-03-31 45000000.00',
    ]);
    expect(asked(readSheets(sheet(...lines.slice(0, 2))))).toEqual([
      'periodEnd: Nothing in the file says which quarter the figures are of. B2 says "Q2" and gives no year.',
    ]);
  });

  it('is a day of the figures of a schedule, and of the values of one company', () => {
    for (const [heads, two, three] of [
      ['Investment | Vehicle | Period | FMV', `${WHO} | Q2 | 13000000`, `${WHO} | Q3 | 14000000`],
      [
        'Investment | Vehicle | As of | FMV',
        `${WHO} | June 30 | 13000000`,
        `${WHO} | Sept 30 | 14000000`,
      ],
      [
        'Company | Quarter | NAV',
        'Trial Cedar Holdings | Q2 | 13000000',
        'Trial Cedar Holdings | Q3 | 14000000',
      ],
    ] as const) {
      const open = readSheets(sheet(heads, two, three));
      expect(sheetOf(open), heads).toMatchObject({ use: true });
      expect(asked(open), heads).toHaveLength(1);
      expect(asked(open)[0], heads).toMatch(
        /^asOf: Nothing in the file says of which year "(?:Q2|June 30)" in /,
      );
      expect(days(readSheets(sheet(heads, two, three), answer({ asOf: '2026-09-30' })))).toEqual([
        '2026-06-30 13000000.00',
        '2026-09-30 14000000.00',
      ]);
    }
  });

  it('is of the year in the column beside it', () => {
    for (const [heads, two, three] of [
      ['Year | Quarter', '2026 | Q2', '2026 | Q3'],
      ['Quarter | Year', 'Q2 | 2026', 'Q3 | 2026'],
      ['Fiscal Year | Qtr', 'FY2026 | 2Q', 'FY2026 | 3Q'],
      ['Year | Quarter', '2026 | 2', '2026 | 3'],
      ['Year | Month', '2026 | June', '2026 | September'],
    ] as const) {
      const reading = readSheets(
        sheet(
          `Company | ${heads} | LTM Revenue | LTM EBITDA`,
          `Trial Cedar Holdings | ${two} | 115000000 | 22000000`,
          `Trial Cedar Holdings | ${three} | 120000000 | 24000000`,
        ),
      );
      expect(days(reading), heads).toEqual(['2026-06-30 115000000.00', '2026-09-30 120000000.00']);
      expect(errors(reading), heads).toEqual([]);
      expect(asked(reading), heads).toEqual([]);
    }
  });
});
