import { describe, expect, it } from 'vitest';
import { feesOf, headingsOver, nameIn, ownerIn, readHeading, scopeOf } from './headings.js';
import type { Heading, Place, Placed } from './headings.js';
import { labelReader } from './lines.js';
import { ACCOUNT_WORDS, COMPANY_WORDS } from './vocabulary.js';

const label = labelReader(ACCOUNT_WORDS, null);

/** Columns of figures 60 wide, by their right edges. */
const columns = (...rights: number[]): Place[] =>
  rights.map((right) => ({ left: right - 60, right }));
/** A piece of heading centered on a place, five points to a character. */
const at = (text: string, middle: number): Placed => {
  const half = text.length * 2.5;
  return { text, left: middle - half, right: middle + half };
};

const brief = (heading: Heading): string =>
  [
    heading.name?.concept,
    heading.when,
    heading.prior === null ? null : `prior ${heading.prior}`,
    heading.start === null ? null : `from ${heading.start}`,
    heading.asOf,
    heading.year,
    heading.scope,
    heading.note === null ? null : `in ${heading.note.scale ?? heading.note.currency ?? '?'}`,
    heading.percent ? '%' : null,
    heading.total ? 'total' : null,
    heading.basis,
    heading.fees,
  ]
    .filter((part) => part !== null && part !== undefined)
    .join(', ');
const over = (lines: Placed[][], places: Place[]): string[] =>
  headingsOver(lines, places, label).map(brief);

