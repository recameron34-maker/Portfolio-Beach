import { isCalendarDate } from '@pb/calc';
import {
  WorkbookError,
  cellReference,
  columnLetters,
  parseCellReference,
  readWorkbookAndLayout,
} from '@pb/xlsx';
import type { InflateRaw, LayoutCell, LayoutSheet, ReadLimits, WorkbookSheet } from '@pb/xlsx';
import { readZipDirectory } from '@pb/xlsx/package';
import { csvLines } from '../csv.js';
import {
  WORKBOOK_SIGNIFICANT_DIGITS,
  dateOfDayNumber,
  formatLetters,
  isDateFormat,
  plainDecimalOf,
} from '../holdings/cells.js';
import { currencyNamed } from './currencies.js';
import type { BookCell, BookCellFormat, BookGrid } from './reading.js';

/*
 * A file as grids of cells (decision 0041, D7): what each cell holds and how its format shows it,
 * with nothing decided about what it means. A file that cannot be read is refused in a sentence
 * that says what to do, because the person has the file and the program that made it.
 */

export type BookFileErrorCode =
  | 'empty'
  | 'not_workbook'
  | 'not_text'
  | 'old_excel'
  | 'binary_excel'
  | 'locked'
  | 'other_program'
  | 'web_page'
  | 'pdf'
  | 'too_large'
  | 'damaged';

/** A file refused as a whole. The message is written for the person who added it. */
export class BookFileError extends Error {
  constructor(
    message: string,
    readonly code: BookFileErrorCode,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'BookFileError';
  }
}

/** How large a workbook may be. The defaults hold ninety sheets and ten thousand rows by thirty columns. */
export type BookFileLimits = Pick<
  ReadLimits,
  'maxSheets' | 'maxCells' | 'maxTotalCells' | 'maxPartBytes' | 'maxTotalPartBytes'
>;

/** The defaults; a caller passes its own from configuration (rule 9). */
export const BOOK_FILE_LIMITS: Readonly<BookFileLimits> = Object.freeze({
  maxSheets: 200,
  maxCells: 400_000,
  maxTotalCells: 800_000,
  maxPartBytes: 48 * 1024 * 1024,
  maxTotalPartBytes: 128 * 1024 * 1024,
});

export interface BookFileOptions {
  inflateRaw: InflateRaw;
  limits: BookFileLimits;
}

/** The text of a cell whose formula was written by a program that never worked it out. */
export const UNSAVED_FORMULA = '(a formula with no saved result)';

const EMPTY: BookCell = Object.freeze({ text: '', kind: 'empty', percent: false });
const EXCEL_ERROR =
  /^#(?:N\/A|REF!|DIV\/0!|VALUE!|NAME\?|NUM!|NULL!|SPILL!|CALC!|FIELD!|GETTING_DATA)$/i;

const textCell = (text: string): BookCell => {
  if (text.trim() === '') return EMPTY;
  return { text, kind: EXCEL_ERROR.test(text.trim()) ? 'error' : 'text', percent: false };
};

/* ---- Text files ---- */

/** The delimiters a text file may use, the one least likely to stand inside a cell first. */
const DELIMITERS = ['\t', ';', '|', ','] as const;
/** The lines looked at to tell which delimiter a file uses. */
const LINES_TO_JUDGE = 60;

/**
 * The delimiter of a text file: the one that cuts the most of its first lines into the same
 * number of cells. A title line has one cell under any of them, so it counts for none.
 */
function delimiterOf(text: string): string {
  let best: (typeof DELIMITERS)[number] = ',';
  let bestShare = 0;
  let bestWidth = 1;
  const start = text.split(/\r\n|\r|\n/, LINES_TO_JUDGE * 3).join('\n');
  for (const delimiter of DELIMITERS) {
    const widths = new Map<number, number>();
    const lines = csvLines(start, delimiter).slice(0, LINES_TO_JUDGE);
    for (const line of lines)
      if (line.length > 1) widths.set(line.length, (widths.get(line.length) ?? 0) + 1);
    for (const [width, count] of widths) {
      const share = count / lines.length;
      if (share > bestShare || (share === bestShare && width > bestWidth)) {
        best = delimiter;
        bestShare = share;
        bestWidth = width;
      }
    }
  }
  return best;
}

