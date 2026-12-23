/**
 * Three writers over one internal writer. `writeWorkbook` writes every cell as an inline string
 * (`t="inlineStr"`), so a number written as text comes back as exactly that text; nothing is
 * parsed, rounded or formatted. `writeStyledWorkbook` (decision 0031, D4) takes typed cells: text,
 * a number written from its canonical decimal string (never through a float), or nothing; a
 * style per cell from the closed list of `styles.ts`; column widths and frozen rows. A workbook
 * that is handed out to be filled in (decision 0041, D23) also brings the colours of its headings
 * and the lists its columns offer. `writeTableWorkbook` (decision 0041, D31) takes styled cells and
 * what a table that is taken away needs beside them: days, moments, years and multiples. None
 * writes a formula, a merged cell, a border, an image or a chart, only a table has days as a
 * spreadsheet counts them, and only the headings of a workbook to be filled in have a fill. The
 * package holds the six kinds of part Excel needs to open a file (content types, root
 * relationships, the workbook, its relationships, one style sheet, one part per sheet) and
 * nothing else: no document properties, so no timestamp and no application name. Output is
 * deterministic: the same input gives the same bytes.
 */
import { encodeUtf8 } from './bytes.js';
import {
  MAX_COLUMNS,
  MAX_ROWS,
  cellReference,
  columnLetters,
  decimalProblem,
  encodeExcelEscapes,
  type CellPosition,
} from './cells.js';
import { WorkbookError } from './errors.js';
import { NS_RELATIONSHIPS_DOCUMENT, contentTypesXml, relationshipsXml } from './parts.js';
import {
  FORM_NUMBER_STYLE,
  FORM_STYLES,
  NS_MAIN,
  NUMBER_STYLES,
  STYLED_STYLES_XML,
  STYLE_NAMES,
  TABLE_STYLES_XML,
  TEXT_ONLY_STYLES_XML,
  TEXT_STYLES,
  XML_DECLARATION,
  formStyleIndex,
  formStylesXml,
  isFormStyle,
  isStyleName,
  isTextStyle,
  styleIndex,
  type FormNumberStyleName,
  type FormStyleName,
  type HeadingShades,
  type NumberStyleName,
  type TableStyleName,
  type TextStyleName,
} from './styles.js';
import { escapeAttribute, escapeText, isXmlChar } from './xml.js';
import { writeZip, type ZipWriteEntry } from './zip.js';

export interface SheetInput {
  name: string;
  rows: readonly (readonly string[])[];
}

/** A cell of a styled workbook. An empty cell is not written; a text cell with no style is `text`. */
export type StyledCell =
  | { t: 'text'; v: string; style?: TextStyleName | FormStyleName }
  | { t: 'number'; v: string; style: NumberStyleName | FormNumberStyleName }
  | { t: 'empty' };

/** Cells of one column, by zero-based place. */
export interface ColumnRange {
  column: number;
  fromRow: number;
  toRow: number;
}

/** A column whose cells offer the values of a list elsewhere in the workbook. Any other value can still be typed. */
export interface ColumnChoices extends ColumnRange {
  list: ColumnRange & { sheet: string };
}

/** The styles of a table that words take and that a number takes; a day and a moment are cells of their own. */
const TABLE_TEXT_STYLES = [
  'over_figures',
  'among_figures',
  'fact_name',
  'fact',
] as const satisfies TableStyleName[];
const TABLE_NUMBER_STYLES = ['year', 'multiple', 'fact_count'] as const satisfies TableStyleName[];

/**
 * A cell of a table that is taken away (decision 0041, D31): a styled cell, a heading over
 * figures, a year or a multiple, a day as an ISO date ("2025-06-30") or a moment as an ISO time in
 * UTC. The last two are written as the day number a spreadsheet counts and sorts by.
 */
export type TableCell =
  | StyledCell
  | { t: 'text'; v: string; style: (typeof TABLE_TEXT_STYLES)[number] }
  | { t: 'number'; v: string; style: (typeof TABLE_NUMBER_STYLES)[number] }
  | { t: 'day' | 'moment'; v: string; style?: 'fact' };