describe('headingsOver', () => {
  const three = columns(300, 400, 500);

  it('lays one line of headings on their columns', () => {
    const lines = [[at('QTD', 270), at('YTD', 370), at('Since inception', 470)]];
    expect(over(lines, three)).toEqual(['quarter', 'year', 'to_date']);
  });

  it('joins a heading set over two or three lines', () => {
    const lines = [
      [at('Three months', 270), at('Six months', 370)],
      [at('ended', 270), at('ended', 370), at('Inception', 470)],
      [at('June 30, 2026', 270), at('June 30, 2026', 370), at('to date', 470)],
    ];
    expect(over(lines, three)).toEqual([
      'quarter, from 2026-04-01, 2026-06-30',
      'year, from 2026-01-01, 2026-06-30',
      'to_date',
    ]);
  });

  it('spreads a heading over the group it is centered on, narrow as it may be', () => {
    const six = columns(200, 270, 340, 410, 480, 550);
    const lines = [
      [at('Limited Partner', 240), at('Total Fund', 450)],
      ['QTD', 'YTD', 'ITD', 'QTD', 'YTD', 'ITD'].map((text, index) => at(text, 170 + index * 70)),
    ];
    expect(over(lines, six)).toEqual([
      'quarter, ours',
      'year, ours',
      'to_date, ours',
      'quarter, fund',
      'year, fund',
      'to_date, fund',
    ]);
  });

  it('keeps a heading on its own column when the others have theirs', () => {
    const lines = [[at('Since', 370)], [at('QTD', 270), at('inception', 370), at('YTD', 470)]];
    expect(over(lines, three)).toEqual(['quarter', 'to_date', 'year']);
  });

  it('leaves a column without a heading when nothing speaks for it', () => {
    const lines = [[at('QTD', 270), at('Since inception', 370)]];
    expect(over(lines, three)).toEqual(['quarter', 'to_date', '']);
  });

  it('gives each year the date that stands once over both', () => {
    const lines = [
      [at('Three months ended June 30,', 320), at('As of June 30,', 470)],
      [at('2026', 270), at('2025', 370), at('2026', 470)],
    ];
    expect(over(lines, three)).toEqual([
      'quarter, from 2026-04-01, 2026-06-30',
      'quarter, from 2025-04-01, 2025-06-30',
      '2026-06-30',
    ]);
  });

  it.each([
    [['30 June', '31 March'], '2026-06-30', '2026-03-31'],
    [['30th June,', '31st March,'], '2026-06-30', '2026-03-31'],
    [['June 30', 'March 31'], '2026-06-30', '2026-03-31'],
    [['Q2', 'Q1'], 'from 2026-04-01, 2026-06-30', 'from 2026-01-01, 2026-03-31'],
    [['2Q', '1Q'], 'from 2026-04-01, 2026-06-30', 'from 2026-01-01, 2026-03-31'],
    [
      ['Second quarter', 'First quarter'],
      'from 2026-04-01, 2026-06-30',
      'from 2026-01-01, 2026-03-31',
    ],
    [['June', 'March'], 'from 2026-06-01, 2026-06-30', 'from 2026-03-01, 2026-03-31'],
    [['30-Jun', '31-Mar'], '2026-06-30', '2026-03-31'],
  ])('reads %j over their years', ([now = '', before = ''], first, second) => {
    const lines = [
      [at(now, 270), at(before, 370)],
      [at('2026', 270), at('2026', 370)],
    ];
    expect(over(lines, columns(300, 400))).toEqual([first, second]);
  });

  it('gives the quarters under each year to that year', () => {
    const lines = [
      [at('2026', 320), at('2025', 520)],
      [at('Q1', 270), at('Q2', 370), at('Q1', 470), at('Q2', 570)],
    ];
    expect(over(lines, columns(300, 400, 500, 600))).toEqual([
      'from 2026-01-01, 2026-03-31',
      'from 2026-04-01, 2026-06-30',
      'from 2025-01-01, 2025-03-31',
      'from 2025-04-01, 2025-06-30',
    ]);
  });

  it('reads a date over two lines beside one on a line of its own', () => {
    const lines = [[at('31 March', 370)], [at('30 June 2026', 270), at('2026', 370)]];
    expect(over(lines, columns(300, 400))).toEqual(['2026-06-30', '2026-03-31']);
  });

  it('reads whose, when and in what unit from three lines', () => {
    const two = columns(400, 500);
    const lines = [
      [at("LP's Allocation of Total Fund", 370), at('Total Fund (incl. GP)', 480)],
      [at('QTD', 370), at('QTD', 470)],
      [at('(US$000s)', 370), at('(US$000s)', 470)],
    ];
    expect(over(lines, two)).toEqual([
      'quarter, ours, in thousands',
      'quarter, fund, in thousands',
    ]);
  });

  it('keeps what a field says of its time on its own column', () => {
    const lines = [[at('This call', 270), at('Contributions to date', 370), at('Unfunded', 470)]];
    expect(over(lines, three)).toEqual(['', 'contributions, to_date', 'unfunded']);
  });

  it('knows a field named over its column', () => {
    const lines = [
      [at('Total', 270), at('Remaining', 370), at('Net asset', 470)],
      [at('commitment', 270), at('commitment', 370), at('value', 470)],
    ];
    expect(over(lines, three)).toEqual(['commitment, total', 'unfunded', 'balance']);
  });

  it('lays a stretch of time on every day that ends it', () => {
    const four = columns(270, 360, 450, 540);
    const days = [2026, 2025, 2026, 2025].map((year, index) =>
      at(`June 30, ${String(year)}`, 240 + index * 90),
    );
    const read = [
      'quarter, from 2026-04-01, 2026-06-30',
      'quarter, from 2025-04-01, 2025-06-30',
      'year, from 2026-01-01, 2026-06-30',
      'year, from 2025-01-01, 2025-06-30',
    ];
    // Over the middle of its two days, and over the first of them.
    const spans = (first: number, second: number): Placed[] => [
      at('Three months ended', first),
      at('Six months ended', second),
    ];
    expect(over([spans(285, 465), days], four)).toEqual(read);
    expect(over([spans(240, 420), days], four)).toEqual(read);
    const two = ['ltm, 2026-06-30', 'ltm, 2025-06-30'];
    expect(over([[at('LTM', 285)], days.slice(0, 2)], four.slice(0, 2))).toEqual(two);
  });

  it.each([
    [['2026 Q3', '2025 Q3'], 'from 2026-07-01, 2026-09-30', 'from 2025-07-01, 2025-09-30'],
    [['2026 3Q', '2025 3Q'], 'from 2026-07-01, 2026-09-30', 'from 2025-07-01, 2025-09-30'],
    [['2026 H1', '2025 H1'], 'from 2026-01-01, 2026-06-30', 'from 2025-01-01, 2025-06-30'],
    [['2026 June', '2025 June'], 'from 2026-06-01, 2026-06-30', 'from 2025-06-01, 2025-06-30'],
    [
      ['2026 third quarter', '2025 third quarter'],
      'from 2026-07-01, 2026-09-30',
      'from 2025-07-01, 2025-09-30',
    ],
  ])('keeps the year that stands in front in %j', ([now = '', before = ''], first, second) => {
    const lines = [[at(now, 270), at(before, 370)]];
    expect(over(lines, columns(300, 400))).toEqual([first, second]);
  });

  it('leaves the quarters beside "LTM" as they are', () => {
    const lines = [
      [at('LTM', 500)],
      [at('Q2 2026', 240), at('Q2 2025', 370), at('June 30, 2026', 500)],
    ];
    expect(over(lines, columns(270, 400, 530))).toEqual([
      'from 2026-04-01, 2026-06-30',
      'from 2025-04-01, 2025-06-30',
      'ltm, 2026-06-30',
    ]);
  });

  it('leaves the days under "As of" to what stands at a day', () => {
    const four = columns(270, 360, 450, 540);
    const days = ['June 30, 2026', 'June 30, 2025', 'June 30, 2026', 'December 31, 2025'];
    const lines = [
      [at('Three months ended', 285), at('As of', 465)],
      days.map((text, index) => at(text, 240 + index * 90)),
    ];
    expect(over(lines, four)).toEqual([
      'quarter, from 2026-04-01, 2026-06-30',
      'quarter, from 2025-04-01, 2025-06-30',
      '2026-06-30',
      '2025-12-31',
    ]);
  });

  it('gives a stretch of time to the day beside quarters, though it hangs over a year', () => {
    const lines = [
      [at('Twelve months ended', 490)],
      [at('Q2 2026', 240), at('Q2 2025', 320), at('YTD 2025', 400), at('June 30, 2026', 505)],
    ];
    expect(over(lines, columns(270, 350, 430, 535))).toEqual([
      'from 2026-04-01, 2026-06-30',
      'from 2025-04-01, 2025-06-30',
      'year, 2025',
      'ltm, from 2025-07-01, 2026-06-30',
    ]);
  });

  it('does not let a page title take the place of the headings under it', () => {
    const lines = [
      [at('For the quarter ended June 30, 2026', 370)],
      [at('Current period', 270), at('Prior period', 370), at('Since inception', 470)],
    ];
    expect(over(lines, three)).toEqual(['period', 'opening, prior period', 'to_date']);
  });

  it('gives each of two owners its turn of the times that repeat under them', () => {
    const six = columns(200, 270, 340, 410, 480, 550);
    const times = ['QTD', 'YTD', 'ITD', 'QTD', 'YTD', 'ITD'];
    const lines = [
      [at('Investor', 190), at('Fund', 520)],
      times.map((text, index) => at(text, 170 + index * 70)),
    ];
    expect(over(lines, six)).toEqual([
      ...['quarter, ours', 'year, ours', 'to_date, ours'],
      ...['quarter, fund', 'year, fund', 'to_date, fund'],
    ]);
  });

  it.each([
    [
      ['Quarter', 'LTM'],
      ['Actual', 'Budget', 'PY'],
      ['quarter', 'quarter, plan', 'quarter, prior year', 'ltm', 'ltm, plan', 'ltm, prior year'],
    ],
    [
      ['All Investors', 'Sample Beach Co-Invest I'],
      ['Quarter', 'Year', 'Inception'],
      ['quarter, partners', 'year, partners', 'to_date, partners', 'quarter', 'year', 'to_date'],
    ],
    [
      ['General Partner', 'Sample Beach Co-Invest I'],
      ['Quarter', 'Year'],
      ['quarter, gp', 'year, gp', 'quarter', 'year'],
    ],
    [
      ['All Investors', 'Sample Beach Co-Invest I'],
      ['Amount', '% of total'],
      ['partners', 'partners, change', '', 'change'],
    ],
    [
      ['Prior Year', 'Current Year'],
      ['Quarter', 'Year to date'],
      ['quarter, prior year', 'year, prior year', 'quarter', 'year'],
    ],
    [
      ['Prior Year', 'Current Year'],
      ['Quarter', 'Year', 'Inception'],
      [
        ...['quarter, prior year', 'year, prior year', 'to_date, prior year'],
        ...['quarter', 'year', 'to_date'],
      ],
    ],
    [
      ['2025', '2026'],
      ['Quarter', 'Year to date'],
      ['quarter, 2025', 'year, 2025', 'quarter, 2026', 'year, 2026'],
    ],
    [
      ['March 31, 2026', 'June 30, 2026'],
      ['QTD', 'YTD'],
      ['quarter, 2026-03-31', 'year, 2026-03-31', 'quarter, 2026-06-30', 'year, 2026-06-30'],
    ],
    [
      ['Contributions', 'Distributions'],
      ['QTD', 'ITD'],
      [
        ...['contributions, quarter', 'contributions, to_date'],
        ...['distributions, quarter', 'distributions, to_date'],
      ],
    ],
    [
      ['Budget', 'Actual'],
      ['QTD', 'YTD'],
      ['quarter, plan', 'year, plan', 'quarter', 'year'],
    ],
  ])('gives each of %j to its own of the columns %j', (groups, under, expected) => {
    const count = groups.length * under.length;
    const lines = [
      groups.map((text, turn) => at(text, 170 + 80 * ((turn + 0.5) * under.length - 0.5))),
      Array.from({ length: count }, (_, index) =>
        at(under[index % under.length] ?? '', 170 + index * 80),
      ),
    ];
    const places = columns(...Array.from({ length: count }, (_, index) => 200 + index * 80));
    expect(over(lines, places)).toEqual(expected);
  });

  it('keeps the name over three columns out of the heading of the middle one', () => {
    const lines = [
      [at('Trial Trust', 240), at('Sample Trust', 450)],
      ['QTD', 'YTD', 'ITD', 'QTD', 'YTD', 'ITD'].map((text, index) => at(text, 170 + index * 70)),
    ];
    const read = headingsOver(lines, columns(200, 270, 340, 410, 480, 550), label);
    expect(read.map(({ text }) => text)).toEqual([
      ...['Trial Trust QTD', 'Trial Trust YTD', 'Trial Trust ITD'],
      ...['Sample Trust QTD', 'Sample Trust YTD', 'Sample Trust ITD'],
    ]);
  });

  it('joins the halves of a heading that every turn repeats', () => {
    const lines = [
      [at('Investor', 240), at('Fund', 450)],
      [at('since', 310), at('since', 520)],
      ['QTD', 'YTD', 'inception', 'QTD', 'YTD', 'inception'].map((text, index) =>
        at(text, 170 + index * 70),
      ),
    ];
    expect(over(lines, columns(200, 270, 340, 410, 480, 550))).toEqual([
      ...['quarter, ours', 'year, ours', 'to_date, ours'],
      ...['quarter, fund', 'year, fund', 'to_date, fund'],
    ]);
  });

  it('gives the columns under a name to it beside names of one column', () => {
    const lines = [
      [at('Commitment', 170), at('Contributions', 290), at('NAV', 410)],
      [at('QTD', 250), at('ITD', 330)],
    ];
    expect(over(lines, columns(200, 280, 360, 440))).toEqual([
      'commitment',
      'contributions, quarter',
      'contributions, to_date',
      'balance',
    ]);
  });

  it('leaves a column that stands under one heading alone to it, wherever the others end', () => {
    const figures = [270, 340, 430, 500, 580].map((right) => ({ left: right - 30, right }));
    const spans = [
      at('Three Months Ended September 30,', 280),
      at('Twelve Months Ended September 30,', 440),
    ];
    const years = ['2026', '2025', '2026', '2025'].map((year, index) =>
      at(year, (figures[index]?.right ?? 0) - 10),
    );
    expect(over([spans, [...years, at('Budget 2027', 552)]], figures).slice(0, 4)).toEqual([
      'quarter, from 2026-07-01, 2026-09-30',
      'quarter, from 2025-07-01, 2025-09-30',
      'ltm, from 2025-10-01, 2026-09-30',
      'ltm, from 2024-10-01, 2025-09-30',
    ]);
  });

  it('lays the returns before costs and after them on their columns', () => {
    const lines = [
      [at('Gross returns', 320), at('Net to limited partners', 520)],
      [at('IRR', 270), at('TVPI', 370), at('IRR', 470), at('TVPI', 570)],
    ];
    expect(over(lines, columns(300, 400, 500, 600))).toEqual([
      'irr, gross',
      'tvpi, gross',
      'irr, net',
      'tvpi, net',
    ]);
  });

  it('does not lay a heading on a column that has words of its own beside it', () => {
    const lines = [[at('Year to date', 270), at('Balance sheet', 370)]];
    expect(over(lines, columns(300, 400))).toEqual(['year', '']);
  });

  it("gives every column the time in the page's own title", () => {
    const lines = [
      [at('For the quarter ended June 30, 2026', 300)],
      [at('General Partner', 270), at('Limited Partners', 370), at('Total', 470)],
    ];
    expect(over(lines, three)).toEqual([
      'quarter, from 2026-04-01, 2026-06-30, gp',
      'quarter, from 2026-04-01, 2026-06-30, partners',
      'quarter, from 2026-04-01, 2026-06-30, total',
    ]);
  });

  it('takes a field over the headings for no half of one', () => {
    const lines = [
      [at('Partner: Sample Beach Fund of Funds II, L.P.', 250)],
      [at("Investor's share", 270), at('All partners', 470)],
    ];
    const read = headingsOver(lines, columns(300, 500), label);
    expect(read.map(({ scope, owner }) => [scope, owner])).toEqual([
      ['ours', null],
      ['fund', null],
    ]);
  });

  it('does not join whose a column is to the time under it', () => {
    const place = (text: string, left: number, right: number): Placed => ({ text, left, right });
    const lines = [
      [place('Your share', 403, 452), place('Total Fund', 614, 661)],
      [place('Six months ended', 430, 510), place('Six months ended', 640, 720)],
      [
        place('Q2 2026', 367, 405),
        place('June 30, 2026', 447, 510),
        place('Q2 2026', 577, 615),
        place('June 30, 2026', 657, 720),
      ],
    ];
    expect(over(lines, columns(405, 510, 615, 720))).toEqual([
      'from 2026-04-01, 2026-06-30, ours',
      'year, from 2026-01-01, 2026-06-30, ours',
      'from 2026-04-01, 2026-06-30, fund',
      'year, from 2026-01-01, 2026-06-30, fund',
    ]);
  });

  it('starts a heading where its group starts, as a merged cell of a sheet does', () => {
    const sheet = [1, 2, 3, 4].map((column) => ({ left: column * 100, right: column * 100 + 90 }));
    const cell = (text: string, column: number): Placed => ({
      text,
      left: column * 100,
      right: column * 100 + 90,
    });
    const lines = [
      [cell('Your share', 1), cell('Total Fund', 3)],
      [cell('QTD', 1), cell('ITD', 2), cell('QTD', 3), cell('ITD', 4)],
    ];
    expect(over(lines, sheet)).toEqual([
      'quarter, ours',
      'to_date, ours',
      'quarter, fund',
      'to_date, fund',
    ]);
  });

  it('does not join a title to the name of a card under it', () => {
    const lines = [
      [at('Net asset value at June 30, 2026 for all', 330)],
      [at('Called to date', 270), at('Total value to date', 370)],
    ];
    expect(over(lines, columns(300, 400))).toEqual([
      'contributions, to_date',
      'total_value, to_date',
    ]);
  });

  it('knows a column of percentages', () => {
    const lines = [[at('US$', 270), at('% of commitment', 370), at('Amount', 470)]];
    expect(over(lines, three)).toEqual(['in USD', '%', '']);
  });
});

