import { describe, expect, it } from 'vitest';
import type { BookRow } from '@pb/contracts';
import { ControlTotals } from './control-totals.js';
import { drawnSheet, readSheets } from './fixtures.js';
import { readTotalsList } from './totals-list.js';

/* The list a person pastes: what their assistant says each sheet of the workbook adds up to. */

const FILE = [
  drawnSheet(
    'Holdings',
    `
    Company                 | Vehicle                   | Commitment | Paid in    | Value      | As of      | Currency
    Example Cedar Holdings  | Sample Beach Co-Invest I  | 13,000,000 | 12,000,000 | 15,000,000 | 2026-09-30 | USD
    Example Birch Group     | Sample Beach Co-Invest I  | 8,000,000  | 8,000,000  | 9,250,000  | 2026-09-30 | USD
    Example Willow Group    | Sample Beach Co-Invest II | 4,000,000  | 4,000,000  |            | 2026-09-30 | EUR
    `,
  ),
  drawnSheet(
    'Values',
    `
    Company                | Vehicle                  | As of      | NAV        | Currency
    Example Cedar Holdings | Sample Beach Co-Invest I | 2026-06-30 | 14,000,000 | USD
    Example Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 15,000,000 | USD
    `,
  ),
  drawnSheet(
    'Cash flows',
    `
    Company                | Vehicle                  | Date       | Type         | Amount     | Currency
    Example Cedar Holdings | Sample Beach Co-Invest I | 2021-03-15 | Contribution | 12,000,000 | USD
    Example Cedar Holdings | Sample Beach Co-Invest I | 2024-08-20 | Distribution | 3,000,000  | USD
    `,
  ),
  drawnSheet(
    'Notes',
    `
    Anything
    A line of words
    `,
  ),
];

const { sheets, rows } = readSheets(FILE);
const totals = new ControlTotals({
  sheets,
  rows: rows.map((row): BookRow => ({
    ...row,
    id: null,
    title: '',
    links: [],
    effect: 'new',
    changes: [],
    status: 'validated',
  })),
});

const read = (text: string): string[] =>
  readTotalsList(text, totals).given.map(
    ({ sheet, measure, currency, type, date, vehicle, given }) =>
      `${[sheet, measure, currency, type, date, vehicle].filter((word) => word !== undefined).join(' ')} = ${given}`,
  );
const unplaced = (text: string): string[] =>
  readTotalsList(text, totals).unplaced.map(({ line, why }) => `${line}: ${why}`);

const LINES = [
  'Holdings rows = 3',
  'Holdings committed USD = 21,000,000',
  'Holdings committed EUR = 4,000,000',
  'Holdings paidIn USD = 20,500,000',
  'Values rows = 2',
  'Values value USD = 29,000,000',
];

