import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * A total under a name of its own (decision 0041, D51): "All investments", "Overall", "Portfolio",
 * or the name of the vehicle under its companies. Every name here is invented.
 */

const read = (drawn: string, name = 'Sheet1'): BookFileReading =>
  readSheets(drawnSheet(name, drawn));
/** The names of the records of a reading, in the order of the sheet. */
const names = ({ rows }: BookFileReading): string[] =>
  rows.map(({ values }) => values.company ?? values.fund ?? values.client ?? values.vehicle ?? '');
/** What is said of the row with a number that is no record. */
const why = (reading: BookFileReading, row: number): string | undefined =>
  skippedLines(sheetOf(reading))
    .find((line) => line.startsWith(`${row}: `))
    ?.slice(`${row}: `.length);
const ADDS = (rows: string, labels = 'cost and value'): string =>
  `It adds up rows ${rows} in ${labels}, so it is read as their total.`;

/** Three companies of one vehicle with a line of all three under them, called something. */
const holdings = (label: string, figures = '64.3 | 100.1 | 1.56x'): string => `
  Sample Beach Co-Invest II, positions at 30-Sep-26, $m
  Company               | Cost | Fair value | MOIC
  Sample Alder Software | 22.0 | 37.3       | 1.70x
  Trial Birch Holdings  | 25.0 | 17.2       | 0.69x
  Mock Larch Aerospace  | 17.3 | 45.6       | 2.64x
  ${label} | ${figures}
  `;
const THREE = ['Sample Alder Software', 'Trial Birch Holdings', 'Mock Larch Aerospace'];

