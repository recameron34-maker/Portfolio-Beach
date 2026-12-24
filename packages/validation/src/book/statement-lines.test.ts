import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { BookFileReading } from './reading.js';

/*
 * The lines of an account statement (decision 0041, D7): what administrators call each, which of
 * them are added up, and which have others in them already. Every name and figure is invented.
 */

const TOP = [
  'Example Growth Partners III, L.P.',
  'Investor: Sample Beach Fund of Funds I',
  'Capital account statement as of September 30, 2026',
  ' | Quarter to date',
];
const [OPENING, MOVED] = [
  'Beginning balance | 9000000',
  ['Contributions | 1000000', 'Distributions | -200000'],
];
/** A statement with the lines between what moved and its closing balance, which begin on row 8. */
const statement = (...lines: string[]): BookFileReading => {
  const all = [...TOP, OPENING, ...MOVED, ...lines, 'Ending balance | 10000000'];
  return readSheets(drawnSheet('Statement', `\n${all.join('\n')}\n`));
};
/** The fees and the gain of its one record, each with the cells it came from. */
const both = ({ rows }: BookFileReading): string[] =>
  rows.flatMap(({ values, cells }) =>
    ['feesInPeriod', 'gainInPeriod'].map((key) =>
      `${values[key] ?? 'none'} ${cells[key] ?? ''}`.trim(),
    ),
  );
const [LAID_OUT, NO_CURRENCY] = ['It has a row for each figure', 'The file names no currency'];
/** What is said of the sheet beside how it is laid out and its currency. */
const said = (reading: BookFileReading): string[] =>
  saidLines(sheetOf(reading)).filter(
    (line) => !line.includes(LAID_OUT) && !line.includes(NO_CURRENCY),
  );
const skipped = (reading: BookFileReading): string[] =>
  skippedLines(sheetOf(reading)).filter((line) => !line.includes('stands over the table'));

describe('the words administrators use for a line', () => {
  it.each([
    ['opening', 'Balance, beginning of period|Beginning NAV - Net of Incentive Allocation'],
    ['contributionsInPeriod', 'Contributions - Cash & Non-Cash|Contributions (cash and non-cash)'],
    ['distributionsInPeriod', 'Distributions - Cash & Non-Cash'],
    [
      'feesInPeriod',
      'Total partnership expenses|(Partnership Expenses - Total)|Management fee waiver|' +
        'Management Fee Rebate|Management fee offset|Fee Waiver|(Placement Fees)|Interest expense|' +
        'Total Offsets to Fees & Expenses (applied during period)|Total management fees',
    ],
    [
      'gainInPeriod',
      'Interest income|Dividend income|Interest and dividend income|Other Income/(Expense)|' +
        'Net investment loss|Total Net Operating Income / (Expense)|Net loss|' +
        'Net realized gain (loss) on investments|Net realized gain on investments|' +
        'Net change in unrealized appreciation (depreciation) on investments|' +
        'Change in unrealized gain (loss) on investments|Net realized and unrealized gain on investments|' +
        "Net increase (decrease) in partners' capital resulting from operations|" +
        'Net increase in net assets from operations',
    ],
    ['value', "Partners' capital, end of period|Ending NAV - Net of Incentive Allocation"],
    ['committed', 'Total Commitment'],
    ['unfunded', 'Ending Unfunded Commitment'],
  ])('knows those for %s', (field, words) => {
    const read = words
      .split('|')
      .map((text) => [text, fieldsOfHeading('statement', readHeading(text))[0]?.field]);
    expect(read).toEqual(words.split('|').map((text) => [text, field]));
  });

  it.each([
    [
      'it is of the start of the period',
      'Beginning Unfunded Commitment:|Unfunded commitment, beginning of period',
    ],
    [
      'it is worked out from the contributions and the distributions',
      'Total Cash / Non-Cash Flows|Net cash flow|Net capital activity',
    ],
    [
      'it is the sponsor\u2019s share of the gains, which the record does not keep apart',
      'Incentive Allocation - Paid During the Period|Accrued Incentive Allocation - Periodic Change|' +
        'Accrued Incentive Allocation - Ending Period Balance|Carried interest|Carried interest allocation|' +
        'Change in accrued carried interest',
    ],
  ])('leaves out what no record keeps: %s', (reason, words) => {
    for (const text of words.split('|'))
      expect([text, fieldsOfHeading('statement', readHeading(text))[0]]).toEqual([
        text,
        { field: null, strength: 'strong', reason },
      ]);
  });

  it('knows no change of a loss, which could be either way', () => {
    for (const text of ['Net change in unrealized depreciation', 'Change in unrealized loss'])
      expect(fieldsOfHeading('statement', readHeading(text))[0]?.field ?? null).toBe(null);
  });
});

