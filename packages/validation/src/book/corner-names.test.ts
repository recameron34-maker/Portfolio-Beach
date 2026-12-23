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
 * A name or a day in the place where the names have their heading (decision 0041, D7): "Sample
 * Beach Co-Invest I | Cost | FMV" over companies. It is said of the rows under it, block by
 * block, and is no heading. Every name and figure is invented.
 */

const read = (...lines: string[]): BookFileReading =>
  readSheets(drawnSheet('Holdings', `\n${lines.join('\n')}\n`));
/** What each record holds in some of its fields. */
const records = ({ rows }: BookFileReading, ...fields: string[]): string[] =>
  rows.map(({ row, values }) =>
    [String(row), ...fields.map((field) => values[field] ?? 'none')].join(' | '),
  );
const said = (reading: BookFileReading): string[] =>
  saidLines(sheetOf(reading)).filter(
    (line) => !/It has a row for each|names no currency|holds the figures that/.test(line),
  );

const [ONE, TWO] = ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II'];
const [CEDAR, OAK, PINE, ELM] = [
  'Trial Cedar Holdings',
  'Trial Oak Holdings',
  'Trial Pine Holdings',
  'Trial Elm Holdings',
];
const TITLE = 'Schedule of investments, September 30, 2026';
const MONEY = 'Cost | FMV | MOIC';
const first = [`${CEDAR} | 10000000 | 12000000 | 1.2x`, `${OAK} | 5000000 | 6000000 | 1.2x`];
const second = [`${PINE} | 7000000 | 8000000 | 1.1x`, `${ELM} | 3000000 | 4000000 | 1.3x`];
const FIRST = [`${CEDAR} | 10000000.00 | 12000000.00`, `${OAK} | 5000000.00 | 6000000.00`];
const SECOND = [`${PINE} | 7000000.00 | 8000000.00`, `${ELM} | 3000000.00 | 4000000.00`];
/** The records of a schedule: each row with what it is under, and its company, cost and value. */
const under = (rows: readonly number[], over: string, records: readonly string[]): string[] =>
  records.map((record, i) => `${rows[i]} | ${over} | ${record}`);

