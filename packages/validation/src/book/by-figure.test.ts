import { describe, expect, it } from 'vitest';
import {
  codesOf,
  columnLines,
  drawnSheet,
  gridOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Sheets with a row for each figure (decision 0041, D7): the accounts of one company or of
 * several, an account with a fund, a long list. Every name and figure is invented.
 */

describe('many figures, a row for each', () => {
  it('are of the one company the title names', () => {
    const reading = readSheets(
      gridOf('Trial Cedar', [
        ['Trial Cedar Holdings: financial summary'],
        ['($ in millions)', 'FY2025', 'LTM Q3 2026'],
        ['Revenue', '148.9', '158.9'],
        ['% growth', '6%', '8%'],
        ['EBITDA', '30.1', '33.0'],
        ['EBITDA margin', '20%', '21%'],
        [],
        ['Net debt', '120', '112'],
        ['Headcount', '420', '431'],
      ]),
    );
    const sheet = sheetOf(reading);
    expect(sheet).toMatchObject({ kind: 'quarter', confidence: 'sure', headerRow: 2, needs: [] });
    expect(columnLines(sheet)).toEqual([
      'A ($ in millions): none',
      'B FY2025: periodEnd',
      'C LTM Q3 2026: periodEnd',
    ]);
    expect(sheet.fixed).toEqual([
      { field: 'company', value: 'Trial Cedar Holdings', from: 'the title in A1' },
      { field: 'currency', value: 'USD', from: 'the heading in A2' },
    ]);
    expect(rowLines(reading)).toEqual([
      '3 quarter: periodEnd 2025-12-31 B2, revenueLtm 148900000.00 B3, ebitdaLtm 30100000.00 B5, netDebt 120000000.00 B8, company Trial Cedar Holdings, currency USD',
      '3 quarter: periodEnd 2026-09-30 C2, revenueLtm 158900000.00 C3, ebitdaLtm 33000000.00 C5, netDebt 112000000.00 C8, company Trial Cedar Holdings, currency USD',
    ]);
    expect(sheet.skipped).toEqual([
      {
        row: 1,
        reason: 'It stands over the table.',
        text: 'Trial Cedar Holdings: financial summary',
      },
      { row: 4, reason: 'It is worked out from other figures.', text: '% growth | 6% | 8%' },
      { row: 6, reason: 'It is worked out from other figures.', text: 'EBITDA margin | 20% | 21%' },
      { row: 7, reason: 'It is empty.', text: '' },
      {
        row: 9,
        reason: 'Nothing this portal keeps of a company quarter goes by that name.',
        text: 'Headcount | 420 | 431',
      },
    ]);
    expect(sheet.findings.map(({ code, severity }) => [code, severity])).toEqual([
      ['by_figure', 'note'],
      ['row_unknown', 'warning'],
      ['unit_taken', 'note'],
    ]);
    expect(sheet.findings[1]?.message).toBe(
      'Row 9 ("Headcount") is not read: nothing this portal keeps of a company quarter goes by that name.',
    );
    expect(sheet.rowCount).toBe(2);
  });

  it('are of the company in a column, or in the heading over its figures', () => {
    const inColumn = gridOf('KPIs', [
      ['Company', 'Metric', '6/30/2026', '9/30/2026'],
      ['Trial Cedar Holdings', 'LTM Revenue', '152400000', '158900000'],
      ['', 'LTM EBITDA', '31200000', '33000000'],
      ['Trial Oak Group', 'LTM Revenue', '88100000', '90300000'],
      ['', 'LTM EBITDA', '14600000', '-'],
    ]);
    expect(rowLines(readSheets(inColumn))).toEqual([
      '2 quarter: company Trial Cedar Holdings A2, periodEnd 2026-06-30 C1, revenueLtm 152400000.00 C2, ebitdaLtm 31200000.00 C3, currency USD',
      '2 quarter: company Trial Cedar Holdings A2, periodEnd 2026-09-30 D1, revenueLtm 158900000.00 D2, ebitdaLtm 33000000.00 D3, currency USD',
      '4 quarter: company Trial Oak Group A4, periodEnd 2026-06-30 C1, revenueLtm 88100000.00 C4, ebitdaLtm 14600000.00 C5, currency USD',
      '4 quarter: company Trial Oak Group A4, periodEnd 2026-09-30 D1, revenueLtm 90300000.00 D4, ebitdaLtm none D5, currency USD',
    ]);
    const inBlocks = gridOf('Company financials', [
      ['USD mm', 'Q2 2026', 'Q3 2026'],
      ['Trial Cedar'],
      ['LTM Revenue', '152.4', '158.9'],
      ['Balance sheet'],
      ['Net debt', '118.5', '112'],
      [],
      ['Trial Oak'],
      ['LTM Revenue', '88.1', '90.3'],
      ['Balance sheet'],
      ['Net debt', '60.2', '59.1'],
    ]);
    const blocks = readSheets(inBlocks);
    expect(rowLines(blocks)).toEqual([
      '3 quarter: company Trial Cedar A2, periodEnd 2026-06-30 B1, revenueLtm 152400000.00 B3, netDebt 118500000.00 B5, currency USD',
      '3 quarter: company Trial Cedar A2, periodEnd 2026-09-30 C1, revenueLtm 158900000.00 C3, netDebt 112000000.00 C5, currency USD',
      '8 quarter: company Trial Oak A7, periodEnd 2026-06-30 B1, revenueLtm 88100000.00 B8, netDebt 60200000.00 B10, currency USD',
      '8 quarter: company Trial Oak A7, periodEnd 2026-09-30 C1, revenueLtm 90300000.00 C8, netDebt 59100000.00 C10, currency USD',
    ]);
    expect(sheetOf(blocks).skipped).toEqual([
      {
        row: 2,
        reason: 'It is the heading of the rows under it, and gives their company.',
        text: 'Trial Cedar',
      },
      { row: 4, reason: 'It is a heading over the rows under it.', text: 'Balance sheet' },
      { row: 6, reason: 'It is empty.', text: '' },
      {
        row: 7,
        reason: 'It is the heading of the rows under it, and gives their company.',
        text: 'Trial Oak',
      },
      { row: 9, reason: 'It is a heading over the rows under it.', text: 'Balance sheet' },
    ]);
  });

  it('can stand in one long list, with the figure, the date and the amount side by side', () => {
    const grid = gridOf('Metrics', [
      ['Company', 'Metric', 'Period', 'Value', 'Source'],
      ['Trial Cedar Holdings', 'LTM Revenue', 'Q2 2026', '152400000', 'GP'],
      ['Trial Cedar Holdings', 'LTM EBITDA', 'Q2 2026', '31200000', 'GP'],
      ['Trial Cedar Holdings', 'LTM Revenue', 'Q3 2026', '158900000', 'GP'],
      ['Trial Cedar Holdings', 'Headcount', 'Q3 2026', '431', 'GP'],
    ]);
    const reading = readSheets(grid);
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Company: company',
      'B Metric: none',
      'C Period: periodEnd',
      'D Value: none',
      'E Source: none',
    ]);
    expect(rowLines(reading)).toEqual([
      '2 quarter: company Trial Cedar Holdings A2, periodEnd 2026-06-30 C2, revenueLtm 152400000.00 D2, ebitdaLtm 31200000.00 D3, currency USD',
      '4 quarter: company Trial Cedar Holdings A4, periodEnd 2026-09-30 C4, revenueLtm 158900000.00 D4, ebitdaLtm none, currency USD',
    ]);
    expect(codesOf(reading)).toEqual([
      'by_figure',
      'by_figure',
      'row_unknown',
      'column_unknown',
      'currency_assumed',
      'period_end',
    ]);
  });

  it('are an account when they are of a fund', () => {
    const reading = readSheets(
      gridOf('Example Growth III', [
        ['Example Growth Partners III, L.P.'],
        ['USD', '6/30/2026', '9/30/2026'],
        ['Commitment', '25000000', '25000000'],
        ['Contributions to date', '20000000', '21500000'],
        ['Distributions to date', '8200000', '8200000'],
        ['NAV', '26100000', '27300000'],
        ['TVPI', '1.72x', '1.65x'],
      ]),
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'statement', confidence: 'sure' });
    expect(rowLines(reading)).toEqual([
      '3 statement: asOf 2026-06-30 B2, committed 25000000.00 B3, paidIn 20000000.00 B4, distributions 8200000.00 B5, value 26100000.00 B6, statedMultiple 1.72 B7, fund Example Growth Partners III, L.P., currency USD',
      '3 statement: asOf 2026-09-30 C2, committed 25000000.00 C3, paidIn 21500000.00 C4, distributions 8200000.00 C5, value 27300000.00 C6, statedMultiple 1.65 C7, fund Example Growth Partners III, L.P., currency USD',
    ]);
  });
});

