import { describe, expect, it } from 'vitest';
import type { BookSheetChoice } from '@pb/contracts';
import { readBookFile } from '@pb/validation';
import type { BookFileReading, BookGrid, BookLists } from '@pb/validation';
import type { OwnName } from './by-account.js';
import { readBookSheets } from './sheets.js';
import { gridOf } from './test/papers.js';
import { LIST_SHEETS, NOTICE_SHEETS, STATEMENT_SHEETS } from './test/sheets.js';

/*
 * A statement or a notice in a workbook, laid out as a page (decision 0041, D41): read by the
 * labels of a PDF, each figure with its cell, while a list stays a list.
 */

const FUND = 'Example Growth Partners III, L.P.';
const OURS = 'Sample Beach Co-Invest I, L.P.';
const OURS_TOO = 'Sample Beach Co-Invest II, L.P.';

const LISTS: BookLists = new Map([
  [
    'notice_type',
    [
      { code: 'notice_type.capital_call', label: 'Capital call' },
      { code: 'notice_type.distribution', label: 'Distribution' },
    ],
  ],
]);
const whose = (name: string): OwnName | null =>
  name === OURS || name === OURS_TOO ? { as: 'ours', name } : null;

interface More {
  fileName?: string;
  choices?: readonly BookSheetChoice[];
}
const inputOf = (
  grids: readonly BookGrid[],
  { fileName = 'From the manager.xlsx', choices }: More,
) => ({
  ...{ fileName, grids, whose, lists: LISTS, bookCurrency: 'USD', limits: { maxRows: 6000 } },
  ...(choices === undefined ? {} : { choices: { sheets: [...choices] } }),
});
const read = (grids: readonly BookGrid[], more: More = {}): BookFileReading =>
  readBookSheets(inputOf(grids, more));
const asTable = (grids: readonly BookGrid[], more: More = {}): BookFileReading =>
  readBookFile(inputOf(grids, more));

/** Each row on lines: its sheet and kind, then every value with the cell it stands in. */
const rowsOf = ({ rows }: BookFileReading): string[] =>
  rows.flatMap(({ sheet, kind, values, cells }) => [
    `${sheet}: ${kind}`,
    ...Object.entries(values).flatMap(([key, value]) =>
      value === null
        ? []
        : [`${key} ${value}${cells[key] === undefined ? '' : ` (${cells[key]})`}`],
    ),
  ]);
const sheetsOf = ({ sheets }: BookFileReading): string[] =>
  sheets.map(({ name, kind, use }) => `${name}: ${use ? String(kind) : 'left out'}`);
const saidOf = ({ sheets, rows, findings }: BookFileReading): string[] =>
  [findings, ...[...sheets, ...rows].map((one) => one.findings)]
    .flat()
    .map(
      ({ severity, cell, message }) => `${severity}${cell === null ? '' : ` ${cell}`}: ${message}`,
    );
const warned = (reading: BookFileReading): string[] =>
  saidOf(reading).filter((one) => !one.startsWith('note'));