export interface TableSheetInput extends Omit<StyledSheetInput, 'rows' | 'choices'> {
  rows: readonly (readonly TableCell[])[];
  /**
   * Which way the paper lies when the sheet is printed: with every column on the page, the frozen
   * rows at the top of each one, and the name of the sheet and the number of the page at the foot.
   */
  paper?: 'portrait' | 'landscape';
}

export interface StyledSheetInput {
  name: string;
  rows: readonly (readonly StyledCell[])[];
  /** Widths from column A on, each a whole number of characters from 1 to 255; a column past the list keeps the default. */
  columnWidths?: readonly number[];
  /** How many rows stay in view at the top when the sheet scrolls; none when 0 or absent. */
  frozenRows?: number;
  choices?: readonly ColumnChoices[];
}

export interface StyledWorkbookInput {
  sheets: readonly StyledSheetInput[];
  /** The colours of the headings of a workbook to be filled in. Its cells may use `FORM_STYLES` then. */
  headings?: HeadingShades;
}

export interface TableWorkbookInput {
  sheets: readonly TableSheetInput[];
  /** The colours of the headings where the tables can be filled in and brought back. */
  headings?: HeadingShades;
}

/** The widest column Excel accepts, in characters. */
export const MAX_COLUMN_WIDTH = 255;

/** Excel's limits on a sheet name and on the text of one cell. */
export const MAX_SHEET_NAME_LENGTH = 31;
export const MAX_CELL_TEXT_LENGTH = 32_767;
/** Excel reserves this name for its change history sheet. */
const RESERVED_SHEET_NAME = 'history';
const FORBIDDEN_IN_SHEET_NAME = /[\\/?*[\]:]/;

const CONTENT_TYPE_WORKBOOK =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
const CONTENT_TYPE_WORKSHEET =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
const CONTENT_TYPE_STYLES =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml';

/** Why a sheet name cannot be used, as a plain sentence, or null when it can. */
export function sheetNameProblem(name: string): string | null {
  if (name.length === 0) return 'a sheet name cannot be empty';
  if (name.length > MAX_SHEET_NAME_LENGTH) {
    return `a sheet name cannot be longer than ${MAX_SHEET_NAME_LENGTH} characters`;
  }
  const forbidden = FORBIDDEN_IN_SHEET_NAME.exec(name);
  if (forbidden) return `a sheet name cannot contain ${forbidden[0]}`;
  if (name.startsWith("'") || name.endsWith("'"))
    return 'a sheet name cannot start or end with an apostrophe';
  if (name.toLowerCase() === RESERVED_SHEET_NAME) return 'Excel reserves the sheet name History';
  for (const char of name) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0xd800 && code <= 0xdfff) {
      return 'a sheet name holds a lone surrogate, which is not text';
    }
    if (code < 0x20 || code === 0x7f) return 'a sheet name cannot contain control characters';
    if (!isXmlChar(code)) return 'a sheet name cannot contain a character XML does not allow';
  }
  return null;
}

/** Refuses an empty list, a name Excel would not accept, or two names that differ only in case. */
export function validateSheetNames(names: readonly string[]): void {
  if (names.length === 0)
    throw new WorkbookError('A workbook needs at least one sheet', 'invalid_input');
  const seen = new Set<string>();
  for (const name of names) {
    const problem = sheetNameProblem(name);
    if (problem !== null)
      throw new WorkbookError(`Sheet name "${name}" is not allowed: ${problem}`, 'invalid_input');
    const key = name.toLowerCase();
    if (seen.has(key))
      throw new WorkbookError(
        `Two sheets are named "${name}" (Excel ignores case)`,
        'invalid_input',
      );
    seen.add(key);
  }
}

/** Leading or trailing whitespace, a tab or a line feed need `xml:space="preserve"` to survive Excel. */
const NEEDS_PRESERVE = /^\s|\s$|[\t\n]/;