describe('figures by row, in the ways they come', () => {
  const quarters = (months?: string): BookFileReading =>
    readSheets(
      gridOf('Trial Cedar Holdings', [
        ['$ in thousands', 'Q2 2026', 'Q3 2026'],
        ['Revenue', '37,500', '39,200'],
        ['EBITDA', '7,900', '8,300'],
        ['Net debt', '115,000', '112,000'],
      ]),
      months === undefined ? [] : [{ sheet: 'Trial Cedar Holdings', use: true, fixed: { months } }],
    );

  it('asks once whether the figures of a quarter are of twelve months', () => {
    const reading = quarters();
    const sheet = sheetOf(reading);
    expect(sheet.needs).toEqual([
      {
        field: 'months',
        label: 'Revenue and EBITDA cover',
        reason:
          'Column B, "Q2 2026", names a quarter, and nothing says whether its revenue is of that quarter alone or of the twelve months to its end. The record keeps twelve months.',
      },
    ]);
    expect(rowLines(reading)[0]).toBe(
      '2 quarter: periodEnd 2026-06-30 B1, revenueLtm 37500000.00 B2, ebitdaLtm 7900000.00 B3, netDebt 115000000.00 B4, company Trial Cedar Holdings, currency USD',
    );
    expect(reading.rows.map(({ findings }) => findings)).toEqual([
      [
        {
          code: 'asked',
          severity: 'error',
          message: 'It is not settled whether the figure covers twelve months or one quarter.',
          field: 'revenueLtm',
          cell: 'B2',
        },
        {
          code: 'asked',
          severity: 'error',
          message: 'It is not settled whether the figure covers twelve months or one quarter.',
          field: 'ebitdaLtm',
          cell: 'B3',
        },
      ],
      [
        expect.objectContaining({ code: 'asked', field: 'revenueLtm', cell: 'C2' }) as unknown,
        expect.objectContaining({ code: 'asked', field: 'ebitdaLtm', cell: 'C3' }) as unknown,
      ],
    ]);
  });

  it('takes the answer: twelve months are read, a quarter alone is left out with the reason', () => {
    expect(quarters('twelve').rows.flatMap(({ findings }) => findings)).toEqual([]);
    const single = quarters('quarter');
    expect(rowLines(single)).toEqual([
      '4 quarter: periodEnd 2026-06-30 B1, netDebt 115000000.00 B4, company Trial Cedar Holdings, currency USD',
      '4 quarter: periodEnd 2026-09-30 C1, netDebt 112000000.00 C4, company Trial Cedar Holdings, currency USD',
    ]);
    expect(skippedLines(sheetOf(single))).toEqual([
      '2: It covers one quarter, and the record keeps the last twelve months.',
      '3: It covers one quarter, and the record keeps the last twelve months.',
    ]);
  });

  it('reads what a unit column says of each figure, and names the figures it has no place for', () => {
    const reading = readSheets(
      gridOf('KPIs', [
        ['Portfolio company', 'KPI', 'Unit', 'Jun-26', 'Sep-26', 'Dec-26E'],
        ['Trial Cedar Holdings', 'LTM revenue', '$mm', '152.4', '158.9', '165'],
        ['Trial Cedar Holdings', 'Leverage', 'x', '3.6', '3.4', '3.1'],
        ['Trial Cedar Holdings', 'Employees', '#', '420', '431', '440'],
        ['Trial Oak Group', 'LTM revenue', '$mm', '88.1', '90.3', '91'],
        ['Trial Oak Group', 'Employees', '#', '120', '131', '140'],
      ]),
    );
    expect(rowLines(reading)).toEqual([
      '2 quarter: company Trial Cedar Holdings A2, periodEnd 2026-06-30 D1, revenueLtm 152400000.00 D2, currency USD',
      '2 quarter: company Trial Cedar Holdings A2, periodEnd 2026-09-30 E1, revenueLtm 158900000.00 E2, currency USD',
      '5 quarter: company Trial Oak Group A5, periodEnd 2026-06-30 D1, revenueLtm 88100000.00 D5, currency USD',
      '5 quarter: company Trial Oak Group A5, periodEnd 2026-09-30 E1, revenueLtm 90300000.00 E5, currency USD',
    ]);
    const sheet = sheetOf(reading);
    expect(skippedLines(sheet)).toEqual([
      '3: It is worked out from other figures.',
      '4: Nothing this portal keeps of a company quarter goes by that name.',
      '6: Nothing this portal keeps of a company quarter goes by that name.',
    ]);
    expect(saidLines(sheet)).toEqual([
      'note B1: It has a row for each figure: the figures of one company at one date are read together, as one row.',
      'note C1: Column C says what each figure is in, and is read with it.',
      'warning: Rows 4 and 6 ("Employees") are not read: nothing this portal keeps of a company quarter goes by that name.',
      'note F1: Column F, "Dec-26E", is not read: it is a forecast, not a figure on record.',
    ]);
  });

  it('takes the names in the headings, and leaves out the column that adds them up', () => {
    const reading = readSheets(
      gridOf('Comparison', [
        ['Comparison of companies as of September 30, 2026'],
        ['($mm)', 'Trial Cedar', 'Trial Oak', 'Total'],
        ['LTM revenue', '158.9', '90.3', '249.2'],
        ['LTM EBITDA', '33.0', '15.1', '48.1'],
        ['EV', '363', '150', '513'],
      ]),
    );
    expect(columnLines(sheetOf(reading))).toEqual([
      'A ($mm): none',
      'B Trial Cedar: company',
      'C Trial Oak: company',
      'D Total: none',
    ]);
    expect(rowLines(reading)).toEqual([
      '3 quarter: company Trial Cedar B2, revenueLtm 158900000.00 B3, ebitdaLtm 33000000.00 B4, ev 363000000.00 B5, periodEnd 2026-09-30, currency USD',
      '3 quarter: company Trial Oak C2, revenueLtm 90300000.00 C3, ebitdaLtm 15100000.00 C4, ev 150000000.00 C5, periodEnd 2026-09-30, currency USD',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note D2: Column D, "Total", is not read: it is worked out from the columns beside it.',
    );
  });

  it('reads one page about one investment, and asks for the vehicle it does not name', () => {
    const reading = readSheets(
      gridOf('Trial Cedar', [
        ['Trial Cedar Holdings, Inc.'],
        ['As of 30 September 2026'],
        ['Metric', 'Value'],
        ['Cost', '12,500,000'],
        ['Fair value', '18,750,000'],
        ['Distributions', '1,000,000'],
        ['MOIC', '1.6x'],
        ['Ownership', '12.5%'],
      ]),
    );
    const sheet = sheetOf(reading);
    expect(sheet).toMatchObject({ kind: 'holding', confidence: 'likely', headerRow: 3 });
    expect(sheet.needs).toEqual([
      {
        field: 'vehicle',
        label: 'Vehicle',
        reason: 'No column and no title gives the vehicle.',
      },
    ]);
    expect(rowLines(reading)).toEqual([
      '4 holding: cost 12500000.00 B4, value 18750000.00 B5, distributions 1000000.00 B6, statedMultiple 1.6 B7, ownership 0.125 B8, asOf 2026-09-30, company Trial Cedar Holdings, Inc., currency USD',
    ]);
  });

  it('knows two words for one figure when no company has both', () => {
    const reading = readSheets(
      gridOf('Financials', [
        ['USD mm', 'FY2024', 'FY2025'],
        ['Trial Cedar'],
        ['Revenue', '152.4', '158.9'],
        ['Adj. EBITDA', '30', '33'],
        ['Trial Oak'],
        ['Net sales', '88.1', '90.3'],
        ['EBITDA', '14', '15.1'],
        ['Total portfolio'],
        ['Revenue', '240.5', '249.2'],
      ]),
    );
    expect(rowLines(reading)).toEqual([
      '3 quarter: company Trial Cedar A2, periodEnd 2024-12-31 B1, revenueLtm 152400000.00 B3, ebitdaLtm 30000000.00 B4, currency USD',
      '3 quarter: company Trial Cedar A2, periodEnd 2025-12-31 C1, revenueLtm 158900000.00 C3, ebitdaLtm 33000000.00 C4, currency USD',
      '6 quarter: company Trial Oak A5, periodEnd 2024-12-31 B1, revenueLtm 88100000.00 B6, ebitdaLtm 14000000.00 B7, currency USD',
      '6 quarter: company Trial Oak A5, periodEnd 2025-12-31 C1, revenueLtm 90300000.00 C6, ebitdaLtm 15100000.00 C7, currency USD',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '2: It is the heading of the rows under it, and gives their company.',
      '5: It is the heading of the rows under it, and gives their company.',
      '8: It is a heading over the rows under it.',
      '9: It is a total of other rows, and is not compared with them here.',
    ]);
  });

  it('takes a short name alone over the figures once another sheet lists it', () => {
    const accounts = gridOf('Financials', [
      ['USD mm', '6/30/2026', '9/30/2026'],
      ['Cedar'],
      ['LTM Revenue', '152.4', '158.9'],
      ['LTM EBITDA', '30', '33'],
    ]);
    const list = gridOf('Companies', [
      ['Company', 'Sector'],
      ['Cedar', 'Software'],
      ['Oak', 'Software'],
    ]);
    expect(rowLines(readSheets([accounts, list]), 'Financials')).toEqual([
      '3 quarter: company Cedar A2, periodEnd 2026-06-30 B1, revenueLtm 152400000.00 B3, ebitdaLtm 30000000.00 B4, currency USD',
      '3 quarter: company Cedar A2, periodEnd 2026-09-30 C1, revenueLtm 158900000.00 C3, ebitdaLtm 33000000.00 C4, currency USD',
    ]);
    // Alone in its file nobody can tell, so the company is asked.
    expect(sheetOf(readSheets(accounts)).needs.map(({ field }) => field)).toEqual(['company']);
  });

  it('reads the twelve months where a sheet gives them beside the quarter and the budget', () => {
    const reading = readSheets(
      gridOf('Trial Cedar Holdings', [
        ['($mm)', '6/30/2026', '9/30/2026'],
        ['Last twelve months'],
        ['Revenue', '152.4', '158.9'],
        ['Quarter'],
        ['Revenue', '37.5', '39.2'],
        ['Budget'],
        ['Revenue', '39', '40'],
      ]),
    );
    expect(sheetOf(reading).needs).toEqual([]);
    expect(rowLines(reading)).toEqual([
      '3 quarter: periodEnd 2026-06-30 B1, revenueLtm 152400000.00 B3, company Trial Cedar Holdings, currency USD',
      '3 quarter: periodEnd 2026-09-30 C1, revenueLtm 158900000.00 C3, company Trial Cedar Holdings, currency USD',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '2: It is a heading over the rows under it.',
      '4: It is a heading over the rows under it.',
      '5: Row 3 ("Revenue") gives the revenue, last twelve months already.',
      '6: It is a heading over the rows under it.',
      '7: It is a forecast, not a figure on record.',
    ]);
  });

  it('leaves out a whole record by its first row, and one figure by its own', () => {
    const rows = [
      ['Company', 'Metric', 'Period', 'Value'],
      ['Trial Cedar Holdings', 'LTM Revenue', 'Q2 2026', '152400000'],
      ['Trial Cedar Holdings', 'LTM EBITDA', 'Q2 2026', '31200000'],
      ['Trial Cedar Holdings', 'LTM Revenue', 'Q3 2026', '158900000'],
      ['Trial Cedar Holdings', 'LTM EBITDA', 'Q3 2026', '33000000'],
    ];
    const reading = readSheets(gridOf('KPIs', rows), [
      { sheet: 'KPIs', use: true, leaveOut: [2, 5] },
    ]);
    expect(rowLines(reading)).toEqual([
      '4 quarter: company Trial Cedar Holdings A4, periodEnd 2026-09-30 C4, revenueLtm 158900000.00 D4, ebitdaLtm none, currency USD',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '2: You left it out.',
      '3: You left it out.',
      '5: You left it out.',
    ]);
  });

  it('is not taken for a ledger, nor a ledger for it', () => {
    const reading = readSheets(
      gridOf('Activity', [
        ['Date', 'Fund', 'Type', 'Amount'],
        ['2026-03-31', 'Example Growth Partners III', 'Contribution', '1000000'],
        ['2026-03-31', 'Example Growth Partners III', 'Management fee', '20000'],
        ['2026-09-30', 'Example Growth Partners III', 'NAV', '1700000'],
      ]),
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'cash_flow', confidence: 'sure' });
    expect(reading.rows.map(({ kind, row }) => `${kind} ${row}`)).toEqual([
      'cash_flow 2',
      'cash_flow 3',
      'mark 4',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '4: It gives a value at a date, which is no cash flow. "Activity, our value" reads it.',
    ]);
  });
});

