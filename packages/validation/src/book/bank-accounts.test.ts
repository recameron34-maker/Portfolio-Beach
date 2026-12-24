import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/*
 * The account of a bank, a cash book and a credit line give a balance for each day, as the capital
 * account with a fund does (decision 0041, D51). The balance became the value of a company called
 * "Bank" or "Subscription line". What goes in and out of them, and the words around, tell them apart
 * (other-list-words.ts), and else the amounts do (bank-lines.ts).
 */

const read = (
  name: string,
  lines: string,
  file = 'Book.xlsx',
  choices: BookChoices['sheets'] = [],
): ReturnType<typeof sheetOf> => sheetOf(readSheets([drawnSheet(name, lines)], choices, file));
/** What is said of one, with the words and the headings it is known by. */
const KNOWN = /^note(?: [A-Z]+\d+)?: By .+ this is .+ (?:bank account|loan|interest)/;

describe('a bank account or a loan with a balance for each day', () => {
  it.each([
    [
      'Bank statement 2026-09',
      `
      Date       | Description              | Debit      | Credit     | Balance
      2026-09-01 | Opening balance          |            |            | 2,410,220.14
      2026-09-04 | WIRE OUT SAMPLE CAPITAL  | 361,875.00 |            | 2,048,345.14
      2026-09-15 | WIRE IN TRIAL CEDAR      |            | 839,806.80 | 2,888,151.94
      `,
    ],
    [
      'Cash book',
      `
      Sample Beach Co-Invest II, L.P. - cash book, operating account (USD)
      Date       | Paid to / received from | For             | Money in   | Money out  | Balance
      2026-01-01 |                         | Opening balance |            |            | 1410220.14
      2026-01-12 | Sample National Bank    | Sub line draw   | 4000000.00 |            | 5410220.14
      2026-01-28 | Sample Capital LLC      | Management fee  |            | 361875.00  | 5048345.14
      `,
    ],
    [
      'Sub line',
      `
      Subscription line - Sample Beach Co-Invest II, L.P.
      Date       | Draw    | Repayment | Balance | Purpose      | Rate set | Interest paid
      2025-06-10 | 6000000 |           | 6000000 | Bridge Cedar | 6.31%    |
      2025-08-29 |         | 6000000   | 0       | From call 5  |          | 84133.33
      `,
    ],
    [
      'Interest',
      `
      Sample Beach Co-Invest II, L.P. - interest on the subscription line, Q3 2026 (USD)
      From       | To         | Days | Balance   | Rate  | Interest
      2026-07-01 | 2026-07-22 | 21   | 4,000,000 | 6.35% | 14,817
      2026-07-22 | 2026-08-19 | 28   | 6,000,000 | 6.35% | 29,633
      `,
    ],
    [
      'Sheet1',
      `
      Value date   | Withdrawals | Deposits   | Balance
      2026-09-04   | 361,875.00  |            | 2,048,345.14
      2026-09-15   |             | 839,806.80 | 2,888,151.94
      `,
    ],
    [
      'RCF',
      `
      Revolving credit facility
      Quarter end | Drawn balance | Undrawn    | Balance
      2026-06-30  | 4,000,000     | 21,000,000 | 4,000,000
      2026-09-30  | 6,000,000     | 19,000,000 | 6,000,000
      `,
    ],
    [
      'Operating account',
      `
      Date       | Balance
      2026-08-31 | 2,410,220
      2026-09-30 | 2,852,107
      `,
    ],
  ])('is no capital account: %s', (name, lines) => {
    const sheet = read(name, lines);
    expect(sheet).toMatchObject({ use: false, needs: [] });
    expect(saidLines(sheet)[0]).toMatch(KNOWN);
  });

  it('is read once a person says that it is an account with a fund', () => {
    const lines = '\nDate | Debit | Credit | Balance\n2026-09-04 | 5,000,000 | | 5,000,000\n';
    const sheet = read('Sheet1', lines, 'Book.xlsx', [
      { sheet: 'Sheet1', use: true, kind: 'statement' },
    ]);
    expect(sheet).toMatchObject({ use: true, kind: 'statement' });
  });
});

describe('an account with a fund', () => {
  it.each([
    [
      'with debits and credits, under words that say so',
      `
      Example Growth Partners III, L.P.: capital account of Sample Beach Fund of Funds V
      Date       | Description  | Debit     | Credit    | Balance
      2026-06-30 | Capital call |           | 1,200,000 | 16,200,000
      2026-09-30 | Distribution | 250,000   |           | 15,950,000
      `,
    ],
    [
      'with debits and credits, under its name',
      `
      Example Growth Partners III, L.P.: transactions
      Date       | Description  | Debit     | Credit    | Balance
      2026-06-30 | Capital call |           | 1,200,000 | 16,200,000
      2026-09-30 | Distribution | 250,000   |           | 15,950,000
      `,
    ],
    [
      'with its own words for what moved',
      `
      Example Growth Partners III
      Date       | Contributions | Distributions | Balance
      2026-06-30 | 1,200,000     | 0             | 16,200,000
      2026-09-30 | 800,000       | 250,000       | 16,750,000
      `,
    ],
    [
      'with a balance alone',
      `
      Example Growth Partners III
      Quarter end | Balance
      2026-06-30  | 16,200,000
      2026-09-30  | 16,750,000
      `,
    ],
    [
      'that is lent to and called a credit fund',
      `
      Example Credit Partners III
      Quarter end | Paid in    | Closing balance
      2026-06-30  | 15,000,000 | 16,200,000
      2026-09-30  | 15,000,000 | 16,750,000
      `,
    ],
  ])('stays one %s', (_, lines) => {
    const sheet = read('Sheet1', lines);
    expect(sheet).toMatchObject({ use: true, kind: 'statement' });
  });

  it('stays one in a list of the balances of several', () => {
    const sheet = read(
      'Balances',
      `
      Fund                        | As of      | Balance
      Example Growth Partners III | 2026-09-30 | 16,750,000
      Sample Buyout Fund V        | 2026-09-30 | 9,400,000
      `,
    );
    expect(sheet.use).toBe(true);
    expect(sheet.columns.map(({ field }) => field)).toContain('fund');
  });
});
