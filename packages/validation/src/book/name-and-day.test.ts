import { describe, expect, it } from 'vitest';
import { nameApart } from './beside-name.js';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/*
 * A name and the day beside it on one line (decision 0041, D51). The word before a day was looked
 * for anywhere in the line, so "Valuation at 30-Sep-26" was cut inside its first word, and four
 * quarters and a holding went on record under a company called "Valu".
 */

describe('a line with a name and a day', () => {
  it.each([
    ['Trial Federation at 30-Sep-26', 'Trial Federation'],
    ['Trial Platform as of 30 September 2026', 'Trial Platform'],
    ['Sample Catalyst Partners at 30 June 2026', 'Sample Catalyst Partners'],
    ['Trial Cedar Labs, twelve months to 30 September 2026', 'Trial Cedar Labs'],
    ['Trial Cedar Labs, 12 months ended 30 September 2026', 'Trial Cedar Labs'],
    ['Trial Route 12 as of 30 September 2026', 'Trial Route 12'],
    ['Example Forest Fund II for the quarter ended June 30, 2026', 'Example Forest Fund II'],
  ])('is parted between its words: %s', (line, name) => {
    expect(nameApart(line)).toMatchObject({ name, isNobody: false });
  });

  it('names nobody where the words before the day say what the figures are', () => {
    expect(nameApart('Valuation at 30-Sep-26').isNobody).toBe(true);
  });
});

describe('a page of a company with two blocks beside each other', () => {
  const page = (left: string, right: string): ReturnType<typeof readSheets> =>
    readSheets(
      [
        drawnSheet(
          'Alder',
          `
          Sample Alder Software
          Software for property managers

          ${left}         |                            | | ${right}         |
          Vehicle         | Sample Beach Co-Invest II  | | Fair value       | 37,300,000
          Sponsor         | Example Ridge Partners     | | Previous quarter | 35,100,000
          Investment date | 15-Mar-21                  | | MOIC             | 1.7x
          Commitment      | 25,000,000                 | | Gross IRR        | 11.6%
          Invested        | 22,000,000                 | | Method           | Market multiple

          Financials ($m) | FY24  | FY25  | LTM Sep-26
          Revenue         | 166.9 | 184.3 | 201.0
          EBITDA          | 37.4  | 43.0  | 48.2
          Net debt        | 289.5 | 274.6 | 261.3
          `,
        ),
      ],
      [],
      'Tear sheet Alder.xlsx',
    );

  it.each([
    ['Investment', 'Valuation at 30-Sep-26'],
    ['Position', 'Value at 30 September 2026'],
    ['Company', 'Mark as of 30-Sep-26'],
  ])('is of the company in its title, with "%s" and "%s" over the blocks', (left, right) => {
    const reading = page(left, right);
    const all = rowLines(reading).join('\n');
    expect(all).toContain('company Sample Alder Software');
    expect(all).not.toMatch(/company (?!Sample Alder Software)/);
    expect(rowLines(reading, sheetOf(reading).name)[0]).toContain('value 37300000.00');
  });

  it('keeps the name that a label gives, with a day behind it', () => {
    const reading = readSheets([
      drawnSheet(
        'Results',
        `
        Company | Trial Cedar Labs at 30 September 2026
        $m
                | Revenue LTM | EBITDA LTM
        Actual  | 96.4        | 11.3
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([expect.stringContaining('company Trial Cedar Labs,')]);
    expect(saidLines(sheetOf(reading)).join('\n')).not.toContain('Actual"');
  });
});
