import { describe, expect, it } from 'vitest';
import type { BookCell, BookGrid } from './reading.js';
import { gridOf } from './fixtures.js';
import { plainTable, tableUnder, tablesOf } from './table.js';
import type { GridTable } from './table.js';

/* Finding the table in a sheet (decision 0041, D7). Every name and figure is invented. */

const seen = (grid: BookGrid): unknown[] =>
  tablesOf(grid).map((table: GridTable) => ({
    name: table.name,
    from: table.top + 1,
    header: table.header + 1,
    to: table.end,
    headings: table.columns.map(({ letter, heading }) => `${letter}: ${heading.text}`),
    repeats: [...table.repeats].map((row) => row + 1),
  }));
const headerOf = (grid: BookGrid): [number, number] | null => {
  const [table] = tablesOf(grid);
  return table === undefined ? null : [table.headerTop + 1, table.header + 1];
};
const headings = (grid: BookGrid): string[] =>
  (tablesOf(grid)[0]?.columns ?? []).map(({ heading }) => heading.text);

const HEAD = ['Company', 'Vehicle', 'Cost', 'Fair value'];
const ROWS = [
  ['Trial Cedar', 'Sample Beach I', '3250000', '4700000'],
  ['Trial Birch', 'Sample Beach I', '1000000', '900000'],
];