/** The name a file's one sheet goes by: the file's own, without what says it is a text file. */
const withoutExtension = (name: string): string => name.replace(/\.[a-z0-9]{1,5}$/i, '');

/** A line that only says where a table starts or ends, as a chat writes around one it gives. */
const FENCE = /^`{3,}[a-z]*[ \t]*$/gim;

/**
 * A CSV or tab-separated file as one grid. The delimiter is the one a first line states
 * (`sep=;`), which a spreadsheet does not count as a row either, or the one the lines agree on.
 */
export function csvGrids(text: string, name: string): BookGrid[] {
  const body = (text.startsWith('\ufeff') ? text.slice(1) : text).replace(FENCE, '');
  const stated = /^sep=(.)(?:\r\n|\r|\n|$)/i.exec(body);
  const rest = stated === null ? body : body.slice(stated[0].length);
  const lines = csvLines(rest, stated?.[1] ?? delimiterOf(rest));
  return [{ name: withoutExtension(name), rows: lines.map((line) => line.map(textCell)) }];
}

/**
 * The text of a file in the encodings a spreadsheet saves: UTF-8, UTF-16 with its mark, and
 * otherwise the Windows one, in which any bytes are text. Zero bytes are no text file at all.
 */
export function textOfBytes(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes.includes(0)) {
    throw new BookFileError(
      'This is neither an Excel workbook nor a CSV file. Open it in the program that made it, save it as an Excel Workbook (.xlsx) or as CSV, and add that file.',
      'not_text',
    );
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/* ---- Workbooks ---- */

interface FormatReading {
  date: boolean;
  percent: boolean;
  shown: BookCellFormat | undefined;
}

const DIVISORS = ['1000', '1000000', '1000000000'] as const;

/**
 * What a number format shows of the number under it, read from its first section (the one for
 * positive numbers). A comma after the last digit divides by a thousand; quoted and escaped text
 * and a bracketed sign are what stands beside the number, and only a currency is kept of it.
 */
function readFormat(code: string): FormatReading {
  if (isDateFormat(code)) {
    const monthOnly = !/d/i.test(formatLetters(code));
    return { date: true, percent: false, shown: monthOnly ? { monthOnly: true } : undefined };
  }
  let percent = false;
  let commas = 0;
  let digits = false;
  const beside: string[] = [''];
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i] ?? '';
    if (c === ';') break;
    if (c === '"' || c === '[') {
      const close = code.indexOf(c === '"' ? '"' : ']', i + 1);
      const inside = code.slice(i + 1, close < 0 ? code.length : close);
      // [$EUR-407] is a sign with its locale; any other bracket is a colour or a condition.
      if (c === '"') beside.push(inside);
      else if (inside.startsWith('$')) beside.push(inside.slice(1).split('-')[0] ?? '');
      i = close < 0 ? code.length : close;
    } else if (c === '\\') {
      beside[beside.length - 1] += code[i + 1] ?? '';
      i += 1;
    } else if (c === '_' || c === '*') i += 1;
    else if (c === '0' || c === '#' || c === '?') {
      digits = true;
      commas = 0;
      beside.push('');
    } else if (c === ',') commas += digits ? 1 : 0;
    else if (c === '%') percent = true;
    else beside[beside.length - 1] += c;
  }
  const shown: BookCellFormat = {};
  const currency = beside.map((text) => text.trim()).find((text) => currencyNamed(text) !== null);
  if (currency !== undefined) shown.currency = currency;
  const dividedBy = DIVISORS[commas - 1];
  if (dividedBy !== undefined) shown.dividedBy = dividedBy;
  return { date: false, percent, shown: Object.keys(shown).length > 0 ? shown : undefined };
}

const withShown = (cell: BookCell, shown: BookCellFormat | undefined): BookCell =>
  shown === undefined ? cell : { ...cell, shown };

/** One cell of a workbook: its text as stored, and what the layout says of it. */
function workbookCell(
  text: string,
  cell: LayoutCell | undefined,
  format: (code: string) => FormatReading,
  date1904: boolean,
): BookCell {
  if (cell?.unsaved === true) return { text: UNSAVED_FORMULA, kind: 'error', percent: false };
  const stored = text.trim();
  if (stored === '') return EMPTY;
  if (cell?.kind === 'number') {
    const { date, percent, shown } = format(cell.numberFormat);
    const plain = plainDecimalOf(stored, WORKBOOK_SIGNIFICANT_DIGITS);
    // A number too far from its point to write out: kept as the file has it, for a rule to report.
    if (plain === null) return textCell(text);
    const day = date ? dateOfDayNumber(plain.split('.')[0] ?? '', date1904) : null;
    if (day !== null) return withShown({ text: day, kind: 'date', percent: false }, shown);
    return withShown({ text: plain, kind: 'number', percent }, date ? undefined : shown);
  }
  if (cell?.kind === 'other') {
    if (stored === 'TRUE' || stored === 'FALSE')
      return { text: stored, kind: 'flag', percent: false };
    const day = stored.slice(0, 10);
    if (isCalendarDate(day) && /^(?:T|$)/.test(stored.slice(10)))
      return { text: day, kind: 'date', percent: false };
    if (stored.startsWith('#')) return { text: stored, kind: 'error', percent: false };
  }
  return textCell(text);
}

function gridOfSheet(
  sheet: WorkbookSheet,
  layout: LayoutSheet | undefined,
  format: (code: string) => FormatReading,
  date1904: boolean,
): BookGrid {
  const cells: (LayoutCell | undefined)[][] = [];
  for (const cell of layout?.cells ?? []) {
    const at = parseCellReference(cell.reference);
    if (at !== null) (cells[at.row] ??= [])[at.column] = cell;
  }
  let width = 0;
  const rows = sheet.rows.map((row, r) => {
    if (row.length > width) width = row.length;
    return row.map((text, c) => workbookCell(text, cells[r]?.[c], format, date1904));
  });
  const grid: BookGrid = { name: sheet.name, rows };
  if (layout?.hidden !== undefined) {
    const { sheet: whole, rows: hiddenRows, columns } = layout.hidden;
    grid.hidden = {
      sheet: whole,
      rows: hiddenRows.filter((row) => row < rows.length).map((row) => row + 1),
      columns: columns.filter((column) => column < width).map(columnLetters),
    };
  }
  const merged = (layout?.merged ?? [])
    .map(({ from, to }) => [cellReference(from), cellReference(to)] as const)
    .filter(([from, to]) => from !== to)
    .map(([from, to]) => `${from}:${to}`);
  if (merged.length > 0) grid.merged = merged;
  return grid;
}

const startsWith = (bytes: Uint8Array, start: string): boolean =>
  [...start].every((letter, i) => bytes[i] === letter.charCodeAt(0));
const isZip = (bytes: Uint8Array): boolean => startsWith(bytes, 'PK');
const isOle = (bytes: Uint8Array): boolean =>
  [0xd0, 0xcf, 0x11, 0xe0].every((byte, i) => bytes[i] === byte);

/** Whether a file of the old binary container names a stream so: its names are two bytes a letter. */
function hasStream(bytes: Uint8Array, name: string): boolean {
  const wanted = [...name].flatMap((letter) => [letter.charCodeAt(0), 0]);
  for (let at = bytes.indexOf(wanted[0] ?? 0); at >= 0; at = bytes.indexOf(wanted[0] ?? 0, at + 1))
    if (wanted.every((byte, i) => bytes[at + i] === byte)) return true;
  return false;
}

const SAVE_AS = 'save it as an Excel Workbook (.xlsx) and add that file';

/** Refuses what is plainly another sort of file, by what it holds and not by its name. */
function refuseOtherFiles(bytes: Uint8Array): void {
  if (bytes.length === 0) {
    throw new BookFileError(
      'The file is empty. Check that it was saved, and add it again.',
      'empty',
    );
  }
  if (startsWith(bytes, '%PDF')) {
    throw new BookFileError(
      'This is a PDF. Add the workbook or the CSV file its figures come from.',
      'pdf',
    );
  }
  if (isOle(bytes)) {
    if (hasStream(bytes, 'EncryptedPackage')) {
      throw new BookFileError(
        'This workbook is locked with a password. Open it in Excel, take the password off under File, Info, Protect Workbook, save it and add it again.',
        'locked',
      );
    }
    throw new BookFileError(
      `This is an Excel 97 to 2003 workbook (.xls). Open it in Excel, ${SAVE_AS}.`,
      'old_excel',
    );
  }
  const first = String.fromCharCode(...bytes.slice(0, 64))
    .replace(/^\u00ef\u00bb\u00bf/, '')
    .trimStart();
  if (first.startsWith('<')) {
    throw new BookFileError(
      `This is a web page or an XML file with a spreadsheet's name. Open it in Excel, ${SAVE_AS}.`,
      'web_page',
    );
  }
}

