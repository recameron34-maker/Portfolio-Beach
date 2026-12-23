import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * A day that stands alone over some rows with a figure each (decision 0041, D7): the quarter of a
 * capital account right over its first line, or one block of figures under the other for each
 * date. Every name and figure is invented.
 */

const read = (...lines: string[]): BookFileReading =>
  readSheets(drawnSheet('Statement', `\n${lines.join('\n')}\n`));
/** What each record holds in some of its fields, with the cell the day was found in. */
const records = ({ rows }: BookFileReading, day: string, ...fields: string[]): string[] =>
  rows.map(({ values, cells }) =>
    [`${values[day]} ${cells[day]}`, ...fields.map((field) => values[field] ?? 'none')].join(' | '),
  );
const said = (reading: BookFileReading): string[] =>
  saidLines(sheetOf(reading)).filter(
    (line) => !/It has a row for each|names no currency|holds the figures that/.test(line),
  );

const [FUND, OTHER, OURS] = [
  'Example Growth Partners III, L.P.',
  'Example Growth Partners IV, L.P.',
  'Partner: Sample Beach Fund of Funds I',
];
const account = (opening: number, called: number, closing: number): string[] => [
  `Opening balance | ${opening}`,
  `Contributions | ${called}`,
  `Closing balance | ${closing}`,
];
const COMPANY = ['Trial Cedar Holdings', 'USD in thousands', ' | Amount'];
const company = (revenue: number, ebitda: number, netDebt: number): string[] => [
  `Revenue LTM | ${revenue}`,
  `EBITDA LTM | ${ebitda}`,
  `Net debt | ${netDebt}`,
];

describe('the quarter of an account right over its first line', () => {
  it.each([
    'For the quarter ended September 30, 2026',
    'Three months ended September 30, 2026',
    'Quarter ended 9/30/2026',
    'July 1, 2026 to September 30, 2026',
  ])('is the day of the statement: %s', (time) => {
    const reading = read(FUND, OURS, time, ...account(9000000, 1000000, 10000000));
    expect(sheetOf(reading).needs).toEqual([]);
    expect(
      records(reading, 'asOf', 'fund', 'vehicle', 'opening', 'contributionsInPeriod', 'value'),
    ).toEqual([
      `2026-09-30 A3 | ${FUND} | Sample Beach Fund of Funds I | 9000000.00 | 1000000.00 | 10000000.00`,
    ]);
    expect(said(reading)).toEqual([]);
    expect(skippedLines(sheetOf(reading))).toContain(
      '3: It is a heading over the rows under it, and says when they are of.',
    );
  });

  it('says that what moved is of the quarter, where nothing else does', () => {
    const reading = read(
      FUND,
      'Quarter ended September 30, 2026',
      'Contributions | 1000000',
      'Distributions | 200000',
      'Ending balance | 10000000',
    );
    expect(
      records(reading, 'asOf', 'contributionsInPeriod', 'distributionsInPeriod', 'paidIn'),
    ).toEqual(['2026-09-30 A2 | 1000000.00 | 200000.00 | none']);
  });

  it('is the day of what is given since the start as well', () => {
    const reading = read(
      FUND,
      'Quarter ended September 30, 2026',
      ...account(9000000, 1000000, 10000000),
      'Since inception',
      'Contributions | 13000000',
      'Distributions | 1300000',
    );
    expect(
      records(reading, 'asOf', 'contributionsInPeriod', 'paidIn', 'distributions', 'value'),
    ).toEqual(['2026-09-30 A2 | 1000000.00 | 13000000.00 | 1300000.00 | 10000000.00']);
    expect(sheetOf(reading).needs).toEqual([]);
  });
});