describe('a statement in a workbook', () => {
  it('is one row, each figure with its cell', () => {
    const reading = read([STATEMENT_SHEETS.administrator()]);
    expect(rowsOf(reading)).toEqual([
      'PCAP Q2 2026: statement',
      `fund ${FUND} (A1)`,
      `vehicle ${OURS} (B4)`,
      'asOf 2026-06-30 (A3)',
      'currency USD',
      'opening 18250000.00 (B7)',
      'contributionsInPeriod 1750000.00 (B8)',
      'distributionsInPeriod 800000.00 (B9)',
      'feesInPeriod 75000.00 (B10)',
      'gainInPeriod 925000.00 (B11)',
      'value 20050000.00 (B13)',
      'committed 25000000.00 (B15)',
      'paidIn 19500000.00 (D8)',
      'distributions 4300000.00 (D9)',
      'unfunded 5500000.00 (B16)',
    ]);
    expect(warned(reading)).toEqual([]);
    const [sheet] = reading.sheets;
    expect(sheet).toMatchObject({ use: true, confidence: 'sure', headerRow: null, needs: [] });
    expect(sheet?.columns.find(({ field }) => field === 'value')).toEqual({
      letter: 'O',
      heading: 'Ending capital balance',
      field: 'value',
      scale: '1',
      samples: ['Ending capital $ 20,050,000'],
      cell: 'B13',
    });
    // A paper is shown page by page beside its figures, and a sheet has its cells.
    const [row] = reading.rows;
    // The row of a sheet that a record is of is the one its main figure stands on.
    expect(row?.row).toBe(13);
    expect(Object.keys(row ?? {})).toEqual(['sheet', 'row', 'kind', 'values', 'cells', 'findings']);
  });

  it.each([
    [
      'the form of the industry, its headings merged over the periods',
      STATEMENT_SHEETS.form(),
      [
        'Reporting Template: statement',
        'fund Example Meadow Growth Fund V, L.P. (A2)',
        `vehicle ${OURS} (B3)`,
        'asOf 2026-06-30 (B6)',
        'currency USD',
        'opening 4000000.00 (B7)',
        'contributionsInPeriod 500000.00 (B8)',
        'distributionsInPeriod 100000.00 (B9)',
        'gainInPeriod 150000.00 (B10)',
        'value 4550000.00 (B11)',
        'paidIn 4200000.00 (D8)',
        'distributions 600000.00 (D9)',
      ],
    ],
    [
      'a letter, with the day in a sentence and the amounts in the last column',
      STATEMENT_SHEETS.letter(),
      [
        'Sheet1: statement',
        'fund Trial Harbor Capital Partners II, L.P. (A1)',
        `vehicle ${OURS} (D3)`,
        'asOf 2026-06-30 (A2)',
        'currency EUR',
        'opening 4000000.00 (D5)',
        'contributionsInPeriod 500000.00 (D6)',
        'distributionsInPeriod 100000.00 (D7)',
        'gainInPeriod 150000.00 (D8)',
        'value 4550000.00 (D9)',
      ],
    ],
    [
      'amounts a format shows in thousands, which the cells hold in full',
      STATEMENT_SHEETS.shownInThousands(),
      [
        'Statement: statement',
        'fund Sample Quarry Credit Fund II, L.P. (A1)',
        `vehicle ${OURS} (B4)`,
        'asOf 2026-06-30 (B3)',
        'currency USD',
        'opening 6120000.00 (B7)',
        'contributionsInPeriod 480000.00 (B8)',
        'distributionsInPeriod 225000.00 (B9)',
        'gainInPeriod 60000.00 (B10)',
        'value 6435000.00 (B11)',
        'committed 9000000.00 (B12)',
        'unfunded 2150000.00 (B13)',
      ],
    ],
    [
      'the period beside what is since inception',
      STATEMENT_SHEETS.sideBySide(),
      [
        'LP Statement: statement',
        'fund Sample Cove Opportunities Fund, L.P. (A1)',
        `vehicle ${OURS} (A3)`,
        'asOf 2026-06-30 (E2)',
        'currency USD',
        'opening 3000000.00 (B6)',
        'contributionsInPeriod 400000.00 (B7)',
        'distributionsInPeriod 250000.00 (B8)',
        'gainInPeriod 110000.00 (B9)',
        'value 3260000.00 (B10)',
        'committed 5000000.00 (E6)',
        'paidIn 3600000.00 (E7)',
        'distributions 900000.00 (E8)',
        'unfunded 1400000.00 (E9)',
      ],
    ],
    [
      'a file kept as text',
      STATEMENT_SHEETS.asText(),
      [
        'statement-q2: statement',
        'fund Example Lantern Secondaries Fund, L.P. (A1)',
        `vehicle ${OURS} (B3)`,
        'asOf 2026-06-30 (B4)',
        'currency GBP',
        'opening 7400000.00 (B6)',
        'contributionsInPeriod 200000.00 (B7)',
        'distributionsInPeriod 350000.00 (B8)',
        'gainInPeriod 180000.00 (B9)',
        'value 7430000.00 (B10)',
      ],
    ],
  ])('reads %s', (_what, grid, rows) => {
    expect(rowsOf(read([grid]))).toEqual(rows);
  });

  it('reads each of our accounts across it as one of its own', () => {
    const reading = read([STATEMENT_SHEETS.accountsAcross()]);
    expect(sheetsOf(reading)).toEqual([
      'Capital accounts: left out',
      `Capital accounts, ${OURS}: statement`,
      `Capital accounts, ${OURS_TOO}: statement`,
    ]);
    expect(rowsOf(reading)).toEqual([
      `Capital accounts, ${OURS}: statement`,
      `fund ${FUND} (A1)`,
      `vehicle ${OURS} (B5)`,
      'asOf 2026-06-30 (A3)',
      'currency USD',
      'opening 2000000.00 (B6)',
      'contributionsInPeriod 100000.00 (B7)',
      'distributionsInPeriod 0.00 (B8)',
      'gainInPeriod 40000.00 (B9)',
      'value 2140000.00 (B10)',
      `Capital accounts, ${OURS_TOO}: statement`,
      `fund ${FUND} (A1)`,
      `vehicle ${OURS_TOO} (C5)`,
      'asOf 2026-06-30 (A3)',
      'currency USD',
      'opening 3000000.00 (C6)',
      'contributionsInPeriod 150000.00 (C7)',
      'distributionsInPeriod 0.00 (C8)',
      'gainInPeriod 60000.00 (C9)',
      'value 3210000.00 (C10)',
    ]);
  });

  /** A small statement of one account. */
  const small = (vehicle: string, closing: string, title: readonly string[][] = []): string[][] => [
    [FUND],
    ...title.map((row) => [...row]),
    ['Investor:', vehicle],
    ['As of', '@2026-06-30'],
    ['Amounts in USD'],
    ['Opening balance', '#2000000'],
    ['Contributions', '#100000'],
    ['Net gain', '#40000'],
    ['Closing balance', closing],
  ];
  const TITLE = [['Capital Account Statement']];

  it('reads two of them on one sheet, one under the other', () => {
    const rows = [...small(OURS, '#2140000', TITLE), [], ...small(OURS_TOO, '#2140000', TITLE)];
    const reading = read([gridOf('Q2', rows)]);
    expect(sheetsOf(reading)).toEqual([
      'Q2, rows 1 to 10: statement',
      'Q2, rows 11 to 19: statement',
    ]);
    expect(rowsOf(reading).filter((one) => /^(?:fund|vehicle|value)/.test(one))).toEqual([
      `fund ${FUND} (A1)`,
      `vehicle ${OURS} (B3)`,
      'value 2140000.00 (B9)',
      `fund ${FUND} (A11)`,
      `vehicle ${OURS_TOO} (B13)`,
      'value 2140000.00 (B19)',
    ]);
  });

  it('reads one on each sheet, beside a sheet with a list, in the order of the sheets', () => {
    const list = gridOf('Commitments', [
      ['Fund', 'Vehicle', 'Commitment', 'Commitment date'],
      [FUND, OURS, '#25000000', '@2021-03-15'],
      [FUND, OURS_TOO, '#15000000', '@2022-06-30'],
    ]);
    const [one, two] = [
      gridOf('I', small(OURS, '#2140000', TITLE)),
      gridOf('II', small(OURS_TOO, '#2140000', TITLE)),
    ];
    const reading = read([one, list, two]);
    expect(sheetsOf(reading)).toEqual(['I: statement', 'Commitments: commitment', 'II: statement']);
    expect(reading.rows.map(({ sheet, kind }) => `${sheet} ${kind}`)).toEqual([
      'I statement',
      'Commitments commitment',
      'Commitments commitment',
      'II statement',
    ]);
    expect(reading.findings.map(({ code }) => code)).not.toContain('no_rows');
  });

  it('knows one by the name of its tab, or of a file with one sheet', () => {
    const untitled = small(OURS, '#2140000');
    expect(rowsOf(read([gridOf('PCAP Q2 2026', untitled)]))).toContain(
      'gainInPeriod 40000.00 (B7)',
    );
    expect(
      rowsOf(read([gridOf('Sheet1', untitled)], { fileName: 'Capital account statement Q2.xlsx' })),
    ).toContain('gainInPeriod 40000.00 (B7)');
  });

  it('takes the list under it as a list, and what the fund holds as the fund’s', () => {
    const own = STATEMENT_SHEETS.administrator();
    const under = (...rows: readonly string[][]): BookGrid => ({
      ...own,
      rows: [...own.rows, ...gridOf('', [[], ...rows]).rows],
    });
    const payments = read([
      under(
        ['Payments in the period'],
        ['Date', 'Transaction', 'Contributions', 'Distributions'],
        ['@2026-04-15', 'Capital call 9', '#1000000', ''],
        ['@2026-05-20', 'Capital call 10', '#750000', ''],
        ['@2026-06-10', 'Distribution 4', '', '#800000'],
      ),
    ]);
    expect(sheetsOf(payments)).toEqual([
      'PCAP Q2 2026: statement',
      'PCAP Q2 2026, from row 18: cash_flow',
    ]);
    expect(rowsOf(payments).slice(0, 15)).toEqual(rowsOf(read([own])));
    expect(rowsOf(payments).slice(15, 20)).toEqual([
      'PCAP Q2 2026, from row 18: cash_flow',
      'date 2026-04-15 (A20)',
      'contribution 1000000.00 (C20)',
      `vehicle ${OURS}`,
      `fund ${FUND}`,
    ]);
    const holdings = read([
      under(
        ['Schedule of investments'],
        ['Company', 'Cost', 'Fair value'],
        ['Trial Cedar Holdings', '#1000000', '#1500000'],
        ['Trial Birch Foods', '#2000000', '#2500000'],
      ),
    ]);
    expect(rowsOf(holdings).slice(15)).toEqual([
      'PCAP Q2 2026, from row 18: fund_holding',
      'company Trial Cedar Holdings (A20)',
      'cost 1000000.00 (B20)',
      'value 1500000.00 (C20)',
      'asOf 2026-06-30',
      `fund ${FUND}`,
      'currency USD',
      'PCAP Q2 2026, from row 18: fund_holding',
      'company Trial Birch Foods (A21)',
      'cost 2000000.00 (B21)',
      'value 2500000.00 (C21)',
      'asOf 2026-06-30',
      `fund ${FUND}`,
      'currency USD',
    ]);
  });

  it('says what the sheet hides, and speaks of it as a sheet', () => {
    const grid = { ...STATEMENT_SHEETS.form(), hidden: { sheet: false, rows: [9], columns: [] } };
    const said = saidOf(read([grid]));
    expect(said).toContain('note: The workbook hides row 9. It is read like the others.');
    expect(said).toContain(
      'warning: The sheet does not name its currency. Its amounts are taken in USD, the currency of the book.',
    );
    expect(said.join(' ')).not.toMatch(/\bpaper\b|\bpage 1\b/i);
  });
});

