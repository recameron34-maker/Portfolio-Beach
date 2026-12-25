import { deflateRawSync } from 'node:zlib';
import { writeStyledWorkbook, writeWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { encodeUtf8, writeZip } from '@pb/xlsx/package';
import { describe, expect, it } from 'vitest';
import { csvLines, parseCsv } from '../csv.js';
import {
  BOOK_FILE_LIMITS,
  BookFileError,
  UNSAVED_FORMULA,
  bookGrids,
  csvGrids,
  textOfBytes,
  workbookGrids,
} from './grids.js';
import type { BookCell, BookGrid } from './reading.js';

/*
 * A file becomes grids of cells as the file holds them (decision 0041, D7). Everything named here
 * is invented for its case.
 */

const options = { inflateRaw: nodeInflateRaw, limits: BOOK_FILE_LIMITS };
const texts = (grid: BookGrid | undefined): string[][] =>
  (grid?.rows ?? []).map((row) => row.map((cell) => cell.text));
const plain = (cell: BookCell | undefined): [string, string] => [
  cell?.kind ?? '',
  cell?.text ?? '',
];

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PR = 'http://schemas.openxmlformats.org/package/2006/relationships';

/** A workbook of one sheet as a spreadsheet program writes it: the cells given, the formats by code. */
function workbook(
  sheetData: string,
  more: {
    formats?: string[];
    properties?: string;
    state?: string;
    after?: string;
    cols?: string;
  } = {},
): Uint8Array {
  const formats = more.formats ?? [];
  const relationship = (id: string, kind: string, target: string): string =>
    `<Relationship Id="${id}" Type="${NS_R}/${kind}" Target="${target}"/>`;
  const parts: Record<string, string> = {
    '_rels/.rels': `<Relationships xmlns="${NS_PR}">${relationship('rId1', 'officeDocument', 'xl/workbook.xml')}</Relationships>`,
    'xl/workbook.xml':
      `<workbook xmlns="${NS}" xmlns:r="${NS_R}">${more.properties ?? ''}<sheets>` +
      `<sheet name="Data" sheetId="1"${more.state === undefined ? '' : ` state="${more.state}"`} r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${NS_PR}">${relationship('rId1', 'worksheet', 'worksheets/sheet1.xml')}${relationship('rId2', 'styles', 'styles.xml')}</Relationships>`,
    'xl/styles.xml':
      `<styleSheet xmlns="${NS}"><numFmts>${formats.map((code, i) => `<numFmt numFmtId="${164 + i}" formatCode="${code.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"/>`).join('')}</numFmts>` +
      `<cellXfs><xf numFmtId="0"/>${formats.map((_, i) => `<xf numFmtId="${164 + i}"/>`).join('')}</cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${NS}">${more.cols ?? ''}<sheetData>${sheetData}</sheetData>${more.after ?? ''}</worksheet>`,
  };
  return writeZip(
    Object.entries(parts).map(([name, xml]) => {
      const data = encodeUtf8(xml);
      return { name, data, deflated: new Uint8Array(deflateRawSync(data)) };
    }),
  );
}

const firstRow = async (
  cells: string,
  formats: string[] = [],
  properties = '',
): Promise<BookCell[]> => {
  const [grid] = await workbookGrids(
    workbook(`<row r="1">${cells}</row>`, { formats, properties }),
    options,
  );
  return [...(grid?.rows[0] ?? [])];
};

describe('csvLines', () => {
  it('keeps every line, blank ones included, so a row number is the one a spreadsheet shows', () => {
    expect(csvLines('a,b\n\n"x\ny",2\r\n\r\nlast', ',')).toEqual([
      ['a', 'b'],
      [''],
      ['x\ny', '2'],
      [''],
      ['last'],
    ]);
  });

  it('ends a line at a lone carriage return, and takes the delimiter it is given', () => {
    expect(csvLines('a;b\r1,5;2\r', ';')).toEqual([
      ['a', 'b'],
      ['1,5', '2'],
    ]);
    expect(csvLines('', ',')).toEqual([]);
  });

  it('takes a quote for one only where a cell starts, so an inch mark swallows nothing', () => {
    expect(csvLines('Trial 5" Pipe Co,100\n "a, b" ,2', ',')).toEqual([
      ['Trial 5" Pipe Co', '100'],
      [' a, b ', '2'],
    ]);
  });

  it('leaves parseCsv as it was for the files the older intakes take', () => {
    expect(parseCsv('\ufeffa,b\r\n1,"x, ""y"""\r\n\r\n2,\n')).toEqual({
      header: ['a', 'b'],
      rows: [
        ['1', 'x, "y"'],
        ['2', ''],
      ],
    });
  });
});

describe('csvGrids', () => {
  it('reads a comma file as one grid named after the file, blank lines kept', () => {
    const [grid, ...more] = csvGrids(
      'Company,Cost\n\nTrial Cedar,"3,250,000"\n',
      'Holdings Q3.csv',
    );
    expect(more).toEqual([]);
    expect(grid?.name).toBe('Holdings Q3');
    expect(texts(grid)).toEqual([['Company', 'Cost'], [''], ['Trial Cedar', '3,250,000']]);
    expect(grid?.rows[2]?.[1]).toEqual({ text: '3,250,000', kind: 'text', percent: false });
    expect(grid?.rows[1]?.[0]?.kind).toBe('empty');
  });

  it('finds the delimiter the file uses: a semicolon, a tab, a bar', () => {
    const european = 'Gesellschaft;Kosten;Wert\nTrial Cedar;1,5;2,5\nTrial Birch;3,5;4,5\n';
    expect(texts(csvGrids(european, 'a.csv')[0])[1]).toEqual(['Trial Cedar', '1,5', '2,5']);
    const tabbed = 'Schedule, as of 30 Sep 2026\nCompany\tCost\nTrial, Cedar\t1,000\n';
    expect(texts(csvGrids(tabbed, 'a.tsv')[0])).toEqual([
      ['Schedule, as of 30 Sep 2026'],
      ['Company', 'Cost'],
      ['Trial, Cedar', '1,000'],
    ]);
    expect(texts(csvGrids('A|B\n1|2\n', 'a.txt')[0])).toEqual([
      ['A', 'B'],
      ['1', '2'],
    ]);
  });

  it('takes the delimiter a first line states, and does not count that line as Excel does not', () => {
    expect(texts(csvGrids('sep=;\nA;B\n1,5;2\n', 'a.csv')[0])).toEqual([
      ['A', 'B'],
      ['1,5', '2'],
    ]);
  });

  it('knows an Excel error left in a text file, and a cell of spaces as empty', () => {
    const [grid] = csvGrids('A,B,C\n#REF!,   ,#1 choice\n', 'a.csv');
    expect(grid?.rows[1]?.map((c) => c.kind)).toEqual(['error', 'empty', 'text']);
  });

  it('takes the marks a chat puts around a table for no row, and leaves every row where it was', () => {
    expect(texts(csvGrids('```csv\r\nA,B\r\n1,2\r\n```\r\n', 'a.csv')[0])).toEqual([
      [''],
      ['A', 'B'],
      ['1', '2'],
      [''],
    ]);
  });

  it('gives one empty grid for a file with nothing in it', () => {
    expect(csvGrids('', 'empty.csv')).toEqual([{ name: 'empty', rows: [] }]);
  });
});

describe('workbookGrids', () => {
  it('reads text, numbers, flags and errors, each as what it is', async () => {
    const row = await firstRow(
      '<c r="A1" t="inlineStr"><is><t>Trial Cedar</t></is></c><c r="B1"><v>3703703.6699999999</v></c>' +
        '<c r="C1"><v>1.25E+7</v></c><c r="D1" t="b"><v>1</v></c><c r="E1" t="e"><v>#DIV/0!</v></c>' +
        '<c r="G1" t="inlineStr"><is><t xml:space="preserve">  </t></is></c><c r="H1" t="d"><v>2026-09-30T00:00:00</v></c>' +
        // No program writes a day that there is not, and a file can hold one all the same.
        '<c r="I1" t="d"><v>2026-13-45</v></c>',
    );
    expect(row.map(plain)).toEqual([
      ['text', 'Trial Cedar'],
      ['number', '3703703.67'],
      ['number', '12500000'],
      ['flag', 'TRUE'],
      ['error', '#DIV/0!'],
      ['empty', ''],
      ['empty', ''],
      ['date', '2026-09-30'],
      ['text', '2026-13-45'],
    ]);
  });

  it('reads a date cell as its day in both day counts, with or without a time of day', async () => {
    const formats = ['m/d/yyyy', 'yyyy-mm-dd h:mm', 'mmm-yy', 'h:mm'];
    const cells =
      '<c r="A1" s="1"><v>46295</v></c><c r="B1" s="2"><v>46295.604166666664</v></c>' +
      '<c r="C1" s="3"><v>46266</v></c><c r="D1" s="4"><v>0.5</v></c><c r="E1" s="1"><v>0</v></c>';
    expect(await firstRow(cells, formats)).toEqual([
      { text: '2026-09-30', kind: 'date', percent: false },
      { text: '2026-09-30', kind: 'date', percent: false },
      { text: '2026-09-01', kind: 'date', percent: false, shown: { monthOnly: true } },
      { text: '0.5', kind: 'number', percent: false },
      { text: '0', kind: 'number', percent: false },
    ]);
    const [first] = await firstRow(
      '<c r="A1" s="1"><v>44833</v></c>',
      formats,
      '<workbookPr date1904="1"/>',
    );
    expect(plain(first)).toEqual(['date', '2026-09-30']);
  });

  it('says what a number format shows beside the number: a percentage, a currency, thousands', async () => {
    const formats = [
      '0.0%',
      '_($* #,##0.00_);_($* (#,##0.00)',
      '[$€-407]#,##0.00',
      '#,##0.0,,',
      '#,##0,"k"',
      '[$EUR] #,##0',
      '#,##0.00 "GBP"',
      '0.0"x"',
      '#,##0.00_);[Red](#,##0.00)',
      '#,##0.0,,,',
      '#,##0\\ [$CHF]',
      '0.0 "of cost"',
    ];
    const cells = formats
      .map(
        (_, i) =>
          `<c r="${String.fromCharCode(65 + i)}1" s="${i + 1}"><v>${i === 0 ? '0.125' : '4700000'}</v></c>`,
      )
      .join('');
    const row = await firstRow(cells, formats);
    expect(row.map((c) => [c.percent, c.shown])).toEqual([
      [true, undefined],
      [false, { currency: '$' }],
      [false, { currency: '€' }],
      [false, { dividedBy: '1000000' }],
      [false, { dividedBy: '1000' }],
      [false, { currency: 'EUR' }],
      [false, { currency: 'GBP' }],
      [false, undefined],
      [false, undefined],
      [false, { dividedBy: '1000000000' }],
      [false, { currency: 'CHF' }],
      [false, undefined],
    ]);
    expect(row[3]?.text).toBe('4700000');
  });

  it('marks a formula whose result was never saved as an error, and not as an empty cell', async () => {
    const row = await firstRow(
      '<c r="A1"><f>SUM(B1:B9)</f></c><c r="B1" t="str"><f>""</f><v></v></c>',
    );
    expect(row.map(plain)).toEqual([
      ['error', UNSAVED_FORMULA],
      ['empty', ''],
    ]);
  });

  it('does so for a result left empty, and for the nought a program writes that works nothing out', async () => {
    const cells =
      '<c r="A1"><f>SUM(B1:B9)</f><v></v></c><c r="B1"><f>SUM(C1:C9)</f><v>0</v></c><c r="C1"><v>0</v></c>';
    expect((await firstRow(cells)).map(plain)).toEqual([
      ['error', UNSAVED_FORMULA],
      ['number', '0'],
      ['number', '0'],
    ]);
    // Such a program asks for everything to be worked out when the file is opened.
    const asked = '<calcPr calcId="124519" fullCalcOnLoad="1"/>';
    expect((await firstRow(cells, [], asked)).map(plain)).toEqual([
      ['error', UNSAVED_FORMULA],
      ['error', UNSAVED_FORMULA],
      ['number', '0'],
    ]);
  });

  it('says what the workbook hides and merges, within the columns the sheet uses', async () => {
    const bytes = workbook(
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Title</t></is></c></row><row r="2" hidden="1"><c r="C2"><v>1</v></c></row>',
      {
        state: 'hidden',
        cols: '<cols><col min="2" max="16384" hidden="1" width="0"/></cols>',
        after: '<mergeCells><mergeCell ref="A1:C1"/><mergeCell ref="B2:B2"/></mergeCells>',
      },
    );
    const [grid] = await workbookGrids(bytes, options);
    expect(grid?.hidden).toEqual({ sheet: true, rows: [2], columns: ['B', 'C'] });
    expect(grid?.merged).toEqual(['A1:C1']);
    const [seen] = await workbookGrids(writeWorkbook([{ name: 'S', rows: [['a']] }]), options);
    expect(seen).toEqual({ name: 'S', rows: [[{ text: 'a', kind: 'text', percent: false }]] });
  });

  it('reads what this repository writes', async () => {
    const bytes = writeStyledWorkbook({
      sheets: [
        {
          name: 'Holdings',
          rows: [
            [
              { t: 'text', v: 'Company', style: 'header' },
              { t: 'text', v: 'Share', style: 'header' },
            ],
            [],
            [
              { t: 'number', v: '3250000.50', style: 'money' },
              { t: 'number', v: '0.125', style: 'percent' },
            ],
          ],
        },
      ],
    });
    const [grid] = await workbookGrids(bytes, options);
    expect(grid?.rows[1]).toEqual([]);
    expect(grid?.rows[2]).toEqual([
      { text: '3250000.50', kind: 'number', percent: false },
      { text: '0.125', kind: 'number', percent: true },
    ]);
  });
});

const refusal = async (run: () => unknown): Promise<[string, string]> => {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(BookFileError);
    return [(error as BookFileError).code, (error as BookFileError).message];
  }
  throw new Error('expected a refusal');
};
const zipOf = (...names: string[]): Uint8Array =>
  writeZip(names.map((name) => ({ name, data: encodeUtf8('x') })));