describe('one word alone over some of the figures', () => {
  const OVER = ['Trial Cedar Holdings', 'USD in thousands'];
  const ONE = ['Revenue LTM | 100000', 'EBITDA LTM | 20000', 'Net debt | 40000'];
  const read = (lines: string[]): BookFileReading =>
    readSheets(drawnSheet('Figures', `\n${lines.join('\n')}\n`));
  const FIGURES =
    'periodEnd 2026-09-30 B3, revenueLtm 100000000.00 B4, ebitdaLtm 20000000.00 B5, netDebt 40000000.00';

  // Each is the heading of a column on some other sheet.
  it.each(['Leverage', 'Valuation', 'Cash flow', 'Margins', 'Growth', 'Company', 'Investment'])(
    'does not head the sheet, wherever it stands: "%s"',
    (word) => {
      const [revenue = '', ebitda = '', debt = ''] = ONE;
      const inside = read([...OVER, ' | Q3 2026', revenue, ebitda, word, debt]);
      expect(rowLines(inside)).toEqual([
        `4 quarter: ${FIGURES} B7, company Trial Cedar Holdings, currency USD`,
      ]);
      expect(skippedLines(sheetOf(inside)).slice(-1)).toEqual([
        '6: It is a heading over the rows under it.',
      ]);

      const first = read([...OVER, ' | Q3 2026', word, ...ONE]);
      expect(first.rows.map(({ values }) => [values.company, values.netDebt])).toEqual([
        ['Trial Cedar Holdings', '40000000.00'],
      ]);

      // Without a heading over the amounts, the day stands in the title.
      const [name = '', unit = ''] = OVER;
      const plain = read([name, `${unit}, September 30, 2026`, revenue, ebitda, word, debt]);
      expect(plain.rows.map(({ values }) => [values.company, values.periodEnd])).toEqual([
        ['Trial Cedar Holdings', '2026-09-30'],
      ]);
      expect(plain.rows[0]?.values).toMatchObject({ netDebt: '40000000.00' });
    },
  );

  it('is of the figures under it alone, and of no company, beside two dates too', () => {
    const reading = read([
      ...OVER,
      ' | Q3 2026 | Q2 2026',
      'Company',
      'Revenue LTM | 100000 | 95000',
      'Leverage',
      'Net debt | 40000 | 41000',
    ]);
    expect(reading.rows.map(({ values }) => [values.company, values.netDebt])).toEqual([
      ['Trial Cedar Holdings', '40000000.00'],
      ['Trial Cedar Holdings', '41000000.00'],
    ]);
  });

  it('still heads a list of names, with a line of facts over it', () => {
    const reading = read([
      'Clients',
      'Number of clients | 2',
      '',
      'Client name',
      'Sample One',
      'Sample Two',
    ]);
    expect(rowLines(reading)).toEqual([
      '5 client: client Sample One A5',
      '6 client: client Sample Two A6',
    ]);
  });
});