describe('a notice in a workbook', () => {
  it.each([
    [
      'a call',
      NOTICE_SHEETS.call(),
      [
        'Notice: notice',
        'noticeType notice_type.capital_call (A1)',
        `fund ${FUND} (B2)`,
        `vehicle ${OURS} (B3)`,
        'issueDate 2026-06-22 (B4)',
        'dueDate 2026-07-07 (B5)',
        'amount 1250000.00 (B9)',
        'currency USD',
        'note For investments 1,100,000 and for management fees 150,000.',
      ],
    ],
    [
      'a distribution',
      NOTICE_SHEETS.distribution(),
      [
        'Sheet1: notice',
        'noticeType notice_type.distribution (A2)',
        'fund Sample Oak Buyout Fund IV, L.P. (A1)',
        `vehicle ${OURS} (B3)`,
        'dueDate 2026-05-29 (B4)',
        'amount 850000.00 (B9)',
        'currency USD',
        'note Return of capital 600,000 and realized gain 250,000.',
      ],
    ],
  ])('reads %s', (_what, grid, rows) => {
    expect(rowsOf(read([grid]))).toEqual(rows);
  });

  it('reads our own line of one that lists every partner', () => {
    const reading = read([NOTICE_SHEETS.allPartners()]);
    expect(rowsOf(reading)).toEqual([
      `Call 7, ${OURS}: notice`,
      'noticeType notice_type.capital_call (A1)',
      `fund ${FUND} (B2)`,
      `vehicle ${OURS} (A8)`,
      'issueDate 2026-06-22 (B3)',
      'dueDate 2026-07-07 (B4)',
      'amount 1250000.00 (C8)',
      'currency USD',
    ]);
  });
});

