import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* A base case beside how things stand. Every name is made up. */

const read = (lines: string): { rows: string[]; now: string[] } => {
  const reading = readSheets([drawnSheet('Underwriting', `\n${lines.trim()}\n`)]);
  return {
    rows: reading.rows.map(({ values }) =>
      ['plannedExit', 'moic', 'irr'].map((key) => values[key] ?? 'none').join(' '),
    ),
    now: saidLines(sheetOf(reading)).flatMap(
      (line) => /Column (\w), .*it is how things stand now/.exec(line)?.[1] ?? [],
    ),
  };
};

describe('what is so today beside what was approved', () => {
  it('is left out where it has a group of its own', () => {
    expect(
      read(`
Underwriting against actual
 | | Case approved by the committee | | | Where we are now | |
Company | Case date | Exit | MOIC | IRR | Exit expected | MOIC | IRR
Trial Cedar Holdings | 2021-02-24 | 2026-03-31 | 2.4x | 19.5% | 2027-12-31 | 1.70x | 11.6%
Sample Clinic Software | 2021-10-13 | 2026-12-31 | 2.2x | 17.0% | tbc | 0.69x | -7.3%`),
    ).toEqual({ rows: ['2026-03-31 2.4 0.195', '2026-12-31 2.2 0.17'], now: ['F', 'G', 'H'] });
  });

  it.each([
    ['Exit | MOIC | IRR', 'Exit now | MOIC now | IRR now'],
    ['Exit | MOIC | IRR', 'Current exit | Current MOIC | Current IRR'],
    ['Planned exit | MOIC | IRR', 'Expected exit today | Actual MOIC | Actual IRR'],
    ['Exit | MOIC | IRR', 'Latest exit | Latest MOIC | Latest IRR'],
  ])('is left out in "%s | %s"', (approved, now) => {
    expect(
      read(`
Company | Case date | ${approved} | ${now}
Trial Cedar Holdings | 2021-02-24 | 2026-03-31 | 2.4x | 19.5% | 2027-12-31 | 1.70x | 11.6%`),
    ).toEqual({ rows: ['2026-03-31 2.4 0.195'], now: ['F', 'G', 'H'] });
  });
});

describe('a base case stays as it is', () => {
  it.each([
    'Exit | MOIC | IRR',
    'Planned exit | Gross MOIC | Gross IRR',
    'Expected exit | MOIC | IRR',
    'Exit date | Base case MOIC | Base case IRR',
    'Planned exit | Underwritten MOIC | Underwritten IRR',
    'Planned exit | Current underwritten MOIC | Current underwritten IRR',
    'Exit | Target MOIC | Target IRR',
  ])('with "%s"', (headings) => {
    expect(
      read(`
Company | Case date | Exit multiple | ${headings}
Trial Cedar Holdings | 2021-02-24 | 13.0x | 2026-03-31 | 2.4x | 19.5%`),
    ).toEqual({ rows: ['2026-03-31 2.4 0.195'], now: [] });
  });
});