/** Refuses a zip that holds another program's file. */
function refuseOtherPrograms(names: ReadonlyMap<string, unknown>): void {
  const has = (part: string): boolean => names.has(part);
  const other = (what: string, code: BookFileErrorCode = 'other_program'): never => {
    throw new BookFileError(what, code);
  };
  if (has('xl/workbook.bin'))
    other(
      `This is an Excel Binary Workbook (.xlsb). Open it in Excel, ${SAVE_AS}.`,
      'binary_excel',
    );
  if (has('mimetype') && has('content.xml'))
    other(
      `This is an OpenDocument spreadsheet (.ods). Open it in the program that made it, ${SAVE_AS}.`,
    );
  if (has('Index/Document.iwa') || has('Index.zip'))
    other('This is a Numbers document. Open it in Numbers, export it to Excel and add that file.');
  if (has('logos.json'))
    other('This is the file of logos. Add it on the page Logos, which the page Records leads to.');
  if (has('word/document.xml'))
    other('This is a Word document. Add the workbook or the CSV file its figures come from.');
  if (has('ppt/presentation.xml'))
    other('This is a presentation. Add the workbook or the CSV file its figures come from.');
  if (!has('_rels/.rels') && !has('xl/workbook.xml'))
    other(
      'This is not an Excel workbook. Add an Excel Workbook (.xlsx) or a CSV file.',
      'not_workbook',
    );
}