describe('a list in a workbook', () => {
  it.each(Object.entries(LIST_SHEETS))('stays with the reader of tables: %s', (_name, make) => {
    const grid = make();
    expect(read([grid])).toEqual(asTable([grid]));
  });

  it('is one however its title reads, when it is long', () => {
    const rows = Array.from({ length: 420 }, (_one, at) => [
      `Trial Company ${at + 1}`,
      `#${1000 + at}`,
    ]);
    const grid = gridOf('Statement', [
      ['Capital Account Statement'],
      ['Company', 'Closing balance'],
      ...rows,
    ]);
    expect(read([grid])).toEqual(asTable([grid]));
  });

  it('is what a sheet without a title is, unless its labels say all a statement has to', () => {
    const labels = gridOf('Sheet1', [
      ['Revenue', '#1000000'],
      ['EBITDA', '#200000'],
    ]);
    expect(read([labels])).toEqual(asTable([labels]));
  });
});

describe('what a person says of a sheet laid out as a page', () => {
  const grid = STATEMENT_SHEETS.accountsAcross();
  it('gives it back to the reader of tables when it names the row of its headings', () => {
    const choices = [{ sheet: grid.name, use: true, headerRow: 5 }];
    expect(read([grid], { choices })).toEqual(asTable([grid], { choices }));
  });

  it('does the same for what no paper is', () => {
    const choices = [{ sheet: grid.name, use: true, kind: 'commitment' as const }];
    expect(read([grid], { choices })).toEqual(asTable([grid], { choices }));
  });

  it('does not change the reader by an answer about a figure', () => {
    const one = STATEMENT_SHEETS.administrator();
    const plain = rowsOf(read([one]));
    for (const fixed of [
      { unfunded: '5400000' },
      { fund: 'Another Fund' },
      { asOf: '2026-03-31' },
    ]) {
      const [field, value] = Object.entries(fixed)[0] ?? ['', ''];
      const reading = read([one], { choices: [{ sheet: one.name, use: true, fixed }] });
      const given = rowsOf(reading).filter((row) => row.startsWith(`${field} `));
      expect(given).toEqual([expect.stringContaining(value) as string]);
      expect(given[0]).not.toContain('(');
      const others = (rows: readonly string[]): string[] =>
        rows.filter((row) => !row.startsWith(`${field} `));
      expect(others(rowsOf(reading))).toEqual(others(plain));
    }
  });

  it('leaves it out, or one account of it', () => {
    const one = STATEMENT_SHEETS.administrator();
    const out = read([one], { choices: [{ sheet: one.name, use: false }] });
    expect(sheetsOf(out)).toEqual(['PCAP Q2 2026: left out']);
    expect(out.rows).toEqual([]);
    const choices = [{ sheet: `Capital accounts, ${OURS_TOO}`, use: false }];
    expect(read([grid], { choices }).rows.map(({ sheet }) => sheet)).toEqual([
      `Capital accounts, ${OURS}`,
    ]);
  });

  it('makes a sheet of a company’s figures its quarter', () => {
    const quarter = gridOf('Q2', [
      ['Trial Cedar Holdings'],
      ['Quarter ended June 30, 2026'],
      ['Revenue', '', '#41000000'],
      ['Adjusted EBITDA', '', '#8200000'],
      ['Net debt', '', '#20500000'],
    ]);
    const choices = [{ sheet: 'Q2', use: true, kind: 'quarter' as const }];
    const reading = read([quarter], { choices });
    expect(reading.rows).toHaveLength(1);
    expect(reading.rows[0]).toMatchObject({ kind: 'quarter', values: { periodEnd: '2026-06-30' } });
  });
});
