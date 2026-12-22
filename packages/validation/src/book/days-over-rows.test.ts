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