function textCellXml(text: unknown, reference: string, sheet: string, style: number): string {
  if (typeof text !== 'string') {
    throw new WorkbookError(
      `Cell ${reference} on sheet ${sheet} is not text; every cell is written as the text given`,
      'invalid_input',
    );
  }
  if (text.length > MAX_CELL_TEXT_LENGTH) {
    throw new WorkbookError(
      `Cell ${reference} on sheet ${sheet} is longer than the ${MAX_CELL_TEXT_LENGTH} characters Excel allows`,
      'invalid_input',
    );
  }
  const escaped = encodeExcelEscapes(text);
  const preserve = NEEDS_PRESERVE.test(escaped) ? ' xml:space="preserve"' : '';
  const format = style === 0 ? '' : ` s="${style}"`;
  return `<c r="${reference}"${format} t="inlineStr"><is><t${preserve}>${escapeText(escaped)}</t></is></c>`;
}

/** A canonical decimal string holds digits, a minus sign and a point only, so it needs no escaping. */
function numberCellXml(
  value: unknown,
  reference: string,
  style: number,
  refuse: (what: string) => never,
): string {
  const problem = decimalProblem(value);
  if (problem !== null) return refuse(problem);
  const format = style === 0 ? '' : ` s="${style}"`;
  return `<c r="${reference}"${format}><v>${value as string}</v></c>`;
}

/** The XML of one cell, or nothing for a cell that is not written. */
type CellWriter = (cell: unknown, position: CellPosition, sheet: string) => string;

const plainCell: CellWriter = (cell, position, sheet) =>
  textCellXml(cell, cellReference(position), sheet, 0);

/** Where the styles of a workbook to be filled in stand among its cell formats; it may have none. */
type FormStyles = 'none' | 'after the list' | 'after a table';

function writeStyledCell(
  cell: unknown,
  position: CellPosition,
  sheet: string,
  formStyles: FormStyles,
): string {
  const reference = cellReference(position);
  const refuse = (what: string): never => {
    throw new WorkbookError(`Cell ${reference} on sheet ${sheet} ${what}`, 'invalid_input', {
      at: { sheet, cell: reference },
    });
  };
  if (typeof cell !== 'object' || cell === null) {
    return refuse('is not a typed cell (text, number or empty)');
  }
  const { t, v, style } = cell as { t?: unknown; v?: unknown; style?: unknown };
  if (t === 'empty') return '';
  if (t !== 'text' && t !== 'number') return refuse('is not a typed cell (text, number or empty)');
  if (formStyles !== 'none' && t === 'text' && isFormStyle(style))
    return textCellXml(v, reference, sheet, formStyleIndex(style, formStyles === 'after a table'));
  // A plain number has the format of plain text, which is the first one: every digit is shown.
  if (formStyles !== 'none' && t === 'number' && style === FORM_NUMBER_STYLE)
    return numberCellXml(v, reference, 0, refuse);
  if (style !== undefined && !isStyleName(style)) {
    const shown = typeof style === 'string' ? `"${style.slice(0, 40)}"` : 'given';
    const names =
      formStyles === 'none' ? STYLE_NAMES : [...STYLE_NAMES, ...FORM_STYLES, FORM_NUMBER_STYLE];
    return refuse(`has the style ${shown}, which is not one of ${names.join(', ')}`);
  }
  if (t === 'text') {
    const name = style ?? 'text';
    if (!isTextStyle(name)) {
      return refuse(`is text with the number style ${name}; text takes ${TEXT_STYLES.join(', ')}`);
    }
    return textCellXml(v, reference, sheet, styleIndex(name));
  }
  if (style === undefined || isTextStyle(style)) {
    return refuse(
      `is a number with ${style === undefined ? 'no style' : `the text style ${style}`}; a number takes ${NUMBER_STYLES.join(', ')}`,
    );
  }
  return numberCellXml(v, reference, styleIndex(style), refuse);
}
const styledCell =
  (formStyles: FormStyles): CellWriter =>
  (cell, position, sheet) =>
    writeStyledCell(cell, position, sheet, formStyles);

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MOMENT = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const FEBRUARY = 2;
const DAY_MS = 86_400_000;
/** The number of 1970-01-01 in a workbook, whose day 61 is March 1, 1900. */
const DAYS_TO_1970 = 25_569;
/** Before that day a spreadsheet counts a day the calendar did not have. */
const FIRST_SURE_DAY = 61;
/** Enough for a thousandth of a second, of which a day has 86,400,000. */
const MOMENT_DECIMALS = 10;

