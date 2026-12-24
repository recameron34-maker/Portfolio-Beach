import { describe, expect, it } from 'vitest';
import type { BookKind } from '@pb/contracts';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Groups written the way an outline or a pivot table writes them (decision 0041, D7): the name of
 * each group on a row of its own over its rows, in a column of its own or in the one of the names,
 * and often with the sum of the group beside it. Every name and figure is invented.
 */

const readTab = (tab: string, lines: readonly string[]): BookFileReading =>
  readSheets(drawnSheet(tab, `\n${lines.join('\n')}\n`));
const read = (...lines: string[]): BookFileReading => readTab('Holdings', lines);
/** What each record holds in some of its fields. */
const records = ({ rows }: BookFileReading, ...fields: string[]): string[] =>
  rows.map(({ row, values }) =>
    [String(row), ...fields.map((field) => values[field] ?? 'none')].join(' | '),
  );
const errors = ({ rows }: BookFileReading): string[] =>
  rows.flatMap(({ findings }) => saidLines({ findings }));
const said = (reading: BookFileReading): string[] =>
  saidLines(sheetOf(reading)).filter(
    (line) => !/It has a row for each|names no currency|holds the figures that/.test(line),
  );
const totals = (reading: BookFileReading): string[] =>
  sheetOf(reading).totals.map(
    ({ row, field, agrees }) => `${row} ${field} ${agrees ? 'agrees' : 'differs'}`,
  );
/** Two amount columns of some totals that agree. */
const agreed = (...rows: number[]): string[] =>
  rows.flatMap((row) => [`${row} cost agrees`, `${row} value agrees`]);
const heading = (what: string): string =>
  `It is the heading of the rows under it, and gives their ${what}.`;

const [ONE, TWO] = ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II'];
const [CEDAR, OAK, PINE, ELM] = [
  'Trial Cedar Holdings',
  'Trial Oak Holdings',
  'Trial Pine Holdings',
  'Trial Elm Holdings',
];
const TITLE = 'Schedule of investments, September 30, 2026';
const OF_ONE = `${ONE}, September 30, 2026`;