describe('the row of headings', () => {
  it('is found first, or after titles, facts, blank rows and a logo row', () => {
    expect(headerOf(gridOf('Holdings', [HEAD, ...ROWS]))).toEqual([1, 1]);
    const titled = [
      ['Sample Beach Partners'],
      ['Schedule of investments'],
      ['As of', '30 Sep 2026', 'Currency', 'USD'],
      [],
      ['', '', '', 'Confidential'],
      [],
      HEAD,
      ...ROWS,
    ];
    expect(seen(gridOf('Holdings', titled))).toEqual([
      {
        name: 'Holdings',
        from: 1,
        header: 7,
        to: 9,
        headings: ['A: Company', 'B: Vehicle', 'C: Cost', 'D: Fair value'],
        repeats: [],
      },
    ]);
  });

  it('is two rows deep when a merged group stands over the headings', () => {
    const grid: BookGrid = {
      ...gridOf('Commitments', [
        ['', '', 'Commitment', '', 'Net asset value', ''],
        ['Fund', 'Vehicle', 'Local', 'USD', 'Local', 'USD'],
        ['Example Growth III', 'Sample Beach I', '10', '11', '12', '13'],
      ]),
      merged: ['C1:D1', 'E1:F1'],
    };
    expect(headerOf(grid)).toEqual([1, 2]);
    expect(headings(grid)).toEqual([
      'Fund',
      'Vehicle',
      'Commitment Local',
      'Commitment USD',
      'Net asset value Local',
      'Net asset value USD',
    ]);
    // Without the merge a group still runs over the columns that follow it.
    expect(headings({ ...grid, merged: undefined })).toEqual(headings(grid));
  });

  it('spreads a merged group that ends with the table over every column of it', () => {
    const grid = gridOf('Holdings', [
      ['', 'At entry', 'Latest', ''],
      ['Company', 'Cost', 'Date', 'Fair Value'],
      ['Trial Cedar', '100', '2026-09-30', '150'],
    ]);
    expect(headings({ ...grid, merged: ['C1:D1'] })).toEqual([
      'Company',
      'At entry Cost',
      'Latest Date',
      'Latest Fair Value',
    ]);
  });

  it('joins a word left hanging over a column with that column only', () => {
    const wrapped = gridOf('SOI', [
      ['', '', 'Date of', '', '', 'Unrealized', '% of', ''],
      [
        'Company',
        'Sector',
        'Investment',
        'Cost',
        'Fair Value',
        'Gain / (Loss)',
        'Net Assets',
        'MOIC',
      ],
      ['Trial Cedar', 'Software', '2021-03-15', '12500', '18750', '6250', '46.9%', '1.5x'],
      ['Trial Birch', 'Healthcare', '2022-07-01', '10000', '12500', '2500', '31.3%', '1.3x'],
    ]);
    expect(headings(wrapped)).toEqual([
      'Company',
      'Sector',
      'Date of Investment',
      'Cost',
      'Fair Value',
      'Unrealized Gain / (Loss)',
      '% of Net Assets',
      'MOIC',
    ]);
    // A date beside such a word is over all the columns up to the next.
    const dated = gridOf('SOI', [
      ['', '2026-09-30', '', '% of'],
      ['Company', 'Cost', 'Fair Value', 'NAV'],
      ['Trial Cedar', '12500', '18750', '46.9%'],
    ]);
    expect(headings(dated)).toEqual([
      'Company',
      '2026-09-30 Cost',
      '2026-09-30 Fair Value',
      '% of NAV',
    ]);
  });

  it('is two rows deep when its words are stacked, or its units stand on a row of their own', () => {
    const stacked = gridOf('Holdings', [
      ['Portfolio', 'Holding', 'Cost', 'Fair'],
      ['Company', 'Vehicle', 'Basis', 'Value'],
      ...ROWS,
    ]);
    expect(headerOf(stacked)).toEqual([1, 2]);
    expect(headings(stacked)).toEqual([
      'Portfolio Company',
      'Holding Vehicle',
      'Cost Basis',
      'Fair Value',
    ]);
    // The last word of a stacked heading says nothing of the column after it, unless that needs a word.
    const last = gridOf('Holdings', [
      ['Portfolio', '', 'Fair', '% of', ''],
      ['Company', 'Cost', 'Value', 'NAV', 'MOIC'],
      ['Trial Cedar', '1', '2', '3', '4'],
    ]);
    expect(headings(last)).toEqual(['Portfolio Company', 'Cost', 'Fair Value', '% of NAV', 'MOIC']);
    const needs = gridOf('Holdings', [
      ['Portfolio', 'Invested', 'Fair value', '', 'Net'],
      ['Company', 'Capital', '30 Sep 2026', '30 Jun 2026', 'IRR'],
      ['Trial Cedar', '1', '2', '3', '4'],
    ]);
    expect(headings(needs)).toEqual([
      'Portfolio Company',
      'Invested Capital',
      'Fair value 30 Sep 2026',
      'Fair value 30 Jun 2026',
      'Net IRR',
    ]);
    const units = gridOf('Holdings', [HEAD, ['', '', '($000s)', '($000s)'], ...ROWS]);
    expect(headerOf(units)).toEqual([1, 2]);
    expect(tablesOf(units)[0]?.columns.map(({ heading }) => heading.unit)).toEqual([
      null,
      null,
      '1000',
      '1000',
    ]);
  });

  it('never takes a lone title for a group, merged across the table or not', () => {
    const grid = gridOf('Holdings', [['Schedule of investments'], HEAD, ...ROWS]);
    expect(headerOf(grid)).toEqual([2, 2]);
    expect(headerOf({ ...grid, merged: ['A1:D1'] })).toEqual([2, 2]);
  });

  it('is found over quarters set out as columns, typed or as dates', () => {
    const typed = gridOf('Revenue', [
      ['Company', 'Q1 2026', 'Q2 2026', 'Q3 2026'],
      ['Trial Cedar', '100', '110', '120'],
    ]);
    expect(headerOf(typed)).toEqual([1, 1]);
    const dates = gridOf('Trial Cedar', [
      ['Trial Cedar Holdings'],
      ['($mm)', date('2026-03-31'), date('2026-06-30'), date('2026-09-30')],
      ['Revenue', '100', '110', '120'],
      ['EBITDA', '20', '21', '24'],
    ]);
    expect(headerOf(dates)).toEqual([2, 2]);
    expect(tablesOf(dates)[0]?.columns.map(({ heading }) => heading.period)).toEqual([
      null,
      '2026-03-31',
      '2026-06-30',
      '2026-09-30',
    ]);
  });

  it('is found over a list of one column, past the title of the list', () => {
    expect(
      headerOf(
        gridOf('Clients', [
          ['Clients'],
          ['Client name'],
          ['Trial Endowment'],
          ['Probe Pension Plan'],
        ]),
      ),
    ).toEqual([2, 2]);
    expect(headerOf(gridOf('Vehicles', [['Name'], ['Sample Beach I']]))).toEqual([1, 1]);
  });

  it('is not given up for a row of names that happen to be words of a heading', () => {
    const people = gridOf('Sheet1', [
      ['First name', 'Last name', 'Company', 'Job title', 'E-mail'],
      ['Probe', 'Person', 'Example Partners', 'Partner', 'probe@example.com'],
      ['Trial', 'Contact', 'Sample Capital', 'Principal', 'trial@example.com'],
    ]);
    expect(headerOf(people)).toEqual([1, 1]);
    expect(tablesOf(people)).toHaveLength(1);
  });

  it('is not found again in a row whose cells are words that head a column on other lists', () => {
    const pipeline = [
      ['Deal', 'Company', 'Sponsor', 'Date received', 'Stage', 'Role', 'Next step'],
      ['Project Alder', 'Trial Alder', 'Example Partners', '2026-03-02', 'IC', 'Lead', 'Follow up'],
      [
        'Project Birch',
        'Trial Birch',
        'Example Partners',
        '2026-03-05',
        'Term sheet',
        '',
        'Revisit',
      ],
      ['Project Cedar', 'Trial Cedar', 'Sample Capital', '2026-03-09', 'LOI', 'Lead', 'Decision'],
      ['Project Dogwood', 'Trial Dogwood', 'Sample Capital', '2026-03-11', 'Offer', '', 'Deadline'],
      ['Project Elm', 'Trial Elm', 'Sample Capital', '2026-03-12', 'Closing', 'Lead', 'Bid'],
    ];
    expect(seen(gridOf('Pipeline', pipeline))).toEqual([
      expect.objectContaining({ name: 'Pipeline', header: 1, to: 6 }),
    ]);
  });

  it('is not found in the initials of a person who goes, on a calendar of meetings', () => {
    const meetings = [
      ['Fund', 'Event', 'Start', 'End', 'City', 'LPAC seat', 'Going', 'RSVP by'],
      ['Example Fund VII', 'Meeting', '2027-05-12', '2027-05-13', 'Boston', 'Yes', 'SA, TW', ''],
      ['Mock Growth III', 'Meeting', '2027-04-20', '2027-04-21', 'Austin', '', 'DO', '2027-03-31'],
      ['Demo Buyout II', 'LPAC call', '2027-02-24', '2027-02-24', '', 'Yes', 'DO', '2027-02-17'],
      ['Sample Fund V', 'Meeting', 'tbc', '', 'Austin', 'No', 'SA', ''],
    ];
    expect(tablesOf(gridOf('2027', meetings))).toHaveLength(1);
  });

  it('is found by the next step beside a company, whatever else a list of open points has', () => {
    const points = [
      ['Open points'],
      ['Written down after each meeting'],
      ['Company', 'Topic', 'Said at', 'Place', 'Paper', 'Next step'],
      ['Trial Alder', 'Budget', 'Board', 'Example City', 'Pack', 'Ask for the October figures'],
      ['Trial Birch', 'Prices', 'Call', 'None', 'None', 'Send our view'],
    ];
    expect(seen(gridOf('Points', points))).toEqual([expect.objectContaining({ header: 3 })]);
  });

  it('is not made up where there is none', () => {
    expect(tablesOf(gridOf('Notes', [['Read this first'], ['Fill in the yellow cells']]))).toEqual(
      [],
    );
    expect(tablesOf(gridOf('Empty', []))).toEqual([]);
    expect(
      tablesOf(
        gridOf('Data', [
          ['Trial Cedar', '1', '2'],
          ['Trial Birch', '3', '4'],
        ]),
      ),
    ).toEqual([]);
  });
});

