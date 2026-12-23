import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';

/* The two ends of an account's period, and accounts whose statement is not in. All made up. */

const read = (lines: string, tab = 'Sheet1', fileName = 'Roll forward.xlsx') =>
  readSheets([drawnSheet(tab, `${lines}\n`)], [], fileName);

describe('the balance an account began with', () => {
  it('is the earlier of two values on either side of what moved', () => {
    const reading = read(
      `
Sample Beach Fund of Funds IV: NAV roll forward, Q3 2026
USD 000s

Fund | NAV 30-Jun-26 | Contributions | Distributions | Gain / (loss) | NAV 30-Sep-26 | Return
Example Growth Partners VI | 17,020 | 0 | (2,100) | 1,280 | 16,200 | 7.5%
Mock Harbor Buyout IV | 8,650 | 0 | (410) | (140) | 8,100 | (1.6%)`,
    );
    const sheet = sheetOf(reading);
    expect(sheet.kind).toBe('statement');
    expect(columnLines(sheet)).toEqual(
      expect.arrayContaining(['B NAV 30-Jun-26: opening', 'F NAV 30-Sep-26: value']),
    );
    expect(rowLines(reading)[0]).toContain('opening 17020000.00');
    expect(rowLines(reading)[0]).toContain('value 16200000.00');
  });

  it('is so without the gain, with the newest first, and for whole years', () => {
    expect(
      columnLines(
        sheetOf(
          read(`
Fund | NAV Sep-26 ($) | Distributions | Contributions | NAV Jun-26 ($)
Example Growth Partners VI | 16,200,000 | 2,100,000 | 0 | 17,020,000
Mock Harbor Buyout IV | 8,100,000 | 410,000 | 100,000 | 8,650,000`),
        ),
      ),
    ).toEqual([
      'A Fund: fund',
      'B NAV Sep-26 ($): value',
      'C Distributions: distributionsInPeriod',
      'D Contributions: contributionsInPeriod',
      'E NAV Jun-26 ($): opening',
    ]);
    expect(
      columnLines(
        sheetOf(
          read(`
Fund | NAV 2024 ($) | Contributions | Distributions | Net gain | NAV 2025 ($)
Example Growth Partners VI | 16,200,000 | 2,100,000 | 0 | 1,000,000 | 19,300,000
Mock Harbor Buyout IV | 8,100,000 | 410,000 | 100,000 | 500,000 | 8,910,000`),
        ),
      ),
    ).toEqual(expect.arrayContaining(['B NAV 2024 ($): opening', 'F NAV 2025 ($): value']));
  });

  it('is proved by the rows where both stand on one side', () => {
    const lines = columnLines(
      sheetOf(
        read(`
Fund | NAV 30-Jun-26 | NAV 30-Sep-26 | Contributions | Distributions | Gain
Example Growth Partners VI | 17,020,000 | 16,200,000 | 0 | 2,100,000 | 1,280,000
Mock Harbor Buyout IV | 8,650,000 | 8,100,000 | 0 | 410,000 | (140,000)`),
      ),
    );
    expect(lines).toEqual(
      expect.arrayContaining(['B NAV 30-Jun-26: opening', 'C NAV 30-Sep-26: value']),
    );
  });

  it('is none where the rows say otherwise, or nothing moved', () => {
    expect(
      columnLines(
        sheetOf(
          read(`
Fund | NAV 31-Dec-24 | NAV 30-Sep-26 | Contributions | Distributions | Gain
Example Growth Partners VI | 17,020,000 | 16,200,000 | 0 | 100,000 | 280,000
Mock Harbor Buyout IV | 8,650,000 | 8,100,000 | 0 | 110,000 | 140,000`),
        ),
      ),
    ).toContain('B NAV 31-Dec-24: none');
    // Two values without what moved between them are two values.
    expect(
      rowLines(
        read(`
Fund | Vehicle | NAV 30-Jun-26 | NAV 30-Sep-26 | Change
Example Growth Partners VI | Sample Beach Fund of Funds IV | 17,020,000 | 16,200,000 | -820,000`),
      ).join(),
    ).not.toContain('opening');
  });
});

