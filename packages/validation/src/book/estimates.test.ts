import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/* An estimate of a day to come beside the figure of the last one. Every name and number is made up. */

const read = (lines: string) =>
  readSheets([drawnSheet('Values', `${lines}\n`)], [], 'First look.xlsx');

describe('an estimate beside a figure', () => {
  it('is not read in its place because it is later', () => {
    const reading = read(`
First look at year end, $m
Company | Vehicle | Cost | FMV 30-Sep-26 | FMV 31-Dec-26 (est.)
Trial Cedar Holdings | Sample Beach Co-Invest I | 22.0 | 37.3 | 38.5
Sample Clinic Software | Sample Beach Co-Invest I | 25.0 | 17.2 | 14.0`);
    expect(rowLines(reading)[0]).toContain('value 37300000.00 D3');
    expect(rowLines(reading)[0]).toContain('asOf 2026-09-30');
    expect(saidLines(sheetOf(reading))).toEqual([
      'note E2: Column E, "FMV 31-Dec-26 (est.)", is not read: it is an estimate, and column D gives the figure of Sep 30, 2026.',
      'note: Amounts are read in millions, as the title in A1 says.',
    ]);
  });

  it.each(['Estimated NAV 31-Dec-26', 'NAV 31-Dec-26 (estimate)', 'NAV est. 31 Dec 2026'])(
    'is known as "%s", on either side',
    (estimate) => {
      for (const headings of [`NAV 30-Sep-26 | ${estimate}`, `${estimate} | NAV 30-Sep-26`]) {
        const lines = rowLines(
          read(`
Values ($m)
Fund | Vehicle | Commitment | ${headings}
Example Growth Partners III | Sample Beach Fund of Funds I | 25.0 | 17.1 | 17.1`),
        );
        expect(lines[0]).toContain('asOf 2026-09-30');
      }
    },
  );
});

describe('what stays as it is', () => {
  const valueIn = (headings: string): string | undefined =>
    columnLines(
      sheetOf(
        read(`
Values ($m)
Company | Vehicle | Cost | ${headings}
Trial Cedar Holdings | Sample Beach Co-Invest I | 22.0 | 37.3 | 38.5`),
      ),
    ).find((line) => line.endsWith(': value'));

  it.each([
    ['the later of two figures', 'FMV 30-Jun-26 | FMV 30-Sep-26', 'E FMV 30-Sep-26: value'],
    ['on the left too', 'FMV 30-Sep-26 | FMV 30-Jun-26', 'D FMV 30-Sep-26: value'],
    [
      'the later of two estimates',
      'FMV 30-Jun-26 (est.) | FMV 30-Sep-26 (est.)',
      'E FMV 30-Sep-26 (est.): value',
    ],
    [
      'a figure that is later than an estimate',
      'FMV 30-Jun-26 (est.) | FMV 30-Sep-26',
      'E FMV 30-Sep-26: value',
    ],
  ])('%s', (_, headings, line) => {
    expect(valueIn(headings)).toBe(line);
  });

  it('an estimate that has nothing beside it', () => {
    expect(
      rowLines(
        read(`
Values ($m)
Company | Vehicle | Cost | Estimated FMV 30-Sep-26
Trial Cedar Holdings | Sample Beach Co-Invest I | 22.0 | 37.3`),
      )[0],
    ).toContain('value 37300000.00 D3');
  });
});

describe('a figure of a time that has not begun', () => {
  const held = (heading: string): string => `
Company | Vehicle | Cost | ${heading}
Trial Cedar Holdings | Sample Beach Co-Invest I | 20000000 | 25000000
Demo Quartz Coatings | Sample Beach Co-Invest I | 12000000 | 15000000`;
  const promised = (heading: string): string => `
Fund | Vehicle | Commitment | ${heading}
Example Growth Partners V | Sample Beach Fund of Funds I | 18000000 | 4000000
Trial Buyout Fund VI | Sample Beach Fund of Funds I | 15000000 | 2000000`;
  const on = (lines: string, today?: string) =>
    readSheets([drawnSheet('List', `${lines}\n`)], [], 'Book.xlsx', today);

  it.each([
    held('Value 2027'),
    held('Value Q1 2027'),
    promised('NAV 2027'),
    promised('Paid in 2027'),
    promised('Unfunded 2027'),
    promised('To be called in 2027'),
    promised('Distributions 1H 2027 ($m)'),
  ])('is not read beside the others: %s', (lines) => {
    const reading = on(lines, '2026-12-23');
    const [, heading = ''] = /\| ([^|]*)\n/.exec(lines) ?? [];
    expect(saidLines(sheetOf(reading))).toContain(
      `note D1: Column D, "${heading}", is not read: its time has not come yet.`,
    );
    expect(reading.rows).toHaveLength(2);
    expect(rowLines(reading).join()).not.toMatch(/value|paidIn|unfunded|distributions/);
  });

  it.each([
    [held('Value 31 January 2027'), 'Jan 31, 2027'],
    [held('Value Q4 2026'), 'Dec 31, 2026'],
    [held('Value 2026'), 'Dec 31, 2026'],
    [promised('Undrawn at 31 December 2026'), 'Dec 31, 2026'],
  ])('asks for the day where it can be a report sent early: %s', (lines, day) => {
    const reading = on(lines, '2026-12-23');
    expect(sheetOf(reading).needs.map(({ reason }) => reason)).toEqual([
      `The heading in D1 says ${day}, which has not come yet. Which day are the figures of? If it is that one, give it here again.`,
    ]);
  });

  it.each([held('Value 2025'), held('Value 30 September 2026'), promised('NAV Q3 2026')])(
    'says nothing against what has ended: %s',
    (lines) => {
      const reading = on(lines, '2026-12-23');
      expect(sheetOf(reading).needs).toEqual([]);
      expect(rowLines(reading)[0]).toContain('value');
    },
  );

  it('is read where no day is given for today, or a person says what the column holds', () => {
    expect(rowLines(on(held('Value 2027')))[0]).toContain('value');
    const choices = [{ sheet: 'List', use: true, columns: { D: 'value' } }];
    const grid = drawnSheet('List', `${held('Value 2027')}\n`);
    const reading = readSheets([grid], choices, 'Book.xlsx', '2026-12-23');
    expect(rowLines(reading)[0]).toContain('value');
  });
});