const date = (text: string): BookCell => ({ text, kind: 'date', percent: false });

describe('the columns', () => {
  it('include one with cells and no heading, and skip one with neither', () => {
    const grid = gridOf('Holdings', [
      ['Company', '', 'Cost', 'Fair value'],
      ['Trial Cedar', '', '1', '2', '', 'check this with the sponsor'],
    ]);
    expect(
      tablesOf(grid)[0]?.columns.map(({ letter, heading, cell }) => [letter, heading.text, cell]),
    ).toEqual([
      ['A', 'Company', 'A1'],
      ['C', 'Cost', 'C1'],
      ['D', 'Fair value', 'D1'],
      ['F', '', 'F1'],
    ]);
  });
});

describe('headings a person named', () => {
  it('are set aside where they are printed again', () => {
    const grid = gridOf('Holdings', [
      ['Whatever'],
      ['Name of it', 'What it cost'],
      ['Trial Cedar', '5'],
      ['Name of it', 'What it  COST'],
      ['Name of it', '7'],
      ['Name of it'],
    ]);
    expect([...tableUnder(grid, 1, 0, 6).repeats]).toEqual([3]);
    expect([...plainTable(gridOf('Clients', [['Client'], ['A'], ['Client']]), 0).repeats]).toEqual([
      2,
    ]);
  });
});

