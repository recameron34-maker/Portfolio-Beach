import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import type { CashFlowRow } from '@pb/contracts';
import { BOOK_FILE_LIMITS, readBookFile, workbookGrids } from '@pb/validation';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { tableWorkbook } from '../../lib/table-workbook.js';
import { bookTaxonomy } from '../../test/book-api.js';
import { EXPORT_MADE } from '../../test/downloads.js';
import { BY_TYPE, PAYMENTS, sumLines } from './cash-flow-files.js';
import { contribution, distribution, fundCall, totalsOf } from './cash-flow-fixtures.js';

beforeEach(() => registerTaxonomyLabels(bookTaxonomy().domains.flatMap((domain) => domain.terms)));
afterEach(clearTaxonomyLabels);

/** What stands in each row of a file, under the headings asked for. */
async function under<Row>(
  columns: readonly FileColumn<Row>[],
  rows: readonly Row[],
  ...headings: readonly string[]
): Promise<(string | null)[][]> {
  const { columns: named, lines } = await tableFile('cash_flows', columns, rows).read();
  const at = headings.map((heading) => named.findIndex(([name]) => name === heading));
  return lines.map((line) => at.map((column) => line[column]?.value ?? null));
}

const ROWS: readonly CashFlowRow[] = [
  distribution(),
  contribution(),
  { ...contribution(), flowType: 'flow_type.fee', amount: '-1250.40', source: null },
  { ...distribution(), flowType: 'flow_type.recallable_distribution' },
  { ...fundCall(), clientName: 'Sample Pension Plan', note: 'Paid by the client' },
];

describe('the file of the payments', () => {
  it('has each amount in the column of the page, and once more with its sign', async () => {
    expect(await under(PAYMENTS, ROWS, 'Type', 'Paid out', 'Received', 'Amount')).toEqual([
      ['Distribution', null, '250000.50', '250000.50'],
      ['Contribution', '1800000.00', null, '-1800000.00'],
      ['Fee', '1250.40', null, '-1250.40'],
      ['Recallable distribution', null, '250000.50', '250000.50'],
      ['Contribution', '400000.00', null, '-400000.00'],
    ]);
  });

  it('says what each payment is of and where it came from', async () => {
    const [paid, , booked, , fund] = await under(
      PAYMENTS,
      ROWS,
      'Inv #',
      'Investment or fund',
      'Sponsor fund',
      'Came from',
      'Notice',
    );
    expect(paid).toEqual([
      'INV-0001',
      'Trial Cedar Holdings',
      'Example Growth Partners III',
      'Distribution notice, page 2',
      null,
    ]);
    // A payment its notice booked came from the notice.
    expect(booked?.slice(3)).toEqual([
      'Capital call due May 14, 2025',
      'Capital call due May 14, 2025',
    ]);
    expect(fund).toEqual([
      null,
      'Trial Buyout Fund V',
      'Trial Buyout Fund V',
      'Cash flow form',
      null,
    ]);
  });

  it('is read by Add files as the payments it was made of', async () => {
    const bytes = tableWorkbook(
      { title: 'Cash flows', what: 'A test.', rows: ROWS.length, made: EXPORT_MADE },
      await tableFile('cash_flows', PAYMENTS, ROWS).read(),
    );
    const { rows, sheets } = readBookFile({
      fileName: 'cash-flows-2025-08-15.xlsx',
      grids: await workbookGrids(bytes, { inflateRaw: nodeInflateRaw, limits: BOOK_FILE_LIMITS }),
      lists: new Map(bookTaxonomy().domains.map(({ domain, terms }) => [domain, terms])),
      bookCurrency: 'USD',
      limits: { maxRows: 5000 },
    });
    expect(rows.flatMap(({ findings }) => findings)).toEqual([]);
    expect(sheets.flatMap(({ needs }) => needs)).toEqual([]);
    expect(rows.map(({ kind, values }) => ({ kind, ...values }))).toEqual(
      ROWS.map((row) => ({
        kind: 'cash_flow',
        date: row.date,
        investmentNumber: row.investmentNumber,
        fund: row.sponsorFundName,
        vehicle: row.vehicleName,
        client: row.clientName,
        flowType: row.flowType,
        note: row.note,
        amount: row.amount,
        currency: row.currency,
      })),
    );
  });
});

describe('the file of what they come to', () => {
  it('has a row for each type, then together, then what is left of the two sides', async () => {
    expect(
      await under(BY_TYPE, sumLines(totalsOf()), ...['Type', 'Payments', 'Paid out', 'Received']),
    ).toEqual([
      ['Contribution', '1', '1800000', '0'],
      ['Distribution', '1', '0', '250000.5'],
      ['Together', '2', '1800000', '250000.5'],
      ['Net', null, null, '-1549999.5'],
    ]);
  });
});