describe('a name in the place of the heading of the names, over a schedule', () => {
  it('is the vehicle of the sheet', () => {
    const reading = read(TITLE, `${ONE} | ${MONEY}`, ...first);
    expect(records(reading, 'asOf', 'vehicle', 'company', 'cost', 'value')).toEqual(
      under([3, 4], `2026-09-30 | ${ONE}`, FIRST),
    );
    expect(sheetOf(reading)).toMatchObject({
      name: 'Holdings',
      use: true,
      fixed: [
        { field: 'asOf', from: 'the title in A1' },
        { field: 'vehicle', value: ONE, from: 'the title in A2' },
        { field: 'currency' },
      ],
      needs: [],
    });
    expect(said(reading)).toEqual([
      `note A2: "${ONE}" is taken for a title of the sheet, and not for the heading of column A.`,
      'warning A2: Column A is read as the company. Check that this is right.',
    ]);
  });

  it('is the vehicle of the rows under it, where each of several blocks has its own', () => {
    const reading = read(
      TITLE,
      `${ONE} | ${MONEY}`,
      ...first,
      'Total | 15000000 | 18000000 | 1.2x',
      '',
      `${TWO} | ${MONEY}`,
      ...second,
      'Total | 10000000 | 12000000 | 1.2x',
    );
    expect(reading.sheets).toHaveLength(1);
    expect(records(reading, 'asOf', 'vehicle', 'company', 'cost', 'value')).toEqual([
      ...under([3, 4], `2026-09-30 | ${ONE}`, FIRST),
      ...under([8, 9], `2026-09-30 | ${TWO}`, SECOND),
    ]);
    expect(reading.rows.map(({ cells }) => cells.vehicle)).toEqual(['A2', 'A2', 'A7', 'A7']);
    expect(sheetOf(reading).needs).toEqual([]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '2: It is the heading of the rows under it, and gives their vehicle.',
      '5: It is a total of other rows.',
      '6: It is empty.',
      '7: It is the heading of the rows under it, and gives their vehicle.',
      '10: It is a total of other rows.',
    ]);
    expect(sheetOf(reading).totals.map(({ row, agrees }) => `${row} ${agrees}`)).toEqual([
      '5 true',
      '5 true',
      '10 true',
      '10 true',
    ]);
  });

  it('can stand over later rows only, where the first ones have a heading', () => {
    const reading = read(
      `${ONE}, September 30, 2026`,
      `Company | ${MONEY}`,
      ...first,
      `${TWO} | ${MONEY}`,
      ...second,
    );
    expect(records(reading, 'asOf', 'vehicle', 'company', 'cost', 'value')).toEqual([
      ...under([3, 4], `2026-09-30 | ${ONE}`, FIRST),
      ...under([6, 7], `2026-09-30 | ${TWO}`, SECOND),
    ]);
  });

  it('is the vehicle of the funds under it', () => {
    const money = 'Commitment | Paid in | Distributions | NAV';
    const reading = read(
      'As of September 30, 2026',
      `Sample Beach Fund of Funds I | ${money}`,
      'Example Growth Partners III | 10000000 | 6000000 | 1000000 | 7000000',
      'Example Buyout Fund IV | 20000000 | 9000000 | 2000000 | 10000000',
      `Sample Beach Fund of Funds II | ${money}`,
      'Example Growth Partners III | 5000000 | 3000000 | 500000 | 3500000',
    );
    expect(records(reading, 'asOf', 'vehicle', 'fund', 'committed', 'value')).toEqual([
      '3 | 2026-09-30 | Sample Beach Fund of Funds I | Example Growth Partners III | 10000000.00 | 7000000.00',
      '4 | 2026-09-30 | Sample Beach Fund of Funds I | Example Buyout Fund IV | 20000000.00 | 10000000.00',
      '6 | 2026-09-30 | Sample Beach Fund of Funds II | Example Growth Partners III | 5000000.00 | 3500000.00',
    ]);
  });

  it('is the vehicle of values by date', () => {
    const reading = read(
      'FMV',
      `${ONE} | Q2 2026 | Q3 2026`,
      `${CEDAR} | 12000000 | 13000000`,
      `${TWO} | Q2 2026 | Q3 2026`,
      `${PINE} | 8000000 | 9000000`,
    );
    expect(records(reading, 'asOf', 'vehicle', 'company', 'value')).toEqual([
      `3 | 2026-06-30 | ${ONE} | ${CEDAR} | 12000000.00`,
      `3 | 2026-09-30 | ${ONE} | ${CEDAR} | 13000000.00`,
      `5 | 2026-06-30 | ${TWO} | ${PINE} | 8000000.00`,
      `5 | 2026-09-30 | ${TWO} | ${PINE} | 9000000.00`,
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('gives the sector or says how far they are, where each block has such words', () => {
    const reading = read(
      `${ONE}, September 30, 2026`,
      `Healthcare | ${MONEY}`,
      ...first,
      `Software | ${MONEY}`,
      ...second,
    );
    expect(records(reading, 'vehicle', 'sector', 'company', 'cost', 'value')).toEqual([
      ...under([3, 4], `${ONE} | sector.healthcare`, FIRST),
      ...under([6, 7], `${ONE} | sector.software`, SECOND),
    ]);

    const realized = read(
      `${ONE}, September 30, 2026`,
      `Unrealized Investments | ${MONEY}`,
      ...first,
      `Realized Investments | ${MONEY}`,
      ...second,
    );
    expect(records(realized, 'asOf', 'vehicle', 'company', 'cost', 'value')).toEqual([
      ...under([3, 4], `2026-09-30 | ${ONE}`, FIRST),
      ...under([6, 7], `2026-09-30 | ${ONE}`, SECOND),
    ]);
    expect(skippedLines(sheetOf(realized)).slice(1)).toEqual([
      '2: It is a heading over the rows under it, and says how far they are, not what they are of.',
      '5: It is a heading over the rows under it, and says how far they are, not what they are of.',
    ]);
  });

  it('says how far they are, over all of them', () => {
    const reading = read(
      `${ONE}, September 30, 2026`,
      `Unrealized Investments | ${MONEY}`,
      ...first,
    );
    expect(records(reading, 'asOf', 'vehicle', 'company', 'cost', 'value')).toEqual(
      under([3, 4], `2026-09-30 | ${ONE}`, FIRST),
    );
  });

  it('is no name where it only heads the figures added up in another way', () => {
    for (const words of ['By sector', 'By vintage year', 'Top exposures', 'Geographic mix']) {
      const reading = read(
        `${ONE}, September 30, 2026`,
        `Company | ${MONEY}`,
        ...first,
        '',
        `${words} | ${MONEY}`,
        'Healthcare | 10000000 | 12000000 | 1.2x',
        'Software | 5000000 | 6000000 | 1.2x',
      );
      expect(reading.rows).toHaveLength(2);
      expect(sheetOf(reading, 'Holdings, from row 6').use).toBe(false);
    }
  });

  it('stays a heading where a heading begins so', () => {
    for (const words of ['Peer Group', 'Fund Structure', 'Company Contact', 'Obligor', 'Asset']) {
      const reading = read(TITLE, `${words} | ${MONEY}`, ...first);
      expect(columnLines(sheetOf(reading))[0]).toContain(`A ${words}`);
      expect(sheetOf(reading).fixed.map(({ value }) => value)).not.toContain(words);
    }
  });
});

describe('a day in the place of the heading of the names', () => {
  it('is the day of the schedule', () => {
    for (const day of ['June 30, 2026', 'As of June 30, 2026', 'Q2 2026']) {
      const reading = read(ONE, `${day} | ${MONEY}`, ...first);
      expect(records(reading, 'asOf', 'vehicle', 'company', 'cost', 'value')).toEqual(
        under([3, 4], `2026-06-30 | ${ONE}`, FIRST),
      );
      expect(sheetOf(reading).fixed[0]).toMatchObject({ field: 'asOf', from: 'the title in A2' });
    }
  });

  it('is the day of each block', () => {
    const reading = read(
      ONE,
      `June 30, 2026 | ${MONEY}`,
      ...first,
      `September 30, 2026 | ${MONEY}`,
      `${CEDAR} | 10000000 | 13000000 | 1.3x`,
      `${OAK} | 5000000 | 7000000 | 1.4x`,
    );
    expect(records(reading, 'asOf', 'vehicle', 'company', 'cost', 'value')).toEqual([
      ...under([3, 4], `2026-06-30 | ${ONE}`, FIRST),
      ...under([6, 7], `2026-09-30 | ${ONE}`, [
        `${CEDAR} | 10000000.00 | 13000000.00`,
        `${OAK} | 5000000.00 | 7000000.00`,
      ]),
    ]);
  });

  it('stands beside the name of the vehicle', () => {
    const reading = read(`${ONE}, June 30, 2026 | ${MONEY}`, ...first);
    expect(records(reading, 'asOf', 'vehicle', 'company', 'cost', 'value')).toEqual(
      under([2, 3], `2026-06-30 | ${ONE}`, FIRST),
    );
  });

  it('is the day of the figures of each company', () => {
    const figures = 'Revenue LTM | EBITDA LTM | Net debt';
    const reading = read(
      'KPI summary',
      `September 30, 2026 | ${figures}`,
      `${CEDAR} | 100000000 | 10000000 | 20000000`,
      `${OAK} | 50000000 | 6000000 | 12000000`,
      `June 30, 2026 | ${figures}`,
      `${CEDAR} | 90000000 | 9000000 | 21000000`,
    );
    expect(records(reading, 'periodEnd', 'company', 'revenueLtm', 'netDebt')).toEqual([
      `3 | 2026-09-30 | ${CEDAR} | 100000000.00 | 20000000.00`,
      `4 | 2026-09-30 | ${OAK} | 50000000.00 | 12000000.00`,
      `6 | 2026-06-30 | ${CEDAR} | 90000000.00 | 21000000.00`,
    ]);
  });

  it('is a heading like any other over amounts', () => {
    const reading = read(CEDAR, 'Q2 2026 | Q3 2026', '100000000 | 110000000');
    expect(sheetOf(reading).fixed.map(({ field }) => field)).not.toContain('periodEnd');
  });
});

describe('a name over the days of a ledger', () => {
  const FLOWS = 'Contributions | Distributions';
  const block = (name: string, paidIn: number, back: number): string[] => [
    `${name} | ${FLOWS}`,
    `1/15/2024 | ${paidIn} | `,
    `3/31/2025 |  | ${back}`,
  ];
  const flows = (reading: BookFileReading): string[] =>
    records(reading, 'date', 'company', 'contribution', 'distribution');

  it('is the company of the payments under it', () => {
    expect(flows(read(...block(CEDAR, 5000000, 1000000)))).toEqual([
      `2 | 2024-01-15 | ${CEDAR} | 5000000.00 | none`,
      `3 | 2025-03-31 | ${CEDAR} | none | 1000000.00`,
    ]);
    const two = read(...block(CEDAR, 5000000, 1000000), '', ...block(OAK, 6000000, 2000000));
    expect(flows(two)).toEqual([
      `2 | 2024-01-15 | ${CEDAR} | 5000000.00 | none`,
      `3 | 2025-03-31 | ${CEDAR} | none | 1000000.00`,
      `6 | 2024-01-15 | ${OAK} | 6000000.00 | none`,
      `7 | 2025-03-31 | ${OAK} | none | 2000000.00`,
    ]);
  });

  it('leaves the days without a heading, which are the ones of the payments', () => {
    const reading = read(
      CEDAR,
      ' | Amount | Type',
      '1/15/2024 | 5000000 | Contribution',
      '3/31/2025 | 1000000 | Distribution',
    );
    expect(records(reading, 'date', 'company', 'amount')).toEqual([
      `3 | 2024-01-15 | ${CEDAR} | 5000000.00`,
      `4 | 2025-03-31 | ${CEDAR} | 1000000.00`,
    ]);
    expect(columnLines(sheetOf(reading))[0]).toBe('A : date');
  });

  it('leaves them beside values too, where they are the days of the figures', () => {
    const reading = read(`${CEDAR} | FMV`, '6/30/2026 | 12000000', '9/30/2026 | 13000000');
    expect(records(reading, 'asOf', 'company', 'value')).toEqual([
      `2 | 2026-06-30 | ${CEDAR} | 12000000.00`,
      `3 | 2026-09-30 | ${CEDAR} | 13000000.00`,
    ]);
  });
});

describe('a name over the heading of the names, in headings two rows deep', () => {
  it('is the vehicle of its own block', () => {
    const reading = read(
      `${ONE} | Fair value | `,
      'Company | Q2 2026 | Q3 2026',
      `${CEDAR} | 12000000 | 13000000`,
      '',
      `${TWO} | Fair value | `,
      'Company | Q2 2026 | Q3 2026',
      `${PINE} | 8000000 | 9000000`,
    );
    expect(records(reading, 'asOf', 'vehicle', 'company', 'value')).toEqual([
      `3 | 2026-06-30 | ${ONE} | ${CEDAR} | 12000000.00`,
      `3 | 2026-09-30 | ${ONE} | ${CEDAR} | 13000000.00`,
      `7 | 2026-06-30 | ${TWO} | ${PINE} | 8000000.00`,
      `7 | 2026-09-30 | ${TWO} | ${PINE} | 9000000.00`,
    ]);
  });

  it('is the company of its own block', () => {
    const block = (name: string, revenue: number, ebitda: number): string[] => [
      `${name} | LTM | LTM`,
      'Metric | Q2 2026 | Q3 2026',
      `Revenue | ${revenue} | ${revenue + 1}`,
      `EBITDA | ${ebitda} | ${ebitda + 1}`,
    ];
    const reading = read(
      ...block(CEDAR, 100000000, 10000000),
      '',
      ...block(OAK, 30000000, 3000000),
    );
    expect(records(reading, 'periodEnd', 'company', 'revenueLtm', 'ebitdaLtm')).toEqual([
      `3 | 2026-06-30 | ${CEDAR} | 100000000.00 | 10000000.00`,
      `3 | 2026-09-30 | ${CEDAR} | 100000001.00 | 10000001.00`,
      `8 | 2026-06-30 | ${OAK} | 30000000.00 | 3000000.00`,
      `8 | 2026-09-30 | ${OAK} | 30000001.00 | 3000001.00`,
    ]);
  });

  it('is the day of its own block, over a word that is of the amounts', () => {
    const block = (day: string, value: number): string[] => [
      `${day} | Our share | `,
      'Company | Cost | FMV',
      `${CEDAR} | 10000000 | ${value}`,
      `${OAK} | 5000000 | ${value}`,
    ];
    const reading = read(
      ONE,
      ...block('June 30, 2026', 6000000),
      '',
      ...block('September 30, 2026', 7000000),
    );
    expect(records(reading, 'asOf', 'company', 'value')).toEqual([
      `4 | 2026-06-30 | ${CEDAR} | 6000000.00`,
      `5 | 2026-06-30 | ${OAK} | 6000000.00`,
      `9 | 2026-09-30 | ${CEDAR} | 7000000.00`,
      `10 | 2026-09-30 | ${OAK} | 7000000.00`,
    ]);
  });
});

describe('a name in the place of the heading, over a figure on each row', () => {
  const figures = (revenue: number, ebitda: number, more = ''): string[] => [
    `Revenue LTM | ${revenue}${more}`,
    `EBITDA LTM | ${ebitda}${more}`,
  ];
  const TITLE_OF_ALL = 'Quarterly review, September 30, 2026';
  const BOTH = [
    `3 | 2026-09-30 | ${CEDAR} | 100000000.00 | 10000000.00`,
    `6 | 2026-09-30 | ${OAK} | 30000000.00 | 3000000.00`,
  ];
  const quarters = (reading: BookFileReading): string[] =>
    records(reading, 'periodEnd', 'company', 'revenueLtm', 'ebitdaLtm');

  it.each(['Amount', 'LTM', 'USD'])('is the company of its block: | %s', (heading) => {
    const lines = [
      TITLE_OF_ALL,
      `${CEDAR} | ${heading}`,
      ...figures(100000000, 10000000),
      `${OAK} | ${heading}`,
      ...figures(30000000, 3000000),
    ];
    const reading = read(...lines);
    expect(quarters(reading)).toEqual(BOTH);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('is so beside a budget, and where the names have no form', () => {
    const lines = (one: string, two: string): string[] => [
      TITLE_OF_ALL,
      `${one} | Actual | Budget`,
      ...figures(100000000, 10000000, ' | 1'),
      `${two} | Actual | Budget`,
      ...figures(30000000, 3000000, ' | 1'),
    ];
    expect(quarters(read(...lines(CEDAR, OAK)))).toEqual(BOTH);
    const plain = quarters(read(...lines('Trial Cedar', 'Trial Oak')));
    expect(plain).toEqual(BOTH.map((line) => line.replace(' Holdings', '')));
  });

  it('is so under quarters', () => {
    const lines = (one: string, two: string): string[] => [
      `${one} | Q1 2026 | Q2 2026`,
      ...figures(100000000, 10000000, ' | 110000000'),
      '',
      `${two} | Q1 2026 | Q2 2026`,
      ...figures(30000000, 3000000, ' | 31000000'),
    ];
    const companies = (reading: BookFileReading): string[] => [
      ...new Set(records(reading, 'company').map((line) => line.split(' | ')[1] ?? '')),
    ];
    expect(companies(read(...lines(CEDAR, OAK)))).toEqual([CEDAR, OAK]);
    expect(companies(read(...lines('Trial Cedar', 'Trial Oak')))).toEqual([
      'Trial Cedar',
      'Trial Oak',
    ]);
  });

  it.each([
    ['Amount', ''],
    ['LTM', ''],
    ['Actual | Budget', ' | 1'],
  ])('can be the day of its block: | %s', (heading, more) => {
    const reading = read(
      CEDAR,
      `June 30, 2026 | ${heading}`,
      ...figures(100000000, 10000000, more),
      `September 30, 2026 | ${heading}`,
      ...figures(110000000, 11000000, more),
    );
    expect(quarters(reading)).toEqual([
      `3 | 2026-06-30 | ${CEDAR} | 100000000.00 | 10000000.00`,
      `6 | 2026-09-30 | ${CEDAR} | 110000000.00 | 11000000.00`,
    ]);
  });

  it('is the fund of a statement by period', () => {
    const block = (name: string, called: number, closing: number): string[] => [
      `${name} | QTD | ITD`,
      `Contributions | ${called} | ${called * 10}`,
      `Distributions | ${called / 10} | ${called}`,
      `Ending balance | ${closing} | ${closing}`,
    ];
    const reading = read(
      'As of September 30, 2026',
      ...block('Example Growth Partners III, L.P.', 1000000, 10000000),
      ...block('Example Growth Partners IV, L.P.', 2000000, 6000000),
    );
    expect(records(reading, 'asOf', 'fund', 'contributionsInPeriod', 'paidIn', 'value')).toEqual([
      '3 | 2026-09-30 | Example Growth Partners III, L.P. | 1000000.00 | 10000000.00 | 10000000.00',
      '7 | 2026-09-30 | Example Growth Partners IV, L.P. | 2000000.00 | 20000000.00 | 6000000.00',
    ]);
  });
});
