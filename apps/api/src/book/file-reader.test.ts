import { describe, expect, it } from 'vitest';
import { writePdf } from '@pb/pdf';
import type { BookFileReading, BookLists } from '@pb/validation';
import { writeWorkbook } from '@pb/xlsx';
import { bookFileReader } from './file-reader.js';
import type { BookFileInput } from './reader.js';

/* The reader the API runs with: real files, by what they hold (decision 0041, D7 and D10). */

const lists: BookLists = new Map([['vehicle_type', [{ code: 'vehicle_type.cv', label: 'CV' }]]]);
const LIMITS = { maxRows: 100, maxPdfBytes: 1_000_000, maxPages: 20 };
const text = (value: string): Uint8Array => new TextEncoder().encode(value);

const read = (
  fileName: string,
  bytes: Uint8Array,
  more: Partial<BookFileInput> = {},
): Promise<BookFileReading> =>
  bookFileReader.read({ fileName, bytes, lists, bookCurrency: 'USD', limits: LIMITS, ...more });
const rowsOf = async (fileName: string, bytes: Uint8Array) =>
  (await read(fileName, bytes)).rows.map(({ sheet, row, kind, values }) => ({
    sheet,
    row,
    kind,
    name: values.vehicle,
  }));

/** One page of text, the lines from the top and each line in columns. */
const pdf = (...lines: string[][]): Uint8Array =>
  writePdf({
    pages: [
      {
        items: lines.flatMap((columns, line) =>
          columns.map((words, column) => ({
            kind: 'text' as const,
            text: words,
            x: 72 + column * 300,
            y: 720 - line * 18,
            size: 10,
            font: 'Helvetica' as const,
          })),
        ),
      },
    ],
  });
const STATEMENT = pdf(
  ['Example Growth Partners III, L.P.'],
  ['Capital Account Statement'],
  ['As of June 30, 2026'],
  ['Investor: Sample Beach Co-Invest I, L.P.'],
  ['Beginning balance', '$ 1,000,000'],
  ['Net gain', '75,000'],
  ['Ending balance', '$ 1,075,000'],
);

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

  it('reads a PDF as the paper it is, each value with its page', async () => {
    const { rows, sheets } = await read('Q2 statement.pdf', STATEMENT);
    expect(rows).toMatchObject([
      {
        sheet: 'Q2 statement',
        kind: 'statement',
        values: {
          fund: 'Example Growth Partners III, L.P.',
          vehicle: 'Sample Beach Co-Invest I, L.P.',
          asOf: '2026-06-30',
          value: '1075000.00',
        },
        cells: { value: 'page 1' },
      },
    ]);
    expect(sheets).toMatchObject([{ kind: 'statement', confidence: 'sure', needs: [] }]);
  });

  it('reads a PDF with what the person said about it', async () => {
    const choices = {
      sheets: [{ sheet: 'Q2 statement', use: true, fixed: { value: '1,080,000' } }],
    };
    const { rows } = await read('Q2 statement.pdf', STATEMENT, { choices });
    expect(rows[0]?.values.value).toBe('1080000.00');
  });

  it('tells a PDF by what it holds and not by its name', async () => {
    const [row] = (await read('Q2 statement.xlsx', STATEMENT)).rows;
    expect(row?.kind).toBe('statement');
  });

  it('refuses a file it cannot read in a sentence for the person who added it', async () => {
    await expect(read('empty.csv', text(''))).rejects.toMatchObject({
      name: 'BookFileRefusal',
      tooLarge: false,
    });
  });

  it('says what to do about a PDF that is locked, damaged or too large', async () => {
    const written = new TextDecoder('latin1').decode(STATEMENT);
    const locked = written.replace(/trailer\s*<</, (start) => `${start} /Encrypt 99 0 R`);
    const latin1 = (value: string): Uint8Array =>
      Uint8Array.from(value, (letter) => letter.charCodeAt(0));
    await expect(read('locked.pdf', latin1(locked))).rejects.toMatchObject({
      name: 'BookFileRefusal',
      message:
        'This PDF is locked with a password. Save a copy without the password and add that one.',
      tooLarge: false,
    });
    await expect(read('damaged.pdf', text('%PDF-1.4\nnothing more'))).rejects.toMatchObject({
      name: 'BookFileRefusal',
      message: 'This PDF is damaged and cannot be read. Ask the sender for it again.',
      tooLarge: false,
    });
    const limits = { ...LIMITS, maxPdfBytes: 100 };
    await expect(read('large.pdf', STATEMENT, { limits })).rejects.toMatchObject({
      name: 'BookFileRefusal',
      message:
        'This PDF is larger than one that can be read here. Split it, and add the pages with the figures.',
      tooLarge: true,
    });
  });
});