describe('a name on a row of its own, in a column that the rows under it leave blank', () => {
  it.each([
    ['Vehicle', TITLE, 'Cedar Pool', 'Pine Pool', 'vehicle'],
    ['Sector', OF_ONE, 'Healthcare', 'Software', 'sector'],
    ['Sponsor', OF_ONE, 'Harbor', 'Ridge', 'sponsor'],
  ])('gives them their %s', (column, title, first, second, field) => {
    const reading = read(
      title,
      `${column} | Company | Cost | FMV`,
      `${first} | | |`,
      ` | ${CEDAR} | 10000000 | 12000000`,
      ` | ${OAK} | 5000000 | 6000000`,
      `${second} | | |`,
      ` | ${PINE} | 7000000 | 8000000`,
    );
    const code = (name: string): string =>
      field === 'sector' ? `sector.${name.toLowerCase()}` : name;
    expect(records(reading, field, 'company', 'cost')).toEqual([
      `4 | ${code(first)} | ${CEDAR} | 10000000.00`,
      `5 | ${code(first)} | ${OAK} | 5000000.00`,
      `7 | ${code(second)} | ${PINE} | 7000000.00`,
    ]);
    expect(reading.rows.map(({ cells }) => cells[field])).toEqual(['A3', 'A3', 'A6']);
    expect(errors(reading)).toEqual([]);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('gives a ledger its funds, and the figures of companies their company', () => {
    const ledger = read(
      'Fund | Date | Contributions | Distributions',
      'Example Growth Partners III | | |',
      ' | 1/15/2024 | 5000000 |',
      ' | 3/31/2025 | | 1000000',
      'Sample Harbor Buyout V | | |',
      ' | 2/15/2024 | 6000000 |',
    );
    expect(records(ledger, 'fund', 'date', 'contribution', 'distribution')).toEqual([
      '3 | Example Growth Partners III | 2024-01-15 | 5000000.00 | none',
      '4 | Example Growth Partners III | 2025-03-31 | none | 1000000.00',
      '6 | Sample Harbor Buyout V | 2024-02-15 | 6000000.00 | none',
    ]);
    const figures = read(
      'Company | Period | Revenue LTM | EBITDA LTM',
      `${CEDAR} | | |`,
      ' | 6/30/2026 | 100000000 | 10000000',
      ' | 9/30/2026 | 110000000 | 11000000',
      `${OAK} | | |`,
      ' | 9/30/2026 | 31000000 | 3100000',
    );
    expect(records(figures, 'company', 'periodEnd', 'revenueLtm')).toEqual([
      `3 | ${CEDAR} | 2026-06-30 | 100000000.00`,
      `4 | ${CEDAR} | 2026-09-30 | 110000000.00`,
      `6 | ${OAK} | 2026-09-30 | 31000000.00`,
    ]);
    expect([...errors(ledger), ...errors(figures)]).toEqual([]);
  });

  it('gives the people under a firm that firm', () => {
    const reading = read(
      'Firm | Name | Email',
      'Example Partners | |',
      ' | Jordan Sample | name@example.com',
      ' | Alex Trial | other@example.com',
      'Sample Capital | |',
      ' | Kim Example | third@example.com',
    );
    expect(records(reading, 'sponsor', 'fullName')).toEqual([
      '3 | Example Partners | Jordan Sample',
      '4 | Example Partners | Alex Trial',
      '6 | Sample Capital | Kim Example',
    ]);
    expect(errors(reading)).toEqual([]);
  });
});

describe('a name beside the first of its rows, which the others leave blank', () => {
  it.each([
    ['Vehicle', TITLE, ONE, TWO, 'vehicle'],
    ['Sponsor', OF_ONE, 'Example Partners', 'Sample Capital', 'sponsor'],
    ['Sector', OF_ONE, 'Healthcare', 'Software', 'sector'],
  ])('is their %s where a total by its name closes them', (column, title, first, second, field) => {
    const reading = read(
      title,
      `${column} | Company | Cost | FMV`,
      `${first} | ${CEDAR} | 10000000 | 12000000`,
      ` | ${OAK} | 5000000 | 6000000`,
      `${first} Total | | 15000000 | 18000000`,
      `${second} | ${PINE} | 7000000 | 8000000`,
      `${second} Total | | 7000000 | 8000000`,
      'Grand Total | | 22000000 | 26000000',
    );
    const code = (name: string): string =>
      field === 'sector' ? `sector.${name.toLowerCase()}` : name;
    expect(records(reading, field, 'company')).toEqual([
      `3 | ${code(first)} | ${CEDAR}`,
      `4 | ${code(first)} | ${OAK}`,
      `6 | ${code(second)} | ${PINE}`,
    ]);
    expect(totals(reading)).toEqual(agreed(5, 7, 8));
    expect(errors(reading)).toEqual([]);
    expect(said(reading)).toEqual([
      `note: Column A gives a ${field} once over the rows it is for: a blank cell is read as the one above it.`,
    ]);
  });

  it('is not given where no total and no other row shows that it is written once', () => {
    const reading = read(
      OF_ONE,
      'Sponsor | Company | Cost | FMV',
      `Example Partners | ${CEDAR} | 10000000 | 12000000`,
      ` | ${OAK} | 5000000 | 6000000`,
      `Sample Capital | ${PINE} | 7000000 | 8000000`,
      `Trial Equity | ${ELM} | 3000000 | 4000000`,
      'Total | | 25000000 | 30000000',
    );
    expect(records(reading, 'sponsor')).toEqual([
      '3 | Example Partners',
      '4 | none',
      '5 | Sample Capital',
      '6 | Trial Equity',
    ]);
  });

  it('is given for a group inside a group too, each closed by its own total', () => {
    const reading = read(
      TITLE,
      'Vehicle | Sector | Company | Cost | FMV',
      `${ONE} | Healthcare | ${CEDAR} | 10000000 | 12000000`,
      ` | | ${OAK} | 5000000 | 6000000`,
      ' | Healthcare Total | | 15000000 | 18000000',
      ` | Software | ${PINE} | 7000000 | 8000000`,
      ' | Software Total | | 7000000 | 8000000',
      `${ONE} Total | | | 22000000 | 26000000`,
      `${TWO} | Software | ${ELM} | 3000000 | 4000000`,
      ' | Software Total | | 3000000 | 4000000',
      `${TWO} Total | | | 3000000 | 4000000`,
      'Grand Total | | | 25000000 | 30000000',
    );
    expect(records(reading, 'vehicle', 'sector', 'company')).toEqual([
      `3 | ${ONE} | sector.healthcare | ${CEDAR}`,
      `4 | ${ONE} | sector.healthcare | ${OAK}`,
      `6 | ${ONE} | sector.software | ${PINE}`,
      `9 | ${TWO} | sector.software | ${ELM}`,
    ]);
    expect(totals(reading)).toEqual(agreed(5, 7, 8, 10, 11, 12));
    expect(said(reading)).toEqual([
      'note: Column A gives a vehicle once over the rows it is for: a blank cell is read as the one above it.',
      'note: Column B gives a sector once over the rows it is for: a blank cell is read as the one above it.',
    ]);
  });

  it('is given inside a group without totals, and never to the rows of the next one', () => {
    const reading = read(
      TITLE,
      'Vehicle | Sector | Company | Cost | FMV',
      `${ONE} | Healthcare | ${CEDAR} | 10000000 | 12000000`,
      ` | | ${OAK} | 5000000 | 6000000`,
      ` | Software | ${PINE} | 7000000 | 8000000`,
      `${TWO} | | ${ELM} | 3000000 | 4000000`,
      ' | Software | Trial Ash Holdings | 2000000 | 3000000',
      ' | | Trial Birch Holdings | 1500000 | 1600000',
    );
    expect(records(reading, 'vehicle', 'sector')).toEqual([
      `3 | ${ONE} | sector.healthcare`,
      `4 | ${ONE} | sector.healthcare`,
      `5 | ${ONE} | sector.software`,
      `6 | ${TWO} | none`,
      `7 | ${TWO} | sector.software`,
      `8 | ${TWO} | sector.software`,
    ]);
    expect(said(reading)).toEqual([
      'note: Column A gives a vehicle once over the rows it is for: a blank cell is read as the one above it.',
      'warning: Column B gives a sector once over the rows it is for: the blank cells in rows 4 and 8 are read as the ones above them. Check that this is right.',
    ]);
  });

  it.each([
    ['is a sector, where each stands once', 'Software', 'sector.healthcare'],
    ['is none, where one comes again', 'Healthcare', 'none'],
  ])('%s', (_, last, second) => {
    const reading = read(
      OF_ONE,
      'Sector | Company | Cost | FMV',
      `Healthcare | ${CEDAR} | 10000000 | 12000000`,
      ` | ${OAK} | 5000000 | 6000000`,
      ` | ${PINE} | 7000000 | 8000000`,
      `${last} | ${ELM} | 3000000 | 4000000`,
    );
    expect(records(reading, 'sector')).toEqual([
      '3 | sector.healthcare',
      `4 | ${second}`,
      `5 | ${second}`,
      `6 | sector.${last.toLowerCase()}`,
    ]);
  });
});

describe('a row that heads the rows under it and says more than its name', () => {
  it('gives them all it says that they leave blank', () => {
    const reading = read(
      'Holdings, September 30, 2026',
      'Company | Vehicle | Cost | FMV | Sector | Note',
      `${CEDAR} | | | | Healthcare | Follows a plan`,
      ` | ${ONE} | 10000000 | 12000000 | |`,
      ` | ${TWO} | 5000000 | 6000000 | |`,
      `${OAK} | | | | Software |`,
      ` | ${ONE} | 7000000 | 8000000 | |`,
    );
    expect(records(reading, 'company', 'vehicle', 'cost', 'sector', 'note')).toEqual([
      `4 | ${CEDAR} | ${ONE} | 10000000.00 | sector.healthcare | none`,
      `5 | ${CEDAR} | ${TWO} | 5000000.00 | sector.healthcare | none`,
      `7 | ${OAK} | ${ONE} | 7000000.00 | sector.software | none`,
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      `3: ${heading('company and sector')}`,
      `6: ${heading('company and sector')}`,
    ]);
    expect(errors(reading)).toEqual([]);
  });

  it('is no record where it has their sum, which is compared with them', () => {
    const reading = read(
      TITLE,
      'Vehicle | Sector | Company | Cost | FMV',
      `${ONE} | | | 15000000 | 18000000`,
      ' | Healthcare | | 10000000 | 12000000',
      ` | | ${CEDAR} | 10000000 | 12000000`,
      ' | Software | | 5000000 | 6000000',
      ` | | ${OAK} | 5000000 | 6000000`,
      `${TWO} | | | 10000000 | 12000000`,
      ' | Software | | 10000000 | 12000000',
      ` | | ${PINE} | 7000000 | 8000000`,
      ` | | ${ELM} | 3000000 | 4000000`,
      'Grand total | | | 25000000 | 30000000',
    );
    expect(records(reading, 'vehicle', 'sector', 'company', 'cost')).toEqual([
      `5 | ${ONE} | sector.healthcare | ${CEDAR} | 10000000.00`,
      `7 | ${ONE} | sector.software | ${OAK} | 5000000.00`,
      `10 | ${TWO} | sector.software | ${PINE} | 7000000.00`,
      `11 | ${TWO} | sector.software | ${ELM} | 3000000.00`,
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      `3: ${heading('vehicle')}`,
      `4: ${heading('sector')}`,
      `6: ${heading('sector')}`,
      `8: ${heading('vehicle')}`,
      `9: ${heading('sector')}`,
      '12: It is a total of other rows.',
    ]);
    expect(totals(reading)).toEqual(agreed(3, 4, 6, 8, 9, 12));
    expect([...errors(reading), ...said(reading)]).toEqual([]);
  });

  it('says so where one of several sums does not agree', () => {
    const reading = read(
      TITLE,
      'Vehicle | Company | Cost | FMV',
      `${ONE} | | 15000000 | 18000000`,
      ` | ${CEDAR} | 10000000 | 12000000`,
      ` | ${OAK} | 5000000 | 6000000`,
      `${TWO} | | 10000000 | 13000000`,
      ` | ${PINE} | 7000000 | 8000000`,
      ` | ${ELM} | 3000000 | 4000000`,
    );
    expect(records(reading, 'vehicle', 'company')).toEqual([
      `4 | ${ONE} | ${CEDAR}`,
      `5 | ${ONE} | ${OAK}`,
      `7 | ${TWO} | ${PINE}`,
      `8 | ${TWO} | ${ELM}`,
    ]);
    expect(said(reading)).toEqual([
      'warning D6: Cell D6 states 13,000,000.00 for the value, and the 2 rows it covers add up to 12,000,000.00. Check that no row is missing.',
    ]);
  });

  it('stays a row that lacks its name where its figures are no sum', () => {
    const reading = read(
      OF_ONE,
      'Company | Sector | Cost | FMV',
      ' | Healthcare | 10000000 | 12000000',
      `${OAK} | | 5000000 | 6000000`,
    );
    expect(records(reading, 'company', 'sector', 'cost')).toEqual([
      '3 | none | sector.healthcare | 10000000.00',
      `4 | ${OAK} | none | 5000000.00`,
    ]);
    expect(errors(reading)).toEqual([
      'error: Row 3 has values and does not say which company they are of.',
    ]);
  });

  it('is the position where the rows under it are its purchases', () => {
    const reading = read(
      OF_ONE,
      'Company | Investment date | Cost | FMV',
      `${CEDAR} | | 10000000 | 12000000`,
      ' | 3/15/2021 | 7000000 | 8000000',
      ' | 6/30/2022 | 3000000 | 4000000',
      `${OAK} | 1/31/2020 | 5000000 | 6000000`,
    );
    expect(records(reading, 'company', 'cost', 'value')).toEqual([
      `3 | ${CEDAR} | 10000000.00 | 12000000.00`,
      `6 | ${OAK} | 5000000.00 | 6000000.00`,
    ]);
    expect(skippedLines(sheetOf(reading)).slice(1)).toEqual([
      '4: It is a part of the position on row 3, which has it added up already.',
      '5: It is a part of the position on row 3, which has it added up already.',
    ]);
    expect(errors(reading)).toEqual([]);
  });
});

describe('a name with the sum of the rows under it, in the column of the names', () => {
  const group = (name: string): string => `${name} | 15000000 | 18000000`;
  const first = [`${CEDAR} | 10000000 | 12000000`, `${OAK} | 5000000 | 6000000`];
  const other = (name: string): string => `${name} | 10000000 | 12000000`;
  const second = [`${PINE} | 7000000 | 8000000`, `${ELM} | 3000000 | 4000000`];

  it('is their vehicle', () => {
    const reading = read(
      TITLE,
      'Company | Cost | FMV',
      group(ONE),
      ...first,
      other(TWO),
      ...second,
      'Total | 25000000 | 30000000',
    );
    expect(records(reading, 'vehicle', 'company', 'cost')).toEqual([
      `4 | ${ONE} | ${CEDAR} | 10000000.00`,
      `5 | ${ONE} | ${OAK} | 5000000.00`,
      `7 | ${TWO} | ${PINE} | 7000000.00`,
      `8 | ${TWO} | ${ELM} | 3000000.00`,
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      `3: ${heading('vehicle')}`,
      `6: ${heading('vehicle')}`,
      '9: It is a total of other rows.',
    ]);
    expect(totals(reading)).toEqual(agreed(3, 6, 9));
    expect([...errors(reading), ...said(reading)]).toEqual([]);
  });

  it('is their sector, also over one row alone and inside a vehicle', () => {
    const reading = read(
      TITLE,
      'Company | Cost | FMV',
      group(ONE),
      'Healthcare | 10000000 | 12000000',
      `${CEDAR} | 10000000 | 12000000`,
      'Software | 5000000 | 6000000',
      `${OAK} | 5000000 | 6000000`,
      other(TWO),
      other('Software'),
      ...second,
    );
    expect(records(reading, 'vehicle', 'sector', 'company', 'cost')).toEqual([
      `5 | ${ONE} | sector.healthcare | ${CEDAR} | 10000000.00`,
      `7 | ${ONE} | sector.software | ${OAK} | 5000000.00`,
      `10 | ${TWO} | sector.software | ${PINE} | 7000000.00`,
      `11 | ${TWO} | sector.software | ${ELM} | 3000000.00`,
    ]);
    expect(totals(reading)).toEqual(agreed(3, 4, 6, 8, 9));
    expect([...errors(reading), ...said(reading)]).toEqual([]);
  });

  it('says how far they are, or is their total', () => {
    const reading = read(
      OF_ONE,
      'Company | Cost | FMV',
      'Total portfolio | 25000000 | 30000000',
      group('Unrealized'),
      ...first,
      other('Realized'),
      ...second,
    );
    expect(records(reading, 'company', 'cost')).toEqual([
      `5 | ${CEDAR} | 10000000.00`,
      `6 | ${OAK} | 5000000.00`,
      `8 | ${PINE} | 7000000.00`,
      `9 | ${ELM} | 3000000.00`,
    ]);
    expect(skippedLines(sheetOf(reading)).slice(1)).toEqual([
      '3: It is a total of other rows.',
      '4: It is a heading over the rows under it, and says how far they are, not what they are of.',
      '7: It is a heading over the rows under it, and says how far they are, not what they are of.',
    ]);
    expect(totals(reading)).toEqual(agreed(3, 4, 7));
    expect([...errors(reading), ...said(reading)]).toEqual([]);
  });

  it('has the figures of each date on its own', () => {
    const reading = read(
      'Schedule of investments',
      ' | 6/30/2026 | 6/30/2026 | 9/30/2026 | 9/30/2026',
      'Company | Cost | FMV | Cost | FMV',
      `${ONE} | 15000000 | 17000000 | 15000000 | 18000000`,
      `${CEDAR} | 10000000 | 11000000 | 10000000 | 12000000`,
      `${OAK} | 5000000 | 6000000 | 5000000 | 6000000`,
      `${TWO} | 10000000 | 11000000 | 10000000 | 12000000`,
      `${PINE} | 10000000 | 11000000 | 10000000 | 12000000`,
    );
    expect(records(reading, 'vehicle', 'company', 'asOf', 'value')).toEqual([
      `5 | ${ONE} | ${CEDAR} | 2026-06-30 | 11000000.00`,
      `5 | ${ONE} | ${CEDAR} | 2026-09-30 | 12000000.00`,
      `6 | ${ONE} | ${OAK} | 2026-06-30 | 6000000.00`,
      `6 | ${ONE} | ${OAK} | 2026-09-30 | 6000000.00`,
      `8 | ${TWO} | ${PINE} | 2026-06-30 | 11000000.00`,
      `8 | ${TWO} | ${PINE} | 2026-09-30 | 12000000.00`,
    ]);
    expect(totals(reading).filter((line) => !line.endsWith('agrees'))).toEqual([]);
  });

  it('is no record in a history of values either, which keeps no sector', () => {
    const reading = read(
      `${ONE}, fair value by quarter`,
      'Company | Q1 2026 | Q2 2026 | Q3 2026',
      'Healthcare | 15000000 | 18000000 | 19000000',
      `${CEDAR} | 10000000 | 12000000 | 12500000`,
      `${OAK} | 5000000 | 6000000 | 6500000`,
      'Software | 7000000 | 9000000 | 9500000',
      `${PINE} | 7000000 | 9000000 | 9500000`,
    );
    expect([...new Set(records(reading, 'company'))]).toEqual([
      `4 | ${CEDAR}`,
      `5 | ${OAK}`,
      `7 | ${PINE}`,
    ]);
    expect(reading.rows).toHaveLength(9);
    expect(errors(reading)).toEqual([]);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('is told where a group has no rows yet', () => {
    const reading = read(
      OF_ONE,
      'Company | Cost | FMV',
      group('Healthcare'),
      ...first,
      'Consumer | 0 | 0',
      other('Software'),
      ...second,
      'Industrials | 0 | 0',
    );
    expect(records(reading, 'sector')).toEqual([
      '4 | sector.healthcare',
      '5 | sector.healthcare',
      '8 | sector.software',
      '9 | sector.software',
    ]);
    const none = 'It is a group without any rows, and its figures are nil.';
    expect(skippedLines(sheetOf(reading)).slice(1)).toEqual([
      `3: ${heading('sector')}`,
      `6: ${none}`,
      `7: ${heading('sector')}`,
      `10: ${none}`,
    ]);
  });

  it('is asked about where nothing says what it names', () => {
    const reading = read(
      OF_ONE,
      'Company | Cost | FMV',
      group('Harbor'),
      ...first,
      other('Ridge'),
      ...second,
    );
    expect(records(reading, 'company')).toEqual([
      `4 | ${CEDAR}`,
      `5 | ${OAK}`,
      `7 | ${PINE}`,
      `8 | ${ELM}`,
    ]);
    expect(sheetOf(reading).needs.map(({ field, reason }) => `${field}: ${reason}`)).toEqual([
      'sections: Rows 3 and 6 ("Harbor" and "Ridge") stand over a group of rows, and nothing says what a name there is of.',
    ]);
    expect(totals(reading)).toEqual(agreed(3, 6));
  });

  it('is a sum where the total of the list has its rows once, over one row alone too', () => {
    // One figure on each row, and one row under the second name: too little to tell by itself.
    const lines = [
      ...['Company | FMV', 'Harbor | 18000000', `${CEDAR} | 12000000`, `${OAK} | 6000000`],
      ...['Ridge | 8000000', `${PINE} | 8000000`],
    ];
    const closed = (total: string): BookFileReading =>
      readTab('Holdings', [OF_ONE, ...lines, `Total | ${total}`]);
    const reading = closed('26000000');
    expect(records(reading, 'company')).toEqual([`4 | ${CEDAR}`, `5 | ${OAK}`, `7 | ${PINE}`]);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['sections']);
    expect(totals(reading).every((line) => line.endsWith('agrees'))).toBe(true);
    // A total of every row, one of something else and none at all say nothing of the kind.
    for (const total of ['52000000', '18000000', '-'])
      expect(records(closed(total), 'company'), total).toHaveLength(5);
  });

  it('is a fund beside its parallel funds, whatever the total has', () => {
    const reading = readTab('Commitments', [
      `${ONE}, September 30, 2026`,
      'Fund | Commitment | Called',
      'Example Growth Partners III | 30000000 | 12000000',
      'Example Growth Partners III-A | 10000000 | 4000000',
      'Example Growth Partners III-B | 20000000 | 8000000',
      'Total | 30000000 | 12000000',
    ]);
    expect(records(reading, 'fund', 'vehicle')).toEqual([
      `3 | Example Growth Partners III | ${ONE}`,
      `4 | Example Growth Partners III-A | ${ONE}`,
      `5 | Example Growth Partners III-B | ${ONE}`,
    ]);
    expect(said(reading).join(' ')).toContain('gives exactly what rows 4 and 5 add up to');
  });

  it('is the vehicle of commitments too, with one column of amounts', () => {
    const reading = readTab('Commitments', [
      'Commitments, September 30, 2026',
      'Fund | Commitment',
      'Sample Beach Fund of Funds I | 25000000',
      'Example Growth Partners III | 10000000',
      'Trial Ridge Capital Fund II | 15000000',
      'Sample Beach Fund of Funds II | 17000000',
      'Sample Harbor Buyout V | 12000000',
      'Example Growth Partners IV | 5000000',
    ]);
    expect(records(reading, 'vehicle', 'fund', 'committed')).toEqual([
      '4 | Sample Beach Fund of Funds I | Example Growth Partners III | 10000000.00',
      '5 | Sample Beach Fund of Funds I | Trial Ridge Capital Fund II | 15000000.00',
      '7 | Sample Beach Fund of Funds II | Sample Harbor Buyout V | 12000000.00',
      '8 | Sample Beach Fund of Funds II | Example Growth Partners IV | 5000000.00',
    ]);
  });

  it('is the company, where the rows under it are the vehicles that hold it', () => {
    const lines = [
      'Holdings, September 30, 2026',
      'Company | Cost | FMV',
      `${CEDAR} | 15000000 | 18000000`,
      `${ONE} | 10000000 | 12000000`,
      `${TWO} | 5000000 | 6000000`,
      `${OAK} | 10000000 | 12000000`,
      `${ONE} | 7000000 | 8000000`,
      `${TWO} | 3000000 | 4000000`,
    ];
    const wanted = [
      `4 | ${CEDAR} | ${ONE} | 10000000.00`,
      `5 | ${CEDAR} | ${TWO} | 5000000.00`,
      `7 | ${OAK} | ${ONE} | 7000000.00`,
      `8 | ${OAK} | ${TWO} | 3000000.00`,
    ];
    const reading = read(...lines);
    expect(records(reading, 'company', 'vehicle', 'cost')).toEqual(wanted);
    expect(totals(reading)).toEqual(agreed(3, 6));
    expect(errors(reading)).toEqual([]);
    expect(said(reading)).toEqual([
      'note A2: Column A, "Company", names the vehicles that hold each company under its name, so the vehicle of each row is read from it.',
    ]);
    const without = read(
      ...lines.map((line) => (line.startsWith('Trial') ? (line.split(' | ')[0] ?? '') : line)),
    );
    expect(records(without, 'company', 'vehicle', 'cost')).toEqual(wanted);
    expect(sheetOf(without).needs).toEqual([]);
  });

  it('is no company over the ones that are named after the deal they were set up for', () => {
    const [cedar, oak, pine, elm] = ['Cedar', 'Oak', 'Pine', 'Elm'].map(
      (deal) => `Trial ${deal} Co-Invest LP`,
    );
    const rows = [
      `${cedar} | 10000000 | 12000000`,
      `${oak} | 5000000 | 6000000`,
      `${pine} | 7000000 | 8000000`,
      `${elm} | 3000000 | 4000000`,
    ];
    const names = [`4 | ${cedar}`, `5 | ${oak}`, `7 | ${pine}`, `8 | ${elm}`];
    const drawn = (one: string, two: string): BookFileReading =>
      read(OF_ONE, 'Company | Cost | FMV', one, ...rows.slice(0, 2), two, ...rows.slice(2));
    for (const reading of [
      drawn('Healthcare', 'Software'),
      drawn('Core investments', 'Other investments'),
      drawn(group('Core investments'), other('Other investments')),
    ]) {
      expect(records(reading, 'company')).toEqual(names);
      expect(new Set(records(reading, 'vehicle').map((line) => line.slice(4)))).toEqual(
        new Set([ONE]),
      );
    }
  });

  it('is the position, where the rows under it are the parts of each', () => {
    const reading = read(
      OF_ONE,
      'Company | Cost | FMV',
      group(CEDAR),
      'Initial investment | 10000000 | 12000000',
      'Follow-on | 5000000 | 6000000',
      other(OAK),
      'Initial investment | 7000000 | 8000000',
      'Follow-on | 3000000 | 4000000',
    );
    expect(records(reading, 'company', 'cost')).toEqual([
      `3 | ${CEDAR} | 15000000.00`,
      `6 | ${OAK} | 10000000.00`,
    ]);
    expect(skippedLines(sheetOf(reading)).slice(1)).toEqual([
      '4: It is one security of the position on row 3, which has it added up already.',
      '5: It is one security of the position on row 3, which has it added up already.',
      '7: It is one security of the position on row 6, which has it added up already.',
      '8: It is one security of the position on row 6, which has it added up already.',
    ]);
  });

  it('is said to be in the book twice, where only some of the rows are like that', () => {
    const reading = read(
      OF_ONE,
      'Company | Cost | FMV',
      `${CEDAR} | 9000000 | 11000000`,
      other('Trial Sequoia Group'),
      ...second,
    );
    expect(records(reading, 'company')).toEqual([
      `3 | ${CEDAR}`,
      '4 | Trial Sequoia Group',
      `5 | ${PINE}`,
      `6 | ${ELM}`,
    ]);
    expect(said(reading)).toEqual([
      'warning A4: Row 4 ("Trial Sequoia Group") gives exactly what rows 5 and 6 add up to. Leave out row 4 if it is their sum, or rows 5 and 6 if they are its parts: the book would have them twice.',
    ]);
  });

  it('stays what it is when a person leaves out one of the rows', () => {
    const grid = drawnSheet(
      'Holdings',
      `\n${[TITLE, 'Company | Cost | FMV', group(ONE), ...first, other(TWO), ...second].join('\n')}\n`,
    );
    const reading = readSheets(grid, [{ sheet: 'Holdings', use: true, leaveOut: [5] }]);
    expect(records(reading, 'vehicle', 'company')).toEqual([
      `4 | ${ONE} | ${CEDAR}`,
      `7 | ${TWO} | ${PINE}`,
      `8 | ${TWO} | ${ELM}`,
    ]);
  });
});

describe('rows that only look like sums', () => {
  it('are records: round commitments can add up by chance', () => {
    const reading = read(
      'As of September 30, 2026',
      'Vehicle | Fund | Commitment',
      'Sample Beach Fund of Funds I | Example Growth Partners III | 10000000',
      'Sample Beach Fund of Funds I | Trial Ridge Capital Fund II | 6000000',
      'Sample Beach Fund of Funds I | Sample Harbor Buyout V | 4000000',
    );
    expect(reading.rows).toHaveLength(3);
    expect(said(reading)).toEqual([]);
  });

  it('are records where two rows in turn give the same', () => {
    const reading = read(
      OF_ONE,
      'Company | Cost | FMV',
      `${CEDAR} | 5000000 | 6000000`,
      `${OAK} | 5000000 | 6000000`,
      `${PINE} | 5000000 | 6000000`,
    );
    expect(reading.rows).toHaveLength(3);
    expect(said(reading)).toEqual([]);
  });

  it('are records where the figures of two dates add up to those of one', () => {
    const reading = read(
      ONE,
      'Metric | Q1 2026 | Q2 2026',
      'Trial Elm',
      'Cost | 10000000 | 10000000',
      'Fair value | 12000000 | 13000000',
      'Trial Ash',
      'Cost | 5000000 | 5000000',
      'Fair value | 6000000 | 7000000',
    );
    expect(records(reading, 'company', 'value')).toEqual([
      '4 | Trial Elm | 12000000.00',
      '4 | Trial Elm | 13000000.00',
      '7 | Trial Ash | 6000000.00',
      '7 | Trial Ash | 7000000.00',
    ]);
    expect(said(reading).filter((line) => line.startsWith('warning'))).toEqual([]);
  });

  it.each<BookKind>(['cash_flow'])('are payments in a ledger (%s)', (kind) => {
    const reading = read(
      'Date | Company | Type | Amount',
      `1/15/2024 | ${CEDAR} | Contribution | 5000000`,
      `2/15/2024 | ${CEDAR} | Contribution | 3000000`,
      `3/15/2024 | ${CEDAR} | Contribution | 2000000`,
    );
    expect(sheetOf(reading).kind).toBe(kind);
    expect(reading.rows).toHaveLength(3);
  });
});

describe('a summary under a schedule without a heading of its own', () => {
  const schedule = [
    OF_ONE,
    'Company | Cost | FMV',
    `${CEDAR} | 10000000 | 12000000`,
    `${OAK} | 5000000 | 6000000`,
  ];
  const sector = 'It is named after a sector and not a company, so it adds up other rows.';

  it('is no record, where its rows are named after sectors', () => {
    const reading = read(
      ...schedule,
      'Total | 15000000 | 18000000',
      '',
      'Healthcare | 10000000 | 12000000',
      'Software | 5000000 | 6000000',
    );
    expect(records(reading, 'company')).toEqual([`3 | ${CEDAR}`, `4 | ${OAK}`]);
    expect(skippedLines(sheetOf(reading)).slice(-2)).toEqual([`7: ${sector}`, `8: ${sector}`]);
    expect([...errors(reading), ...said(reading)]).toEqual([]);
  });

  it('is no record right under the rows, nor by region', () => {
    const region = 'It is named after a region and not a company, so it adds up other rows.';
    const reading = read(
      ...schedule,
      '',
      'North America | 9000000 | 11000000',
      'Europe | 6000000 | 7000000',
    );
    expect(records(reading, 'company')).toEqual([`3 | ${CEDAR}`, `4 | ${OAK}`]);
    expect(skippedLines(sheetOf(reading)).slice(-2)).toEqual([`6: ${region}`, `7: ${region}`]);
  });

  it('takes no name from a list that names a company so', () => {
    const reading = readSheets([
      drawnSheet('Companies', `\nCompany | Sector\nSoftware | Software\n${CEDAR} | Healthcare\n`),
      drawnSheet('Holdings', `\n${[...schedule, 'Software | 7000000 | 8000000'].join('\n')}\n`),
    ]);
    expect(reading.rows.filter(({ sheet }) => sheet === 'Holdings')).toHaveLength(3);
  });
});
