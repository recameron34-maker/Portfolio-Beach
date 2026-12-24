import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * The word in the corner of a table with names across (decision 0041, D51): "Vehicle" over a column
 * of companies, with our vehicles across, is what the names across are. Every name and every figure
 * here is made up.
 */

const I = 'Sample Beach Co-Invest I';
const II = 'Sample Beach Co-Invest II';
const CEDAR = 'Trial Cedar Holdings';
const BIRCH = 'Mock Birch Foods Inc';

const records = (reading: BookFileReading, ...fields: string[]): string[] =>
  reading.rows.map(({ kind, values }) =>
    [kind, ...fields.map((field) => values[field] ?? '-')].join(' | '),
  );

/** The cost and the value of each company in each vehicle, with a word in the corner. */
const twoEach = (corner: string, [a, b] = [CEDAR, BIRCH], [one, two] = [I, II]): string => `
  Holdings as of September 30, 2026 (USD)
  ${corner} | ${one} | | ${two} |
  | Cost | FMV | Cost | FMV
  ${a} | 9000000 | 11000000 | 2000000 | 2500000
  ${b} | 5000000 | 6000000 | 1000000 | 1500000
`;
const HOLDINGS = [
  `holding | ${CEDAR} | ${I} | 9000000.00 | 11000000.00`,
  `holding | ${BIRCH} | ${I} | 5000000.00 | 6000000.00`,
  `holding | ${CEDAR} | ${II} | 2000000.00 | 2500000.00`,
  `holding | ${BIRCH} | ${II} | 1000000.00 | 1500000.00`,
];