const ole = (word: string): Uint8Array => {
  const bytes = new Uint8Array(2048);
  bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  [...word].forEach((letter, i) => (bytes[1024 + i * 2] = letter.charCodeAt(0)));
  return bytes;
};

describe('a file that cannot be read says what to do', () => {
  it('names the program and the way out', async () => {
    const cases: [Uint8Array, string, RegExp][] = [
      [ole('Workbook'), 'old_excel', /Excel 97 to 2003.*save it as an Excel Workbook \(\.xlsx\)/],
      [ole('EncryptedPackage'), 'locked', /password.*take the password off/],
      [zipOf('xl/workbook.bin'), 'binary_excel', /\.xlsb.*save it as an Excel Workbook/],
      [zipOf('mimetype', 'content.xml'), 'other_program', /OpenDocument.*\.xlsx/],
      [zipOf('Index/Document.iwa'), 'other_program', /Numbers.*export it to Excel/],
      [zipOf('logos.json'), 'other_program', /file of logos.*on the page Logos/],
      [zipOf('word/document.xml'), 'other_program', /Word document/],
      [zipOf('ppt/presentation.xml'), 'other_program', /presentation/],
      [zipOf('readme.txt'), 'not_workbook', /not an Excel workbook/],
      [encodeUtf8('%PDF-1.7'), 'pdf', /PDF/],
      [encodeUtf8('<html><table></table></html>'), 'web_page', /web page/],
      [new Uint8Array(0), 'empty', /empty/],
    ];
    for (const [bytes, code, words] of cases) {
      const [got, message] = await refusal(() => workbookGrids(bytes, options));
      expect(got, String(words)).toBe(code);
      expect(message).toMatch(words);
    }
  });

  it('says a workbook past a limit is too large, and a damaged one is damaged', async () => {
    const bytes = writeWorkbook([
      { name: 'One', rows: [['a', 'b']] },
      { name: 'Two', rows: [['c']] },
    ]);
    const [code, message] = await refusal(() =>
      workbookGrids(bytes, { ...options, limits: { ...BOOK_FILE_LIMITS, maxSheets: 1 } }),
    );
    expect(code).toBe('too_large');
    expect(message).toBe(
      'The workbook is larger than one file can be: The workbook lists 2 sheets, more than the 1 the reader accepts. Take out the sheets that are not needed, or split it, and add it again.',
    );
    const damaged = workbook('<row r="1"><c r="A1" t="s"><v>4</v></c></row>');
    expect((await refusal(() => workbookGrids(damaged, options)))[0]).toBe('damaged');
    const cut = bytes.slice(0, bytes.length - 30);
    expect((await refusal(() => workbookGrids(cut, options)))[0]).toBe('damaged');
  });
});

