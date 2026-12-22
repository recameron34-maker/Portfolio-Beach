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

const totalsOf = (file: typeof FILE): ControlTotals => {
  const { sheets, rows } = readSheets(file);
  return new ControlTotals({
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
};
const totals = totalsOf(FILE);
const { sheets } = totals.file;

const read = (text: string, of = totals): string[] =>
  readTotalsList(text, of).given.map(
    ({ sheet, measure, currency, type, date, vehicle, given }) =>
      `${[sheet, measure, currency, type, date, vehicle].filter((word) => word !== undefined).join(' ')} = ${given}`,
  );
const unplaced = (text: string, of = totals): string[] =>
  readTotalsList(text, of).unplaced.map(({ line, why }) => `${line}: ${why}`);
const elsewhere = (text: string): string[] => readTotalsList(text, totals).elsewhere;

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
| Holdings | Value | 2026-09-30 | sample beach co-invest i | 24,250,000 |
| Cash flows | Contributions | | | 12,000,000 |
| Cash flows | Distribution | 2024 | | 3,000,000 |
| Cash flows | Amount | | | 15,000,000 |
`;
    expect(read(list)).toEqual([
      'Values value USD 2026-09-30 = 15,000,000',
      // The values are all of one vehicle, and the holdings all of one day: neither parts its sheet.
      'Values value USD 2026-06-30 = 14m',
      'Holdings value USD Sample Beach Co-Invest I = 24,250,000',
      'Cash flows amount USD flow_type.contribution = 12,000,000',
      'Cash flows amount USD flow_type.distribution 2024 = 3,000,000',
      'Cash flows amount USD = 15,000,000',
    ]);
  });

  it('puts a total of all vehicles or days in the place of the whole, and one of an unknown part nowhere', () => {
    const list = `
| Sheet | Column | Type | Date | Vehicle | Source |
|---|---|---|---|---|---|
| Values | NAV | | All dates | All vehicles | 29,000,000 |
| Values | NAV | | latest | n/a | 15,000,000 |
| Cash flows | Amount | All | - | - | 15,000,000 |
| Cash flows | Amount | Fees | | | 100,000 |
| Cash flows | Amount | Rebates | | | 100,000 |
`;
    expect(read(list)).toEqual([
      'Values value USD = 29,000,000',
      'Cash flows amount USD = 15,000,000',
      // The file has no fees: what the source says of them stands against nothing.
      'Cash flows amount USD flow_type.fee = 100,000',
    ]);
    expect(unplaced(list)).toEqual([
      'Values, NAV, latest, n/a, 15,000,000: "latest" is not read as a day.',
      'Cash flows, Amount, Rebates, 100,000: The sheet "Cash flows" has no amounts of the type "Rebates".',
    ]);
  });

  it('adds a line for the total under the parts of a sheet', () => {
    const list = `
### Holdings by vehicle

| Vehicle | Commitment, USD (workbook) | Commitment, USD (source) |
|---|---|---|
| Sample Beach Co-Invest I | 21,000,000 | 21,000,000 |
| **Total** | 21,000,000 | 22,000,000 |
`;
    expect(read(list)).toEqual([
      'Holdings committed USD Sample Beach Co-Invest I = 21,000,000',
      'Holdings committed USD = 22,000,000',
    ]);
  });

  it('is no total where a line is the difference of two others, or what a line is of nobody knows', () => {
    const list = `
| Holdings | Rows | Commitment, USD |
|---|---|---|
| Workbook | 3 | 21,000,000 |
| Source | 4 | 22,000,000 |
| Difference | 1 | 1,000,000 |

### Holdings by company

| Company | Paid in, USD |
|---|---|
| Example Cedar Holdings | 12,000,000 |
| Example Birch Group | 8,000,000 |
| Total | 20,000,000 |
`;
    expect(read(list)).toEqual([
      'Holdings rows = 4',
      'Holdings committed USD = 22,000,000',
      'Holdings paidIn USD = 20,000,000',
    ]);
    expect(unplaced(list)).toEqual([
      'Example Cedar Holdings, 12,000,000: It is of "Example Cedar Holdings" and not of the whole sheet.',
      'Example Birch Group, 8,000,000: It is of "Example Birch Group" and not of the whole sheet.',
    ]);
  });

  it('knows the total of a list of sheets from the total of one', () => {
    const list = `
| | Rows |
|---|---|
| Holdings | 3 |
| Values | 2 |
| Fund terms | 6 |
| Total | 11 |

Holdings
- Total commitment: 21,000,000 USD

Values
- NAV: 29,000,000

Total rows: 11
Total NAV: 40,000,000
`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Values rows = 2',
      'Holdings committed USD = 21,000,000 USD',
      'Values value USD = 29,000,000',
    ]);
    expect(unplaced(list)).toEqual([
      'Total, 11: It is of all sheets together.',
      'Total rows: 11: It is of all sheets together.',
      'Total NAV: 40,000,000: It is of all sheets together.',
    ]);
    expect(elsewhere(list)).toEqual(['Fund terms']);
  });

  it('says whose each figure is by the words of its line, its heading or its cell', () => {
    const list = `
**Holdings**

| Item | Figure |
|---|---|
| Rows in the source | 4 |
| Rows in the workbook | 3 |
| Paid in, USD (source) | 20,500,000 |
| Paid in, USD (workbook) | 20,000,000 |
| Difference in paid in | 500,000 |

| Sheet | Rows (source / workbook) | NAV |
|---|---|---|
| Values | 4 / 2 | 28,000,000 (source: 29,000,000) |
`;
    expect(read(list)).toEqual([
      'Holdings rows = 4',
      'Holdings paidIn USD = 20,500,000',
      'Values rows = 4',
      'Values value USD = 29,000,000',
    ]);
    expect(unplaced(list)).toEqual([]);
  });

  it('is of a day where its title or its line names one, and of the whole sheet where that is its only day', () => {
    const list = `
### Values at 30 Sep 2026

| Column | Workbook | Source |
|---|---|---|
| Rows | 1 | 1 |
| NAV | 15,000,000 | 15,000,000 |

**Values**
- NAV at 2026-06-30: 14,000,000
- NAV: 29,000,000

Holdings as of 30 September 2026
- Rows: 3

Cash flows
- Contributions in 2021: 12,000,000
- Distributions, Q3 2024: 3,000,000
`;
    expect(read(list)).toEqual([
      'Values rows 2026-09-30 = 1',
      'Values value USD 2026-09-30 = 15,000,000',
      'Values value USD 2026-06-30 = 14,000,000',
      'Values value USD = 29,000,000',
      'Holdings rows = 3',
      'Cash flows amount USD flow_type.contribution 2021 = 12,000,000',
    ]);
    expect(unplaced(list)).toEqual([
      'Distributions, Q3 2024: 3,000,000: The sheet "Cash flows" is added up by year here, and not for "Q3 2024".',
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
| Total | Rows | | 13 | 13 |
`;
    // The source has some in a currency the file has none in: that is a difference, and no line lost.
    expect(read(list)).toEqual(['Holdings committed GBP = 1,000']);
    expect(unplaced(list)).toEqual([
      'Notes, Rows, 1, 1: Nothing is read from the sheet "Notes".',
      'Holdings, Goodwill, USD, 5, 5: The sheet "Holdings" has no amounts called "Goodwill".',
      'Holdings, Commitment, 25,000,000, 25,000,000: "Commitment" is in USD and EUR here, and the line does not say which.',
      'Holdings, Paid in, USD, see note, see note: It gives no figure.',
      'Total, Rows, 13, 13: It is of all sheets together.',
    ]);
    // A list for a whole workbook names sheets that one file of it does not have.
    expect(elsewhere(list)).toEqual(['Fund terms']);
  });

  it('is read without its line of headings, and gives no sheet the lines of another', () => {
    const list = `
| Holdings | Rows | | 3 | 3 |
| Holdings | Commitment | USD | 21,000,000 | 21,000,000 |
| | Paid in | USD | 20,000,000 | 20,500,000 |
| Commitments | Rows | | 4 | 4 |
| Commitments | Paid in | USD | 9,000,000 | 9,000,000 |
| Values | NAV | USD | 29,000,000 | 29,000,000 |
`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = 21,000,000',
      'Holdings paidIn USD = 20,500,000',
      'Values value USD = 29,000,000',
    ]);
    expect(unplaced(list)).toEqual([]);
    expect(elsewhere(list)).toEqual(['Commitments']);
  });

  it('gives no sheet the table that stands under the name of another', () => {
    const list = `
## Control totals

### Holdings

Checked against the source:

| Column | Workbook | Source |
|---|---|---|
| Rows | 3 | 3 |
| Commitment (USD) | 21,000,000 | 21,000,000 |

### Fund terms

| Column | Workbook | Source |
|---|---|---|
| Rows | 6 | 6 |

Notices (2 rows)

| Column | Workbook | Source |
|---|---|---|
| Amount (USD) | 5,000,000 | 5,000,000 |
`;
    expect(read(list)).toEqual(LINES.slice(0, 2));
    expect(unplaced(list)).toEqual([]);
    expect(elsewhere(list)).toEqual(['Fund terms', 'Notices']);
  });

  it('puts no part of a sheet in the place of the whole when nothing says it is one', () => {
    const list = `
| Holdings | Commitment | Sample Beach Co-Invest I | USD | 21,000,000 | 21,000,000 |
| Cash flows | Amount | Contribution | USD | 12,000,000 | 12,000,000 |
`;
    expect(read(list)).toEqual([]);
    expect(unplaced(list)).toEqual([
      'Holdings, Commitment, Sample Beach Co-Invest I, USD, 21,000,000, 21,000,000: Nothing says what "Sample Beach Co-Invest I" is. Paste the line with the headings too.',
      'Cash flows, Amount, Contribution, USD, 12,000,000, 12,000,000: Nothing says what "Contribution" is. Paste the line with the headings too.',
    ]);
  });

  it('says so of a figure that is of nothing', () => {
    const list = `
| Sheet | Workbook | Source |
|---|---|---|
| Holdings | 3 | 3 |
| Values | | |
`;
    expect(read(list)).toEqual([]);
    expect(unplaced(list)).toEqual(['Holdings, 3, 3: It does not say what is added up.']);
    expect(unplaced('| Holdings | 3 | 3 |')).toEqual([
      'Holdings, 3, 3: It does not say what is added up.',
    ]);
  });

  it('is of the only sheet of a file when it names none', () => {
    const only = new ControlTotals({
      sheets: sheets.filter(({ name }) => name === 'Values'),
      rows: totals.file.rows.filter(({ sheet }) => sheet === 'Values'),
    });
    const list = `
| Column | Workbook | Source |
|---|---|---|
| Rows | 2 | 2 |
| NAV | 29,000,000 | 29,000,000 |
`;
    expect(readTotalsList(list, only).given.map(({ sheet, given }) => [sheet, given])).toEqual([
      ['Values', '2'],
      ['Values', '29,000,000'],
    ]);
    expect(unplaced(list)).toEqual([
      'Rows, 2, 2: It does not say which sheet it is of.',
      'NAV, 29,000,000, 29,000,000: It does not say which sheet it is of.',
    ]);
  });

  it('finds nothing in words', () => {
    const nothing = { given: [], unplaced: [], elsewhere: [] };
    expect(readTotalsList('All sheets agree with the source.', totals)).toEqual(nothing);
    expect(readTotalsList('', totals)).toEqual(nothing);
  });
});