describe('more than one table on a sheet', () => {
  it('gives a second table its own name, from the row its title stands on', () => {
    const grid = gridOf('Holdings', [
      HEAD,
      ...ROWS,
      ['Total', '', '4250000', '5600000'],
      [],
      ['Fund commitments'],
      ['Fund', 'Commitment', 'NAV'],
      ['Example Growth III', '10000000', '4000000'],
    ]);
    expect(seen(grid)).toEqual([
      {
        name: 'Holdings',
        from: 1,
        header: 1,
        to: 4,
        headings: ['A: Company', 'B: Vehicle', 'C: Cost', 'D: Fair value'],
        repeats: [],
      },
      {
        name: 'Holdings, from row 6',
        from: 6,
        header: 7,
        to: 8,
        headings: ['A: Fund', 'B: Commitment', 'C: NAV'],
        repeats: [],
      },
    ]);
  });

  it('keeps one table whose headings are repeated for each page or block', () => {
    const grid = gridOf('Holdings', [
      ['Sample Beach I'],
      HEAD,
      ...ROWS,
      [],
      ['Sample Beach II'],
      HEAD,
      ['Trial Elm', 'Sample Beach II', '5', '6'],
    ]);
    const [table, ...more] = tablesOf(grid);
    expect(more).toEqual([]);
    expect([...(table?.repeats ?? [])]).toEqual([6]);
    expect(table?.end).toBe(8);
  });

  it('does not take a facts row over a table for a table', () => {
    const grid = gridOf('Holdings', [
      ['Fund', 'Sample Beach I', 'Currency', 'USD'],
      [],
      HEAD,
      ...ROWS,
    ]);
    expect(tablesOf(grid)).toHaveLength(1);
    expect(headerOf(grid)).toEqual([3, 3]);
  });
});