describe('bookGrids', () => {
  it('reads a file by what it holds, whatever its name says', async () => {
    const book = writeWorkbook([{ name: 'S', rows: [['a', 'b']] }]);
    expect((await bookGrids(book, 'book.csv', options)).map((g) => g.name)).toEqual(['S']);
    const csv = encodeUtf8('a,b\n1,2\n');
    expect((await bookGrids(csv, 'list.xlsx', options)).map((g) => g.name)).toEqual(['list']);
    expect((await refusal(() => bookGrids(ole('Workbook'), 'a.xls', options)))[0]).toBe(
      'old_excel',
    );
    expect(
      (await refusal(() => bookGrids(new Uint8Array([0, 1, 2, 0, 0, 5]), 'a.bin', options)))[0],
    ).toBe('not_text');
  });

  it('reads the text of a file in the encodings a spreadsheet saves', () => {
    expect(textOfBytes(encodeUtf8('Soci\u00e9t\u00e9'))).toBe('Soci\u00e9t\u00e9');
    expect(textOfBytes(new Uint8Array([0xff, 0xfe, 0x41, 0, 0xe9, 0]))).toBe('A\u00e9');
    expect(textOfBytes(new Uint8Array([0xfe, 0xff, 0, 0x41, 0, 0xe9]))).toBe('A\u00e9');
    // Windows-1252, as Excel for Windows saves a CSV file: a euro sign and an accent.
    expect(textOfBytes(new Uint8Array([0x80, 0x31, 0x20, 0xe9]))).toBe('\u20ac1 \u00e9');
    expect(textOfBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]))).toBe('A');
  });
});