describe('what moved between the two balances', () => {
  it('has other names in a list of investments', () => {
    const reading = read(`
Value changes in the quarter ($)
Company | Vehicle | Value 30-Jun-26 | Invested | Proceeds | Revaluation | Value 30-Sep-26
Trial Cedar Holdings | Sample Beach Co-Invest I | 31,000,000 | 400,000 | 0 | 2,400,000 | 33,800,000
Sample Clinic Software | Sample Beach Co-Invest I | 58,200,000 | 0 | 2,500,000 | 5,700,000 | 61,400,000`);
    const sheet = sheetOf(reading);
    expect(sheet.kind).toBe('statement');
    expect(rowLines(reading)[0]).toContain('contributionsInPeriod 400000.00 D3');
    expect(rowLines(reading)[1]).toContain('distributionsInPeriod 2500000.00 E4');
    expect(rowLines(reading)[1]).toContain('gainInPeriod 5700000.00 F4');
    expect(rowLines(reading).join()).not.toContain('paidIn');
    // The rows add up, so there is nothing to check.
    expect(sheet.confidence).toBe('sure');
    expect(saidLines(sheet)).toEqual([]);
  });

  it('is to be checked where the rows do not add up', () => {
    const lines = saidLines(
      sheetOf(
        read(`
Value changes in the quarter ($)
Company | Vehicle | Value 30-Jun-26 | Invested | Proceeds | Value 30-Sep-26
Trial Cedar Holdings | Sample Beach Co-Invest I | 31,000,000 | 400,000 | 0 | 33,800,000`),
      ),
    );
    expect(lines).toEqual([
      'warning D2: Column D, "Invested", is read as the contributions in the period. Check that this is right.',
    ]);
  });

  it('has them beside "Opening" and "Closing" as well', () => {
    const lines = columnLines(
      sheetOf(
        read(`
Investment | Opening fair value | Purchases | Distributions | Realized gain | Unrealized gain (loss) | Closing fair value
Trial Cedar Holdings | 28,800 | - | - | - | 600 | 29,400
Sample Clinic Software | 31,000 | 400 | - | - | 2,400 | 33,800`),
      ),
    );
    expect(lines).toContain('C Purchases: contributionsInPeriod');
  });

  it('keeps its own sense in a list of holdings', () => {
    const lines = rowLines(
      read(`
Holdings at 30 September 2026 ($)
Company | Vehicle | Invested | Realized | Value
Trial Cedar Holdings | Sample Beach Co-Invest I | 31,000,000 | 400,000 | 33,800,000`),
    );
    expect(lines[0]).toContain('paidIn 31000000.00');
    expect(lines[0]).toContain('distributions 400000.00');
  });
});

describe('a list of the statements of a quarter', () => {
  const tracker = `
Capital account statements for the period end 30-Sep-26

Fund | Vehicle | Ccy | In? | Date received | NAV per statement | Prior quarter NAV | Change | Comment
Example Growth Partners VI | Sample Beach Fund of Funds IV | USD | Y | 2026-11-10 | 16,200,000 | 17,020,000 | -4.8% |
Trial Northgate Buyout IV | Sample Beach Fund of Funds IV | USD | N | | | 8,650,000 | | Promised for 5 December
Mock Harbor Buyout V | Demo Pension SMA | EUR | Y | 2026-11-24 | 12,200,000 | 11,400,000 | 7.0% | Waiting for a reply`;

  it('gives the closing balance of those that are in', () => {
    const reading = read(tracker, 'Tracker');
    expect(rowLines(reading)).toEqual([
      expect.stringContaining('value 16200000.00 F4'),
      expect.stringContaining('value 12200000.00 F6'),
    ]);
    expect(rowLines(reading)[1]).toContain('EUR');
    expect(skippedLines(sheetOf(reading))).toContain(
      '5: It has the balance the account began with and none for its end, so the statement of the period is not in yet.',
    );
  });

  it('keeps an account with anything of the period, or without a column for its end', () => {
    expect(
      rowLines(
        read(`
Statements at 30-Sep-26 (USD)
Fund | Opening NAV | Contributions in the period | Closing NAV
Example Growth Partners VI | 17,020,000 | 500,000 | 16,200,000
Mock Harbor Buyout IV | 8,650,000 | 250,000 |`),
      ),
    ).toHaveLength(2);
    expect(
      rowLines(
        read(`
Statements at 30-Sep-26 (USD)
Fund | Opening NAV | Unfunded
Example Growth Partners VI | 17,020,000 | 500,000
Mock Harbor Buyout IV | 8,650,000 | 250,000`),
      ),
    ).toHaveLength(2);
  });
});

it('says nothing new of a plain statement', () => {
  const reading = read(`
Capital account statement at 30-Sep-26 (USD)
Fund | Opening balance | Contributions | Distributions | Net gain | Closing balance
Example Growth Partners VI | 17,020,000 | 0 | 2,100,000 | 1,280,000 | 16,200,000`);
  expect(saidLines(sheetOf(reading))).toEqual([]);
  expect(rowLines(reading)).toHaveLength(1);
});