describe('the fees and expenses of a statement', () => {
  it('are what a total under them says, when they add up to it', () => {
    const reading = statement(
      'Management fees | -50000',
      'Professional fees | -5000',
      'Other expenses | -5000',
      'Total expenses | -60000',
      'Net gain | 260000',
    );
    expect(both(reading)).toEqual(['-60000.00 B11', '260000.00 B12']);
    expect(said(reading)).toEqual([]);
    expect(skipped(reading)).toEqual([
      '8: It is part of row 11 ("Total expenses"), which has it already.',
      '9: It is part of row 11 ("Total expenses"), which has it already.',
      '10: It is part of row 11 ("Total expenses"), which has it already.',
    ]);
  });

  it('are added to a total that the amounts show to be without them', () => {
    const reading = statement(
      'Management fees | -50000',
      'Professional fees | -5000',
      'Other expenses | -5000',
      'Total expenses | -10000',
      'Net gain | 260000',
    );
    expect(both(reading)).toEqual(['-60000.00 B8, B11', '260000.00 B12']);
    expect(said(reading)).toEqual([
      'note: Rows 8 and 11 are added up as the fees and expenses in the period.',
    ]);
  });

  it('are taken to be in a total that they do not add up to, and that is said', () => {
    const reading = statement(
      'Management fees | -50000',
      'Total expenses | -75000',
      'Net gain | 275000',
    );
    expect(both(reading)).toEqual(['-75000.00 B9', '275000.00 B10']);
    expect(said(reading)).toEqual([
      'warning A9: Row 9 ("Total expenses") is taken to have row 8 in it, and row 8 alone does not come to it. Check that it does not come on top.',
    ]);
  });

  it('cannot be in a total that is smaller', () => {
    const reading = statement(
      'Management fees | -50000',
      'Total expenses | -10000',
      'Net gain | 260000',
    );
    expect(both(reading)[0]).toBe('-60000.00 B8:B9');
  });

  it('are less what was offset or waived, whatever its sign', () => {
    for (const [fee, offset, expense, sum] of [
      ['55000', '-5000', '10000', '60000.00'],
      ['55000', '5000', '10000', '60000.00'],
      ['-55000', '5000', '-10000', '-60000.00'],
      ['-55000', '-5000', '-10000', '-60000.00'],
    ] as const) {
      const reading = statement(
        `Management fees | ${fee}`,
        `Management fee offset | ${offset}`,
        `Partnership expenses | ${expense}`,
        'Net gain | 260000',
      );
      expect([fee, offset, both(reading)[0]]).toEqual([fee, offset, `${sum} B8:B10`]);
      const changed = `note: Row 9: "${offset}" is taken off the fees and expenses in the period, because it is called "Management fee offset".`;
      expect(said(reading).includes(changed)).toBe(fee.startsWith('-') === offset.startsWith('-'));
    }
  });

  it('are not counted twice when a summary under the account gives them again', () => {
    const reading = statement(
      'Management fees | -50000',
      'Partnership expenses | -10000',
      'Net gain | 260000',
      'Ending balance | 10000000',
      'Summary of fees',
      'Management fees | -50000',
      'Partnership expenses | -10000',
    );
    expect(both(reading)).toEqual(['-60000.00 B8:B9', '260000.00 B10']);
    expect(skipped(reading)).toEqual([
      '12: It is a heading over the rows under it.',
      '13: It gives the same as row 8.',
      '14: It gives the same as row 9.',
      '15: It gives the same as row 11.',
    ]);
  });
});

