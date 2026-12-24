import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets } from './fixtures.js';

/* Groups over the headings that say when, or which of two. Every name is made up. */

const read = (lines: string): string[] =>
  readSheets([drawnSheet('Figures', `\n${lines.trim()}\n`)]).rows.map(({ values }) =>
    ['periodEnd', 'revenueLtm', 'ebitdaLtm', 'ev', 'netDebt']
      .map((key) => values[key] ?? 'none')
      .join(' '),
  );

describe('figures at entry beside those of a day', () => {
  it.each(['At entry', 'At acquisition', 'Entry', 'On entry'])('"%s" is not the day', (entry) => {
    expect(
      read(`
Then and now
USD millions
 | ${entry} | | | At 30-Sep-26 | |
Company | EV | LTM EBITDA | Net debt | EV | LTM EBITDA | Net debt
Trial Cedar Holdings | 479.7 | 35.8 | 220.9 | 698.9 | 48.2 | 261.3`),
    ).toEqual(['2026-09-30 none 48200000.00 698900000.00 261300000.00']);
  });

  it('is so with today in front', () => {
    expect(
      read(`
 | At 30-Sep-26 | | | At entry | |
Company | EV | LTM EBITDA | Net debt | EV | LTM EBITDA | Net debt
Trial Cedar Holdings | 698.9 | 48.2 | 261.3 | 479.7 | 35.8 | 220.9`),
    ).toEqual(['2026-09-30 none 48.20 698.90 261.30']);
  });

  it('does not make headings of a row of days', () => {
    expect(
      readSheets([
        drawnSheet(
          'Companies',
          `
Company | Trial Cedar Holdings | Sample Clinic Software
Entry | 2021-03-15 | 2022-06-01
Cost ($m) | 12.0 | 15.0
Fair value 30-Sep-26 ($m) | 29.4 | 33.0
`,
        ),
      ]).sheets[0]?.headerRow,
    ).not.toBe(2);
  });
});

describe('actual beside budget', () => {
  it('is the figure on record, under each heading of its own', () => {
    expect(
      read(`
Actual against budget, last twelve months to 30-Sep-26 ($m)
 | Revenue | | | EBITDA | | |
Company | Actual | Budget | Var. | Actual | Budget | Var. | Rating
Trial Cedar Holdings | 201.0 | 198.6 | 1.2% | 48.2 | 47.0 | 2.6% | Green
Sample Clinic Software | 312.4 | 327.5 | -4.6% | 39.7 | 46.0 | -13.7% | Red`),
    ).toEqual([
      '2026-09-30 201000000.00 48200000.00 none none',
      '2026-09-30 312400000.00 39700000.00 none none',
    ]);
  });

  it.each([
    'Revenue actual | Revenue budget | EBITDA actual | EBITDA budget',
    'Actual revenue | Budget revenue | Actual EBITDA | Budget EBITDA',
    'Revenue (actual) | Revenue (budget) | EBITDA (actual) | EBITDA (budget)',
    'Revenue today | Revenue plan | EBITDA today | EBITDA plan',
  ])('is so in "%s"', (headings) => {
    expect(
      read(`
Last twelve months to 30-Sep-26 ($m)
Company | ${headings}
Trial Cedar Holdings | 201.0 | 198.6 | 48.2 | 47.0
Sample Clinic Software | 312.4 | 327.5 | 39.7 | 46.0`),
    ).toEqual([
      '2026-09-30 201000000.00 48200000.00 none none',
      '2026-09-30 312400000.00 39700000.00 none none',
    ]);
  });
});