describe('scopeOf', () => {
  it.each([
    ['Your share', 'ours'],
    ['Investor', 'ours'],
    ["Limited Partner's share", 'ours'],
    ["LP's Allocation of Total Fund", 'ours'],
    ['Limited Partner', 'ours'],
    ['Limited Partners', 'partners'],
    ['All investors', 'partners'],
    ['General Partner', 'gp'],
    ['Total LP', 'partners'],
    ['Total Limited Partner', 'partners'],
    ["GP's Allocation of Total Fund", 'gp'],
    ['Total Fund (incl. GP Allocation)', 'fund'],
    ['Partnership', 'fund'],
    ['All partners', 'fund'],
    ['Partnership (gross)', 'fund'],
    ['Your account (net)', 'ours'],
    ['Gross', null],
    ['Net to LPs', null],
    ['Quarter to date', null],
    ['Sample Beach Co-Invest I', null],
    ["Sample Beach Co-Invest I, L.P.'s Allocation of Total Fund", 'ours'],
    ['Sample Beach Co-Invest I\u2019s Share', 'ours'],
    ["Example Growth GP III, LLC's Allocation of Total Fund", 'gp'],
  ])('reads whose "%s" is', (text, expected) => {
    expect(scopeOf(text)).toBe(expected);
  });

  it.each([
    ["Sample Beach Co-Invest I, L.P.'s Allocation of Total Fund", 'Sample Beach Co-Invest I, L.P.'],
    ['Sample Beach Partners\u2019 Interest', 'Sample Beach Partners'],
    ["Limited Partner's Share", null],
    ["LP #1's Allocation of Total Fund", null],
    ['Sample Beach Co-Invest I', null],
  ])('reads the name of the owner in "%s"', (text, expected) => {
    expect(ownerIn(text)).toBe(expected);
  });
});

