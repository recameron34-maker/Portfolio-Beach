/**
 * Reads the layout of a workbook back from its bytes (decision 0031, D4 and D8): sheet order and
 * names, column widths, the frozen pane, what is hidden and what is merged, and each written cell
 * with the style and number format its cell format gives. It reads what the file holds, so a
 * format outside the closed list is no style, and a width is the text the file stores, never a
 * float. The cells' text is `readWorkbook`'s to read; `readWorkbookAndLayout` gives both.
 */
import { MAX_COLUMNS, parseCellReference, type CellPosition } from './cells.js';
import { WorkbookError } from './errors.js';
import {
  openWorkbook,
  placedCells,
  placedRows,
  resolvePartPath,
  textReader,
  type OpenWorkbook,
  type ReadWorkbookOptions,
  type Workbook,
} from './read.js';
import {
  BUILTIN_NUMBER_FORMATS,
  styleOfFormat,
  type CellFormat,
  type StyleName,
} from './styles.js';
import { attribute, childElements, firstChild, localName, textOf, type XmlElement } from './xml.js';

export interface LayoutCell {
  /** Where the cell is, in A1 form. */
  reference: string;
  /** What the cell holds: text, a number, nothing, or a kind neither writer makes (a boolean, an error). */
  kind: 'text' | 'number' | 'empty' | 'other';
  /** The style of the closed list whose format is the cell's, or null when it is none of them. */
  style: StyleName | null;
  /** The number format code of the cell's format; `General` when it has none. */
  numberFormat: string;
  /**
   * True for a formula whose result the file does not hold, as a program that writes formulas
   * without working them out leaves one: no value, an empty one, or a nought on a sheet with no
   * other result, in a workbook that asks to be worked out on opening. Absent for every other cell.
   */
  unsaved?: true;
}

export interface LayoutSheet {
  name: string;
  /** The columns given a width, by zero-based column, each as the text the file stores. */
  columnWidths: { column: number; width: string }[];
  /** The rows and columns that stay in view, or null when the sheet has no frozen pane. */
  frozen: { rows: number; columns: number } | null;
  /** Every cell the sheet writes, row by row. */
  cells: LayoutCell[];
  /** What the workbook hides: the sheet itself, and rows and columns by zero-based place. Absent when nothing is. */
  hidden?: { sheet: boolean; rows: number[]; columns: number[] };
  /** The merged ranges, each by its first and its last cell. Absent when there are none. */
  merged?: { from: CellPosition; to: CellPosition }[];
}

export interface WorkbookLayout {
  /** In workbook order; a chart sheet has no cells. */
  sheets: LayoutSheet[];
  /**
   * Whether the workbook counts the day numbers of its date cells from 1904 and not from 1900
   * (`workbookPr date1904`). A date cell is a number cell under a date format: the day it shows
   * depends on this.
   */
  date1904: boolean;
}

/** What a cell format says of a cell, worked out once for the format and not again for each cell. */
interface ReadFormat {
  style: StyleName | null;
  numberFormat: string;
}

const isTrue = (value: string | undefined): boolean => value === '1' || value === 'true';

/** A whole number an attribute holds, or `fallback` when the attribute is absent. */
function integerOf(element: XmlElement, name: string, fallback: number, part: string): number {
  const raw = attribute(element, name);
  if (raw === undefined) return fallback;
  if (!/^[0-9]{1,9}$/.test(raw)) {
    throw new WorkbookError(
      `${part} holds ${name}="${raw.slice(0, 40)}" where a whole number is expected`,
      'malformed',
    );
  }
  return Number.parseInt(raw, 10);
}

/** A font switch (`b`, `i`) is on when the element is there and does not say otherwise. */
function switchedOn(font: XmlElement, name: string): boolean {
  const element = firstChild(font, name);
  return (
    element !== null && attribute(element, 'val') !== '0' && attribute(element, 'val') !== 'false'
  );
}