describe('a total that not every record has', () => {
  it('is said to be blank, with what to do for the lines beside it', () => {
    const lines = [
      'Statements as of September 30, 2026',
      ' | Quarter to date',
      'Example Growth Partners III, L.P.',
      'Opening balance | 9000000',
      'Management fees | -50000',
      'Partnership expenses | -10000',
      'Total expenses | -60000',
      'Ending balance | 10000000',
      'Example Growth Partners IV, L.P.',
      'Opening balance | 5000000',
      'Management fees | -40000',
      'Ending balance | 6000000',
    ];
    const read = (...leaveOut: number[]): BookFileReading =>
      readSheets(drawnSheet('Statement', `\n${lines.join('\n')}\n`), [
        { sheet: 'Statement', use: true, leaveOut },
      ]);
    const fees = ({ rows }: BookFileReading): string[] =>
      rows.map(({ values, cells }) => `${values.feesInPeriod} ${cells.feesInPeriod}`);
    expect(fees(read())).toEqual(['-60000.00 B7', 'null undefined']);
    expect(said(read())).toEqual([
      'warning A7: Row 7 ("Total expenses") is blank for the record on row 10, where "Management fees" is not, so the fees and expenses in the period are a gap there. Fill it in, or take row 7 out to have the lines added up.',
    ]);
    expect(fees(read(7))).toEqual(['-60000.00 B5:B6', '-40000.00 B11']);
  });
});

describe('a line a person leaves out', () => {
  const lines = [
    ...TOP,
    OPENING,
    ...MOVED,
    'Management fees | -50000',
    'Partnership expenses | -10000',
    'Total expenses | -75000',
    'Net gain | 275000',
    'Ending balance | 10000000',
    'Ending NAV, gross of accrued carry | 10300000',
  ];
  const without = (...leaveOut: number[]): BookFileReading =>
    readSheets(drawnSheet('Statement', `\n${lines.join('\n')}\n`), [
      { sheet: 'Statement', use: true, leaveOut },
    ]);

  it('gives its place to the one that was not read because of it', () => {
    expect(without().rows[0]?.values.value).toBe('10000000.00');
    const reading = without(12);
    expect(reading.rows.map(({ values, cells }) => [values.value, cells.value])).toEqual([
      ['10300000.00', 'B13'],
    ]);
    expect(skipped(reading)).toContain('12: You left it out.');
  });

  it('gives a total back to its parts', () => {
    expect(both(without())).toEqual(['-75000.00 B10', '275000.00 B11']);
    const reading = without(10);
    expect(both(reading)).toEqual(['-60000.00 B8:B9', '275000.00 B11']);
    expect(said(reading).filter((line) => line.includes('Total expenses'))).toEqual([]);
    expect(skipped(reading)).toContain('10: You left it out.');
  });

  it('takes the whole record with it where the record stands on it', () => {
    const reading = without(5);
    expect(reading.rows).toEqual([]);
  });
});

describe('a list of statements', () => {
  const list = (...rows: string[]): BookFileReading =>
    readSheets(
      drawnSheet(
        'Statements 2026-09-30',
        `
        Investor: Sample Beach Fund of Funds I
        Fund | Opening balance | Contributions | Distributions | Management fees | Expenses | Net gain | Closing balance
        ${rows.join('\n')}
        `,
      ),
    );

  it('is not asked for its unit because the fees of a quarter are small', () => {
    const reading = list(
      'Example Growth Partners III, L.P. | 9000000 | 50000 | 10000 | -50000 | -10000 | 20000 | 9000000',
      'Example Growth Partners IV, L.P. | 5000000 | 0 | 0 | -40000 | -5000 | 45000 | 5000000',
    );
    expect(sheetOf(reading).needs).toEqual([]);
    expect(both(reading)).toEqual([
      '-60000.00 E3:F3',
      '20000.00 G3',
      '-45000.00 E4:F4',
      '45000.00 G4',
    ]);
    expect(said(reading)).toContain(
      'note: Columns E and F are added up as the fees and expenses in the period.',
    );
  });

  it('is asked where its balances are small', () => {
    const reading = list(
      'Example Growth Partners III, L.P. | 9000 | 50 | 10 | -50 | -10 | 20 | 9000',
    );
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['scale']);
  });
});

