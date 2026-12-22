import { describe, expect, it } from 'vitest';
import { writeWorkbook } from '@pb/xlsx';
import type { BookLists } from '@pb/validation';
import { bookFileReader } from './file-reader.js';
import { BookFileRefusal } from './reader.js';

/* The reader the API runs with: real files, by what they hold (decision 0041, D7). */

const lists: BookLists = new Map([['vehicle_type', [{ code: 'vehicle_type.cv', label: 'CV' }]]]);
const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const rowsOf = async (fileName: string, bytes: Uint8Array) =>
  bookFileReader
    .read({
      fileName,
      grids: await bookFileReader.grids({ fileName, bytes }),
      lists,
      bookCurrency: 'USD',
      limits: { maxRows: 100 },
    })
    .rows.map(({ sheet, row, kind, values }) => ({ sheet, row, kind, name: values.vehicle }));

describe('the reader of files', () => {
  it('reads a workbook, each row with where it stands', async () => {
    const bytes = writeWorkbook([
      {
        name: 'Vehicles',
        rows: [
          ['Vehicle', 'Type', 'Currency'],
          ['Sample Beach Co-Invest I', 'CV', 'USD'],
        ],
      },
    ]);
    expect(await rowsOf('book.xlsx', bytes)).toEqual([
      { sheet: 'Vehicles', row: 2, kind: 'vehicle', name: 'Sample Beach Co-Invest I' },
    ]);
  });

  it('reads a text file, whatever its name says', async () => {
    const bytes = text('Vehicle,Type,Currency\nSample Beach Co-Invest I,CV,USD\n');
    const rows = await rowsOf('Vehicles.txt', bytes);
    expect(rows.map(({ row, kind, name }) => ({ row, kind, name }))).toEqual([
      { row: 2, kind: 'vehicle', name: 'Sample Beach Co-Invest I' },
    ]);
  });

  it('refuses a file it cannot read in a sentence for the person who added it', async () => {
    const refused = Promise.resolve(
      bookFileReader.grids({ fileName: 'empty.csv', bytes: text('') }),
    );
    await expect(refused).rejects.toBeInstanceOf(BookFileRefusal);
    await expect(refused).rejects.toMatchObject({ tooLarge: false });
  });
});
