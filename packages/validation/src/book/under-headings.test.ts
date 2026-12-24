import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import { standsOverFigures } from './under-headings.js';

/* Every name is made up. */

const STATEMENT = `
Account | Demo Headland Fund of Funds II, operating USD
Period | 1 Jul 2026 to 30 Sep 2026

Booked | Value date | Details | Debit | Credit | Balance
2026-07-01 | 2026-07-01 | OPENING BALANCE | | | 2,114,305.18
2026-07-14 | 2026-07-14 | TRIAL MARRAM BUYOUT FUND VI CALL 9 | 1,250,000.00 | | 864,305.18
2026-08-12 | 2026-08-12 | DEMO SALTMARSH MID-MARKET IV DIST 4 | | 2,350,000.00 | 3,214,305.18
2026-08-31 | 2026-08-31 | INTEREST | | 3,911.42 | 3,218,216.60
2026-09-08 | 2026-09-08 | MOCK LAPWING GROWTH III CALL 6 | 800,000.00 | | 2,418,216.60
2026-09-30 | 2026-09-30 | CLOSING BALANCE | | | 2,418,171.60
`;

describe('a bank statement under two labels', () => {
  it('is left out as the bank statement it is, and is no page of labels', () => {
    const reading = readSheets(drawnSheet('Statement', STATEMENT), [], 'Operating account Q3.xlsx');
    expect(rowLines(reading)).toEqual([]);
    const said = saidLines(sheetOf(reading)).join('\n');
    expect(said).not.toContain('a page with a label on each row');
    expect(said).toContain('bank');
  });
});

describe('what stands under a row of words', () => {
  const at = (text: string, row: number): boolean => {
    const [grid] = [drawnSheet('Sheet1', `\n${text}\n`)].flat();
    return grid !== undefined && standsOverFigures(grid, row);
  };

  it.each([
    ['days and figures', STATEMENT.trim(), 3, true],
    [
      'figures, under labels that no list knows',
      'Run by | Sample Team\nEntry | Booked | Moved | Left\nA | 2026-07-01 | 12 | 40\nB | 2026-07-02 | 14 | 26',
      1,
      true,
    ],
    [
      'other labels and their values, two on each row',
      'Fund | Example Growth Partners IV | Vehicle | Sample Beach Fund of Funds I\nCommitment | 25,000,000 | NAV | 18,000,000\nCalled | 12,000,000 | As of | 2026-09-30',
      0,
      false,
    ],
    [
      'other labels, though a table with figures stands under them all',
      'Manager | Trial Northgate Capital | Our vehicle | Demo Lakeshore SMA\nVintage | 2021 | Commitment | 15,000,000\nFund size | 1,450,000,000 | Called | 10,900,000\n\nHoldings | Sector | Cost | Value\nSample Birch Pharma | Healthcare | 140 | 171\nTrial Elm Components | Industrials | 95 | 95\nDemo Rowan Retail | Consumer | 120 | 61',
      0,
      false,
    ],
    [
      'one line, which can be all that is known of one thing',
      'Fund | Vintage | Commitment | NAV\nExample Growth Partners IV | 2021 | 25,000,000 | 18,000,000',
      0,
      false,
    ],
    [
      'words alone',
      'Topic | Said by | Answer | Open\nFees | Sample Team | Yes | No\nTerm | Demo Team | No | No',
      0,
      false,
    ],
  ])('is %s', (_, text, row, stands) => {
    expect(at(text, row)).toBe(stands);
  });
});