describe('rows with several dates', () => {
  const head = ['Vehicle', 'Type', 'Vintage', 'Currency', 'Final close', 'Term end'];
  const rows = [
    ['Sample Beach Co-Invest I', 'Co-invest fund', '2020', 'USD', '2021-06-30', '2031-06-30'],
    ['Sample Beach CV II', 'CV fund', '2022', 'USD', '2023-03-31', '2030-03-31'],
    ['Sample Beach Credit III', 'Private credit vehicle', '2023', 'EUR', '', ''],
  ];

  it('are values where some give only the year', () => {
    const grid = gridOf('Funds', [
      ['Fund', 'Vintage', 'Final close', 'Term end'],
      ['Example Growth Partners III', '2019', '2020-06-30', '2030-06-30'],
      ['Example Growth Partners IV', '2021', '2022', '2032'],
      ['Example Growth Partners V', '2022', '2023', '2033'],
    ]);
    expect(headerOf(grid)).toEqual([1, 1]);
    expect(tablesOf(grid)).toHaveLength(1);
  });

  it('are no second line of the headings and no headings of their own', () => {
    for (const count of [1, 2, 3])
      for (const under of [[], [[], ['Total', '', '', '', '', '']]]) {
        const grid = gridOf('What we run', [
          ['As of today'],
          head,
          ...rows.slice(0, count),
          ...under,
        ]);
        expect(headerOf(grid), `${count} rows`).toEqual([2, 2]);
        expect(tablesOf(grid), `${count} rows`).toHaveLength(1);
      }
  });

  it('are told from quarters over figures, with a word over them or without', () => {
    const quarters = ['Company', '', '2026-06-30', '2026-09-30'];
    const figures = ['Trial Cedar', 'Revenue', '120', '125'];
    expect(headerOf(gridOf('Quarters', [quarters, figures]))).toEqual([1, 1]);
    expect(headerOf(gridOf('Quarters', [['', '', 'Revenue', ''], quarters, figures]))).toEqual([
      1, 2,
    ]);
    // A date under a word of its own beside them takes nothing away.
    const reviewed = ['Company', 'NAV Q2 2026', 'NAV Q3 2026', 'Next review Q4 2026'];
    const first = ['Trial Cedar', '120', '125', '2026-10-15'];
    expect(headerOf(gridOf('Quarters', [reviewed, first]))).toEqual([1, 1]);
    // A quarter's name over its last day: either row says it.
    const named = ['Company', '', 'Q2 2026', 'Q3 2026'];
    const days = ['', '', '2026-06-30', '2026-09-30'];
    expect(tablesOf(gridOf('Quarters', [named, days, figures]))[0]?.header).toBe(1);
  });
});

