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
    rows: rows.map(({ cells: _cells, words: _words, ...row }): BookRow => ({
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
const unread = (text: string): string[] => readTotalsList(text, totals).unread;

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
      'Cash flows, Amount, Rebates, 100,000: The sheet "Cash flows" has nothing of the type "Rebates".',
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
      'Holdings, Goodwill, USD, 5, 5: The sheet "Holdings" has no amounts called "Goodwill".',
      'Holdings, Commitment, 25,000,000, 25,000,000: "Commitment" is in USD and EUR here, and the line does not say which.',
      'Holdings, Paid in, USD, see note, see note: It gives no figure.',
      'Total, Rows, 13, 13: It is of all sheets together.',
    ]);
    // A list for a whole workbook names sheets that one file of it does not have, or that are not read.
    expect(elsewhere(list)).toEqual(['Fund terms']);
    expect(unread(list)).toEqual(['Notes']);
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

  it('is of the only sheet of a file that also gives the figures of its companies', () => {
    const only = totalsOf([
      drawnSheet(
        'Monitoring',
        `
        Company                | Vehicle                  | As of      | Cost ($)   | Value ($)  | LTM EBITDA ($)
        Example Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 12,000,000 | 15,000,000 | 30,100,000
        Example Birch Group    | Sample Beach Co-Invest I | 2026-09-30 | 8,000,000  | 9,250,000  | 14,600,000
        `,
      ),
    ]);
    expect(only.of().map(({ sheet }) => sheet)).toEqual([
      'Monitoring',
      'Monitoring, company figures',
    ]);
    expect(read('| Column | Source |\n|---|---|\n| Cost | 20,000,000 |', only)).toEqual([
      'Monitoring cost USD = 20,000,000',
    ]);
    expect(
      read('| Sheet | Column | Source |\n|---|---|---|\n| Book | Cost | 20,000,000 |', only),
    ).toEqual(['Monitoring cost USD = 20,000,000']);
  });

  it('finds nothing in words', () => {
    const nothing = { given: [], unplaced: [], elsewhere: [], unread: [] };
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

  it('knows whose a sum is behind the name "paid in"', () => {
    // "In source" says where the others are from: "Commitment in source".
    const list = `
Holdings commitment in source 21,000,000 USD
Holdings paid in source 20,500,000 USD, workbook 20,000,000 USD
`;
    expect(read(list)).toEqual(['Holdings committed USD = 21,000,000 USD', LINES[3] + ' USD']);
    const table = `
| Sheet | Currency | Paid in workbook | Paid in source |
|---|---|---|---|
| Holdings | USD | 20,000,000 | 20,500,000 |
`;
    expect(read(table)).toEqual([LINES[3]]);
    expect([...unplaced(list), ...unplaced(table)]).toEqual([]);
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
      'Total value: 40,000,000 USD: "Total value" can mean more than the sum of its column, and here it is not that sum.',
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
      'Cash flows rows flow_type.contribution = 1',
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
      'Cash flows rows = 2',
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

  it('says that rows are not counted by their currency, and takes the amounts beside the count', () => {
    const list = `
### Holdings
| Currency | Rows | Paid in |
|---|---|---|
| USD | 2 | 20,000,000 |
| EUR | 1 | 4,000,000 |
`;
    expect(read(list)).toEqual([
      'Holdings paidIn USD = 20,000,000',
      'Holdings paidIn EUR = 4,000,000',
    ]);
    expect(unplaced(list)).toEqual([
      'USD, 2, 20,000,000: The rows in USD are not counted by themselves here.',
      'EUR, 1, 4,000,000: The rows in EUR are not counted by themselves here.',
    ]);
  });

  it('knows a type of payment by its name on record too', () => {
    const flows = totalsOf([
      drawnSheet(
        'Cash flows',
        `
        Company                | Vehicle                  | Date       | Type                    | Amount    | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 2021-03-15 | Contribution            | 9,000,000 | USD
        Example Cedar Holdings | Sample Beach Co-Invest I | 2024-08-20 | Recallable distribution | 1,200,000 | USD
        `,
      ),
    ]);
    const list = `
| Type | Rows | Amount |
|---|---|---|
| Contribution | 1 | 9,000,000 |
| Recallable distribution | 1 | 1,200,000 |
`;
    const names = (type: string): string =>
      type === 'flow_type.recallable' ? 'Recallable distribution' : type;
    const { given, unplaced: left } = readTotalsList(list, flows, names);
    expect(given.map(({ measure, type }) => [measure, type])).toEqual([
      ['rows', 'flow_type.contribution'],
      ['amount', 'flow_type.contribution'],
      ['rows', 'flow_type.recallable'],
      ['amount', 'flow_type.recallable'],
    ]);
    expect(left).toEqual([]);
  });

  it('names a sheet that nothing is read from once, and none that is empty on both sides', () => {
    const list = `
### Holdings
- Rows: 3

### Notes
- Rows: 6
- Equity invested: 20,500,000 USD

### Exchange rates
- Rows: 0

### Fund terms
- Rows: 0
- Hurdle: see the agreement
`;
    expect(read(list)).toEqual(['Holdings rows = 3']);
    expect(unplaced(list)).toEqual([]);
    expect(unread(list)).toEqual(['Notes']);
    expect(elsewhere(list)).toEqual([]);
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

describe('what a list says of the payments of one type', () => {
  const [calls, back] = ['flow_type.contribution', 'flow_type.distribution'];
  const each = [
    `Cash flows amount USD ${calls} = 12,000,000`,
    `Cash flows amount USD ${back} = 3,000,000`,
    `Cash flows rows ${calls} = 1`,
    `Cash flows rows ${back} = 2`,
  ];
  const flows = (list: string): string[] => read(`## Cash flows\n${list}`).toSorted();

  it.each([
    ['- Contributions: 1 row, 12,000,000', '- Distributions: 2 rows, 3,000,000'],
    ['- Contributions: 1 row, amount 12,000,000', '- Distributions: 2 rows, amount: 3,000,000'],
    ['- Contributions: 12,000,000 (1 row)', '- Distributions: 3,000,000 (2 rows)'],
    ['- Contributions: 12,000,000, 1 row', '- Distributions: 3,000,000, 2 rows'],
    ['- Contributions (1 row): 12,000,000', '- Distributions (2 rows): 3,000,000'],
    ['- Contributions: 1 row, amount: 12,000,000; distributions: 2 rows, amount: 3,000,000'],
    ['- Contributions 12,000,000, 1 row; distributions 3,000,000, 2 rows'],
    [
      '- Contributions',
      '  - Rows: 1',
      '  - Amount: 12,000,000',
      '- Distributions',
      '  - Rows: 2',
      '  - Amount: 3,000,000',
    ],
    [
      '### Contributions',
      '| Rows | Amount |',
      '|---|---|',
      '| 1 | 12,000,000 |',
      '### Distributions',
      '| Rows | Amount |',
      '|---|---|',
      '| 2 | 3,000,000 |',
    ],
    [
      '- Rows, contributions: 1',
      '- Distribution rows: 2',
      '- Amount, contributions: 12,000,000',
      '- Amount of distributions: 3,000,000',
    ],
    [
      '| Column | Source |',
      '|---|---|',
      '| Rows (contributions) | 1 |',
      '| Rows, distributions | 2 |',
      '| Amount (contributions) | 12,000,000 |',
      '| Distributions | 3,000,000 |',
    ],
    ...['Type', 'What', ''].map((over) => [
      `| ${over} | Rows | Amount |`,
      '|---|---|---|',
      '| Contributions | 1 | 12,000,000 |',
      '| Distributions | 2 | 3,000,000 |',
    ]),
    // The words of a ledger with a column for each.
    [
      '| Type | Rows | Amount |',
      '|---|---|---|',
      '| Capital calls | 1 | 12,000,000 |',
      '| Distributions | 2 | 3,000,000 |',
    ],
  ])('keeps a count and an amount with the type they stand beside: %s', (...lines) => {
    expect(flows(lines.join('\n'))).toEqual(each);
    expect(unplaced(`## Cash flows\n${lines.join('\n')}`)).toEqual([]);
  });

  it('gives the sheet what is of all types', () => {
    const [ofCalls = '', ofBack = ''] = each;
    const both = [ofCalls, ofBack];
    expect(flows('- Contributions 12,000,000, distributions 3,000,000, 3 rows')).toEqual([
      ...both,
      'Cash flows rows = 3',
    ]);
    const all = ['Cash flows amount USD = 15,000,000', ...both];
    expect(flows('- Contributions 12,000,000, distributions 3,000,000, amount 15,000,000')).toEqual(
      all,
    );
    expect(flows('- Contributions 12,000,000, distributions 3,000,000, total 15,000,000')).toEqual(
      all,
    );
    expect(flows('- Contributions\n  - Amount: 12,000,000\n- Rows: 3')).toEqual([
      ofCalls,
      'Cash flows rows = 3',
    ]);
    const before = `
| Sheet | Rows | Type | Amount |
|---|---|---|---|
| Cash flows | 3 | Contributions | 12,000,000 |
| | | Distributions | 3,000,000 |
`;
    expect(read(before).toSorted()).toEqual([...both, 'Cash flows rows = 3']);
  });

  it('is of a year or a vehicle too, and of a type the list does not know nowhere', () => {
    const list = `
Cash flows
| Year | Type | Rows | Amount |
|---|---|---|---|
| 2021 | Contribution | 1 | 12,000,000 |
| 2024 | Rebate | 1 | 5 |
| 2024 | Fee | 0 | 0 |
| 2024 | Rebate | 0 | 0 |
`;
    expect(read(list)).toEqual([
      `Cash flows rows ${calls} 2021 = 1`,
      `Cash flows amount USD ${calls} 2021 = 12,000,000`,
    ]);
    // One line and one reason, for all of its figures.
    expect(unplaced(list)).toEqual([
      '2024, Rebate, 1, 5: The sheet "Cash flows" has nothing of the type "Rebate".',
    ]);
  });

  it('says of a count that could be of the type or of the sheet that nobody knows', () => {
    const list = 'Cash flows: contributions 12,000,000, 3 rows';
    expect(read(list)).toEqual(each.slice(0, 1));
    expect(unplaced(list)).toEqual([`${list}: It does not say which rows it counts.`]);
  });

  it('takes no count of the rows that an amount is made of for the rows of the sheet', () => {
    const amount = 'Holdings value USD = 24,250,000 USD';
    for (const list of [
      'Holdings\n- Value: 24,250,000 USD (2 rows)',
      'Holdings\n- Value: 24,250,000 USD, 2 rows',
      'Holdings\n- Value: 2 rows, 24,250,000 USD',
      'Holdings: value 24,250,000 USD (2 rows)',
    ])
      expect(read(list)).toEqual([amount]);
    for (const list of [
      'Holdings: value 24,250,000 USD, 3 rows',
      'Holdings\n- Value 24,250,000 USD, paid in 20,000,000 USD, 3 rows',
    ])
      expect(read(list)).toContain('Holdings rows = 3');
    // The only amount of a sheet needs no name where its figure is one of money.
    expect(read('Values: USD 29,000,000 (2 rows)')).toEqual([
      'Values value USD = USD 29,000,000',
      'Values rows = 2',
    ]);
    expect(read('Values: 29,000,000 (2 rows)')).toEqual(['Values rows = 2']);
  });

  it('takes "total" for all there is, and never for one more figure of the last type', () => {
    const [ofCalls = '', ofBack = '', oneCall = '', twoBack = ''] = each;
    expect(flows('- Rows: contributions 1, distributions 2, total 3')).toEqual([
      'Cash flows rows = 3',
      oneCall,
      twoBack,
    ]);
    expect(flows('- Total: 15,000,000')).toEqual(['Cash flows amount USD = 15,000,000']);
    const list = 'Cash flows\n- Contributions: 12,000,000 (total: 15,000,000)';
    expect(read(list)).toEqual([ofCalls]);
    expect(unplaced(list)).toEqual([
      'Contributions: 12,000,000 (total: 15,000,000): It gives two figures and does not say what each is.',
    ]);
    // One figure of two types is of neither.
    for (const both of ['Contributions, distributions', 'Contributions and distributions'])
      expect(read(`Cash flows\n- ${both}: 15,000,000`)).toEqual([]);
    expect(flows('### Rows by type\n- Contributions: 1\n- Distributions: 2')).toEqual([
      oneCall,
      twoBack,
    ]);
    expect(
      flows('Amount by type:\n- Contributions: 12,000,000\n- Distributions: 3,000,000'),
    ).toEqual([ofCalls, ofBack]);
  });
});

describe('what stands at the head of a line, or over it', () => {
  const [calls, back] = ['flow_type.contribution', 'flow_type.distribution'];

  it('is said of all the figures of the line: a vehicle, a year', () => {
    const [one, two] = ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II'];
    const list = `
Holdings
- ${one}: 2 rows, commitment 21,000,000 USD, paid in 20,000,000 USD
- ${two}: commitment 4,000,000 EUR, paid in 4,000,000 EUR, 1 row
- Rows: 3
`;
    expect(read(list)).toEqual([
      `Holdings rows ${one} = 2`,
      `Holdings committed USD ${one} = 21,000,000 USD`,
      `Holdings paidIn USD ${one} = 20,000,000 USD`,
      `Holdings committed EUR ${two} = 4,000,000 EUR`,
      `Holdings paidIn EUR ${two} = 4,000,000 EUR`,
      `Holdings rows ${two} = 1`,
      'Holdings rows = 3',
    ]);
    const years = `
Cash flows
- 2021: contributions 12,000,000, distributions 0, total 12,000,000
- 2024: 1 row, amount 3,000,000
- Contributions 2021: 12,000,000, 2024: 0
`;
    expect(read(years)).toEqual([
      `Cash flows amount USD ${calls} 2021 = 12,000,000`,
      `Cash flows amount USD ${back} 2021 = 0`,
      'Cash flows amount USD 2021 = 12,000,000',
      'Cash flows rows 2024 = 1',
      'Cash flows amount USD 2024 = 3,000,000',
      `Cash flows amount USD ${calls} 2024 = 0`,
    ]);
  });

  it('is said of a currency for the amounts after it alone', () => {
    const list =
      'Holdings: USD: commitment 21,000,000, paid in 20,000,000; EUR: commitment 4,000,000';
    expect(read(list)).toEqual([
      'Holdings committed USD = 21,000,000',
      'Holdings paidIn USD = 20,000,000',
      'Holdings committed EUR = 4,000,000',
    ]);
    expect(read('Holdings\n- Commitment, USD: 21,000,000, EUR: 4,000,000, 3 rows')).toEqual([
      'Holdings committed USD = 21,000,000',
      'Holdings committed EUR = 4,000,000',
    ]);
  });

  it('is each of the titles over a line, until another says the same sort of thing', () => {
    const list = `
## Cash flows
### 2021
#### Contributions
- Rows: 1
- Amount: 12,000,000
### 2024
#### Distributions
- Rows: 1
### All years
- Rows: 2
`;
    expect(read(list)).toEqual([
      `Cash flows rows ${calls} 2021 = 1`,
      `Cash flows amount USD ${calls} 2021 = 12,000,000`,
      `Cash flows rows ${back} 2024 = 1`,
      'Cash flows rows = 2',
    ]);
    const plain = `
Cash flows

Contributions

Rows
Workbook: 1
Source: 2

Amount
Workbook: 12,000,000
Source: 12,000,000

Distributions
Rows: 1
Amount: 3,000,000
`;
    expect(read(plain)).toEqual([
      `Cash flows rows ${calls} = 2`,
      `Cash flows amount USD ${calls} = 12,000,000`,
      `Cash flows rows ${back} = 1`,
      `Cash flows amount USD ${back} = 3,000,000`,
    ]);
    // A title in a list that lost its depth is over the lines beside it.
    expect(read('Cash flows\n- Contributions\n- Rows: 1\n- Distributions\n- Rows: 1')).toEqual([
      `Cash flows rows ${calls} = 1`,
      `Cash flows rows ${back} = 1`,
    ]);
  });

  it('is a total over the lines that stand deeper and say more of it', () => {
    const list = `
Holdings
- Rows: 3
  - Source: 4
- Commitment: 21,000,000 USD
  - Source: 22,000,000 USD
  - Example Cedar Holdings: 13,000,000 USD
  - 2 rows
- Paid in: 20,000,000 USD

Cash flows
- Contributions: 12,000,000
  - Rows: 1
- Rows: 2
`;
    expect(read(list)).toEqual([
      'Holdings rows = 4',
      'Holdings committed USD = 22,000,000 USD',
      'Holdings paidIn USD = 20,000,000 USD',
      `Cash flows amount USD ${calls} = 12,000,000`,
      `Cash flows rows ${calls} = 1`,
      'Cash flows rows = 2',
    ]);
    expect(unplaced(list)).toEqual([
      'Example Cedar Holdings: 13,000,000 USD: It is of "Example Cedar Holdings" and not of the whole sheet.',
    ]);
  });

  it('leaves a column that says it itself: whose a figure is, and that it counts the rows', () => {
    const bySide = `
| Sheet | Rows in workbook | Rows in source | Column | Sum in workbook | Sum in source |
|---|---|---|---|---|---|
| Holdings | 3 | 4 | Paid in | USD 20,000,000 | USD 20,500,000 |
| Values | 2 | 2 | n/a | n/a | n/a |
`;
    const byAmount = `
| Sheet | Rows | Commitment (USD) | Value (USD) |
|---|---|---|---|
| Holdings | 3 | 21,000,000 | 24,250,000 |
`;
    const inWords = 'Holdings: 3 rows, commitment 21,000,000 USD, paid in 20,000,000 USD';
    for (const title of [
      'Counts',
      'Counts and sums',
      '**1. Row counts and column sums**',
      '## Rows & totals per sheet',
      'Counts and sums (workbook / source)',
      'Reconciliation: workbook vs. source',
      'Source totals',
    ]) {
      const under = (text: string): string[] => [title, ...read([title, text].join('\n\n'))];
      expect(under(bySide)).toEqual([
        title,
        'Holdings rows = 4',
        'Holdings paidIn USD = USD 20,500,000',
        'Values rows = 2',
      ]);
      expect(under(byAmount)).toEqual([
        title,
        'Holdings rows = 3',
        'Holdings committed USD = 21,000,000',
        'Holdings value USD = 24,250,000',
      ]);
      expect(under(inWords)).toEqual([
        title,
        'Holdings rows = 3',
        'Holdings committed USD = 21,000,000 USD',
        'Holdings paidIn USD = 20,000,000 USD',
      ]);
    }
    // So does a line of words that names a side.
    const line =
      'Holdings: 3 rows, paid in 20,000,000 USD (source: 4 rows, paid in 20,500,000 USD)';
    expect(read(`Source against workbook\n\n${line}`)).toEqual([
      'Holdings rows = 4',
      'Holdings paidIn USD = 20,500,000 USD',
    ]);
    // It still says it for a column that does not.
    expect(
      read('Rows\n\n| Sheet | Workbook | Source |\n|---|---|---|\n| Holdings | 3 | 4 |'),
    ).toEqual(['Holdings rows = 4']);
  });

  it('is no count for a figure that no sheet has so many rows as', () => {
    const list = 'Rows\n\nHoldings: 24,250,000';
    expect(read(list)).toEqual([]);
    expect(unplaced(list)).toEqual([
      'Holdings: 24,250,000: It does not say whether it counts rows or adds up amounts.',
    ]);
  });

  it('is an amount before the names of the sheets', () => {
    expect(read('Paid in: Holdings 20,000,000 USD, Values 5,000,000 USD')).toEqual([
      'Holdings paidIn USD = 20,000,000 USD',
    ]);
  });

  it('is a count before the years or the types of a table, where only the first line has one', () => {
    const once = `
| Sheet | Rows | Year | Amount |
|---|---|---|---|
| Cash flows | 2 | 2021 | 12,000,000 |
| | | 2024 | 3,000,000 |
`;
    expect(read(once)).toEqual([
      'Cash flows rows = 2',
      'Cash flows amount USD 2021 = 12,000,000',
      'Cash flows amount USD 2024 = 3,000,000',
    ]);
    const eachLine = `
| Sheet | Rows | Type | Amount |
|---|---|---|---|
| Cash flows | 1 | Contributions | 12,000,000 |
| | 1 | Distributions | 3,000,000 |
`;
    expect(read(eachLine)).toEqual([
      `Cash flows rows ${calls} = 1`,
      `Cash flows amount USD ${calls} = 12,000,000`,
      `Cash flows rows ${back} = 1`,
      `Cash flows amount USD ${back} = 3,000,000`,
    ]);
    const across = `
## Cash flows
| Column | Contributions | Distributions |
|---|---|---|
| Rows | 1 | 1 |
| Amount | 12,000,000 | 3,000,000 |
`;
    expect(read(across).toSorted()).toEqual(read(eachLine).toSorted());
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

describe('a day in a line of words', () => {
  const [sep, jun] = ['2026-09-30', '2026-06-30'];
  const both = [`Values value USD ${sep} = $15,000,000`, `Values value USD ${jun} = $14,000,000`];

  it.each([
    ['- NAV as of September 30, 2026: $15,000,000', '- NAV as of June 30, 2026: $14,000,000'],
    ['- NAV: $15,000,000 as of September 30, 2026', '- NAV: $14,000,000 as of June 30, 2026'],
    ['- $15,000,000 at 30 Sep 2026', '- $14,000,000 at 30 Jun 2026'],
    ['- $15,000,000 at 30 Sep 2026 and $14,000,000 at 30 Jun 2026'],
    ['- Sep 30, 2026: $15,000,000', '- Jun 30, 2026: $14,000,000'],
    ['- Value (September 30, 2026): $15,000,000', '- Value (June 30, 2026): $14,000,000'],
    ['### As of September 30, 2026', '- Value: $15,000,000', '### June 30, 2026', '- $14,000,000'],
  ])('is read before the figure and behind it, as people write it: %s', (...lines) => {
    const list = ['## Values', ...lines].join('\n');
    expect(read(list)).toEqual(both);
    expect(unplaced(list)).toEqual([]);
  });

  it.each(['Sheet 1: Values', 'Table 2 - Values', '**1. Values**', '- 1. Values'])(
    'is under the name of a sheet with a number before it: %s',
    (title) => {
      expect(read(`${title}\n  - Rows: 2\n  - NAV: $29,000,000`)).toEqual([
        'Values rows = 2',
        'Values value USD = $29,000,000',
      ]);
    },
  );

  it('is said with the name of the sheet, of every line under it', () => {
    for (const title of ['Values as of September 30, 2026', 'Values (Sep 30, 2026)'])
      expect(read(`### ${title}\n- Rows: 1\n- Value: $15,000,000`)).toEqual([
        `Values rows ${sep} = 1`,
        both[0],
      ]);
    expect(read('Values as of Sep 30, 2026: 1 row, $15,000,000')).toEqual([
      `Values rows ${sep} = 1`,
      both[0],
    ]);
  });

  it('is said of the one figure it stands behind', () => {
    expect(read('Cash flows: 1 contribution in 2021, 1 distribution in 2024, 2 rows')).toEqual([
      'Cash flows rows flow_type.contribution 2021 = 1',
      'Cash flows rows flow_type.distribution 2024 = 1',
      'Cash flows rows = 2',
    ]);
  });

  it.each([
    'from 2021 to 2024',
    'between March 15, 2021 and August 20, 2024',
    'dated 2021-03-15 to 2024-08-20',
    '(2021-2024)',
    '(March 2021 to August 2024)',
    ', 2021 - 2024',
    ', 2021 to 2024',
  ])('is no part of the sheet when two of them say how far it goes: 2 rows %s', (range) => {
    const list = `Cash flows: 2 rows ${range}`.replace(' ,', ',');
    expect(read(list)).toEqual(['Cash flows rows = 2']);
    expect(unplaced(list)).toEqual([]);
  });

  it('is a part that nothing here adds up when a figure is of the days from one to another', () => {
    for (const said of ['2021 to 2023', '2021 - 2023', '2021-2023', 'from 2021 until 2023']) {
      const list = `Cash flows\n- Contributions ${said}: 12,000,000`;
      expect(read(list)).toEqual([]);
      expect(unplaced(list)[0]).toMatch(/: It is of ".*" and not of the whole sheet\.$/);
    }
  });
});

describe('words with more than one figure', () => {
  const [calls, back] = ['flow_type.contribution', 'flow_type.distribution'];
  const counts = [`Cash flows rows ${calls} = 1`, `Cash flows rows ${back} = 1`];

  it.each([
    '1 contribution, 1 distribution, 2 rows',
    '2 rows (1 contribution, 1 distribution)',
    '2 rows (contributions 1, distributions 1)',
    '2 rows: 1 contribution and 1 distribution',
    '2 payments, 1 contribution and 1 distribution',
  ])('count the payments of a type by its name: %s', (said) => {
    expect(read(`Cash flows: ${said}`).toSorted()).toEqual(
      ['Cash flows rows = 2', ...counts].toSorted(),
    );
    expect(unplaced(`Cash flows: ${said}`)).toEqual([]);
  });

  it.each([
    ['- 1 contribution, $12,000,000', '- 1 distribution, $3,000,000'],
    ['- 1 contribution: $12,000,000', '- 1 distribution: $3,000,000'],
    ['- 1 contribution of $12,000,000', '- 1 distribution of $3,000,000'],
    ['- 1 contribution totalling $12,000,000 and 1 distribution totaling $3,000,000'],
    [
      '- Contributions: 1 row totalling $12,000,000',
      '- Distributions: 1 row adding up to $3,000,000',
    ],
    ['- Contributions: $12,000,000 across 1 row', '- Distributions: $3,000,000 from 1 payment'],
    ['- $12,000,000 of contributions (1 row)', '- $3,000,000 in distributions (1 row)'],
  ])('keep a count and an amount apart: %s', (...lines) => {
    const list = ['Cash flows', ...lines].join('\n');
    expect(read(list).toSorted()).toEqual(
      [
        ...counts,
        `Cash flows amount USD ${calls} = $12,000,000`,
        `Cash flows amount USD ${back} = $3,000,000`,
      ].toSorted(),
    );
    expect(unplaced(list)).toEqual([]);
  });

  it.each([
    '3 rows totalling $21,000,000 of commitments and $20,000,000 paid in',
    '3 holdings, $21,000,000 committed, $20,000,000 paid in',
    '3 positions with commitments of $21,000,000 and paid in of $20,000,000',
    '3 rows, commitment $21,000,000 across 2 holdings, paid in $20,000,000 over 2 rows',
    '2 companies, 2 vehicles, 3 rows, commitment $21,000,000, paid in $20,000,000',
    '3 rows covering 3 companies and 2 vehicles, commitment $21,000,000, paid in $20,000,000',
  ])('say what the sheet has of the things it is made of: %s', (said) => {
    const list = `Holdings: ${said}`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = $21,000,000',
      'Holdings paidIn USD = $20,000,000',
    ]);
    expect(unplaced(list)).toEqual([]);
    expect(elsewhere(list)).toEqual([]);
  });

  it('count the rows of each sheet where every figure stands before the name of one', () => {
    for (const list of [
      '3 holdings, 2 values, 2 cash flows',
      '- 3 holdings\n- 2 values\n- 2 cash flows',
      'Number of holdings: 3\nNumber of values: 2\nNumber of cash flows: 2',
    ])
      expect(read(list)).toEqual(['Holdings rows = 3', 'Values rows = 2', 'Cash flows rows = 2']);
    // Behind the name of a sheet they are what that one is made of.
    const list = 'Holdings: 2 companies, 2 vehicles, 3 rows';
    expect(read(list)).toEqual(['Holdings rows = 3']);
    expect(elsewhere(list)).toEqual([]);
  });

  it('leave the count of the sheet where it is when brackets part it by currency', () => {
    for (const [list, why] of [
      [
        'Holdings: 3 rows (2 USD, 1 EUR)',
        'The rows of one currency are not counted by themselves here.',
      ],
      ['Holdings: 3 rows ($21,000,000)', 'It does not say what is added up.'],
    ] as const) {
      expect(read(list)).toEqual(['Holdings rows = 3']);
      expect(unplaced(list)).toEqual([`${list}: ${why}`]);
    }
  });

  it('are read as a person says them, where the file has one sheet to say them of', () => {
    const said = 'We have $21 million committed and $20 million invested';
    expect(read(said, totalsOf(FILE.slice(0, 1)))).toEqual([
      'Holdings committed USD = $21 million',
      'Holdings paidIn USD = $20 million',
    ]);
    expect(read(said)).toEqual([]);
    expect(unplaced(said)).toEqual([`${said}: It does not say which sheet it is of.`]);
  });

  it('take "total value" for the sum of the values where it is just that', () => {
    const list = (value: string): string =>
      `Holdings: 3 rows, total commitment $21,000,000, total value ${value}`;
    const before = ['Holdings rows = 3', 'Holdings committed USD = $21,000,000'];
    expect(read(list('$24,250,000'))).toEqual([...before, 'Holdings value USD = $24,250,000']);
    expect(unplaced(list('$24,250,000'))).toEqual([]);
    const said =
      'Holdings has 3 rows, a total commitment of $21,000,000 and a total value of $24,250,000.';
    expect(read(said)).toEqual([...before, 'Holdings value USD = $24,250,000']);
    // The same words are the value and what was paid out together.
    expect(read(list('$27,250,000'))).toEqual(before);
    expect(unplaced(list('$27,250,000'))).toEqual([
      `${list('$27,250,000')}: "total value" can mean more than the sum of its column, and here it is not that sum.`,
    ]);
    // A sheet of values has no other amount.
    expect(read('Values\n- Total value: $30,000,000')).toEqual(['Values value USD = $30,000,000']);
    // What the lists know and no sheet of its kind has is said, wherever it stands in a line.
    const other = 'Holdings: 3 rows, gain $4,250,000';
    expect(read(other)).toEqual(['Holdings rows = 3']);
    expect(unplaced(other)).toEqual([
      `${other}: The sheet "Holdings" has no amounts called "gain".`,
    ]);
  });

  it.each([
    '$21,000,000 USD + 4,000,000 EUR',
    '21,000,000 USD + 4,000,000 EUR',
    '$21,000,000 USD and 4,000,000 EUR',
    '$21,000,000 USD / 4,000,000 EUR',
    '21,000,000 USD (4,000,000 EUR)',
  ])('are the same amount in two currencies: %s', (said) => {
    for (const list of [`Holdings\n- Commitment: ${said}`, `Holdings: commitment ${said}`]) {
      expect(read(list)).toEqual([
        'Holdings committed USD = 21,000,000 USD',
        'Holdings committed EUR = 4,000,000 EUR',
      ]);
      expect(unplaced(list)).toEqual([]);
    }
  });

  it.each([
    'Commitment total for Holdings is $21,000,000',
    'Commitment total for Holdings: $21,000,000',
    'Total for Commitment in Holdings: $21,000,000',
    'Holdings commitment total: $21,000,000',
    'The sum of the Commitment column in Holdings is $21,000,000',
  ])('are of the sheet that stands behind what is added up: %s', (list) => {
    expect(read(list)).toEqual(['Holdings committed USD = $21,000,000']);
    expect(unplaced(list)).toEqual([]);
  });

  it('are read in cells of words, where no cell is a figure by itself', () => {
    const list = `
Holdings: 3 rows | Commitment $21,000,000 | Paid in: $20,000,000
Values | 2 rows | NAV: $29,000,000
`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = $21,000,000',
      'Holdings paidIn USD = $20,000,000',
      'Values rows = 2',
      'Values value USD = $29,000,000',
    ]);
    expect(unplaced(list)).toEqual([]);
  });

  it('say how many rows have an amount, and no amount', () => {
    for (const said of [
      '3 rows, 2 with a value, $24,250,000',
      '3 rows, 2 with a value: $24,250,000',
      '3 rows, 1 without a value, value $24,250,000',
      '3 rows, value $24,250,000 (2 with a value)',
    ]) {
      expect(read(`Holdings: ${said}`)).toEqual([
        'Holdings rows = 3',
        'Holdings value USD = $24,250,000',
      ]);
      expect(unplaced(`Holdings: ${said}`)).toEqual([]);
    }
    const list = 'Holdings\n- 21 committed';
    expect(read(list)).toEqual([]);
    expect(unplaced(list)).toEqual([
      '21 committed: It does not say whether it counts rows or adds up amounts.',
    ]);
  });

  it.each(['Everything ties: ', 'All checks match. ', 'Result: ', 'Checked and OK: ', ''])(
    'are read behind words on how they compare: %s',
    (before) => {
      const list = `${before}Holdings 3 rows/$21.0m committed, Values 2 rows/$29.0m`;
      expect(read(list)).toEqual([
        'Holdings rows = 3',
        'Holdings committed USD = $21.0m',
        'Values rows = 2',
        'Values value USD = $29.0m',
      ]);
      expect(unplaced(list)).toEqual([]);
    },
  );

  it('say that what came in less what went out is no sum here', () => {
    const list = 'Cash flows: 2 rows, net $9,000,000';
    expect(read(list)).toEqual(['Cash flows rows = 2']);
    expect(unplaced(list)).toEqual([
      `${list}: The sheet "Cash flows" has no amounts called "net".`,
    ]);
  });

  it('are read in a sentence too', () => {
    expect(
      read(
        'Holdings has 3 rows with a total commitment of $21,000,000 and paid in of $20,000,000.',
      ),
    ).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = $21,000,000',
      'Holdings paidIn USD = $20,000,000',
    ]);
    expect(read('In Cash flows there are 2 rows adding up to $15,000,000.')).toEqual([
      'Cash flows rows = 2',
      'Cash flows amount USD = $15,000,000',
    ]);
    for (const list of [
      'Values: 2 rows totalling $29,000,000',
      'Values: 2 valuations, $29,000,000 in total',
    ])
      expect(read(list)).toEqual(['Values rows = 2', 'Values value USD = $29,000,000']);
  });

  it('are one figure where both are the same, and unclear where they are not', () => {
    const same = 'Holdings\n- Rows: 3 of 3 match\n- Commitment: $21,000,000 of $21,000,000';
    expect(read(same)).toEqual(['Holdings rows = 3', 'Holdings committed USD = $21,000,000']);
    for (const all of ['3/3 rows', '3 of 3 rows', '3 out of 3 rows', '3 rows out of 3'])
      expect(read(`Holdings: ${all}`)).toEqual(['Holdings rows = 3']);
    const other = 'Holdings\n- Commitment: $20,000,000 of $21,000,000';
    expect(read(other)).toEqual([]);
    expect(unplaced(other)).toEqual([
      'Commitment: $20,000,000 of $21,000,000: It gives two figures and does not say what each is.',
    ]);
  });

  it('take no number of a row for how many there are', () => {
    const list = `
Cash flows
- Rows: 2
- Rows 5 and 6 of the source are one payment.
- Rows 5, 6 and 9 are totals
- Row 12 has no date
- Line 7: $100,000
`;
    expect(read(list)).toEqual(['Cash flows rows = 2']);
  });

  it('do not say whether a small number of a type is a count or an amount', () => {
    const list = 'Cash flows\n- Contributions: 1\n- Distributions: 3';
    expect(read(list)).toEqual([]);
    const why = 'It does not say whether it counts rows or adds up amounts.';
    expect(unplaced(list)).toEqual([`Contributions: 1: ${why}`, `Distributions: 3: ${why}`]);
    expect(
      read(list.replace('Cash flows', 'Cash flows (USD m)')).map((one) => one.slice(-9)),
    ).toEqual(['1 million', '3 million']);
  });

  it('are given back when nothing here knows what stands behind one', () => {
    const list = 'Holdings\n- Commitment: $20,000,000 for the European ones';
    expect(read(list)).toEqual([]);
    expect(unplaced(list)).toEqual([
      'Commitment: $20,000,000 for the European ones: It is of "the European ones" and not of the whole sheet.',
    ]);
  });
});

describe('a column between the rows of a sheet and its sums', () => {
  const [calls, back] = ['flow_type.contribution', 'flow_type.distribution'];

  it.each(['What is added up', 'Key figure', 'Column summed', ''])(
    'says what is added up, whatever stands over it: %s',
    (over) => {
      for (const sum of ['Total', 'Value', 'Source total']) {
        const list = `
| Sheet | Rows | ${over} | ${sum} |
|---|---|---|---|
| Holdings | 3 | Total paid in (USD) | 20,000,000 |
| Cash flows | 2 | Contributions | 12,000,000 |
| Cash flows | 2 | Distributions | 3,000,000 |
| Cash flows | 2 | Net cash | 9,000,000 |
`;
        expect(read(list)).toEqual([
          'Holdings rows = 3',
          'Holdings paidIn USD = 20,000,000',
          'Cash flows rows = 2',
          `Cash flows amount USD ${calls} = 12,000,000`,
          `Cash flows amount USD ${back} = 3,000,000`,
        ]);
        expect(unplaced(list)).toEqual([
          'Cash flows, 2, Net cash, 9,000,000: The sheet "Cash flows" has no amounts called "Net cash".',
        ]);
      }
    },
  );

  it('is read by the sheet of each line before the figures too', () => {
    const list = `
| Sheet | What | Source | Workbook |
|---|---|---|---|
| Cash flows | Contributions | 12,000,000 | 12,000,000 |
| Cash flows | Distributions | 3,000,000 | 3,000,000 |
`;
    expect(read(list)).toEqual([
      `Cash flows amount USD ${calls} = 12,000,000`,
      `Cash flows amount USD ${back} = 3,000,000`,
    ]);
  });

  it.each([
    [
      'Rows | Sums',
      '3 | Commitment $21,000,000; Paid in $20,000,000',
      '2 | Contributions: $12,000,000, distributions: $3,000,000',
    ],
    [
      'Rows (source) | Rows (workbook) | Amounts | Match',
      '3 | 3 | $21,000,000 committed, $20,000,000 paid in | Yes',
      '2 | 2 | $12,000,000 contributions<br>$3,000,000 distributions | Yes',
    ],
    [
      'Totals',
      '3 rows; Commitment: $21,000,000; Paid in: $20,000,000',
      '2 rows (contributions $12,000,000, distributions $3,000,000)',
    ],
  ])('can hold all sums of a sheet in words: %s', (heads, holdings, flows) => {
    const list = `
| Sheet | ${heads} |
|---|${heads.replace(/[^|]+/g, '---')}|
| Holdings | ${holdings} |
| Cash flows | ${flows} |
`;
    expect(read(list)).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = $21,000,000',
      'Holdings paidIn USD = $20,000,000',
      'Cash flows rows = 2',
      `Cash flows amount USD ${calls} = $12,000,000`,
      `Cash flows amount USD ${back} = $3,000,000`,
    ]);
    expect(unplaced(list)).toEqual([]);
  });

  it('can be the only one with figures, and is then none for how two of them compare', () => {
    const list = (last: string): string => `
| Check | Result |
|---|---|
| Rows in Holdings | 3 of 3 |
| Commitment in Holdings | ${last} |
`;
    expect(read(list('$21,000,000 of $21,000,000'))).toEqual([
      'Holdings rows = 3',
      'Holdings committed USD = $21,000,000',
    ]);
    expect(read(list('$20,000,000 of $21,000,000'))).toEqual(['Holdings rows = 3']);
    expect(unplaced(list('$20,000,000 of $21,000,000'))).toEqual([
      'Commitment in Holdings, $20,000,000 of $21,000,000: It gives two figures and does not say what each is.',
    ]);
    const apart = '| Column | Difference |\n|---|---|\n| Holdings commitment | 0 |';
    expect(read(apart)).toEqual([]);
  });

  it('is of days when a sheet has a line for each, and says how far the rows go when it has one', () => {
    const list = `
| Sheet | Rows | Latest | Value |
|---|---|---|---|
| Values | 1 | Jun 30, 2026 | 14,000,000 |
| Values | 1 | Sep 30, 2026 | 15,000,000 |
`;
    expect(read(list)).toEqual([
      'Values rows 2026-06-30 = 1',
      'Values value USD 2026-06-30 = 14,000,000',
      'Values rows 2026-09-30 = 1',
      'Values value USD 2026-09-30 = 15,000,000',
    ]);
    for (const [heads, cells] of [
      ['First date | Last date', '2021-03-15 | 2024-08-20'],
      ['Dates', '2021 to 2024'],
      ['Comment', 'from the ledger'],
      ['Status', 'complete'],
    ] as const)
      expect(
        read(`
| Sheet | Rows | ${heads} | Amount |
|---|---|${heads.includes('|') ? '---|---|' : '---|'}---|
| Cash flows | 2 | ${cells} | 15,000,000 |
`),
      ).toEqual(['Cash flows rows = 2', 'Cash flows amount USD = 15,000,000']);
  });

  it('that nothing here knows is a remark, unless it tells two lines of a sheet apart', () => {
    const lines = [
      '| Cash flows | 1 | Nordics | 12,000,000 |',
      '| Cash flows | 1 | Baltics | 3,000,000 |',
    ];
    const list = (own: readonly string[]): string =>
      ['| Sheet | Rows | Region | Amount |', '|---|---|---|---|', ...own].join('\n');
    expect(read(list(['| Cash flows | 2 | Nordics | 15,000,000 |']))).toEqual([
      'Cash flows rows = 2',
      'Cash flows amount USD = 15,000,000',
    ]);
    expect(read(list(lines))).toEqual([]);
    expect(unplaced(list(lines))).toEqual([
      'Cash flows, 1, Nordics, 12,000,000: It is of "Nordics" and not of the whole sheet.',
      'Cash flows, 1, Baltics, 3,000,000: It is of "Baltics" and not of the whole sheet.',
    ]);
  });
});

describe('a list of what a plan has in each year', () => {
  const planOf = (...rows: readonly string[]): ControlTotals =>
    totalsOf([
      drawnSheet(
        'Commitment plan',
        ['', 'Vehicle | Year | Planned commitments | Currency', ...rows, ''].join('\n'),
      ),
    ]);

  it('is of every year it names, and of all of them where it names none', () => {
    const plan = planOf(
      'Sample Beach Primary Program | 2026 | 50,000,000 | USD',
      'Sample Beach Primary Program | 2027 | 55,000,000 | USD',
      'Sample Beach Credit Program  | 2026 | 20,000,000 | USD',
      'Sample Beach Credit Program  | 2027 | 25,000,000 | USD',
    );
    const list = `
| Sheet | Column | Year | Source |
|---|---|---|---|
| Commitment plan | Planned commitments | 2026 | 70,000,000 |
| Commitment plan | Planned commitments | 2027 | 80,000,000 |
| Commitment plan | Planned commitments | | 150,000,000 |
`;
    expect(read(list, plan)).toEqual([
      'Commitment plan planned USD 2026 = 70,000,000',
      'Commitment plan planned USD 2027 = 80,000,000',
      'Commitment plan planned USD = 150,000,000',
    ]);
    const { given } = readTotalsList(list, plan);
    expect(given.map((one) => plan.compare(one).agrees)).toEqual([true, true, true]);
  });

  it('does not agree where every year of the plan is one too late', () => {
    const late = planOf(
      'Sample Beach Primary Program | 2027 | 50,000,000 | USD',
      'Sample Beach Credit Program  | 2027 | 20,000,000 | USD',
    );
    const [one] = readTotalsList(
      'Commitment plan, planned commitments 2026: 70,000,000',
      late,
    ).given;
    expect(one).toMatchObject({ measure: 'planned', date: '2026' });
    expect(one === undefined ? null : late.compare(one)).toMatchObject({
      agrees: false,
      inBook: '0.00',
    });
  });

  it('has no place on a sheet whose rows are of no year', () => {
    const terms = totalsOf([
      drawnSheet(
        'Fund terms',
        `
        Fund                        | Sponsor        | Final fund size | Currency
        Example Growth Partners III | Example Growth | 2,500,000,000   | USD
        Example Growth Partners IV  | Example Growth | 3,500,000,000   | USD
        `,
      ),
    ]);
    const list = 'Fund terms, final fund size 2024: 3,500,000,000';
    expect(read(list, terms)).toEqual([]);
    expect(unplaced(list, terms)).toEqual([
      `${list}: The rows of "Fund terms" are of no year here, and this is of "2024".`,
    ]);
  });

  it('is of the year a base case was planned to end in', () => {
    const years = totalsOf([
      drawnSheet(
        'Base case years',
        `
        Company         | Vehicle                  | Case date  | Period end | Revenue, last twelve months | Currency
        Trial Oak Group | Sample Beach Co-Invest I | 2021-05-14 | 2022-12-31 | 61,000,000                  | USD
        Trial Oak Group | Sample Beach Co-Invest I | 2021-05-14 | 2023-12-31 | 66,000,000                  | USD
        `,
      ),
    ]);
    expect(read('Base case years, revenue 2023: 66,000,000', years)).toEqual([
      'Base case years revenueLtm USD 2023 = 66,000,000',
    ]);
  });
});
