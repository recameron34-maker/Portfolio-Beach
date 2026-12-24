import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookGrid } from './reading.js';

/*
 * How a purchase is paid for, and figures that are only growth, are no records (decision 0041,
 * D51). Every name and amount is made up.
 */

const IS_ONE = /comes from and where it goes/;

/** What is said of a sheet nothing is read of. */
function leftOut(grids: BookGrid[], fileName: string): string {
  const read = readSheets(grids, [], fileName);
  expect(read.rows).toHaveLength(0);
  return saidLines(sheetOf(read, grids[0]?.name ?? '')).join('\n');
}

describe('sources and uses', () => {
  it('leaves out the two halves side by side', () => {
    const said = leftOut(
      [
        drawnSheet(
          'Sources and uses',
          `
Sources and uses at closing, $m

Sources | $m | % | | Uses | $m | %
Example Northgate Buyout VII | 120.0 | 36.4% | | Purchase of shares | 245.0 | 74.2%
Co-investors | 45.0 | 13.6% | | Refinancing of net debt | 65.0 | 19.7%
Senior term loan | 140.0 | 42.4% | | Cash to balance sheet | 8.0 | 2.4%
Total | 330.0 | 100.0% | | Total | 330.0 | 100.0%
`,
        ),
      ],
      'IC pack.xlsx',
    );
    expect(said).toMatch(IS_ONE);
    expect(said).toContain('its headings "Sources" and "Uses"');
  });

  it('leaves out one half under the other', () => {
    const said = leftOut(
      [
        drawnSheet(
          'Financing',
          `
Sources of funds | $m | x EBITDA
Term loan B | 140.0 | 4.2x
Sponsor equity | 165.0 | 5.0x
Total | 330.0 | 10.0x

Uses of funds | $m | x EBITDA
Enterprise value | 310.0 | 9.4x
Cash | 8.0 | 0.2x
Total | 330.0 | 10.0x
`,
        ),
      ],
      'Project Avocet.xlsx',
    );
    expect(said).toMatch(IS_ONE);
    expect(said).toContain('"Sources of funds" in A1 and "Uses of funds" in A6');
  });

  it('leaves out a page with a label on each row', () => {
    const said = leftOut(
      [
        drawnSheet(
          'S&U',
          `
Demo Kestrel Components, sources and uses, $m
Sources
Senior term loan | 140.0
Sponsor equity | 165.0
Uses
Purchase of equity | 245.0
Cash to balance sheet | 8.0
Transaction fees | 12.0
`,
        ),
      ],
      'Project Avocet.xlsx',
    );
    expect(said).toMatch(IS_ONE);
  });

  it('knows one by its name alone, where nothing names whose the figures are', () => {
    const said = leftOut(
      [
        drawnSheet(
          'Sources and uses',
          `
Item | Amount ($m)
Senior debt | 140.0
Equity | 190.0
Purchase price | 310.0
Cash | 8.0
Fees | 12.0
`,
        ),
      ],
      'Deal pages.xlsx',
    );
    expect(said).toContain('the name of the sheet ("Sources and uses")');
  });

  it('leaves a list alone that says where its money went, or who brought a deal', () => {
    const read = readSheets([
      drawnSheet(
        'Data',
        `
Company | Vehicle | Use of proceeds | Cost ($m) | Value ($m) | As of
Example Indigo Software | Sample Harbour Co-Invest II | Growth capital | 24.0 | 40.8 | 2026-09-30
Demo Pearl Diagnostics | Sample Harbour Co-Invest II | Refinancing | 27.0 | 35.1 | 2026-09-30
`,
      ),
      drawnSheet(
        'Pipeline',
        `
Deal | Sponsor | Source | Use of proceeds | Stage
Project Avocet | Trial Meridian Partners | Bank | Buyout | IC
Project Fig | Example Northgate Capital | Sponsor | Growth | Screening
`,
      ),
    ]);
    expect(read.rows.map(({ kind }) => kind)).toEqual(['holding', 'holding', 'deal', 'deal']);
  });

  it("leaves a company's page alone that has cash and debt on it", () => {
    const read = readSheets([
      drawnSheet(
        'Balance sheet',
        `
Mock Ferry Logistics, 30 September 2026, $m
Cash | 8.0
Net debt | 65.0
LTM revenue | 182.0
LTM EBITDA | 33.0
`,
      ),
    ]);
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0]?.values).toMatchObject({ company: 'Mock Ferry Logistics' });
  });

  it('reads the figures of a company over its sources and uses, and none of theirs', () => {
    const read = readSheets([
      drawnSheet(
        'Deal page',
        `
Mock Ferry Logistics, 30 September 2026, $m
LTM revenue | 182.0
LTM EBITDA | 33.0
Net debt | 65.0
Sources
Term loan | 140.0
Uses
Purchase price | 310.0
`,
      ),
    ]);
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0]?.values).toMatchObject({ revenueLtm: '182000000.00' });
  });

  it('reads it when a person says what its rows are', () => {
    const read = readSheets(
      [
        drawnSheet(
          'Sources and uses',
          `
Item | Amount ($m)
Equity | 190.0
Cash | 8.0
Fees | 12.0
`,
        ),
      ],
      [{ sheet: 'Sources and uses', use: true, kind: 'quarter' }],
    );
    expect(sheetOf(read, 'Sources and uses').kind).toBe('quarter');
  });
});

describe('growth without the amounts', () => {
  it('is no company quarter, with remarks or without', () => {
    const said = leftOut(
      [
        drawnSheet(
          's12',
          `
Slide 12: growth over last year
Company | Revenue | EBITDA | Comment
Example Indigo Software | 14.4% | 26.0% | new product
Demo Pearl Diagnostics | 8.1% | 5.5% |
Sample Umber Packaging | 2.2% | -3.4% | volumes
`,
        ),
      ],
      'Review tables.xlsx',
    );
    expect(said).toContain('"Revenue" and "EBITDA" give percentages');
  });

  it('leaves the amounts beside it as they are', () => {
    const read = readSheets([
      drawnSheet(
        'Q3 2026',
        `
Company | LTM revenue ($m) | EBITDA | Comment
Example Indigo Software | 61.8 | 26.0% | new product
Demo Pearl Diagnostics | 40.2 | 5.5% |
`,
      ),
    ]);
    expect(read.rows).toHaveLength(2);
    expect(read.rows[0]?.values).toMatchObject({ revenueLtm: '61800000.00' });
  });

  it('leaves remarks alone that stand by themselves', () => {
    const read = readSheets([
      drawnSheet(
        'Q3 2026 updates',
        `
Company | Quarter | Commentary
Example Indigo Software | Q3 2026 | New product sold well.
Demo Pearl Diagnostics | Q3 2026 | Two sites opened.
`,
      ),
    ]);
    expect(read.rows.map(({ kind }) => kind)).toEqual(['quarter', 'quarter']);
  });
});
