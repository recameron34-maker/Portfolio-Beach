import { describe, expect, it } from 'vitest';
import { writePdf } from '@pb/pdf';
import type { BookLists } from '@pb/validation';
import { writeTableWorkbook, writeWorkbook } from '@pb/xlsx';
import type { TableCell } from '@pb/xlsx';
import { MACRO_WORD_MAIN, deckFile, wordFile } from '../test/office-files.js';
import { bookFileReader } from './file-reader.js';
import type { BookFileInput, ReadBookFile } from './reader.js';

/* The reader the API runs with: real files, by what they hold (decision 0041, D7 and D10). */

const lists: BookLists = new Map([['vehicle_type', [{ code: 'vehicle_type.cv', label: 'CV' }]]]);
const LIMITS = { maxRows: 100, maxPdfBytes: 1_000_000, maxPages: 20 };
const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const latin1 = (value: string): Uint8Array =>
  Uint8Array.from(value, (letter) => letter.charCodeAt(0));

const read = (
  fileName: string,
  bytes: Uint8Array,
  more: Partial<BookFileInput> = {},
): Promise<ReadBookFile> =>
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

  it('reads a sheet laid out as a page by the words of a PDF, each value with its cell', async () => {
    const said = (v: string): TableCell => ({ t: 'text', v });
    const money = (v: string): TableCell => ({ t: 'number', v, style: 'money' });
    const bytes = writeTableWorkbook({
      sheets: [
        {
          name: 'Q2 2026',
          rows: [
            [said('Example Growth Partners III, L.P.')],
            [said('Capital Account Statement')],
            [said('As of June 30, 2026')],
            [said('Investor'), said('Sample Beach Co-Invest I, L.P.')],
            [said('Balance, March 31, 2026'), money('1000000'), { t: 'empty' }, said('Commitment')],
            [said('Net gain'), money('75000'), { t: 'empty' }, money('5000000')],
            [said('Balance, June 30, 2026'), money('1075000')],
          ],
        },
      ],
    });
    const { sheets, rows } = await read('statement.xlsx', bytes);
    expect(sheets.map(({ name, kind, headerRow }) => [name, kind, headerRow])).toEqual([
      ['Q2 2026', 'statement', null],
    ]);
    expect(rows).toMatchObject([
      {
        row: 7,
        values: { asOf: '2026-06-30', opening: '1000000.00', value: '1075000.00' },
        cells: { opening: 'B5', value: 'B7' },
      },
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

  it('draws the pages of a PDF, each amount, date and name with its place', async () => {
    const { pageCount, pages } = await bookFileReader.pages({
      bytes: STATEMENT,
      from: 1,
      limits: LIMITS,
    });
    expect(pageCount).toBe(1);
    expect(pages).toMatchObject([{ page: 1, width: 612, height: 792, state: 'read' }]);
    expect(pages[0]?.pieces.map(({ kind, text: words }) => `${kind}: ${words}`)).toContain(
      'words: Sample Beach Co-Invest I, L.P.',
    );
    const amount = pages[0]?.pieces.find(({ text: words }) => words === '$ 1,075,000');
    expect(amount).toEqual({
      text: '$ 1,075,000',
      kind: 'amount',
      left: 372,
      right: expect.closeTo(424.8, 0) as number,
      up: 612,
      size: 10,
    });
    const later = await bookFileReader.pages({ bytes: STATEMENT, from: 2, limits: LIMITS });
    expect(later).toEqual({ pageCount: 1, pages: [] });
  });

  it('draws no page of a workbook or of a locked PDF, and says why', async () => {
    const pages = (bytes: Uint8Array) => bookFileReader.pages({ bytes, from: 1, limits: LIMITS });
    await expect(pages(text('Vehicle\nSample'))).rejects.toMatchObject({
      name: 'BookFileRefusal',
      message: 'Only a PDF has pages to point at.',
    });
    const written = new TextDecoder('latin1').decode(STATEMENT);
    const locked = written.replace(/trailer\s*<</, (start) => `${start} /Encrypt 99 0 R`);
    await expect(pages(latin1(locked))).rejects.toMatchObject({
      message: expect.stringContaining('This PDF is locked') as unknown,
    });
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

  it('says what to do about a PDF that is locked or too long, which can be kept all the same', async () => {
    const written = new TextDecoder('latin1').decode(STATEMENT);
    const locked = written.replace(/trailer\s*<</, (start) => `${start} /Encrypt 99 0 R`);
    expect(await read('locked.pdf', latin1(locked))).toEqual({
      rows: [],
      sheets: [],
      pages: [],
      findings: [
        {
          code: 'not_read',
          severity: 'error',
          message:
            'This PDF is locked, so no figure can be read from it. Keep it as a document, or save a copy without the password and add that one for its figures.',
          field: null,
          cell: null,
        },
      ],
    });
    const limits = { ...LIMITS, maxPdfBytes: 100 };
    expect((await read('large.pdf', STATEMENT, { limits })).findings).toMatchObject([
      {
        message:
          'This PDF is longer than one that can be read here. Keep it as a document, or split it and add the pages with the figures.',
      },
    ]);
  });

  it('lets a PDF it cannot make out be kept: what shows a PDF passes over many a slip', async () => {
    const written = new TextDecoder('latin1').decode(STATEMENT);
    const slip = written.replace('\nendstream', '\n(never closed\nendstream');
    for (const bytes of [latin1(slip), text('%PDF-1.4\nnothing more')])
      expect(await read('slip.pdf', bytes)).toMatchObject({
        rows: [],
        pages: [],
        findings: [
          {
            code: 'not_read',
            message:
              'This PDF is damaged, or saved in a way that cannot be read here. If it opens on your computer, keep it as a document, or print it to a new PDF and add that one for its figures. If it does not open, ask the sender for it again.',
          },
        ],
      });
  });

  it('hands back the words of a paper, page by page', async () => {
    const { pages } = await read('Q2 statement.pdf', STATEMENT);
    expect(pages).toHaveLength(1);
    expect(pages?.[0]).toContain('Capital Account Statement');
  });

  it('takes a Word or PowerPoint file for what it says and never for figures', async () => {
    const memo = wordFile(['Investment memo', 'Trial Cedar Holdings', 'Revenue 120.5']);
    const deck = deckFile([{}, { title: 'Management presentation', lines: ['Q2'] }]);
    for (const [name, bytes, words] of [
      ['Memo.docx', memo, 'Investment memo\nTrial Cedar Holdings\nRevenue 120.5'],
      ['Deck.pptx', deck, 'Management presentation\nQ2'],
    ] as const) {
      const reading = await read(name, bytes);
      expect(reading, name).toMatchObject({ rows: [], sheets: [], pages: [words] });
      expect(reading.findings, name).toMatchObject([
        { severity: 'error', message: expect.stringMatching(/^Figures are not read from a Word/) },
      ]);
    }
  });

  it('refuses one the hub would not keep, in the words of the hub', async () => {
    const memo = wordFile(['Investment memo']);
    const cases: [string, Uint8Array, string][] = [
      ['Memo.docx', wordFile(['A memo'], { type: MACRO_WORD_MAIN }), 'This file holds macros'],
      ['Memo.docm', memo, 'A file that ends in .docm is not kept. Save it as a Word document'],
      ['Memo.doc', text('an old one'), 'A file that ends in .doc is not kept.'],
      ['Deck.ppt', text('an old one'), 'Save it as a PowerPoint presentation (.pptx)'],
      [
        'Memo.pptx',
        memo,
        'The name of this file ends in .pptx, but its content is something else.',
      ],
      ['Memo.docx', text('no Word file'), 'its content is something else'],
      ['Memo.docx', memo.slice(0, 200), 'This file is damaged and cannot be opened.'],
    ];
    for (const [name, bytes, words] of cases)
      await expect(read(name, bytes), name).rejects.toMatchObject({
        name: 'BookFileRefusal',
        message: expect.stringContaining(words),
      });
  });
});