describe('a list that is no table', () => {
  it('has a line for each total under the name of its sheet', () => {
    const list = `
Here is the check of every sheet, beside the source.

**Holdings**
- Rows: 3 (source: 3)
- Commitment: USD 21,000,000 (source: USD 21,000,000)
- Commitment (EUR): 4,000,000 (source: 4,000,000)
- Paid in, USD: 20,000,000 vs 20,500,000 in the source

2. Values - 2 rows
* NAV: $29,000,000
`;
    expect(read(list)).toEqual([
      ...LINES.slice(0, 1),
      'Holdings committed USD = USD 21,000,000',
      ...LINES.slice(2, 5),
      'Values value USD = $29,000,000',
    ]);
    expect(unplaced(list)).toEqual([]);
  });

  it('has a line for each total that says all of it, as the page asks for', () => {
    const list = `
Holdings, Rows, 3
Holdings, Commitment, USD, 21,000,000
Holdings, Paid in, USD, 20,000,000, 20,500,000
Values: NAV: 29,000,000 USD
`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = 21,000,000',
      'Holdings paidIn USD = 20,500,000',
      'Values value USD = 29,000,000 USD',
    ]);
  });

  it('has a line for each sheet', () => {
    const list = `
1. Holdings: 3 rows, commitment 21,000,000 USD, paid in 20,000,000 USD (source: 20,500,000 USD)
2. Values (2 rows in the workbook, 4 in the source), NAV $29,000,000
3. Fund terms: 6 rows
`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = 21,000,000 USD',
      'Holdings paidIn USD = 20,500,000 USD',
      'Values rows = 4',
      'Values value USD = $29,000,000',
    ]);
    expect(elsewhere(list)).toEqual(['Fund terms']);
  });

  it('takes no count of some rows, nor a figure of one holding, for the whole sheet', () => {
    const list = `
Holdings
- 2 rows left out: no name
- Holdings: 1 row left out
- Paid in, excluding fees: 19,000,000 USD
- Example Cedar Holdings: commitment 13,000,000 USD, paid in 12,000,000 USD
- Example Cedar Holdings, value: 15,000,000 USD
- New: 3 rows

**Rows left out**
- Holdings: 1
- Values: 4

### 2. Figures on which two sources disagree
- Values, NAV: 28,000,000 in one file and 29,000,000 in the other
- Paid in, USD: 5,000,000

| Company | Value |
|---|---|
| Example Cedar Holdings | 15,000,000 |
`;
    expect(read(list)).toEqual([]);
  });

  it('has all sheets in one line, with what is counted before them', () => {
    const list = 'Row counts: Holdings 3, Values 2 (source: 4), Fund terms 6';
    expect(read(list)).toEqual(['Holdings rows = 3', 'Values rows = 4']);
    expect(elsewhere(list)).toEqual(['Fund terms']);
  });

  it('has an amount or the rows as a title of its own', () => {
    const list = `
Holdings

Rows
Workbook: 3
Source: 4

Commitment (USD)
Workbook: 21,000,000
Source: 22,000,000
`;
    expect(read(list)).toEqual(['Holdings rows = 4', 'Holdings committed USD = 22,000,000']);
  });

  it('has the rows of each sheet in a list of their own', () => {
    const list = `
**Row counts**
- Holdings: 3 (source: 4)
- Fund commitments: 12 (source: 12)
- Values: 2

**Sums**
- Holdings: 25,000,000
`;
    expect(read(list)).toEqual(['Holdings rows = 4', 'Values rows = 2']);
    expect(elsewhere(list)).toEqual(['Fund commitments']);
    expect(unplaced(list)).toEqual(['Holdings: 25,000,000: It does not say what is added up.']);
  });

  it('gives no sheet the lines that stand under the name of another', () => {
    const list = `
Holdings
Commitments: 21,000,000 USD

4. Fund commitments
Commitment: 9,000,000 USD
Paid in: 8,000,000 USD

Values
NAV: 29,000,000
`;
    expect(read(list)).toEqual([
      'Holdings committed USD = 21,000,000 USD',
      'Values value USD = 29,000,000',
    ]);
    expect(elsewhere(list)).toEqual(['Fund commitments']);
    expect(unplaced(list)).toEqual([]);
  });

  it('takes the line of the source, whichever comes first', () => {
    const [source, workbook] = [
      'Source: 4 rows, paid in 20,500,000 USD',
      'Workbook: 3 rows, paid in 20,000,000 USD',
    ];
    const both = ['Holdings rows = 4', 'Holdings paidIn USD = 20,500,000 USD'];
    expect(read(['Holdings', source, workbook].join('\n'))).toEqual(both);
    expect(read(['Holdings', workbook, source].join('\n'))).toEqual(both);
  });

  it('takes no sentence for a total, nor what explains a difference', () => {
    const list = `
| Sheet | Column | Currency | Workbook | Source |
|---|---|---|---|---|
| Holdings | Rows | | 3 | 4 |
| Holdings | Paid in | USD | 20,000,000 | 20,500,000 |

Values are in USD unless said otherwise.
Checked on 21 December 2026: everything else agrees.

Differences:
- Holdings, rows: 1 fewer than the source, because Sample Quartz was sold in 2024.
- Holdings, paid in: the source counts a position sold in 2024 (500,000).
- Paid in: 500,000 (sold in 2024)
- Difference: 500,000
- I left out 1 row of Holdings: it has no name.
`;
    expect(read(list)).toEqual(['Holdings rows = 4', 'Holdings paidIn USD = 20,500,000']);
    expect(unplaced(list)).toEqual([]);
    expect(elsewhere(list)).toEqual([]);
  });

  it('says of a line it understands why it has no place', () => {
    const list = `
Rows: 3
Holdings
Goodwill: 5,000
Commitment: 25,000,000
Holdings: 25,000,000
`;
    expect(read(list)).toEqual([]);
    expect(unplaced(list)).toEqual([
      'Rows: 3: It does not say which sheet it is of.',
      'Goodwill: 5,000: The sheet "Holdings" has no amounts called "Goodwill".',
      'Commitment: 25,000,000: "Commitment" is in USD and EUR here, and the line does not say which.',
      'Holdings: 25,000,000: It does not say what is added up.',
    ]);
  });

  it('keeps the sign of an amount in brackets', () => {
    expect(read('Cash flows\nAmount: (15,000,000)\nContributions: $(12,000,000)')).toEqual([
      'Cash flows amount USD = -15,000,000',
      'Cash flows amount USD flow_type.contribution = $-12,000,000',
    ]);
  });
});