describe('the gain of a statement', () => {
  it('is what moved from operations, with its parts left out', () => {
    const reading = statement(
      'Net investment loss | -60000',
      'Net realized gain (loss) on investments | 100000',
      'Net change in unrealized appreciation (depreciation) on investments | 160000',
      "Net increase in partners' capital resulting from operations | 200000",
    );
    expect(both(reading)).toEqual(['none', '200000.00 B11']);
    expect(said(reading)).toEqual([]);
  });

  it('is added up from its parts, and income is in the net of it', () => {
    const reading = statement(
      'Interest income | 1000',
      'Dividend income | 2000',
      'Partnership expenses | -63000',
      'Net investment loss | -60000',
      'Realized gain on investments | 100000',
      'Unrealized gain on investments | 160000',
    );
    expect(both(reading)).toEqual(['-63000.00 B10', '200000.00 B11:B13']);
    expect(said(reading)).toEqual([
      'note: Rows 11 to 13 are added up as the net gain or loss in the period.',
    ]);
    expect(skipped(reading)).toEqual([
      '8: It is part of row 11 ("Net investment loss"), which has it already.',
      '9: It is part of row 11 ("Net investment loss"), which has it already.',
    ]);
  });

  it('is less than nothing under a heading that names only a loss', () => {
    const [bare, minus] = ['60000', '-60000'].map((amount) =>
      statement(`Net loss | ${amount}`),
    ) as [BookFileReading, BookFileReading];
    expect([both(bare)[1], both(minus)[1]]).toEqual(['-60000.00 B8', '-60000.00 B8']);
    expect(said(bare)).toEqual([
      'note: Row 8: "60000" is read as a loss, because it is called "Net loss".',
    ]);
    expect(said(minus)).toEqual([]);
  });
});

describe('the balances of a statement', () => {
  const account = (...lines: string[]): BookFileReading =>
    readSheets(drawnSheet('Statement', `\n${lines.join('\n')}\n`));
  const ends = ({ rows }: BookFileReading): string[] =>
    rows.map(({ values, cells }) =>
      ['asOf', 'opening', 'value'].map((key) => `${values[key]} ${cells[key]}`).join(', '),
    );
  const lines = (first: string, last: string): string[] => [
    `${first} | 9000000`,
    ...MOVED,
    'Net income | 200000',
    `${last} | 10000000`,
  ];
  it.each([
    ['Net asset value as of June 30, 2026', 'Net asset value as of September 30, 2026'],
    ['Balance at July 1, 2026', 'Balance at September 30, 2026'],
    ["Partners' capital, 6/30/2026", "Partners' capital, 9/30/2026"],
  ])('are the opening one, and the closing one of the day: %s', (first, last) => {
    const reading = account(...TOP.slice(0, 2), ' | Amount', ...lines(first, last));
    expect(sheetOf(reading).needs).toEqual([]);
    expect(ends(reading)).toEqual(['2026-09-30 A8, 9000000.00 B4, 10000000.00 B8']);
    expect(said(reading)).toEqual(['note B3: Column B holds the figures that column A names.']);
  });

  it('close one quarter and open the next', () => {
    const reading = account(
      ...TOP.slice(0, 2),
      ' | Amount',
      'Net asset value as of March 31, 2026 | 8000000',
      'Contributions | 1000000',
      ...lines('Net asset value as of June 30, 2026', 'Net asset value as of September 30, 2026'),
      'Commitment | 20000000',
    );
    expect(ends(reading)).toEqual([
      '2026-06-30 A6, 8000000.00 B4, 9000000.00 B6',
      '2026-09-30 A10, 9000000.00 B6, 10000000.00 B10',
    ]);
    expect(reading.rows.map(({ values }) => values.contributionsInPeriod)).toEqual([
      '1000000.00',
      '1000000.00',
    ]);
    // What stands under both is of the last day.
    expect(reading.rows.map(({ values }) => values.committed)).toEqual([null, '20000000.00']);
  });

  it('without a day are told by what moved between them, and that is said', () => {
    const reading = account(...TOP, ...lines('Net asset value', 'Net asset value'));
    const [row] = reading.rows;
    expect([row?.values.opening, row?.values.value]).toEqual(['9000000.00', '10000000.00']);
    expect(said(reading)).toEqual([
      'note: Row 5 ("Net asset value") is read as the opening balance, because what moved stands between it and row 9 ("Net asset value").',
    ]);
  });

  it('are the one of the later day where nothing moved between them', () => {
    for (const [first, second] of [
      ['June 30, 2026 | 9000000', 'September 30, 2026 | 10000000'],
      ['September 30, 2026 | 10000000', 'June 30, 2026 | 9000000'],
    ] as const) {
      const reading = account(
        ...TOP.slice(0, 2),
        ' | Amount',
        `Net asset value as of ${first}`,
        `Net asset value as of ${second}`,
        'Commitment | 20000000',
      );
      const [row] = reading.rows;
      expect([row?.values.opening, row?.values.value, row?.values.asOf]).toEqual([
        undefined,
        '10000000.00',
        '2026-09-30',
      ]);
      expect(skipped(reading)).toEqual([
        first.startsWith('June')
          ? '4: It is of an earlier date than row 5.'
          : '5: It is of an earlier date than row 4.',
      ]);
    }
  });
});

