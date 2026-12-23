import { describe, expect, it } from 'vitest';
import { createGrid } from 'ag-grid-community';
import type { ITooltipParams } from 'ag-grid-community';
import { parseCsv } from '@pb/validation';
import type { InvestmentSummary } from '@pb/contracts';
import { MISSING } from '../lib/format.js';
import { investmentFixture, openPositions } from '../test/fixtures.js';
import { euroRow, waitingRow } from '../test/fixtures-currency.js';
import { columnsFor, EXPORT_COLUMNS, MIXED_EXPORT_COLUMNS } from './Portfolio.js';

/** What the pointer is told over a figure of one position's row; null when nothing is. */
const told = (field: keyof InvestmentSummary, row: InvestmentSummary): string | null => {
  const getter = columnsFor(false).find((c) => c.field === field)?.tooltipValueGetter;
  if (getter === undefined) throw new Error(`${field} has no tooltip`);
  // The grid hands a getter more than it reads here: the row is all these take.
  const said: unknown = getter({
    data: row,
    value: row[field],
  } as unknown as ITooltipParams<InvestmentSummary>);
  return typeof said === 'string' ? said : null;
};

/** The file of a set of positions, read back: its header and one line per position. */
const fileOf = (rows: InvestmentSummary[], mixed = false): ReturnType<typeof parseCsv> => {
  const api = createGrid(document.createElement('div'), {
    columnDefs: columnsFor(false, mixed),
    rowData: rows,
  });
  const text = api.getDataAsCsv({ columnKeys: mixed ? MIXED_EXPORT_COLUMNS : EXPORT_COLUMNS });
  api.destroy();
  return parseCsv(text ?? '');
};

describe('the positions grid', () => {
  it('says over the amounts of a position whether they are payments or the totals of a statement', () => {
    const stated = investmentFixture({
      payments: 'stated',
      stated: {
        asOf: '2025-03-31',
        source: 'schedule',
        paidIn: '8000000',
        distributions: '0',
      },
      invested: '8000000',
      distributions: '0',
      grossIrr: null,
      irrFlag: 'undated_flows',
    });
    expect(told('invested', stated)).toBe('Stated for Mar 31, 2025');
    expect(told('distributions', stated)).toBe('Stated for Mar 31, 2025');
    expect(told('grossMoic', stated)).toBeNull();
    expect(told('grossIrr', stated)).toBe(
      'Not calculable: payments are known only as totals, without their dates',
    );
  });

  it('says over each figure of a position that its payments are missing', () => {
    const missing = investmentFixture({
      payments: 'missing',
      invested: null,
      distributions: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'payments_missing',
    });
    for (const field of ['invested', 'distributions', 'grossMoic'] as const)
      expect(told(field, missing), field).toBe('Payments missing from the record');
    expect(told('grossIrr', missing)).toBe('Not calculable: payments are missing from the record');
  });

  it('says of a sale whose money is not on record what is missing, and nothing over what was paid in', () => {
    const sale = investmentFixture({
      isActive: false,
      exitDate: '2024-06-14',
      payments: 'missing',
      distributions: null,
      nav: '0',
      navDate: null,
      reported: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'payments_missing',
    });
    expect(told('invested', sale)).toBeNull();
    for (const field of ['distributions', 'grossMoic'] as const)
      expect(told(field, sale), field).toBe('What was received is not on record');
    expect(told('nav', sale)).toBe(
      'Sold on Jun 14, 2024. What was received is not on record: add the payment, or a value of zero if nothing was.',
    );
  });

  it('does not call stated what the statement leaves out, and says when no value is Locked', () => {
    const [, costAlone, neverValued] = openPositions();
    expect(told('invested', costAlone!)).toBe('Stated for Mar 31, 2025');
    expect(told('distributions', costAlone!)).toBe('What was received is not on record');
    expect(told('grossMoic', costAlone!)).toBe('What was received is not on record');
    expect(told('invested', neverValued!)).toBeNull();
    expect(told('nav', neverValued!)).toBe('No Locked valuation');
    expect(told('grossMoic', neverValued!)).toBe('No Locked valuation');
  });

  it('names over a figure the exchange rate it waits for, and leaves the others alone', () => {
    const row = waitingRow();
    const waits = 'No exchange rate for EUR on Jun 30, 2022';
    for (const field of ['distributions', 'grossMoic', 'grossIrr'] as const)
      expect(told(field, row), field).toBe(waits);
    expect(told('invested', row)).toBeNull();
    expect(told('nav', row)).not.toContain('exchange rate');
  });

  it('says in its file which currency each position is kept in, only where one is in another', () => {
    const { header, rows } = fileOf([euroRow(), investmentFixture()], true);
    const kept = header.indexOf('Kept in');
    expect(rows.map((row) => row[kept])).toEqual(['EUR', 'USD']);
    // The amounts of both are in US dollars.
    expect(rows.map((row) => row[header.indexOf('Invested')])).toEqual(['$12.0M', '$6.9M']);
    expect(fileOf([investmentFixture()]).header).not.toContain('Kept in');
  });

  it('shows no investment date where none is on record, and sorts it last either way', () => {
    const [valueAlone] = openPositions();
    const given = investmentFixture({ entryDate: '2021-06-30' });
    const { header, rows } = fileOf([valueAlone!, given]);
    expect(rows.map((row) => row[header.indexOf('Entry')])).toEqual([MISSING, 'Jun 30, 2021']);
    expect(told('entryDate', valueAlone!)).toBe('No investment date on record');
    expect(told('entryDate', given)).toBeNull();
    const sorted = (sort: 'asc' | 'desc'): unknown[] => {
      const api = createGrid(document.createElement('div'), {
        columnDefs: columnsFor(false),
        rowData: [valueAlone!, given, investmentFixture()],
      });
      api.applyColumnState({ state: [{ colId: 'entryDate', sort }] });
      const { rows: file } = parseCsv(api.getDataAsCsv({ columnKeys: ['entryDate'] }) ?? '');
      api.destroy();
      return file.map(([date]) => date);
    };
    expect(sorted('asc')).toEqual(['Nov 15, 2018', 'Jun 30, 2021', MISSING]);
    expect(sorted('desc')).toEqual(['Jun 30, 2021', 'Nov 15, 2018', MISSING]);
  });

  it('says what an IRR runs to and nothing over amounts whose payments are on record', () => {
    const dated = investmentFixture();
    for (const field of ['invested', 'distributions', 'grossMoic'] as const)
      expect(told(field, dated), field).toBeNull();
    expect(told('grossIrr', dated)).toBe('Position cash flows to Jun 30, 2025, XIRR');
  });
});

