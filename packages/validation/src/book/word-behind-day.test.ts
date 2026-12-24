import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * One word behind a day over a column (decision 0041, D51): "30-Sep-26 flash", "unaudited",
 * "restated". It says something of that column, and the table is read. Every name is invented.
 */

const nav = (...headings: string[]): BookFileReading =>
  readSheets(
    drawnSheet(
      'NAV',
      `
      Sample Lagoon Programme II: NAV by underlying fund ($000)
      Fund | ${headings.join(' | ')}
      Example Northgate Buyout VII | ${headings.map((_one, i) => `${31 + i},240`).join(' | ')}
      Mock Alder Europe Fund V | ${headings.map((_one, i) => `${18 + i},410`).join(' | ')}
      Total | ${headings.map((_one, i) => `${49 + 2 * i},650`).join(' | ')}
      `,
    ),
  );
const daysOf = ({ rows }: BookFileReading): string[] => [
  ...new Set(rows.map(({ values }) => values.asOf ?? 'none')),
];
const about = (reading: BookFileReading, letter: string): string[] =>
  saidLines(sheetOf(reading)).filter((line) => line.includes(`Column ${letter}`));

const DAYS = ['31-Dec-25', '31-Mar-26', '30-Jun-26'];
const READ = ['2025-12-31', '2026-03-31', '2026-06-30'];

describe('a word behind the day over a column', () => {
  it('leaves an estimate out and reads the others', () => {
    for (const heading of [
      '30-Sep-26 flash',
      'Flash 30-Sep-26',
      '30-Sep-26 (flash)',
      '30 Sep 2026 flash estimate',
      'Q3 2026 flash NAV',
      '30-Sep-26 est.',
    ]) {
      const reading = nav(...DAYS, heading);
      expect(daysOf(reading), heading).toEqual(READ);
      expect(reading.rows, heading).toHaveLength(6);
      expect(about(reading, 'E'), heading).toEqual([
        `note E2: Column E, "${heading}", is not read: it is an estimate, not a figure on record.`,
      ]);
    }
  });

  it('says how far a figure is and reads it', () => {
    for (const word of [
      'unaudited',
      'audited',
      'restated',
      'final',
      'preliminary',
      'prelim',
      'as reported',
    ])
      expect(daysOf(nav(...DAYS, `30-Sep-26 ${word}`)), word).toEqual([...READ, '2026-09-30']);
    expect(about(nav(...DAYS, '30-Sep-26 unaudited'), 'E')).toEqual([]);
    expect(about(nav(...DAYS, '30-Sep-26 preliminary'), 'E')).toEqual([
      'note E2: Column E, "30-Sep-26 preliminary", is read like the others, and says that its figures are not final.',
    ]);
  });

  it('leaves a column out that nobody can tell, with the word in the reason', () => {
    for (const word of ['v2', 'KB', 'pre-roll']) {
      const reading = nav(...DAYS, `30-Sep-26 ${word}`);
      expect(daysOf(reading), word).toEqual(READ);
      expect(about(reading, 'E'), word).toEqual([
        `note E2: Column E, "30-Sep-26 ${word}", is not read: what "${word}" says of the figures under it is not known.`,
      ]);
    }
  });

  it('is so in a list with a value for each of several days', () => {
    const reading = readSheets(
      drawnSheet(
        'FMV',
        `
        Company | Vehicle | FMV 31-Dec-25 | FMV 30-Jun-26 | FMV 30-Sep-26 flash
        Trial Cedar Holdings | Sample Beach Co-Invest I | 21,000,000 | 22,000,000 | 23,000,000
        Trial Oak Systems | Sample Beach Co-Invest I | 11,000,000 | 12,000,000 | 13,000,000
        `,
      ),
    );
    expect(daysOf(reading)).toEqual(['2025-12-31', '2026-06-30']);
    expect(reading.rows).toHaveLength(4);
  });
});

describe('what is no word behind a day', () => {
  it('is a name over a column, with "flash" in it', () => {
    const reading = readSheets(
      drawnSheet(
        'Flows',
        `
        Payments by deal, USD
        Date | Trial Flash Foods | Mock Larch Aerospace
        2024-03-15 | -22,000,000 |
        2024-07-30 | | -28,000,000
        2026-02-08 | 2,600,000 |
        `,
      ),
    );
    expect(reading.rows.map(({ values }) => values.company)).toEqual([
      'Trial Flash Foods',
      'Trial Flash Foods',
      'Mock Larch Aerospace',
    ]);
  });

  it('is a name beside each day', () => {
    const reading = readSheets(
      drawnSheet(
        'Marks',
        `
        Sample Beach Co-Invest I: fair value (USD)
        As of | Trial Cedar Holdings | Trial Oak Systems
        2025-12-31 | 21,000,000 | 11,000,000
        2026-06-30 | 22,000,000 | 12,000,000
        `,
      ),
    );
    expect(reading.rows).toHaveLength(4);
  });
});
