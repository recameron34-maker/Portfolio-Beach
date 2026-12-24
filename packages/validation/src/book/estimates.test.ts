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