/** The cell formats of the styles part, in the order cells point at them. */
function readStyles(root: XmlElement | null): ReadFormat[] {
  if (!root) return [];
  const codes = new Map<number, string>();
  const part = 'The styles part';
  const list = (parent: string, child: string): XmlElement[] => {
    const element = firstChild(root, parent);
    return element ? childElements(element, child) : [];
  };
  for (const numFmt of list('numFmts', 'numFmt')) {
    codes.set(integerOf(numFmt, 'numFmtId', 0, part), attribute(numFmt, 'formatCode') ?? '');
  }
  const fonts = list('fonts', 'font').map((font) => {
    const size = firstChild(font, 'sz');
    return {
      bold: switchedOn(font, 'b'),
      italic: switchedOn(font, 'i'),
      size: (size && attribute(size, 'val')) ?? '',
    };
  });
  return list('cellXfs', 'xf').map((xf): ReadFormat => {
    const font = fonts[integerOf(xf, 'fontId', 0, part)];
    const alignment = firstChild(xf, 'alignment');
    const numberFormatId = integerOf(xf, 'numFmtId', 0, part);
    const format: CellFormat = {
      numberFormatId,
      bold: font?.bold ?? false,
      italic: font?.italic ?? false,
      size: font?.size ?? '',
      wrap: alignment !== null && isTrue(attribute(alignment, 'wrapText')),
    };
    return {
      style: styleOfFormat(format),
      numberFormat:
        codes.get(numberFormatId) ??
        BUILTIN_NUMBER_FORMATS[numberFormatId] ??
        `numFmtId ${numberFormatId}`,
    };
  });
}

/** A cell that points at no format is plain: no style of the list, and the General format. */
const NO_FORMAT: ReadFormat = { style: null, numberFormat: BUILTIN_NUMBER_FORMATS[0] ?? 'General' };

function readColumns(
  root: XmlElement,
  sheet: string,
): { widths: LayoutSheet['columnWidths']; hidden: number[] } {
  const cols = firstChild(root, 'cols');
  const widths: LayoutSheet['columnWidths'] = [];
  const hidden: number[] = [];
  for (const col of cols ? childElements(cols, 'col') : []) {
    const width = attribute(col, 'width');
    const min = integerOf(col, 'min', 0, `Sheet ${sheet}`);
    const max = integerOf(col, 'max', 0, `Sheet ${sheet}`);
    if (min < 1 || max < min || max > MAX_COLUMNS) {
      throw new WorkbookError(
        `Sheet ${sheet} gives a width to columns ${min} to ${max}, which is not a range of a worksheet`,
        'malformed',
      );
    }
    if (isTrue(attribute(col, 'hidden')) && hidden.length + max - min < MAX_COLUMNS)
      for (let column = min - 1; column < max; column += 1) hidden.push(column);
    if (width === undefined) continue;
    for (let column = min - 1; column < max; column += 1) widths.push({ column, width });
    if (widths.length > MAX_COLUMNS) {
      throw new WorkbookError(`Sheet ${sheet} gives a width to a column twice`, 'malformed');
    }
  }
  return {
    widths: widths.sort((a, b) => a.column - b.column),
    hidden: hidden.sort((a, b) => a - b),
  };
}

/** The merged ranges a sheet lists, `A1:C1` or a cell alone. */
function readMerged(root: XmlElement, sheet: string): { from: CellPosition; to: CellPosition }[] {
  const list = firstChild(root, 'mergeCells');
  return (list ? childElements(list, 'mergeCell') : []).map((element) => {
    const ref = attribute(element, 'ref') ?? '';
    const [first = '', last = first, ...rest] = ref.split(':');
    const from = parseCellReference(first);
    const to = parseCellReference(last);
    if (from === null || to === null || rest.length > 0) {
      throw new WorkbookError(
        `Sheet ${sheet} merges "${ref.slice(0, 40)}", which is not a range of cells`,
        'malformed',
      );
    }
    return { from, to };
  });
}

function readFrozenPane(root: XmlElement, sheet: string): LayoutSheet['frozen'] {
  const views = firstChild(root, 'sheetViews');
  const view = views ? firstChild(views, 'sheetView') : null;
  const pane = view ? firstChild(view, 'pane') : null;
  const state = pane ? attribute(pane, 'state') : undefined;
  if (!pane || (state !== 'frozen' && state !== 'frozenSplit')) return null;
  return {
    rows: integerOf(pane, 'ySplit', 0, `Sheet ${sheet}`),
    columns: integerOf(pane, 'xSplit', 0, `Sheet ${sheet}`),
  };
}

const TEXT_TYPES = new Set(['inlineStr', 's', 'str']);