describe('a word in the corner that says what the names across are', () => {
  it.each(['Vehicle', 'Fund', 'Vehicle:', 'Held by'])(
    'leaves the rows to their own names: %s over companies',
    (corner) => {
      const reading = readSheets(drawnSheet('Data', twoEach(corner)));
      expect(records(reading, 'company', 'vehicle', 'cost', 'value')).toEqual(HOLDINGS);
    },
  );

  it('is known where the rows are vehicles and the companies stand across', () => {
    for (const corner of ['Company', 'Investment', 'Deal']) {
      const reading = readSheets(drawnSheet('Data', twoEach(corner, [I, II], [CEDAR, BIRCH])));
      expect(records(reading, 'company', 'vehicle', 'cost', 'value'), corner).toEqual([
        `holding | ${CEDAR} | ${I} | 9000000.00 | 11000000.00`,
        `holding | ${CEDAR} | ${II} | 5000000.00 | 6000000.00`,
        `holding | ${BIRCH} | ${I} | 2000000.00 | 2500000.00`,
        `holding | ${BIRCH} | ${II} | 1000000.00 | 1500000.00`,
      ]);
    }
  });

  it('is known with quarter ends under the names as well', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Fair values (USD)
        Vehicle | ${I} | | ${II} |
        | 2026-06-30 | 2026-09-30 | 2026-06-30 | 2026-09-30
        ${CEDAR} | 9000000 | 11000000 | 2000000 | 2500000
        ${BIRCH} | 5000000 | 6000000 | 1000000 | 1500000
        `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'asOf', 'value')).toHaveLength(8);
    expect(records(reading, 'company', 'vehicle', 'asOf', 'value')).toContain(
      `mark | ${BIRCH} | ${II} | 2026-09-30 | 1500000.00`,
    );
  });

  it('is known with one column for each name', () => {
    for (const corner of ['Vehicle', 'Fund']) {
      const reading = readSheets(
        drawnSheet(
          'Data',
          `
          Cost of investments as of September 30, 2026 (USD)
          ${corner} | ${I} | ${II}
          ${CEDAR} | 9000000 | 2000000
          ${BIRCH} | 5000000 | 1000000
          `,
        ),
      );
      expect(records(reading, 'company', 'vehicle', 'cost'), corner).toEqual([
        `holding | ${CEDAR} | ${I} | 9000000.00`,
        `holding | ${BIRCH} | ${I} | 5000000.00`,
        `holding | ${CEDAR} | ${II} | 2000000.00`,
        `holding | ${BIRCH} | ${II} | 1000000.00`,
      ]);
    }
  });
});

describe('two words in the corner', () => {
  const oneEach = (corner: string): string => `
    Cost of investments as of September 30, 2026 (USD)
    ${corner} | ${I} | ${II}
    ${CEDAR} | 9000000 | 2000000
    ${BIRCH} | 5000000 | 1000000
  `;
  it.each([
    'Company / Vehicle',
    'Vehicle/Company',
    'Company \\ Vehicle',
    'Investment by vehicle',
    'Vehicle → Company ↓',
    'Investment name / Vehicle name',
  ])('are one of the rows and one of the names across: %s', (corner) => {
    const one = readSheets(drawnSheet('Data', oneEach(corner)));
    expect(records(one, 'company', 'vehicle', 'cost')).toEqual([
      `holding | ${CEDAR} | ${I} | 9000000.00`,
      `holding | ${BIRCH} | ${I} | 5000000.00`,
      `holding | ${CEDAR} | ${II} | 2000000.00`,
      `holding | ${BIRCH} | ${II} | 1000000.00`,
    ]);
    const several = readSheets(drawnSheet('Data', twoEach(corner)));
    expect(records(several, 'company', 'vehicle', 'cost', 'value')).toEqual(HOLDINGS);
  });

  it('are the rows and then the names where neither has a form', () => {
    const drawn = drawnSheet(
      'Data',
      twoEach('Company / Vehicle', ['Cedar', 'Birch'], ['SB One', 'SB Two']),
    );
    expect(records(readSheets(drawn), 'company', 'vehicle', 'cost')).toEqual([
      'holding | Cedar | SB One | 9000000.00',
      'holding | Birch | SB One | 5000000.00',
      'holding | Cedar | SB Two | 2000000.00',
      'holding | Birch | SB Two | 1000000.00',
    ]);
  });
});

describe('names under a word that is not theirs', () => {
  it('are the vehicles where companies stand across, and it is said', () => {
    const reading = readSheets(
      drawnSheet('Data', twoEach('Company', ['SB One', 'SB Two'], [CEDAR, BIRCH])),
    );
    expect(records(reading, 'company', 'vehicle', 'cost')).toEqual([
      `holding | ${CEDAR} | SB One | 9000000.00`,
      `holding | ${CEDAR} | SB Two | 5000000.00`,
      `holding | ${BIRCH} | SB One | 2000000.00`,
      `holding | ${BIRCH} | SB Two | 1000000.00`,
    ]);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'Column A, "Company", is read as the vehicle. Check that this is right.',
    );
  });
});

describe('a word in the corner that says what the rows are', () => {
  it('stays theirs where they are what it says', () => {
    const funds = ['Example Ridgeline Buyout IV', 'Mock Alder Growth Fund III'] as const;
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Fund commitments as of September 30, 2026 (USD)
        Fund | Sample Beach Primaries I | | Sample Beach Primaries II |
        | Commitment | NAV | Commitment | NAV
        ${funds[0]} | 20000000 | 11000000 | 10000000 | 5500000
        ${funds[1]} | 15000000 | 6000000 | 5000000 | 2000000
        `,
      ),
    );
    expect(records(reading, 'fund', 'vehicle', 'committed', 'value')).toEqual([
      `commitment | ${funds[0]} | Sample Beach Primaries I | 20000000.00 | 11000000.00`,
      `commitment | ${funds[1]} | Sample Beach Primaries I | 15000000.00 | 6000000.00`,
      `commitment | ${funds[0]} | Sample Beach Primaries II | 10000000.00 | 5500000.00`,
      `commitment | ${funds[1]} | Sample Beach Primaries II | 5000000.00 | 2000000.00`,
    ]);
  });

  it('is asked about where nothing tells which names it is over', () => {
    const drawn = drawnSheet('Data', twoEach('Vehicle', ['Cedar', 'Birch'], ['SB One', 'SB Two']));
    const open = readSheets(drawn);
    expect(open.rows).toEqual([]);
    expect(saidLines(sheetOf(open))).toEqual([
      'warning A2: "Vehicle" can be over column A or over the names beside it, "SB One" and "SB Two", and nothing says which, so nothing on this sheet is read. Say that it holds "Holdings", and that column A is the company or the vehicle.',
    ]);
    const told = (field: string): BookFileReading =>
      readSheets(drawn, [{ sheet: 'Data', use: true, kind: 'holding', columns: { A: field } }]);
    expect(records(told('company'), 'company', 'vehicle', 'cost')).toEqual([
      'holding | Cedar | SB One | 9000000.00',
      'holding | Birch | SB One | 5000000.00',
      'holding | Cedar | SB Two | 2000000.00',
      'holding | Birch | SB Two | 1000000.00',
    ]);
    expect(records(told('vehicle'), 'company', 'vehicle', 'cost')).toEqual([
      'holding | SB One | Cedar | 9000000.00',
      'holding | SB One | Birch | 5000000.00',
      'holding | SB Two | Cedar | 2000000.00',
      'holding | SB Two | Birch | 1000000.00',
    ]);
  });

  it('leaves a cut of the book what it is', () => {
    for (const [one, two] of [
      ['Buyout', 'Growth'],
      ['Current', 'Prior'],
    ] as const) {
      const reading = readSheets(
        drawnSheet('Data', twoEach('Vehicle', ['Cedar', 'Birch'], [one, two])),
      );
      expect(saidLines(sheetOf(reading)).join('\n'), one).toContain('adds the figures up');
    }
  });
});