describe('a pasted list of totals', () => {
  it('is the table the instructions ask for, and takes what the source says', () => {
    const list = `
Here is the check of every sheet:

| Sheet | Column | Currency | Workbook | Source |
|---|---|---|---:|---:|
| **Holdings** | Rows |  | 3 | 3 |
| Holdings | Commitment | USD | 21,000,000 | 21,000,000 |
| Holdings | Commitment | EUR | 4,000,000 | 4,000,000 |
| Holdings | Paid in | USD | 20,000,000 | 20,500,000 |
| Values | Rows |  | 2 | 2 |
| Values | NAV | USD | 29,000,000 | 29,000,000 |
`;
    expect(read(list)).toEqual(LINES);
    expect(unplaced(list)).toEqual([]);
  });

  it('is the same table copied from the page, with a tab between two cells', () => {
    const list = [
      'Sheet\tColumn\tCurrency\tWorkbook\tSource\tDifference',
      'Holdings\tRows\t\t3\t3\t0',
      '\tCommitment\tUSD\t21,000,000\t21,000,000\t0',
      '\tCommitment\tEUR\t4,000,000\t4,000,000\t0',
      '\tPaid in\tUSD\t20,000,000\t20,500,000\t500,000',
      'Values\tRows\t\t2\t2\t0',
      '\tNAV\tUSD\t29,000,000\t29,000,000\t0',
    ].join('\n');
    expect(read(list)).toEqual(LINES);
  });

  it('is a file of comma separated values', () => {
    const list = [
      'Sheet,Column,Currency,Workbook,Source',
      'Holdings,Rows,,3,3',
      'Holdings,Commitment,USD,"21,000,000","21,000,000"',
      'Holdings,Commitment,EUR,4000000,4000000',
    ].join('\n');
    expect(read(list)).toEqual([...LINES.slice(0, 2), 'Holdings committed EUR = 4000000']);
  });

  it('can have a table for each sheet under its name', () => {
    const list = `
### 1. Holdings (3 rows)

| Column | In the workbook | Per source |
| --- | --- | --- |
| Commitment (USD) | $21,000,000 | $21,000,000 |
| Commitment (EUR) | EUR 4,000,000 | EUR 4,000,000 |
| Paid in, USD | 20,000,000 | 20,500,000 |

**Values: 2 rows**

| Column | In the workbook | Per source |
| --- | --- | --- |
| NAV | 29,000,000 | 29,000,000 |
`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = $21,000,000',
      'Holdings committed EUR = EUR 4,000,000',
      'Holdings paidIn USD = 20,500,000',
      'Values rows = 2',
      'Values value USD = 29,000,000',
    ]);
  });

  it('can have a column for each amount, and the rows in one of their own', () => {
    const list = `
| Sheet | Rows in source | Rows in workbook | Value (USD) | Paid in (USD) |
|---|---|---|---|---|
| Holdings | 4 | 3 | 24,250,000 | 20,000,000 |
| Values | 2 | 2 | 29,000,000 | n/a |
`;
    expect(read(list)).toEqual([
      'Holdings rows = 4',
      'Holdings value USD = 24,250,000',
      'Holdings paidIn USD = 20,000,000',
      'Values rows = 2',
      'Values value USD = 29,000,000',
    ]);
  });

  it('takes the only currency there is, a day, a vehicle and the type of a payment', () => {
    const list = `
| Sheet | Column | Date | Vehicle | Total |
|---|---|---|---|---|
| Values | NAV | 30 Sep 2026 | | 15,000,000 |
| Values | NAV | 2026-06-30 | Sample Beach Co-Invest I | 14m |
| Cash flows | Contributions | | | 12,000,000 |
| Cash flows | Distribution | 2024 | | 3,000,000 |
| Cash flows | Amount | | | 15,000,000 |
`;
    expect(read(list)).toEqual([
      'Values value USD 2026-09-30 = 15,000,000',
      'Values value USD 2026-06-30 Sample Beach Co-Invest I = 14m',
      'Cash flows amount USD flow_type.contribution = 12,000,000',
      'Cash flows amount USD flow_type.distribution 2024 = 3,000,000',
      'Cash flows amount USD = 15,000,000',
    ]);
  });

  it('takes the sum of the workbook where the source has none, and the last of two lines for one place', () => {
    const list = `
| Sheet | Column | Currency | Workbook | Source |
|---|---|---|---|---|
| Holdings | Commitment | USD | 21,000,000 | not stated |
| Holdings | Rows | | 3 | 3 |
| Holdings | Rows | | 3 | 5 |
`;
    expect(read(list)).toEqual(['Holdings committed USD = 21,000,000', 'Holdings rows = 5']);
  });

  it('says of every line why it has no place, and leaves out none', () => {
    const list = `
| Sheet | Column | Currency | Workbook | Source |
|---|---|---|---|---|
| Fund terms | Rows | | 6 | 6 |
| Notes | Rows | | 1 | 1 |
| Holdings | Goodwill | USD | 5 | 5 |
| Holdings | Commitment | | 25,000,000 | 25,000,000 |
| Holdings | Commitment | GBP | 1,000 | 1,000 |
| Holdings | Paid in | USD | see note | see note |
`;
    // The source has some in a currency the file has none in: that is a difference, and no line lost.
    expect(read(list)).toEqual(['Holdings committed GBP = 1,000']);
    expect(unplaced(list)).toEqual([
      'Fund terms, Rows, 6, 6: No sheet of this file is called "Fund terms".',
      'Notes, Rows, 1, 1: Nothing is read from the sheet "Notes".',
      'Holdings, Goodwill, USD, 5, 5: The sheet "Holdings" has no amounts called "Goodwill".',
      'Holdings, Commitment, 25,000,000, 25,000,000: "Commitment" is in USD and EUR here, and the line does not say which.',
      'Holdings, Paid in, USD, see note, see note: It gives no figure.',
    ]);
  });

  it('finds nothing in words', () => {
    expect(readTotalsList('All sheets agree with the source.', totals)).toEqual({
      given: [],
      unplaced: [],
    });
    expect(readTotalsList('', totals)).toEqual({ given: [], unplaced: [] });
  });
});