describe('what a list says around its figures', () => {
  it('gives a figure the scale that its heading, its title or a line above says', () => {
    const list = `
| Sheet | Column | Workbook (USD m) | Source (USD thousands) |
|---|---|---|---|
| Holdings | Rows | 3 | 3 |
| Holdings | Commitment | 21.0 | 21,000 |
| Holdings | Paid in | 20.0 | $20.5m |
`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = 21,000 thousand',
      'Holdings paidIn USD = $20.5m',
    ]);
    const inWords = `
Holdings
- Rows: 3
- Commitment (USD 000): 21,000
- Paid in (USDm): 20.5
`;
    expect(read(inWords)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = 21,000 thousand',
      'Holdings paidIn USD = 20.5 million',
    ]);
    const lines = `
| Column | Source |
|---|---|
| Rows | 3 |
| Commitment | 21,000 |
| Commitment, EUR | 4,000 |
`;
    const scaled = [
      'Holdings rows = 3',
      'Holdings committed USD = 21,000 thousand',
      'Holdings committed EUR = 4,000 thousand',
    ];
    expect(read(`All amounts are in USD thousands.\n\n## Holdings\n${lines}`)).toEqual(scaled);
    expect(read(`# Control totals (USD thousands)\n\n## Holdings\n${lines}`)).toEqual(scaled);
    expect(read(`## Holdings, in USD thousands\n${lines}`)).toEqual(scaled);
  });

  it('can have the sheets over its columns', () => {
    const list = `
| | Holdings | Values | Cash flows | Fund terms |
|---|---|---|---|---|
| Rows | 3 | 2 | 2 | 6 |
| Commitment (USD) | 21,000,000 | | | |
| NAV | | 29,000,000 | | |
`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Values rows = 2',
      'Cash flows rows = 2',
      'Holdings committed USD = 21,000,000',
      'Values value USD = 29,000,000',
    ]);
    expect(unplaced(list)).toEqual([]);
    expect(elsewhere(list)).toEqual(['Fund terms']);
  });

  it('can have the years or the days over its columns, and the types before its lines', () => {
    const flows = `
### Cash flows
| Type | 2021 | 2024 | Total |
|---|---|---|---|
| Contribution | 12,000,000 | | 12,000,000 |
| Distribution | | 3,000,000 | 3,000,000 |
`;
    expect(read(flows)).toEqual([
      'Cash flows amount USD flow_type.contribution 2021 = 12,000,000',
      'Cash flows amount USD flow_type.contribution = 12,000,000',
      'Cash flows amount USD flow_type.distribution 2024 = 3,000,000',
      'Cash flows amount USD flow_type.distribution = 3,000,000',
    ]);
    const values = `
### Values
| | 30 Jun 2026 | 30 Sep 2026 | Total |
|---|---|---|---|
| NAV | 14,000,000 | 15,000,000 | 29,000,000 |
| Rows | 1 | 1 | 2 |
`;
    expect(read(values)).toEqual([
      'Values value USD 2026-06-30 = 14,000,000',
      'Values value USD 2026-09-30 = 15,000,000',
      'Values value USD = 29,000,000',
      'Values rows 2026-06-30 = 1',
      'Values rows 2026-09-30 = 1',
      'Values rows = 2',
    ]);
  });

  it('takes the rows that stand before the amounts of a sheet, and no count of what an amount is made of', () => {
    const list = `
| Sheet | Rows in workbook | Rows in source | Amount column | Sum in workbook | Sum in source |
|---|---|---|---|---|---|
| Holdings | 3 | 4 | Commitment (USD) | 21,000,000 | 21,000,000 |
| | | | Paid in (USD) | 20,000,000 | 20,500,000 |
| Values | 2 | 2 | NAV | 29,000,000 | 29,000,000 |
`;
    expect(read(list)).toEqual([
      'Holdings rows = 4',
      'Holdings committed USD = 21,000,000',
      'Holdings paidIn USD = 20,500,000',
      'Values rows = 2',
      'Values value USD = 29,000,000',
    ]);
    const filled = `
### Holdings
| Column | Rows filled | Smallest | Average | Sum (USD) | Goodwill |
|---|---|---|---|---|---|
| Commitment | 2 | 8,000,000 | 10,500,000 | 21,000,000 | 1 |
| Value | 2 | 9,250,000 | 12,125,000 | 24,250,000 | 2 |
`;
    expect(read(filled)).toEqual([
      'Holdings committed USD = 21,000,000',
      'Holdings value USD = 24,250,000',
    ]);
    expect(unplaced(filled)).toEqual(['Goodwill: Nothing says what the figures under it are.']);
  });

  it('knows a name with a sentence around it', () => {
    const list = `
The Holdings sheet has 3 rows and a total commitment of $21,000,000.
The paid in column of Holdings adds up to USD 20,500,000.
Values contains 2 rows; the NAV column sums to 29,000,000 USD.
`;
    const all = [
      'Holdings rows = 3',
      'Holdings committed USD = $21,000,000',
      'Holdings paidIn USD = USD 20,500,000',
      'Values rows = 2',
      'Values value USD = 29,000,000 USD',
    ];
    expect(read(list)).toEqual(all);
    expect(unplaced(list)).toEqual([]);
    const quoted = `
- "Holdings": 3 rows, "Commitment" $21,000,000, \u201cPaid in\u201d USD 20,500,000
- 'Values': 2 rows, 'NAV' 29,000,000 USD
`;
    expect(read(quoted)).toEqual(all);
  });

  it('gives no sheet the rows of a part of it, nor those of a sheet that is not here', () => {
    const list = `
- Holdings rows: 3
- Holdings new rows: 1
- Fund terms rows: 6
- Commitment: 7,000,000 USD
- Values rows: 2
`;
    expect(read(list)).toEqual(['Holdings rows = 3', 'Values rows = 2']);
    expect(elsewhere(list)).toEqual(['Fund terms']);
    expect(unplaced(list)).toEqual([
      'Holdings new rows: 1: The sheet "Holdings" has no amounts called "Holdings new rows".',
    ]);
  });

  it('takes no figure of another name for the one it is like', () => {
    const list = `
Holdings
- Total value: 40,000,000 USD
- Unrealized value: 24,250,000 USD
- Commitment, prior quarter: 20,000,000 USD
- Net paid in: 19,000,000 USD

Cash flows
- NAV: 3,000,000
- Amount: 15,000,000
`;
    expect(read(list)).toEqual([
      'Holdings value USD = 24,250,000 USD',
      'Cash flows amount USD = 15,000,000',
    ]);
    expect(unplaced(list)).toEqual([
      'Total value: 40,000,000 USD: The sheet "Holdings" has no amounts called "Total value".',
      'Commitment, prior quarter: 20,000,000 USD: It is of "prior quarter" and not of the whole sheet.',
      'Net paid in: 19,000,000 USD: The sheet "Holdings" has no amounts called "Net paid in".',
      'NAV: 3,000,000: The sheet "Cash flows" has no amounts called "NAV".',
    ]);
  });

  it('takes two figures for one total only where something joins them', () => {
    const list = `
Holdings
- Rows (source / workbook): 4 / 3
- Commitment: 21,000,000 USD / 22,000,000 USD, 4,000,000 EUR
- Paid in: 12,000,000 USD, 8,000,000 USD

Values: 2 rows, 29,000,000

Cash flows
- Contributions: 1 row, 12,000,000 USD
- 2024: 1 row, 3,000,000
`;
    expect(read(list)).toEqual([
      'Holdings rows = 4',
      'Holdings committed USD = 22,000,000 USD',
      'Holdings committed EUR = 4,000,000 EUR',
      'Values rows = 2',
      // The only amount of the sheet needs no name beside the count of its rows.
      'Values value USD = 29,000,000',
      'Cash flows amount USD flow_type.contribution = 12,000,000 USD',
      'Cash flows rows 2024 = 1',
      'Cash flows amount USD 2024 = 3,000,000',
    ]);
    expect(unplaced(list)).toEqual([
      'Paid in: 12,000,000 USD, 8,000,000 USD: It gives two figures and does not say what each is.',
    ]);
    expect(unplaced('Holdings: 3 rows, 21,000,000 USD')).toEqual([
      'Holdings: 3 rows, 21,000,000 USD: It does not say what is added up.',
    ]);
  });

  it('is read in columns that only spaces part, and with the names a program gives', () => {
    const inSpaces = `
Sheet      Column       Source        Workbook
Holdings   Rows         4             3
Holdings   Commitment   21,000,000    20,000,000 USD
Values     rows=2       nav=29,000,000
`;
    expect(read(inSpaces)).toEqual([
      'Holdings rows = 4',
      'Holdings committed USD = 21,000,000',
      'Values rows = 2',
      'Values value USD = 29,000,000',
    ]);
    const byProgram = [
      'sheet_name,rows,column,workbook_sum_usd,source_sum_usd',
      'Holdings,3,Commitment,20000000,21000000',
      'Holdings,3,Paid in,20000000,20500000',
      'Values,2,NAV,29000000,29000000',
    ].join('\n');
    expect(read(byProgram)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = 21000000',
      'Holdings paidIn USD = 20500000',
      'Values rows = 2',
      'Values value USD = 29000000',
    ]);
  });

  it('knows what the payments of a sheet are when all are of one type, and a type it has none of', () => {
    const calls = totalsOf([
      drawnSheet(
        'Cash flows',
        `
        Company                | Vehicle                  | Date       | Type         | Amount    | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 2021-03-15 | Capital call | 9,000,000 | USD
        Example Cedar Holdings | Sample Beach Co-Invest I | 2024-08-20 | Capital call | 3,000,000 | USD
        `,
      ),
      drawnSheet(
        'Values',
        `
        Company                | Vehicle                  | As of      | NAV        | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 15,000,000 | USD
        `,
      ),
    ]);
    const list = `
Cash flows
- Contributions: 2 rows, 12,000,000 USD
- Contributions in 2021: 9,000,000 USD
- Distributions: 3,000,000 USD
- Fees: 0
`;
    expect(read(list, calls)).toEqual([
      'Cash flows amount USD = 12,000,000 USD',
      'Cash flows amount USD 2021 = 9,000,000 USD',
      'Cash flows amount USD flow_type.distribution = 3,000,000 USD',
    ]);
    expect(unplaced(list, calls)).toEqual([]);
    const byType = `
| Sheet | Column | Type | Source |
|---|---|---|---|
| Cash flows | Amount | Contribution | 12,000,000 |
| Cash flows | Amount | Distribution | 3,000,000 |
`;
    expect(read(byType, calls)).toEqual([
      'Cash flows amount USD = 12,000,000',
      'Cash flows amount USD flow_type.distribution = 3,000,000',
    ]);
  });

  it('says once of a line that it is of all sheets', () => {
    const list = `
| Sheet | Rows | Commitment (USD) | NAV (USD) |
|---|---|---|---|
| Holdings | 3 | 21,000,000 | |
| Values | 2 | | 29,000,000 |
| **Total** | **5** | **21,000,000** | **29,000,000** |
`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = 21,000,000',
      'Values rows = 2',
      'Values value USD = 29,000,000',
    ]);
    expect(unplaced(list)).toEqual([
      'Total, 5, 21,000,000, 29,000,000: It is of all sheets together.',
    ]);
  });

  it('knows a sheet and a vehicle by a name that has a year or a currency in it', () => {
    const named = [
      drawnSheet(
        'Q3 2026',
        `
        Company             | Vehicle            | Paid in    | Value      | As of      | Currency
        Example Cedar Group | Sample Fund 2021   | 12,000,000 | 15,000,000 | 2026-09-30 | USD
        Example Birch Group | Sample Beach Fund  | 8,000,000  | 9,250,000  | 2026-09-30 | USD
        `,
      ),
      drawnSheet(
        'Q2 2026',
        `
        Company             | Vehicle            | Paid in    | Value      | As of      | Currency
        Example Cedar Group | Sample Fund 2021   | 12,000,000 | 14,000,000 | 2026-06-30 | USD
        `,
      ),
    ];
    const list = `
Q3 2026: 2 rows
- Paid in: 20,000,000
- Paid in, Sample Fund 2021: 12,000,000
Q2 2026: 1 row
- Value: 14,000,000
`;
    expect(read(list, totalsOf(named))).toEqual([
      'Q3 2026 rows = 2',
      'Q3 2026 paidIn USD = 20,000,000',
      'Q3 2026 paidIn USD Sample Fund 2021 = 12,000,000',
      'Q2 2026 rows = 1',
      'Q2 2026 value USD = 14,000,000',
    ]);
  });
});