describe('readHeading', () => {
  const company = labelReader(COMPANY_WORDS, null);
  it.each([
    ['Period from inception to June 30, 2026', 'to_date, 2026-06-30'],
    ['YTD 2026', 'year, 2026'],
    ['Actual 2025', '2025'],
    ['2025A', '2025'],
    ['FY2025A', 'from 2025-01-01, 2025-12-31'],
    ['Q2-26A', 'from 2026-04-01, 2026-06-30'],
    ['LTM Jun-26A', 'ltm, 2026-06-30'],
    ['2026E', '2026, plan'],
    ['2026 B', '2026, plan'],
    ['Q2-26 A', 'from 2026-04-01, 2026-06-30'],
    ['Q2-26 B', 'from 2026-04-01, 2026-06-30, plan'],
    ['2026 Budget', '2026, plan'],
    ['LTM Jun-26 Budget', 'ltm, 2026-06-30, plan'],
    ['Forecast', 'plan'],
    ['Variance', 'change'],
    ['% change', '%, change'],
    ['YoY growth', 'change'],
    ['At closing', 'entry'],
    ['At Close (March 2021)', 'from 2021-03-01, 2021-03-31, entry'],
    ['LTM Revenue', 'revenue, ltm'],
  ])('reads "%s"', (text, expected) => {
    expect(brief(readHeading(text, company))).toBe(expected);
  });

  it.each([
    '+13.4% YoY',
    '19.6% margin',
    '74% called',
    'vs. 3.1x at close',
    'up 2.4% on the quarter',
    '+$22.1 against Q2 2025',
  ])('takes "%s" for a remark on the figure above it', (text) => {
    expect(brief(readHeading(text, company))).toBe('');
  });

  it.each([
    ['vs. 2025', '2025, change'],
    ['12 months to June 30, 2026', 'ltm, from 2025-07-01, 2026-06-30'],
    ['1Q26', 'from 2026-01-01, 2026-03-31'],
    ['100% basis', '%'],
    ['4.00%', '%'],
  ])('and "%s" for a heading', (text, expected) => {
    expect(brief(readHeading(text, company))).toBe(expected);
  });

  it.each([
    'Sample Willow Growth Equity II, L.P.',
    'Example Teachers Pension Plan',
    'Sample Growth Fund',
  ])('takes the name "%s" for no plan and no growth', (text) => {
    expect(readHeading(text, label).basis).toBeNull();
  });

  it.each([
    ['Total Fund (USD)', 'fund, in USD'],
    ['Investor (EUR)', 'ours, in EUR'],
    ['Your share in US$', 'ours, in USD'],
    ['Limited Partners ($000)', 'partners, in thousands'],
    ['USD, Total Fund', 'fund, in USD'],
    ['Partnership, net (in millions)', 'fund, in millions, net'],
    ['2026 (USD)', '2026, in USD'],
    ['In EUR', 'in EUR'],
  ])('reads "%s" for all it says beside its unit', (text, expected) => {
    expect(brief(readHeading(text, label))).toBe(expected);
  });

  it('reads the name of an account beside the unit of its figures', () => {
    const named = (text: string): string | null => nameIn(readHeading(text, label));
    expect(named('Sample Beach Co-Invest I, L.P. (USD)')).toBe('Sample Beach Co-Invest I, L.P.');
    expect(named('Sample Beach Co-Invest I in EUR')).toBe('Sample Beach Co-Invest I');
    expect(named('Sample Beach Co-Invest I, L.P. Amount (EUR)')).toBe(
      'Sample Beach Co-Invest I, L.P.',
    );
    expect(named('Amount Sample Beach Co-Invest I')).toBe('Sample Beach Co-Invest I');
    expect(named('Class A (USD)')).toBeNull();
    expect(named('Amounts in USD')).toBeNull();
    expect(named('(in thousands)')).toBeNull();
  });

  it('leaves a change that is a figure of the statement alone', () => {
    expect(brief(readHeading('Change in unrealized gain', label))).toBe('unrealized');
    expect(brief(readHeading('Net change in capital', label))).toContain('net_change');
  });
});

describe('feesOf', () => {
  it.each([
    ['Net', 'net'],
    ['Gross', 'gross'],
    ['Net to LPs', 'net'],
    ['Gross performance (fund level)', 'gross'],
    ['Net of fees and carried interest', 'net'],
    ['Partnership (gross)', 'gross'],
    ['Your account (net)', 'net'],
    ['Net debt', null],
    ['Gross and net', null],
    ['Performance', null],
  ])('reads %s', (text, expected) => {
    expect(feesOf(text)).toBe(expected);
  });
});