/** A refusal of the workbook reader in words that say what to do. */
function refusalOf(error: unknown): unknown {
  if (!(error instanceof WorkbookError)) return error;
  if (error.code === 'too_large') {
    return new BookFileError(
      `The workbook is larger than one file can be: ${error.message}. Take out the sheets that are not needed, or split it, and add it again.`,
      'too_large',
      { cause: error },
    );
  }
  return new BookFileError(
    `The workbook is damaged and cannot be read: ${error.message}. Open it in Excel, save it again and add it.`,
    'damaged',
    { cause: error },
  );
}

/**
 * The sheets of an .xlsx file as grids, in the workbook's order, hidden ones included. A refusal
 * is a BookFileError whose message says what to do.
 */
export async function workbookGrids(
  bytes: Uint8Array,
  options: BookFileOptions,
): Promise<BookGrid[]> {
  refuseOtherFiles(bytes);
  if (!isZip(bytes)) {
    throw new BookFileError(
      'This is not an Excel workbook. Add an Excel Workbook (.xlsx) or a CSV file.',
      'not_workbook',
    );
  }
  try {
    refuseOtherPrograms(readZipDirectory(bytes));
    const { workbook, layout } = await readWorkbookAndLayout(bytes, {
      inflateRaw: options.inflateRaw,
      ...options.limits,
    });
    const formats = new Map<string, FormatReading>();
    const format = (code: string): FormatReading => {
      let reading = formats.get(code);
      if (reading === undefined) {
        reading = readFormat(code);
        formats.set(code, reading);
      }
      return reading;
    };
    return workbook.sheets.map((sheet, i) =>
      gridOfSheet(sheet, layout.sheets[i], format, layout.date1904),
    );
  } catch (error) {
    throw refusalOf(error);
  }
}

/** The grids of a file by what it holds, whatever its name says: a workbook, or a text file. */
export async function bookGrids(
  bytes: Uint8Array,
  fileName: string,
  options: BookFileOptions,
): Promise<BookGrid[]> {
  if (isZip(bytes)) return workbookGrids(bytes, options);
  refuseOtherFiles(bytes);
  return csvGrids(textOfBytes(bytes), fileName);
}