describe('amounts that could be years', () => {
  /** A table with these cells on one of its rows, on every row of it in turn. */
  const each = (
    head: string[],
    rows: string[][],
    at: number,
    cells: readonly string[],
  ): BookGrid[] =>
    rows.map((_, odd) =>
      gridOf('Holdings', [
        head,
        ...rows.map((row, i) =>
          i === odd ? [...row.slice(0, at), ...cells, ...row.slice(at + cells.length)] : row,
        ),
      ]),
    );

  it('are figures of their row, beside a date or beside each other', () => {
    // A company held at 2,000 thousand: neither a date nor another amount beside it makes 2000 a year.
    const history = [
      ['Trial Cedar', '2015-03-31', '510'],
      ['Trial Cedar', '2015-06-30', '520'],
      ['Trial Birch', '2015-06-30', '830'],
      ['Trial Birch', '2015-09-30', '840'],
    ];
    const schedule = [
      ['Trial Cedar', 'Sample Beach I', '3250', '4700'],
      ['Trial Birch', 'Sample Beach I', '1000', '900'],
      ['Trial Elm', 'Sample Beach I', '400', '450'],
      ['Trial Oak', 'Sample Beach I', '700', '800'],
    ];
    for (const grid of [
      ...each(['Company', 'Date', 'Fair value'], history, 2, ['2000']),
      ...each(['Company', 'Date', 'Fair value'], history, 2, ['2015']),
      ...each(HEAD, schedule, 2, ['1950', '2010']),
      ...each(HEAD, schedule, 2, ['2000', '2000']),
      ...each(HEAD, schedule, 2, ['2019', '2020']),
      ...each(HEAD, schedule, 2, ['2026', '2025']),
      ...each(['Company', 'Cost', 'Fair value'], history, 1, ['2050', '1975']),
      gridOf('Holdings', [
        ['Company', 'Cost', 'Fair value'],
        ['Sample Beach I'],
        ['Trial Cedar', '2024', '2025'],
        ['Trial Birch', '1000', '900'],
        [],
        ['Sample Beach II'],
        ['Trial Elm', '2025', '2024'],
        ['Trial Oak', '2024', '2026'],
        ['Trial Ash', '400', '450'],
      ]),
    ]) {
      expect(headerOf(grid), JSON.stringify(grid.rows)).toEqual([1, 1]);
      expect(tablesOf(grid), JSON.stringify(grid.rows)).toHaveLength(1);
    }
    // Under a title of its own, a row of years without a name before them heads another table.
    const second = gridOf('Holdings', [
      ['Company', 'Cost', 'Fair value'],
      ['Trial Cedar', '3250', '4700'],
      [],
      ['Trial Cedar, revenue'],
      ['', '2024', '2025'],
      ['Revenue', '120', '125'],
    ]);
    expect(tablesOf(second).map(({ header }) => header + 1)).toEqual([1, 5]);
  });

  it('are figures under a row of years', () => {
    const years = ['', '2024', '2025', '2026'];
    const [revenue, ebitda] = [
      ['Revenue', '1950', '2010', '2050'],
      ['EBITDA', '300', '310', '320'],
    ];
    for (const rows of [
      [years, revenue],
      [years, revenue, ebitda],
      [years, ebitda, revenue],
      [years, ebitda, revenue, ebitda],
      [years, ebitda, ['Revenue', '2012', '1974', '2013'], ebitda],
      [['Company', 'Q1 2026', 'Q2 2026', 'Q3 2026'], ['Revenue', '1997', '1996', '1998'], ebitda],
      [['Company', 'Q1 2026', 'Q2 2026', 'Q3 2026'], ebitda, ['Revenue', '2032', '2033', '2034']],
    ]) {
      const grid = gridOf('Trial Cedar', rows);
      expect(headerOf(grid), JSON.stringify(rows)).toEqual([1, 1]);
      expect(tablesOf(grid), JSON.stringify(rows)).toHaveLength(1);
    }
    // Years that run on are headings wherever they stand, latest first or two apart.
    for (const heads of [
      ['', '2026', '2025', '2024'],
      ['', '2020', '2022', '2024'],
      ['Company', '2025', 'Q1 2026', 'Q2 2026'],
    ])
      expect(headerOf(gridOf('Trial Cedar', [heads, ebitda])), heads.join()).toEqual([1, 1]);
    // One word over two years is a heading on two rows; a word over each of them is not.
    const grouped = ['Company', 'Revenue', '', 'EBITDA', ''];
    const under = ['', '2024', '2025', '2024', '2025'];
    const row = ['Trial Cedar', '120', '125', '30', '31'];
    expect(headerOf(gridOf('Figures', [grouped, under, row]))).toEqual([1, 2]);
    const twice = ['Company', 'Revenue', 'Revenue'];
    expect(headerOf(gridOf('Figures', [twice, ['', '2024', '2025'], row.slice(0, 3)]))).toEqual([
      1, 2,
    ]);
  });
});

describe('a large sheet', () => {
  it('is searched quickly, numbers or words', () => {
    const rows = Array.from({ length: 10_000 }, (_, i) => [
      `Trial ${i}`,
      'Sample Beach I',
      String(i),
      '4700000',
    ]);
    const people = Array.from({ length: 10_000 }, (_, i) => [
      `Probe Person ${i}`,
      `Example Firm ${i}`,
      `p${i}@example.com`,
      'Partner',
    ]);
    const started = performance.now();
    expect(tablesOf(gridOf('Holdings', [HEAD, ...rows]))[0]?.end).toBe(10_001);
    expect(
      tablesOf(gridOf('Contacts', [['Name', 'Firm', 'Email', 'Title'], ...people]))[0]?.end,
    ).toBe(10_001);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