describe('the file of the positions grid', () => {
  it('says in its last column what the figures of a row rest on, and why one is open', () => {
    const [valueAlone, costAlone, neverValued] = openPositions();
    const { header, rows } = fileOf([
      investmentFixture(),
      investmentFixture({
        payments: 'stated',
        stated: { asOf: '2025-03-31', source: 'schedule', paidIn: '8000000', distributions: '0' },
        invested: '8500000',
        distributions: '0',
        grossIrr: null,
        irrFlag: 'undated_flows',
      }),
      investmentFixture({ irrFlag: 'short_period' }),
      valueAlone!,
      costAlone!,
      neverValued!,
    ]);
    // The columns the file has always had, then the words a cell of it cannot carry.
    expect(header).toEqual([
      'Inv #',
      'Company',
      'Sponsor',
      'Vehicle',
      'Deal type',
      'Entry',
      'Invested',
      'Distributed',
      'NAV',
      'Gross MOIC',
      'Gross IRR',
      'Status',
      'Notes',
    ]);
    const undated =
      'gross IRR not calculable: payments are known only as totals, without their dates';
    expect(rows.map((row) => row.at(-1))).toEqual([
      '',
      `Stated for Mar 31, 2025, with the payments since; ${undated}`,
      'Gross IRR not meaningful: the cash flows cover less than the minimum period',
      'Payments missing from the record; no investment date on record',
      `Stated for Mar 31, 2025; what was received is not on record; ${undated}`,
      'No Locked valuation',
    ]);
    expect(rows[3]!.slice(6, 11)).toEqual([MISSING, MISSING, '$27.4M', MISSING, MISSING]);
  });

  it('says of a sale what is still owed, or what to add, and nothing once it is settled', () => {
    const sale = { isActive: false, exitDate: '2023-09-28' };
    const open = { grossMoic: null, grossIrr: null } as const;
    const { rows } = fileOf([
      investmentFixture({ ...sale, nav: '0', navDate: null, reported: null }),
      investmentFixture({
        ...sale,
        nav: '1400000.00',
        reported: {
          amount: '1400000.00',
          date: '2023-12-31',
          countedFrom: '2023-12-31',
          paidInSince: '0',
          receivedSince: '0',
          usedUp: false,
        },
      }),
      investmentFixture({
        ...sale,
        ...open,
        nav: '0',
        reported: null,
        payments: 'missing',
        distributions: null,
        irrFlag: 'payments_missing',
      }),
      investmentFixture({
        ...sale,
        ...open,
        nav: null,
        navDate: null,
        reported: null,
        irrFlag: 'no_valuation',
      }),
    ]);
    expect(rows.map((row) => row.at(-1))).toEqual([
      '',
      'Sold on Sep 28, 2023. $1,400,000 is still owed, valued on Dec 31, 2023.',
      'Sold on Sep 28, 2023. What was received is not on record: add the payment, or a value of zero if nothing was.',
      'Sold on Sep 28, 2023. No value is on record: add the payment, or a value for what is still owed.',
    ]);
  });
});