describe('the reporting template of the industry', () => {
  const reading = readSheets(
    drawnSheet(
      'Reporting template',
      `
      Example Growth Partners III, L.P.
      A. Capital Account Statement for Investor: Sample Beach Fund of Funds I
       | LP #5's Allocation of Total Fund | | | Total Fund (incl. GP Allocation) | |
       | QTD (Jul-26 - Sep-26) | YTD (Jan-26 - Sep-26) | Since Inception (May-19 - Sep-26) | QTD (Jul-26 - Sep-26) | YTD (Jan-26 - Sep-26) | Since Inception (May-19 - Sep-26)
      A.1 NAV Reconciliation and Summary of Fees, Expenses & Incentive Allocation
      Beginning NAV - Net of Incentive Allocation | 9000000 | 8000000 | 0 | 90000000 | 80000000 | 0
      Contributions - Cash & Non-Cash | 1000000 | 3000000 | 13000000 | 10000000 | 30000000 | 130000000
      Distributions - Cash & Non-Cash (input positive values) | 200000 | 500000 | 1300000 | 2000000 | 5000000 | 13000000
      Total Cash / Non-Cash Flows | 800000 | 2500000 | 11700000 | 8000000 | 25000000 | 117000000
      (Management Fees - Gross of Offsets, Waivers & Rebates): | -55000 | -165000 | -770000 | -550000 | -1650000 | -7700000
      Management Fee Rebate | 0 | 0 | 0 | 0 | 0 | 0
      (Partnership Expenses - Total): | -10000 | -30000 | -140000 | -100000 | -300000 | -1400000
      (Partnership Expenses - Accounting, Administration & IT) | -4000 | -12000 | -56000 | -40000 | -120000 | -560000
      (Partnership Expenses - Audit & Tax Preparatory) | -6000 | -18000 | -84000 | -60000 | -180000 | -840000
      (Total Offsets to Fees & Expenses (applied during period)): | 5000 | 15000 | 70000 | 50000 | 150000 | 700000
      (Advisory Fee Offset) | 2000 | 6000 | 28000 | 20000 | 60000 | 280000
      (Monitoring Fee Offset) | 3000 | 9000 | 42000 | 30000 | 90000 | 420000
      Reconciliation for Unapplied Offset Balance (Roll-forward)
      Beginning Balance | 1000 | 1000 | 0 | 10000 | 10000 | 0
      Plus: Total Offsets to Fees & Expenses (recognized during period) | 5000 | 15000 | 71000 | 50000 | 150000 | 710000
      Less: Total Offsets to Fees & Expenses (applied during period) | 5000 | 15000 | 70000 | 50000 | 150000 | 700000
      Ending Balance (Unapplied Offset Balance) | 1000 | 1000 | 1000 | 10000 | 10000 | 10000
      Fee Waiver | 0 | 0 | 0 | 0 | 0 | 0
      Interest Income | 0 | 0 | 0 | 0 | 0 | 0
      Dividend Income | 0 | 0 | 0 | 0 | 0 | 0
      (Interest Expense) | 0 | 0 | 0 | 0 | 0 | 0
      Other Income/(Expense) | 0 | 0 | 0 | 0 | 0 | 0
      Total Net Operating Income / (Expense) | -60000 | -180000 | -840000 | -600000 | -1800000 | -8400000
      (Placement Fees) | 0 | 0 | 0 | 0 | 0 | 0
      Realized Gain / (Loss) | 100000 | 100000 | 400000 | 1000000 | 1000000 | 4000000
      Change in Unrealized Gain / (Loss) | 160000 | -420000 | -1260000 | 1600000 | -4200000 | -12600000
      Ending NAV - Net of Incentive Allocation | 10000000 | 10000000 | 10000000 | 100000000 | 100000000 | 100000000
      Incentive Allocation - Paid During the Period | 0 | 0 | 0 | 0 | 0 | 0
      Accrued Incentive Allocation - Periodic Change | 20000 | 60000 | 300000 | 200000 | 600000 | 3000000
      Accrued Incentive Allocation - Ending Period Balance | 300000 | 300000 | 300000 | 3000000 | 3000000 | 3000000
      Ending NAV - Gross of Accrued Incentive Allocation | 10300000 | 10300000 | 10300000 | 103000000 | 103000000 | 103000000
      A.2 Commitment Reconciliation:
      Total Commitment | 20000000 | 20000000 | 20000000 | 200000000 | 200000000 | 200000000
      Beginning Unfunded Commitment: | 8000000 | 10000000 | 20000000 | 80000000 | 100000000 | 200000000
      (Less Contributions) | -1000000 | -3000000 | -13000000 | -10000000 | -30000000 | -130000000
      Plus Recallable Distributions | 0 | 0 | 0 | 0 | 0 | 0
      (Less Expired/Released Commitments) | 0 | 0 | 0 | 0 | 0 | 0
      +/- Other Unfunded Adjustment | 0 | 0 | 0 | 0 | 0 | 0
      Ending Unfunded Commitment | 7000000 | 7000000 | 7000000 | 70000000 | 70000000 | 70000000
      `,
    ),
  );

  it('is one statement of our account', () => {
    expect(reading.rows.map(({ values }) => values)).toEqual([
      expect.objectContaining({
        fund: 'Example Growth Partners III, L.P.',
        vehicle: 'Sample Beach Fund of Funds I',
        asOf: '2026-09-30',
        periodStart: '2026-07-01',
        opening: '9000000.00',
        contributionsInPeriod: '1000000.00',
        distributionsInPeriod: '200000.00',
        feesInPeriod: '-60000.00',
        gainInPeriod: '200000.00',
        value: '10000000.00',
        committed: '20000000.00',
        unfunded: '7000000.00',
        paidIn: '13000000.00',
        distributions: '1300000.00',
      }),
    ]);
  });

  it('says of every line that is not read why', () => {
    const lines = skippedLines(sheetOf(reading));
    expect(lines.filter((line) => line.includes('goes by that name'))).toEqual([
      '42: Nothing this portal keeps of a capital account statement goes by that name.',
      '43: Nothing this portal keeps of a capital account statement goes by that name.',
    ]);
    const inside = `It is of row 18 ("Reconciliation for Unapplied Offset Balance (Roll-forward)"), a balance beside the account's own.`;
    expect(lines.filter((line) => line.includes("the account's own"))).toEqual(
      [19, 20, 21, 22].map((row) => `${row}: ${inside}`),
    );
  });

  it('has nothing to check but the basis of three lines, a second balance and two lines without a place', () => {
    const warned = sheetOf(reading).findings.filter(({ severity }) => severity === 'warning');
    expect(warned.map(({ code, message }) => `${code} ${/\d+/.exec(message)?.[0]}`)).toEqual([
      'column_differs 36',
      'row_unknown 42',
      'row_unknown 43',
      'heading_loose 6',
      'heading_loose 10',
      'heading_loose 32',
    ]);
  });
});