describe('a line that adds up all the rows over it and names no record', () => {
  it('is their total, whatever it is called', () => {
    for (const label of [
      'All investments',
      'Overall',
      'Portfolio',
      'PORTFOLIO',
      'Whole portfolio',
      'the whole book',
      'Everything',
      'All companies (USD)',
      'Aggregate',
      'Combined',
      'Fund level',
      'Fund II',
      'Sample Beach Co-Invest II',
      'Sample Beach Primaries III',
    ]) {
      const reading = read(holdings(label));
      expect(names(reading), label).toEqual(THREE);
      expect(why(reading, 6), label).toBe(ADDS('3 to 5'));
      expect(saidLines(sheetOf(reading)), label).toEqual([
        'note: Amounts are read in millions, as the title in A1 says.',
      ]);
      expect(sheetOf(reading).needs, label).toEqual([]);
    }
  });

  it('is told by what it leaves blank where its name is any other', () => {
    const reading = read(`
      Holdings at 30 September 2026, USD
      Company               | Vehicle                  | Sector     | Cost      | Fair value
      Sample Alder Software | Sample Beach Co-Invest I | Software   | 2,000,000 | 3,500,000
      Trial Birch Foods     | Sample Beach Co-Invest I | Consumer   | 1,000,000 | 900,000
      Beach                 |                          |            | 3,000,000 | 4,400,000
      `);
    expect(names(reading)).toEqual(['Sample Alder Software', 'Trial Birch Foods']);
    expect(why(reading, 5)).toBe(ADDS('3 and 4'));
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('is found under each vehicle and under all of them', () => {
    const reading = read(`
      Vehicle                   | Company                | Cost       | Fair value | As of
      Sample Beach Co-Invest I  | Example Cedar Holdings | 12,000,000 | 15,000,000 | 2026-09-30
      Sample Beach Co-Invest I  | Example Birch Group    | 8,500,000  | 9,250,000  | 2026-09-30
      Sample Beach Co-Invest I  | Fund level             | 20,500,000 | 24,250,000 | 2026-09-30
      Sample Beach Co-Invest II | Example Maple Partners | 5,310,000  | 5,500,000  | 2026-09-30
      Sample Beach Co-Invest II | Example Willow Group   | 4,000,000  | 4,100,000  | 2026-09-30
      Sample Beach Co-Invest II | Second fund level      | 9,310,000  | 9,600,000  | 2026-09-30
      Both vehicles             | Everything             | 29,810,000 | 33,850,000 | 2026-09-30
      `);
    expect(names(reading)).toEqual([
      'Example Cedar Holdings',
      'Example Birch Group',
      'Example Maple Partners',
      'Example Willow Group',
    ]);
    expect([4, 7, 8].map((row) => why(reading, row))).toEqual([
      ADDS('2 and 3'),
      ADDS('5 and 6'),
      ADDS('2, 3, 5 and 6'),
    ]);
  });

  it('is found at the head of its rows, on each day and in each year', () => {
    const head = read(`
      Company                | Vehicle                  | Cost       | Fair value | As of
      Whole portfolio        | Sample Beach Co-Invest I | 20,500,000 | 24,250,000 | 2026-09-30
      Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30
      Example Birch Group    | Sample Beach Co-Invest I | 8,500,000  | 9,250,000  | 2026-09-30
      `);
    expect(names(head)).toEqual(['Example Cedar Holdings', 'Example Birch Group']);
    expect(saidLines(sheetOf(head)).filter((line) => !line.startsWith('note'))).toEqual([]);
    const byDay = read(`
      Company                | Vehicle                  | 2026-03-31 | 2026-06-30
      Example Cedar Holdings | Sample Beach Co-Invest I | 6,000,000  | 6,100,000
      Example Birch Group    | Sample Beach Co-Invest I | 8,000,000  | 8,300,000
      Whole portfolio        | Sample Beach Co-Invest I | 14,000,000 | 14,400,000
      `);
    expect([...new Set(names(byDay))]).toEqual(['Example Cedar Holdings', 'Example Birch Group']);
    const plan = read(
      `
      Our vehicle             | Year | Planned to commit | Currency
      Example Beach Program I | 2027 | 40,000,000        | USD
      Sample Shore Program II | 2027 | 10,000,000        | USD
      All programs            | 2027 | 50,000,000        | USD
      Example Beach Program I | 2028 | 50,000,000        | USD
      Sample Shore Program II | 2028 | 12,000,000        | USD
      All programs            | 2028 | 62,000,000        | USD
      `,
      'Commitment plan',
    );
    expect(sheetOf(plan).kind).toBe('commitment_plan');
    expect(names(plan)).toEqual([
      'Example Beach Program I',
      'Sample Shore Program II',
      'Example Beach Program I',
      'Sample Shore Program II',
    ]);
    expect(saidLines(sheetOf(plan))).toEqual([]);
  });

  it('is compared with its rows where its name can mean nothing else and it does not add up', () => {
    const reading = read(holdings('All investments', '64.3 | 109.1 | 1.70x'));
    expect(names(reading)).toEqual(THREE);
    expect(why(reading, 6)).toBe('It is a total of other rows.');
    expect(saidLines(sheetOf(reading))).toContain(
      'warning C6: Cell C6 states 109,100,000.00 for the value, and the 3 rows it covers add up to 100,100,000.00. Check that no row is missing.',
    );
  });

  it('is no record of a list without figures either', () => {
    const reading = read(
      `
      Vehicle                    | Vintage | Commitment
      Sample Beach Co-Invest I   | 2018    | 75.0
      Sample Beach Co-Invest II  | 2020    | 160.0
      Sample Beach Primaries III | 2019    | 95.0
      All                        |         | 330.0
      `,
      'Vehicles',
    );
    expect(names(reading)).toEqual([
      'Sample Beach Co-Invest I',
      'Sample Beach Co-Invest II',
      'Sample Beach Primaries III',
    ]);
    expect(why(reading, 5)).toBe('It is a total of other rows.');
  });

  it('is the total of a company over its vehicles where the word stands with those', () => {
    const reading = read(`
      Company               | Vehicle                   | Cost      | Fair value | As of
      Sample Alder Software | Sample Beach Co-Invest I  | 2,000,000 | 3,500,000  | 2026-09-30
      Sample Alder Software | Sample Beach Co-Invest II | 1,000,000 | 1,750,000  | 2026-09-30
      Sample Alder Software | All vehicles              | 3,000,000 | 5,250,000  | 2026-09-30
      Trial Birch Foods     | Sample Beach Co-Invest I  | 1,000,000 | 900,000    | 2026-09-30
      `);
    expect(names(reading)).toEqual([
      'Sample Alder Software',
      'Sample Alder Software',
      'Trial Birch Foods',
    ]);
    expect(why(reading, 4)).toBe(ADDS('2 and 3'));
  });
});

describe('a row that is a record', () => {
  /** What is read of a sheet in which no row is a total, or only the ones said. */
  const stays = (drawn: string, count: number, name?: string): BookFileReading => {
    const reading = read(drawn, name);
    expect(reading.rows).toHaveLength(count);
    return reading;
  };

  it('stays one where its name can be a company, and the match is pointed out as before', () => {
    for (const label of ['Example Willow Group', 'Trial Willow Holdings', 'Sample Willow Ltd']) {
      const reading = stays(holdings(label), 4);
      expect(reading.rows[3]?.findings.map(({ code }) => code)).toEqual(['maybe_total']);
    }
    // No other column says that it is none of them, and the others have no form of a name either.
    const plain = stays(
      `
      Holdings of Sample Beach Co-Invest II at 30 September 2026, USD
      Company | Cost      | Fair value
      Alder   | 2,000,000 | 3,500,000
      Birch   | 1,000,000 | 900,000
      Willow  | 3,000,000 | 4,400,000
      `,
      3,
    );
    expect(plain.rows[2]?.findings.map(({ code }) => code)).toEqual(['maybe_total']);
  });

  it('stays one where only one amount matches, or the names are those of a row of vehicles', () => {
    stays(holdings('Sample Willow Foods', '64.3 | 99.1 | 1.54x'), 4);
    // Five, ten and fifteen under one of thirty: a fund that is as large as the three before it.
    stays(
      `
      Fund commitments of Sample Harbor Fund of Funds V, USD
      Fund                        | Commitment
      Example Ridgeline Fund II   | 5,000,000
      Mock Alder Growth III       | 10,000,000
      Sample Ironwood Fund VI     | 15,000,000
      Demo Kestrel Secondaries IV | 30,000,000
      `,
      4,
    );
    stays(
      `
      Vehicle                   | Year | Planned commitments | Currency
      Sample Beach Program I    | 2027 | 40,000,000          | USD
      Sample Beach Program II   | 2027 | 10,000,000          | USD
      Sample Beach Program III  | 2027 | 5,000,000           | USD
      Sample Beach Program IV   | 2027 | 55,000,000          | USD
      `,
      4,
      'Commitment plan',
    );
  });

  it('stays one where such a word is part of its name', () => {
    const reading = stays(
      `
      Holdings of Sample Beach Co-Invest II at 30 September 2026, USD
      Company                  | Cost      | Fair value
      Whole Trial Foods        | 2,000,000 | 3,500,000
      Overall Example Systems  | 1,000,000 | 900,000
      Portfolio Sample Media   | 5,000,000 | 6,100,000
      All Example Seasons Ltd  | 4,000,000 | 4,400,000
      Combined Example Group   | 3,000,000 | 3,900,000
      `,
      5,
    );
    expect(saidLines(sheetOf(reading))).toEqual([]);
  });

  it('stays one in a ledger, whatever it adds up to', () => {
    stays(
      `
      Company                | Vehicle                  | Date       | Type         | Amount
      Example Cedar Holdings | Sample Beach Co-Invest I | 2021-02-15 | Contribution | 1,000,000
      Example Cedar Holdings | Sample Beach Co-Invest I | 2021-08-15 | Contribution | 2,000,000
      Example Birch Group    | Sample Beach Co-Invest I | 2022-03-10 | Contribution | 3,000,000
      Example Birch Group    | Sample Beach Co-Invest I | 2022-06-10 | Contribution | 6,000,000
      `,
      4,
      'Cash flows',
    );
  });
});