describe('what is recognized and not read', () => {
  it('is a column for each vehicle where nothing says what stands in it', () => {
    const reading = readSheets([
      gridOf('Sheet1', [
        ['Company', 'Sample Beach I', 'Sample Beach II', 'Total'],
        ['Trial Cedar Holdings', '10000000', '2500000', '12500000'],
        ['Trial Oak Group', '5000000', '0', '5000000'],
      ]),
      gridOf('Vehicles', [['Vehicle'], ['Sample Beach I'], ['Sample Beach II']]),
    ]);
    const sheet = sheetOf(reading);
    expect(sheet).toMatchObject({ use: false, kind: null, confidence: 'sure', rowCount: 2 });
    expect(sheet.findings).toEqual([
      {
        code: 'by_party',
        severity: 'warning',
        message:
          'It has a column for each vehicle (B "Sample Beach I" and C "Sample Beach II"), and nothing says what the figures under them are, so it is not read. Say what the rows are, or write it in a line over the table, such as "Commitments by vehicle".',
        field: null,
        cell: 'B1',
      },
    ]);
    // Names with the form of our vehicles are enough where no other sheet lists them.
    const alone = readSheets(
      gridOf('Sheet1', [
        ['Company', 'Sample Beach Co-Invest I', 'Sample Beach Co-Invest II'],
        ['Trial Cedar Holdings', '10000000', '2500000'],
      ]),
    );
    expect(sheetOf(alone).findings[0]?.code).toBe('by_party');
  });

  it('is money by quarter or by year without its dates', () => {
    const reading = readSheets(
      gridOf('Cash flows by year', [
        ['', '2024', '2025'],
        ['Contributions', '2000000', '0'],
        ['Distributions', '1000000', '3000000'],
        ['Net', '-1000000', '3000000'],
      ]),
    );
    expect(sheetOf(reading)).toMatchObject({
      use: false,
      kind: 'cash_flow',
      confidence: 'sure',
      findings: [
        {
          code: 'flows_by_period',
          severity: 'warning',
          message:
            'It adds cash flows up by period, and is not read: a cash flow is recorded on the day it was paid. Add the list with a date on each line.',
        },
      ],
    });
  });
});