const isLeap = (year: number): boolean => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const daysIn = (year: number, month: number): number =>
  month === FEBRUARY && isLeap(year) ? 29 : (MONTH_DAYS[month - 1] ?? 0);

/** The number a spreadsheet counts a day or a moment by, or why it has none, as `decimalProblem` says it. */
function countedAs(kind: 'day' | 'moment', value: unknown): { v: string } | { problem: string } {
  const text = typeof value === 'string' ? value : '';
  const [year = 0, month = 0, day = 0] = ((kind === 'day' ? DAY : MOMENT).exec(text) ?? [])
    .slice(1)
    .map((digits) => Number.parseInt(digits, 10));
  if (day < 1 || day > daysIn(year, month))
    return {
      problem: `is not a ${kind} of the calendar written as an ISO ${kind === 'day' ? 'date' : 'time in UTC'}`,
    };
  const days = Date.parse(text) / DAY_MS + DAYS_TO_1970;
  if (days < FIRST_SURE_DAY)
    return { problem: 'is before March 1, 1900, and a spreadsheet counts those days wrongly' };
  return { v: kind === 'day' ? String(days) : days.toFixed(MOMENT_DECIMALS) };
}

const tableCell =
  (formStyles: FormStyles): CellWriter =>
  (cell, position, sheet) => {
    const { t, v, style } = (cell ?? {}) as { t?: unknown; v?: unknown; style?: unknown };
    const reference = cellReference(position);
    const refuse = (what: string): never => {
      throw new WorkbookError(`Cell ${reference} on sheet ${sheet} ${what}`, 'invalid_input', {
        at: { sheet, cell: reference },
      });
    };
    if (t === 'day' || t === 'moment') {
      const counted = countedAs(t, v);
      if ('problem' in counted) return refuse(counted.problem);
      const at = styleIndex(style === 'fact' ? `fact_${t}` : t);
      return `<c r="${reference}" s="${at}"><v>${counted.v}</v></c>`;
    }
    const own = (t === 'text' ? TABLE_TEXT_STYLES : TABLE_NUMBER_STYLES).find(
      (name) => name === style,
    );
    if ((t !== 'text' && t !== 'number') || own === undefined)
      return writeStyledCell(cell, position, sheet, formStyles);
    if (t === 'text') return textCellXml(v, reference, sheet, styleIndex(own));
    return numberCellXml(v, reference, styleIndex(own), refuse);
  };