describe('whatever shape a list has', () => {
  /** Every total of the file as an assistant would name it: by the heading of its column. */
  const LISTED = totals.of().flatMap(({ sheet, whole }) =>
    whole.map(({ place, all }) => {
      const column = sheets
        .find(({ name }) => name === sheet)
        ?.columns.find(({ field }) => field === place.measure)?.heading;
      const type = place.type?.split('.').at(-1);
      return {
        place,
        sheet,
        of: type ?? column ?? 'Rows',
        currency: place.currency ?? '',
        given: all,
      };
    }),
  );
  type Listed = (typeof LISTED)[number];
  /** What the workbook adds up to, where the source says something else: it is never the one to take. */
  const WRONG = '7';
  const named = ({ of, currency }: Listed): string =>
    currency === '' ? of : `${of} (${currency})`;
  const ofSheet = (write: (sheet: string, lines: Listed[]) => string): string =>
    totals
      .of()
      .map(({ sheet }) =>
        write(
          sheet,
          LISTED.filter((one) => one.sheet === sheet),
        ),
      )
      .join('\n\n');
  const table = (heads: string[], lines: string[][]): string =>
    [heads, heads.map(() => '---'), ...lines].map((cells) => `| ${cells.join(' | ')} |`).join('\n');

  const SHAPES: Record<string, () => string> = {
    'one table': () =>
      table(
        ['Sheet', 'Column', 'Currency', 'Workbook', 'Source'],
        LISTED.map(({ sheet, of, currency, given }) => [sheet, of, currency, WRONG, given]),
      ),
    'one table without its headings': () =>
      LISTED.map(({ sheet, of, currency, given }) =>
        [sheet, of, currency, WRONG, given].join('\t'),
      ).join('\n'),
    'one table with a sheet named once': () =>
      table(
        ['Sheet', '', 'Source', 'Workbook', 'Difference'],
        LISTED.map((one, i) => [
          LISTED[i - 1]?.sheet === one.sheet ? '' : one.sheet,
          named(one),
          one.given,
          WRONG,
          '1',
        ]),
      ),
    'one table with each total named in full': () =>
      table(
        ['Check', 'Workbook', 'Source', 'Result'],
        LISTED.map((one) => [`${one.sheet}: ${named(one)}`, WRONG, one.given, 'see below']),
      ),
    'one table with both figures in a cell': () =>
      table(
        ['Sheet', 'Column', 'Workbook / source'],
        LISTED.map((one) => [one.sheet, named(one), `${WRONG} / ${one.given}`]),
      ),
    'a table for each sheet': () =>
      ofSheet(
        (sheet, lines) =>
          `### ${sheet}\n\n${table(
            ['Column', 'In the workbook', 'In the source'],
            lines.map((one) => [named(one), WRONG, one.given]),
          )}`,
      ),
    'a table for each sheet with its name over the amounts': () =>
      ofSheet((sheet, lines) =>
        table(
          [sheet, 'Workbook', 'Source'],
          lines.map((one) => [named(one), WRONG, one.given]),
        ),
      ),
    'a table for each sheet with a line for each side': () =>
      ofSheet(
        (sheet, lines) =>
          `### ${sheet}\n\n${table(
            ['', ...lines.map(named)],
            [
              ['Workbook', ...lines.map(() => WRONG)],
              ['Source', ...lines.map(({ given }) => given)],
              ['Difference', ...lines.map(() => '1')],
            ],
          )}`,
      ),
    'a list for each sheet': () =>
      ofSheet(
        (sheet, lines) =>
          `**${sheet}**\n${lines
            .map(({ of, currency, given }) => `- ${of}: ${WRONG} ${currency} (source: ${given})`)
            .join('\n')}`,
      ),
    'a line for each total': () =>
      LISTED.map(({ sheet, of, currency, given }) =>
        [sheet, of, currency, given].filter((word) => word !== '').join(', '),
      ).join('\n'),
    'a line for each total named in full': () =>
      LISTED.map((one) => `- ${one.sheet} ${named(one)}: ${one.given}`).join('\n'),
    'a line for each sheet': () =>
      ofSheet(
        (sheet, lines) =>
          `${sheet}: ${lines.map(({ of, currency, given }) => [given, currency, of].filter((word) => word !== '').join(' ')).join('; ')}`,
      ),
    'a line for each sheet with the name before each figure': () =>
      ofSheet(
        (sheet, lines) =>
          `- ${sheet}: ${lines.map(({ of, currency, given }) => `${of}: ${given} ${currency}`).join(', ')}`,
      ),
  };

  it.each(Object.entries(SHAPES))('it is read as it was written: %s', (_shape, write) => {
    const list = readTotalsList(write(), totals);
    const places = list.given.map(({ given, ...place }) => [place, Number.parseFloat(given)]);
    expect(places).toEqual(LISTED.map(({ place, given }) => [place, Number.parseFloat(given)]));
    expect(list).toMatchObject({ unplaced: [], elsewhere: [] });
  });
});