describe('a day over each block of figures', () => {
  it('gives an account a statement for each quarter', () => {
    const reading = read(
      FUND,
      OURS,
      ' | Amount',
      'Quarter ended June 30, 2026',
      ...account(8000000, 1000000, 9000000),
      'Quarter ended September 30, 2026',
      ...account(9000000, 1000000, 10000000),
    );
    expect(records(reading, 'asOf', 'opening', 'contributionsInPeriod', 'value')).toEqual([
      '2026-06-30 A4 | 8000000.00 | 1000000.00 | 9000000.00',
      '2026-09-30 A8 | 9000000.00 | 1000000.00 | 10000000.00',
    ]);
    expect(said(reading)).toEqual([]);
  });

  it.each([
    ['September 30, 2026', 'June 30, 2026'],
    ['Q3 2026', 'Q2 2026'],
  ])('gives a company a quarter for each: %s', (last, before) => {
    const reading = read(
      ...COMPANY,
      last,
      ...company(100000, 20000, 40000),
      before,
      ...company(95000, 19000, 41000),
    );
    expect(records(reading, 'periodEnd', 'company', 'revenueLtm', 'netDebt')).toEqual([
      '2026-09-30 A4 | Trial Cedar Holdings | 100000000.00 | 40000000.00',
      '2026-06-30 A8 | Trial Cedar Holdings | 95000000.00 | 41000000.00',
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('is no company when it is a year, and its revenue is of twelve months', () => {
    const reading = read(
      ...COMPANY,
      'FY2025',
      'Revenue | 100000',
      'EBITDA | 20000',
      'FY2024',
      'Revenue | 95000',
      'EBITDA | 19000',
    );
    expect(records(reading, 'periodEnd', 'company', 'revenueLtm', 'ebitdaLtm')).toEqual([
      '2025-12-31 A4 | Trial Cedar Holdings | 100000000.00 | 20000000.00',
      '2024-12-31 A7 | Trial Cedar Holdings | 95000000.00 | 19000000.00',
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('can be a quarter with its year over it, or without any year', () => {
    const block = [...company(100000, 20000, 40000), 'Q2', ...company(95000, 19000, 41000)];
    const last = ['2025', 'Q4', ...company(90000, 18000, 42000)];
    const withYears = read(...COMPANY, '2026', 'Q3', ...block, ...last);
    expect(records(withYears, 'periodEnd', 'revenueLtm')).toEqual([
      '2026-09-30 A5 | 100000000.00',
      '2026-06-30 A9 | 95000000.00',
      '2025-12-31 A14 | 90000000.00',
    ]);
    expect(skippedLines(sheetOf(withYears)).filter((line) => line.includes('when'))).toHaveLength(
      5,
    );

    const titled = read('Trial Cedar Holdings, 2026', ...COMPANY.slice(1), 'Q3', ...block);
    expect(records(titled, 'periodEnd', 'revenueLtm')).toEqual([
      '2026-09-30 A4 | 100000000.00',
      '2026-06-30 A8 | 95000000.00',
    ]);
    const open = read(...COMPANY, 'Q3', ...block);
    expect(open.rows.map(({ values: { periodEnd } }) => periodEnd)).toEqual([null, null]);
    expect(sheetOf(open).needs.map(({ reason }) => reason)).toEqual([
      'Nothing in the file says of which year "Q3" in A4 and "Q2" in A8 are. Give the day of the latest of them, and the others follow.',
    ]);
  });

  it('can stand over the names of several funds', () => {
    const block = (called: number): string[] => [
      `Contributions to date | ${called}`,
      'NAV | 9000000',
    ];
    const reading = read(
      ' | Amount',
      'September 30, 2026',
      FUND,
      ...block(13000000),
      OTHER,
      ...block(7000000),
      'June 30, 2026',
      FUND,
      ...block(12000000),
      OTHER,
      ...block(6000000),
    );
    expect(records(reading, 'asOf', 'fund', 'paidIn')).toEqual([
      `2026-09-30 A2 | ${FUND} | 13000000.00`,
      `2026-09-30 A2 | ${OTHER} | 7000000.00`,
      `2026-06-30 A9 | ${FUND} | 12000000.00`,
      `2026-06-30 A9 | ${OTHER} | 6000000.00`,
    ]);
  });

  it('can stand under each name, and beside it', () => {
    const block = ['Contributions to date | 13000000', 'NAV | 9000000'];
    const under = read(
      ' | Amount',
      ...[FUND, 'September 30, 2026', ...block],
      ...[OTHER, 'June 30, 2026', ...block],
    );
    expect(records(under, 'asOf', 'fund')).toEqual([
      `2026-09-30 A3 | ${FUND}`,
      `2026-06-30 A7 | ${OTHER}`,
    ]);
    const beside = read(
      ' | Amount',
      ...[`${FUND} (September 30, 2026)`, ...block],
      ...[`${OTHER} (June 30, 2026)`, ...block],
    );
    expect(records(beside, 'asOf', 'fund')).toEqual([
      `2026-09-30 A2 | ${FUND}`,
      `2026-06-30 A5 | ${OTHER}`,
    ]);
  });

  it('can be the day of the opening balance, and then that of the closing one', () => {
    const reading = read(
      ...[FUND, OURS, ' | Amount'],
      ...['June 30, 2026', 'Opening balance | 9000000', 'Contributions | 1000000'],
      ...['September 30, 2026', 'Closing balance | 10000000'],
    );
    expect(records(reading, 'asOf', 'opening', 'contributionsInPeriod', 'value')).toEqual([
      '2026-09-30 A7 | 9000000.00 | 1000000.00 | 10000000.00',
    ]);
  });

  it('is none of the figures when nothing stands under it', () => {
    const lines = account(9000000, 1000000, 10000000);
    const reading = read(FUND, OURS, ' | Amount', ...lines, 'October 25, 2026');
    expect(reading.rows.map(({ values: { asOf } }) => asOf)).toEqual([undefined]);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['asOf']);
  });

  it('is not needed where each figure has a date of its own, and one beside a name is said', () => {
    const own = (name: string, ...figures: string[]): string[] =>
      figures.map((figure) => `${name} | ${figure.replace(' | ', ' | 9/30/2026 | ')}`);
    const listed = read(
      ...['Figures, USD in thousands', 'Company | Metric | Date | Amount', 'September 30, 2026'],
      ...own('Trial Cedar Holdings', ...company(100000, 20000, 40000)),
      ...own('Trial Oak Holdings', ...company(80000, 10000, 30000)),
    );
    expect(records(listed, 'periodEnd', 'company', 'revenueLtm')).toEqual([
      '2026-09-30 C4 | Trial Cedar Holdings | 100000000.00',
      '2026-09-30 C7 | Trial Oak Holdings | 80000000.00',
    ]);
    expect(skippedLines(sheetOf(listed))).toContain(
      '3: It is a heading over the rows under it, and says when they are of.',
    );

    const dated = read(
      ...['Figures, USD in thousands', ' | September 30, 2026 | June 30, 2026'],
      ...['Trial Cedar Holdings (as of August 31, 2026)', 'Revenue LTM | 100000 | 90000'],
      ...['Net debt | 40000 | 41000', 'Trial Oak Holdings', 'Revenue LTM | 80000 | 70000'],
      'Net debt | 30000 | 31000',
    );
    expect(dated.rows).toHaveLength(4);
    expect(said(dated)).toContain(
      'note A3: The heading in A3 also says Aug 31, 2026. That is not read: each figure has a date of its own.',
    );
  });

  it('leaves what stands beside the blocks to the last of them, and says so', () => {
    const reading = read(
      ...COMPANY,
      'Enterprise value | 250000',
      'June 30, 2026',
      ...company(95000, 19000, 41000),
      'September 30, 2026',
      ...company(100000, 20000, 40000),
    );
    expect(records(reading, 'periodEnd', 'ev', 'revenueLtm')).toEqual([
      '2026-09-30 A9 | 250000000.00 | 100000000.00',
      '2026-06-30 A5 | none | 95000000.00',
    ]);
    expect(said(reading)).toContain(
      'note A4: Row 4 stands under none of the dates over the rows, and is read as of the last of them, Sep 30, 2026.',
    );
  });
});

describe('a block of figures for each date under one title', () => {
  const NAME = 'Trial Cedar Holdings';
  const [JUNE, SEPTEMBER] = ['June 30, 2026', 'September 30, 2026'];
  const first = ['Revenue LTM | 100000000', 'EBITDA LTM | 10000000'];
  const second = ['Revenue LTM | 110000000', 'EBITDA LTM | 11000000'];
  /** The day, the cell it was found in and the revenue of each record. */
  const quarters = (reading: BookFileReading): string[] =>
    records(reading, 'periodEnd', 'company', 'revenueLtm', 'ebitdaLtm');

  it.each<[where: string, days: [number, number], lines: string[]]>([
    ['right under the headings', [3, 6], ['Metric | USD', JUNE, ...first, SEPTEMBER, ...second]],
    ['over the headings', [2, 6], [JUNE, 'Metric | Amount', ...first, SEPTEMBER, ...second]],
    ['over a unit', [2, 6], [JUNE, 'Whole amounts in USD', ...first, SEPTEMBER, ...second]],
    [
      'with words before it',
      [2, 6],
      [`As of ${JUNE}`, 'Metric | Amount', ...first, `As of ${SEPTEMBER}`, ...second],
    ],
    ['with no headings', [2, 5], [JUNE, ...first, SEPTEMBER, ...second]],
    [
      'over headings that come again',
      [2, 6],
      [JUNE, 'Metric | Amount', ...first, SEPTEMBER, 'Metric | Amount', ...second],
    ],
    [
      'over headings past a blank row',
      [2, 7],
      [JUNE, 'Metric | Amount', ...first, '', SEPTEMBER, 'Metric | Amount', ...second],
    ],
    [
      'beside words that name nobody',
      [3, 6],
      [
        'Metric | Amount',
        `Key metrics as of ${JUNE}`,
        ...first,
        `Key metrics as of ${SEPTEMBER}`,
        ...second,
      ],
    ],
    [
      'beside the words for the last quarter and this one',
      [3, 6],
      [
        'Metric | Amount',
        `Prior quarter (${JUNE})`,
        ...first,
        `Current quarter (${SEPTEMBER})`,
        ...second,
      ],
    ],
  ])('has the date that stands %s', (_, [june, september], lines) => {
    const reading = read(NAME, ...lines);
    expect(quarters(reading)).toEqual([
      `2026-06-30 A${june} | ${NAME} | 100000000.00 | 10000000.00`,
      `2026-09-30 A${september} | ${NAME} | 110000000.00 | 11000000.00`,
    ]);
    expect(reading.sheets.flatMap(({ needs }) => needs)).toEqual([]);
    expect(said(reading).filter((line) => !line.startsWith('note'))).toEqual([]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });

  it('has the date of the title where it stands under no other', () => {
    const reading = read(
      `${NAME}, figures as of ${SEPTEMBER}`,
      'Metric | Amount',
      ...second,
      'Prior quarter, June 30, 2026',
      ...first,
    );
    expect(quarters(reading)).toEqual([
      `2026-09-30 A1 | ${NAME} | 110000000.00 | 11000000.00`,
      `2026-06-30 A5 | ${NAME} | 100000000.00 | 10000000.00`,
    ]);
  });

  it.each(['October 25, 2026', 'Sent on October 31, 2026'])(
    'is not of the day the sheet was sent or printed: %s',
    (day) => {
      const lines = [NAME, day, 'Metric | Amount', ...first, `As of ${SEPTEMBER}`];
      expect(quarters(read(...lines, 'Net debt | 20000000'))).toEqual([
        `2026-09-30 A6 | ${NAME} | 100000000.00 | 10000000.00`,
      ]);
      // Given again under the only date there is, one of the two is to be taken out.
      const again = read(...lines, ...second);
      expect(quarters(again)).toHaveLength(1);
      expect(said(again).filter((line) => line.includes('Take out the one'))).toHaveLength(2);
    },
  );

  it('has the date beside its own name, for one company and for several', () => {
    const OAK = 'Trial Oak Holdings';
    const blocks = [
      ...[`${NAME}, ${JUNE}`, ...first, `${NAME}, ${SEPTEMBER}`, ...second],
      ...[`${OAK}, ${JUNE}`, 'Revenue LTM | 30000000', 'EBITDA LTM | 3000000'],
      ...[`${OAK}, ${SEPTEMBER}`, 'Revenue LTM | 31000000', 'EBITDA LTM | 3100000'],
    ];
    const whole = [
      `2026-06-30 A3 | ${NAME} | 100000000.00 | 10000000.00`,
      `2026-09-30 A6 | ${NAME} | 110000000.00 | 11000000.00`,
      `2026-06-30 A9 | ${OAK} | 30000000.00 | 3000000.00`,
      `2026-09-30 A12 | ${OAK} | 31000000.00 | 3100000.00`,
    ];
    expect(quarters(read('Financials', 'Metric | USD', ...blocks.slice(0, 6)))).toEqual(
      whole.slice(0, 2),
    );
    expect(quarters(read('Financials', 'Metric | USD', ...blocks))).toEqual(whole);
    // The first one's name stands over the headings, which come again under the second.
    const titled = read(
      ...[`${NAME}, ${JUNE}`, 'Metric | Amount', ...first],
      ...[`${NAME}, ${SEPTEMBER}`, 'Metric | Amount', ...second],
    );
    expect(quarters(titled)).toEqual([
      `2026-06-30 A1 | ${NAME} | 100000000.00 | 10000000.00`,
      `2026-09-30 A5 | ${NAME} | 110000000.00 | 11000000.00`,
    ]);
  });

  it('has the name under the first date where that is the only one', () => {
    const reading = read(
      'Financials',
      'Metric | USD',
      ...[SEPTEMBER, NAME, ...second],
      ...[JUNE, ...first],
    );
    expect(quarters(reading)).toEqual([
      `2026-09-30 A3 | ${NAME} | 110000000.00 | 11000000.00`,
      `2026-06-30 A7 | ${NAME} | 100000000.00 | 10000000.00`,
    ]);
  });

  it('is of the company in the title until the name of another one stands over it', () => {
    const other = (revenue: number): string[] => [
      'Trial Oak Holdings',
      `Revenue LTM | ${revenue}`,
      `EBITDA LTM | ${revenue / 10}`,
    ];
    const reading = read(
      NAME,
      'Metric | Amount',
      ...[JUNE, ...first, ...other(30000000)],
      ...[SEPTEMBER, ...second, ...other(31000000)],
    );
    expect(quarters(reading)).toEqual([
      `2026-06-30 A3 | ${NAME} | 100000000.00 | 10000000.00`,
      '2026-06-30 A3 | Trial Oak Holdings | 30000000.00 | 3000000.00',
      `2026-09-30 A9 | ${NAME} | 110000000.00 | 11000000.00`,
      '2026-09-30 A9 | Trial Oak Holdings | 31000000.00 | 3100000.00',
    ]);
    const bare = read(
      'Quarterly review',
      ' | LTM',
      ...[JUNE, NAME, ...first, ...other(30000000)],
      ...[SEPTEMBER, NAME, ...second, ...other(31000000)],
    );
    expect(quarters(bare)).toEqual([
      `2026-06-30 A3 | ${NAME} | 100000000.00 | 10000000.00`,
      '2026-06-30 A3 | Trial Oak Holdings | 30000000.00 | 3000000.00',
      `2026-09-30 A10 | ${NAME} | 110000000.00 | 11000000.00`,
      '2026-09-30 A10 | Trial Oak Holdings | 31000000.00 | 3100000.00',
    ]);
  });
});

describe('a schedule for each of two dates, one under the other', () => {
  const TITLE = 'Sample Beach Co-Invest I';
  const HEADINGS = 'Company | Cost | FMV';
  const [CEDAR, OAK] = ['Trial Cedar Holdings', 'Trial Oak Holdings'];
  const holdings = (reading: BookFileReading): string[] =>
    records(reading, 'asOf', 'company', 'cost', 'value');
  const june = [`${CEDAR} | 10000000 | 12000000`, `${OAK} | 5000000 | 6000000`];
  const september = [`${CEDAR} | 10000000 | 13000000`, `${OAK} | 5000000 | 7000000`];

  it.each<[days: [string, string]]>([
    [['June 30, 2026', 'September 30, 2026']],
    [['Q2 2026', 'Q3 2026']],
    [['As of 6/30/2026', 'As of 9/30/2026']],
    [['Quarter ended June 30, 2026', 'Quarter ended September 30, 2026']],
  ])('is read as of the date over each part: %j', ([first, second]) => {
    const parts = [first, HEADINGS, ...june, second, HEADINGS, ...september];
    const reading = read(TITLE, ...parts);
    const whole = [
      `2026-09-30 A6 | ${CEDAR} | 10000000.00 | 13000000.00`,
      `2026-09-30 A6 | ${OAK} | 5000000.00 | 7000000.00`,
    ];
    expect(holdings(reading).slice(2)).toEqual(whole);
    expect(holdings(reading).slice(0, 2)).toEqual([
      `2026-06-30 undefined | ${CEDAR} | 10000000.00 | 12000000.00`,
      `2026-06-30 undefined | ${OAK} | 5000000.00 | 6000000.00`,
    ]);
    expect(sheetOf(reading).fixed).toMatchObject([
      { field: 'asOf', value: '2026-06-30', from: 'the title in A2' },
      { field: 'vehicle', value: TITLE },
      { field: 'currency' },
    ]);
    // The headings need not come again.
    expect(holdings(read(TITLE, ...parts.filter((_, i) => i !== 5))).slice(2)).toEqual(whole);
  });

  it('does the same for the funds of a vehicle', () => {
    const reading = read(
      'Sample Beach Fund of Funds I',
      'June 30, 2026',
      'Fund | Commitment | Paid in | NAV',
      `${FUND} | 10000000 | 6000000 | 7000000`,
      'September 30, 2026',
      'Fund | Commitment | Paid in | NAV',
      `${FUND} | 10000000 | 7000000 | 8000000`,
    );
    expect(records(reading, 'asOf', 'fund', 'paidIn', 'value')).toEqual([
      `2026-06-30 undefined | ${FUND} | 6000000.00 | 7000000.00`,
      `2026-09-30 A5 | ${FUND} | 7000000.00 | 8000000.00`,
    ]);
  });

  it('takes a day after that of the title for the one of the figures, whoever stands under it', () => {
    const reading = read(
      `${TITLE}, June 30, 2026`,
      HEADINGS,
      june[0] ?? '',
      'September 30, 2026',
      'Trial Elm Holdings | 5000000 | 7000000',
    );
    expect(holdings(reading)).toEqual([
      `2026-06-30 undefined | ${CEDAR} | 10000000.00 | 12000000.00`,
      '2026-09-30 A4 | Trial Elm Holdings | 5000000.00 | 7000000.00',
    ]);
  });

  it('says so where a day before it stands over other companies and is not taken', () => {
    const lines = [`${TITLE}, September 30, 2026`, HEADINGS, june[0] ?? '', 'March 31, 2021'];
    const one = read(...lines, 'Trial Elm Holdings | 5000000 | 7000000');
    expect(holdings(one).map((line) => line.slice(0, 10))).toEqual(['2026-09-30', '2026-09-30']);
    expect(said(one)).toEqual([
      'warning A4: Row 4 ("March 31, 2021") stands over some rows and names another day than the one they are read as of, Sep 30, 2026. Check that this is right.',
    ]);
    const two = read(
      ...lines,
      'Trial Elm Holdings | 5000000 | 7000000',
      'June 30, 2022',
      'Trial Pine Holdings | 5000000 | 7000000',
    );
    expect(said(two)).toEqual([
      'warning A4: Rows 4 and 6 ("March 31, 2021" and "June 30, 2022") stand over some rows and name other days than the one they are read as of, Sep 30, 2026. Check that this is right.',
    ]);
  });
});

describe('a column for this quarter and one for the last', () => {
  const NAME = 'Trial Cedar Holdings';
  const lines = ['Revenue | 110000000 | 100000000', 'EBITDA | 11000000 | 10000000'];
  it.each<[headings: string[], row: number]>([
    [['LTM | Current quarter (September 30, 2026) | Prior quarter (June 30, 2026)'], 2],
    [['LTM | Current (9/30/2026) | Prior (6/30/2026)'], 2],
    [['LTM | Latest quarter 9/30/2026 | Previous quarter 6/30/2026'], 2],
    [[' | Current quarter | Prior quarter', 'LTM | 9/30/2026 | 6/30/2026'], 3],
    [[' | 9/30/2026 | 6/30/2026', 'LTM | Current quarter | Prior quarter'], 3],
  ])('is read for both: %j', (headings, row) => {
    const reading = read(NAME, ...headings, ...lines);
    expect(records(reading, 'periodEnd', 'company', 'revenueLtm', 'ebitdaLtm')).toEqual([
      `2026-09-30 B${row} | ${NAME} | 110000000.00 | 11000000.00`,
      `2026-06-30 C${row} | ${NAME} | 100000000.00 | 10000000.00`,
    ]);
    expect(said(reading)).toEqual([]);
  });

  it('is read for both on a statement, and one of the year so far beside it is not', () => {
    const statement = (heading: string): BookFileReading =>
      read(
        FUND,
        `Capital account | Current quarter (September 30, 2026) | ${heading}`,
        'Opening balance | 9000000 | 8000000',
        'Contributions | 1000000 | 1000000',
        'Closing balance | 10000000 | 9000000',
      );
    const of = (reading: BookFileReading): string[] =>
      records(reading, 'asOf', 'opening', 'contributionsInPeriod', 'value');
    const current = '2026-09-30 B2 | 9000000.00 | 1000000.00 | 10000000.00';
    expect(of(statement('Prior quarter (June 30, 2026)'))).toEqual([
      current,
      '2026-06-30 C2 | 8000000.00 | 1000000.00 | 9000000.00',
    ]);
    expect(of(statement('Year to date (September 30, 2026)'))).toEqual([current]);
  });

  it('is asked which figure it is beside the cost of an investment', () => {
    const reading = read(
      'Sample Beach Co-Invest I',
      'Company | Cost | Current (9/30/2026) | Prior (6/30/2026)',
      `${NAME} | 10000000 | 12000000 | 11000000`,
      'Trial Oak Holdings | 5000000 | 6000000 | 5500000',
    );
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['figure']);
    const answered = readSheets(
      drawnSheet(
        'Values',
        '\nFair value, current and prior quarter\nCompany | Cost | 9/30/2026 | 6/30/2026\nTrial Cedar Holdings | 10000000 | 12000000 | 11000000\n',
      ),
    );
    expect(records(answered, 'asOf', 'company', 'cost', 'value')).toEqual([
      `2026-09-30 C2 | ${NAME} | 10000000.00 | 12000000.00`,
      `2026-06-30 D2 | ${NAME} | none | 11000000.00`,
    ]);
  });
});

describe('a word over all the figures of a sheet', () => {
  it.each([
    ['Prior year', 'it is of an earlier date'],
    ['At entry', 'it is what it was at entry'],
  ])('is why none of them is read: %s', (word, reason) => {
    const reading = read(
      'Trial Cedar Holdings',
      ' | Q3 2026 | Q2 2026',
      word,
      'Revenue LTM | 100000000 | 95000000',
      'EBITDA LTM | 20000000 | 19000000',
    );
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, needs: [] });
    expect(said(reading)).toEqual([
      `warning A3: All its figures stand under "${word}", and nothing on it is read: ${reason}.`,
    ]);
  });
});

describe('a word over some of the figures, right under the headings', () => {
  const block = (revenue: number, netDebt: number): string[] => [
    `Revenue LTM | ${revenue}`,
    `Net debt | ${netDebt}`,
  ];

  it.each([
    ['Budget', 'Actual', 'It is a forecast, not a figure on record.'],
    ['At entry', 'Current', 'It is what it was at entry.'],
  ])('is of the rows under it, and no part of the headings: %s', (first, second, reason) => {
    for (const heading of [' | September 30, 2026', ' | September 30, 2026 | June 30, 2026']) {
      const reading = read(
        ...COMPANY.slice(0, 2),
        heading,
        first,
        ...block(110000, 39000),
        second,
        ...block(100000, 40000),
      );
      expect(sheetOf(reading).headerRow).toBe(3);
      expect(reading.rows.map(({ values }) => values)).toEqual([
        expect.objectContaining({
          ...{ periodEnd: '2026-09-30', company: 'Trial Cedar Holdings' },
          ...{ revenueLtm: '100000000.00', netDebt: '40000000.00' },
        }),
      ]);
      expect(skippedLines(sheetOf(reading))).toEqual(
        expect.arrayContaining([`5: ${reason}`, `6: ${reason}`]),
      );
    }
  });
});