/** What stands between the worksheet's opening tag and its cells: the frozen pane, then the column widths. */
function sheetHead(sheet: Omit<StyledSheetInput, 'rows'>): string {
  const frozen = sheet.frozenRows ?? 0;
  if (!Number.isInteger(frozen) || frozen < 0 || frozen >= MAX_ROWS) {
    throw new WorkbookError(
      `The frozen rows of sheet ${sheet.name} must be a whole number from 0 to ${MAX_ROWS - 1}`,
      'invalid_input',
    );
  }
  const widths = sheet.columnWidths ?? [];
  if (widths.length > MAX_COLUMNS) {
    throw new WorkbookError(
      `Sheet ${sheet.name} gives widths for more than the ${MAX_COLUMNS} columns Excel allows`,
      'invalid_input',
    );
  }
  const columns = widths.map((width, i) => {
    if (!Number.isInteger(width) || width < 1 || width > MAX_COLUMN_WIDTH) {
      throw new WorkbookError(
        `The width of column ${columnLetters(i)} of sheet ${sheet.name} must be a whole number of characters from 1 to ${MAX_COLUMN_WIDTH}`,
        'invalid_input',
      );
    }
    return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`;
  });
  return (
    (frozen > 0
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${frozen}" topLeftCell="A${frozen + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : '') + (columns.length > 0 ? `<cols>${columns.join('')}</cols>` : '')
  );
}

const rangeOf = ({ column, fromRow, toRow }: ColumnRange, fix = ''): string =>
  `${fix}${columnLetters(column)}${fix}${fromRow + 1}:${fix}${columnLetters(column)}${fix}${toRow + 1}`;

/** A sheet as a formula names it. */
const quoted = (sheet: string): string => `'${sheet.replaceAll("'", "''")}'`;

/** What stands after the cells: the lists the columns offer, each by the place of its values. */
function sheetFoot(sheet: StyledSheetInput, names: readonly string[]): string {
  const choices = sheet.choices ?? [];
  if (choices.length === 0) return '';
  const offered = choices.map(({ list, ...cells }) => {
    if (!names.includes(list.sheet))
      throw new WorkbookError(
        `A list of sheet ${sheet.name} names the sheet ${list.sheet}, which is not in the workbook`,
        'invalid_input',
      );
    const values = `${quoted(list.sheet)}!${rangeOf(list, '$')}`;
    return `<dataValidation type="list" allowBlank="1" sqref="${rangeOf(cells)}"><formula1>${escapeText(values)}</formula1></dataValidation>`;
  });
  return `<dataValidations count="${offered.length}">${offered.join('')}</dataValidations>`;
}

/** Every column on the page, however many pages the rows take. It stands before all else of a sheet. */
const ONE_PAGE_WIDE = '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>';

/** What a sheet says of its paper, after its cells: the margins in inches, the way it lies, and the foot of a page. */
const paperXml = (paper: NonNullable<TableSheetInput['paper']>): string =>
  '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
  `<pageSetup orientation="${paper}" fitToHeight="0"/>` +
  '<headerFooter><oddFooter>&amp;L&amp;A&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>';

/** The rows a printed sheet repeats at the top of each page, as a workbook names them. */
function printTitlesXml(sheets: readonly TableSheetInput[]): string {
  const named = sheets.flatMap(({ name, frozenRows = 0, paper }, i) =>
    paper === undefined || frozenRows === 0
      ? []
      : [
          `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${escapeText(`${quoted(name)}!$1:$${frozenRows}`)}</definedName>`,
        ],
  );
  return named.length === 0 ? '' : `<definedNames>${named.join('')}</definedNames>`;
}

function sheetXml(
  sheet: { name: string; rows: readonly (readonly unknown[])[] },
  cellOf: CellWriter,
  head: string,
  foot = '',
): string {
  if (sheet.rows.length > MAX_ROWS) {
    throw new WorkbookError(
      `Sheet ${sheet.name} has more rows than the ${MAX_ROWS} Excel allows`,
      'invalid_input',
    );
  }
  const parts: string[] = [XML_DECLARATION, `<worksheet xmlns="${NS_MAIN}">${head}<sheetData>`];
  for (let row = 0; row < sheet.rows.length; row += 1) {
    const cells = sheet.rows[row] ?? [];
    if (cells.length > MAX_COLUMNS) {
      throw new WorkbookError(
        `Row ${row + 1} of sheet ${sheet.name} has more cells than the ${MAX_COLUMNS} columns Excel allows`,
        'invalid_input',
      );
    }
    const written: string[] = [];
    for (let column = 0; column < cells.length; column += 1) {
      const xml = cellOf(cells[column], { row, column }, sheet.name);
      if (xml !== '') written.push(xml);
    }
    if (written.length === 0) parts.push(`<row r="${row + 1}"/>`);
    else parts.push(`<row r="${row + 1}">`, ...written, '</row>');
  }
  parts.push(`</sheetData>${foot}</worksheet>`);
  return parts.join('');
}

function workbookContentTypesXml(sheetCount: number): string {
  const overrides: [string, string][] = [
    ['/xl/workbook.xml', CONTENT_TYPE_WORKBOOK],
    ['/xl/styles.xml', CONTENT_TYPE_STYLES],
  ];
  for (let n = 1; n <= sheetCount; n += 1) {
    overrides.push([`/xl/worksheets/sheet${n}.xml`, CONTENT_TYPE_WORKSHEET]);
  }
  return contentTypesXml(overrides);
}

/** A sheet view names a workbook view by its place, so a styled workbook lists one. */
function workbookXml(names: readonly string[], bookViews: boolean, definedNames: string): string {
  const sheets = names.map(
    (name, i) => `<sheet name="${escapeAttribute(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
  );
  return (
    `${XML_DECLARATION}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_RELATIONSHIPS_DOCUMENT}">` +
    `${bookViews ? '<bookViews><workbookView/></bookViews>' : ''}<sheets>${sheets.join('')}</sheets>${definedNames}</workbook>`
  );
}

function workbookRelationshipsXml(sheetCount: number): string {
  const targets: [string, string][] = [];
  for (let n = 1; n <= sheetCount; n += 1) targets.push(['worksheet', `worksheets/sheet${n}.xml`]);
  targets.push(['styles', 'styles.xml']);
  return relationshipsXml(targets);
}

function packageOf(
  names: readonly string[],
  stylesXml: string,
  bookViews: boolean,
  sheetXmlOf: (index: number) => string,
  definedNames = '',
): Uint8Array {
  validateSheetNames(names);
  const entry = (name: string, xml: string): ZipWriteEntry => ({ name, data: encodeUtf8(xml) });
  const entries: ZipWriteEntry[] = [
    entry('[Content_Types].xml', workbookContentTypesXml(names.length)),
    entry('_rels/.rels', relationshipsXml([['officeDocument', 'xl/workbook.xml']])),
    entry('xl/workbook.xml', workbookXml(names, bookViews, definedNames)),
    entry('xl/_rels/workbook.xml.rels', workbookRelationshipsXml(names.length)),
    entry('xl/styles.xml', stylesXml),
  ];
  names.forEach((_name, i) =>
    entries.push(entry(`xl/worksheets/sheet${i + 1}.xml`, sheetXmlOf(i))),
  );
  return writeZip(entries);
}

/** Writes the sheets, in order, as an .xlsx; every cell is the text given. */
export function writeWorkbook(sheets: readonly SheetInput[]): Uint8Array {
  return packageOf(
    sheets.map((s) => s.name),
    TEXT_ONLY_STYLES_XML,
    false,
    (i) => sheetXml(sheets[i] ?? { name: '', rows: [] }, plainCell, ''),
  );
}

const COLOUR = /^[0-9A-F]{6}$/;

/** The styles part of a workbook: its own when it brings the colours of its headings. */
function stylesPartOf(headings: HeadingShades | undefined, isTable = false): string {
  if (headings === undefined) return isTable ? TABLE_STYLES_XML : STYLED_STYLES_XML;
  for (const [name, { fill, text }] of Object.entries(headings))
    if (!COLOUR.test(fill) || !COLOUR.test(text))
      throw new WorkbookError(
        `The colours of the heading ${name} must be six hexadecimal digits each, such as 1A2C42`,
        'invalid_input',
      );
  return formStylesXml(headings, isTable);
}

/**
 * Writes the sheets, in order, as an .xlsx of typed, styled cells. Refuses, naming the cell, a
 * number that is not a canonical decimal string or is past the digit limit, and a style outside
 * the closed list or of the wrong kind for the cell.
 */
export function writeStyledWorkbook({ sheets, headings }: StyledWorkbookInput): Uint8Array {
  const names = sheets.map((s) => s.name);
  return packageOf(names, stylesPartOf(headings), true, (i) => {
    const sheet = sheets[i] ?? { name: '', rows: [] };
    return sheetXml(
      sheet,
      styledCell(headings === undefined ? 'none' : 'after the list'),
      sheetHead(sheet),
      sheetFoot(sheet, names),
    );
  });
}

/**
 * Writes tables that are taken away (decision 0041, D31), as `writeStyledWorkbook` writes a
 * report, with days, moments, years and multiples as what they are, so a spreadsheet sorts, filters
 * and adds them. What it cannot write exactly it refuses, naming the cell.
 */
export function writeTableWorkbook({ sheets, headings }: TableWorkbookInput): Uint8Array {
  const cellOf = tableCell(headings === undefined ? 'none' : 'after a table');
  return packageOf(
    sheets.map((s) => s.name),
    stylesPartOf(headings, true),
    true,
    (i) => {
      const sheet: TableSheetInput = sheets[i] ?? { name: '', rows: [] };
      const { paper } = sheet;
      return paper === undefined
        ? sheetXml(sheet, cellOf, sheetHead(sheet))
        : sheetXml(sheet, cellOf, ONE_PAGE_WIDE + sheetHead(sheet), paperXml(paper));
    },
    printTitlesXml(sheets),
  );
}