/** The cells of a sheet, and the rows it hides. */
function readCells(
  root: XmlElement,
  sheet: string,
  formats: readonly ReadFormat[],
  { limits, awaitsResults }: OpenWorkbook,
): { cells: LayoutCell[]; hiddenRows: number[] } {
  const cells: LayoutCell[] = [];
  const hiddenRows: number[] = [];
  /** The formulas whose result is a nought, and whether any has another one. */
  const noughts: LayoutCell[] = [];
  let hasResults = false;
  for (const row of placedRows(root, sheet, limits.maxCells)) {
    if (isTrue(attribute(row.element, 'hidden'))) hiddenRows.push(row.index);
    for (const { reference, element } of placedCells(row, sheet)) {
      const type = attribute(element, 't') ?? 'n';
      const format =
        formats[integerOf(element, 's', 0, `Cell ${reference} on sheet ${sheet}`)] ?? NO_FORMAT;
      const value = firstChild(element, 'v');
      const held = value === null ? '' : textOf(value);
      let kind: LayoutCell['kind'] = 'other';
      if (TEXT_TYPES.has(type)) kind = 'text';
      else if (type === 'n') kind = held === '' ? 'empty' : 'number';
      const cell: LayoutCell = {
        reference,
        kind,
        style: format.style,
        numberFormat: format.numberFormat,
      };
      if (firstChild(element, 'f')) {
        // Of type "str" an empty value is a result: the formula gives an empty text.
        if (held === '' && (value === null || type !== 'str')) cell.unsaved = true;
        else if (held === '0') noughts.push(cell);
        else hasResults = true;
      }
      cells.push(cell);
    }
  }
  if (awaitsResults && !hasResults) for (const cell of noughts) cell.unsaved = true;
  return { cells, hiddenRows: hiddenRows.sort((a, b) => a - b) };
}

/** What reads the layout of the sheets of an opened workbook, one after another. */
async function layoutReader(
  opened: OpenWorkbook,
): Promise<(element: XmlElement, name: string, root: XmlElement) => LayoutSheet> {
  const { readPart, baseDir, related } = opened;
  const stylesRelationship = related.find((r) => r.type.endsWith('/styles'));
  const formats = readStyles(
    await readPart(
      stylesRelationship
        ? resolvePartPath(baseDir, stylesRelationship.target)
        : `${baseDir}styles.xml`,
    ),
  );
  return (element, name, root) => {
    const state = attribute(element, 'state');
    const hiddenSheet = state === 'hidden' || state === 'veryHidden';
    const hidden = { sheet: hiddenSheet, rows: [] as number[], columns: [] as number[] };
    if (localName(root.name) !== 'worksheet') {
      const chart: LayoutSheet = { name, columnWidths: [], frozen: null, cells: [] };
      return hiddenSheet ? { ...chart, hidden } : chart;
    }
    const columns = readColumns(root, name);
    const { cells, hiddenRows } = readCells(root, name, formats, opened);
    const sheet: LayoutSheet = {
      name,
      columnWidths: columns.widths,
      frozen: readFrozenPane(root, name),
      cells,
    };
    if (hiddenSheet || hiddenRows.length > 0 || columns.hidden.length > 0)
      sheet.hidden = { ...hidden, rows: hiddenRows, columns: columns.hidden };
    const merged = readMerged(root, name);
    if (merged.length > 0) sheet.merged = merged;
    return sheet;
  };
}

/** Reads the layout of an .xlsx. Refuses what `readWorkbook` refuses, under the same limits. */
export async function readLayout(
  bytes: Uint8Array,
  options: ReadWorkbookOptions,
): Promise<WorkbookLayout> {
  const opened = await openWorkbook(bytes, options);
  const layoutOfSheet = await layoutReader(opened);
  const sheets: LayoutSheet[] = [];
  for (const element of opened.sheetElements) {
    const { name, root } = await opened.openSheet(element);
    sheets.push(layoutOfSheet(element, name, root));
  }
  return { sheets, date1904: opened.date1904 };
}

/**
 * What `readWorkbook` and `readLayout` give, for a caller that needs both: each part of the file
 * is inflated and parsed once, which halves the time a large sheet takes.
 */
export async function readWorkbookAndLayout(
  bytes: Uint8Array,
  options: ReadWorkbookOptions,
): Promise<{ workbook: Workbook; layout: WorkbookLayout }> {
  const opened = await openWorkbook(bytes, options);
  const textOfSheet = await textReader(opened);
  const layoutOfSheet = await layoutReader(opened);
  const workbook: Workbook = { sheets: [] };
  const layout: WorkbookLayout = { sheets: [], date1904: opened.date1904 };
  for (const element of opened.sheetElements) {
    const { name, root } = await opened.openSheet(element);
    workbook.sheets.push(textOfSheet(name, root));
    layout.sheets.push(layoutOfSheet(element, name, root));
  }
  return { workbook, layout };
}
