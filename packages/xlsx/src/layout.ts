/**
 * Reads the layout of a workbook back from its bytes (decision 0031, D4 and D8): sheet order and
 * names, column widths, the frozen pane, and each written cell with the style and number format
 * its cell format gives. It reads what the file holds, so a format outside the closed list is no
 * style, and a width is the text the file stores, never a float. The cells' text is
 * `readWorkbook`'s to read.
 */
import { MAX_COLUMNS, parseCellReference } from './cells.js';
import { WorkbookError } from './errors.js';
import { openWorkbook, resolvePartPath, type ReadWorkbookOptions } from './read.js';
import {
  BUILTIN_NUMBER_FORMATS,
  styleOfFormat,
  type CellFormat,
  type StyleName,
} from './styles.js';
import { attribute, childElements, firstChild, localName, type XmlElement } from './xml.js';

export interface LayoutCell {
  /** Where the cell is, in A1 form. */
  reference: string;
  /** What the cell holds: text, a number, nothing, or a kind neither writer makes (a boolean, an error). */
  kind: 'text' | 'number' | 'empty' | 'other';
  /** The style of the closed list whose format is the cell's, or null when it is none of them. */
  style: StyleName | null;
  /** The number format code of the cell's format; `General` when it has none. */
  numberFormat: string;
}

export interface LayoutSheet {
  name: string;
  /** The columns given a width, by zero-based column, each as the text the file stores. */
  columnWidths: { column: number; width: string }[];
  /** The rows and columns that stay in view, or null when the sheet has no frozen pane. */
  frozen: { rows: number; columns: number } | null;
  /** Every cell the sheet writes, row by row. */
  cells: LayoutCell[];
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

interface ReadStyles {
  formats: CellFormat[];
  codes: Map<number, string>;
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

function readStyles(root: XmlElement | null): ReadStyles {
  const codes = new Map<number, string>();
  if (!root) return { formats: [], codes };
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
  const formats = list('cellXfs', 'xf').map((xf): CellFormat => {
    const font = fonts[integerOf(xf, 'fontId', 0, part)];
    const alignment = firstChild(xf, 'alignment');
    return {
      numberFormatId: integerOf(xf, 'numFmtId', 0, part),
      bold: font?.bold ?? false,
      italic: font?.italic ?? false,
      size: font?.size ?? '',
      wrap: alignment !== null && isTrue(attribute(alignment, 'wrapText')),
    };
  });
  return { formats, codes };
}

function readColumnWidths(root: XmlElement, sheet: string): LayoutSheet['columnWidths'] {
  const cols = firstChild(root, 'cols');
  const widths: LayoutSheet['columnWidths'] = [];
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
    if (width === undefined) continue;
    for (let column = min - 1; column < max; column += 1) widths.push({ column, width });
    if (widths.length > MAX_COLUMNS) {
      throw new WorkbookError(`Sheet ${sheet} gives a width to a column twice`, 'malformed');
    }
  }
  return widths.sort((a, b) => a.column - b.column);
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

function readCells(root: XmlElement, sheet: string, styles: ReadStyles): LayoutCell[] {
  const data = firstChild(root, 'sheetData');
  const cells: LayoutCell[] = [];
  for (const row of data ? childElements(data, 'row') : []) {
    for (const cell of childElements(row, 'c')) {
      const reference = attribute(cell, 'r');
      if (reference === undefined || parseCellReference(reference) === null) {
        throw new WorkbookError(
          `Sheet ${sheet} holds a cell without a reference Excel accepts; the layout reader needs one on every cell`,
          'malformed',
        );
      }
      const type = attribute(cell, 't') ?? 'n';
      const format = styles.formats[integerOf(cell, 's', 0, `Cell ${reference} on sheet ${sheet}`)];
      let kind: LayoutCell['kind'] = 'other';
      if (TEXT_TYPES.has(type)) kind = 'text';
      else if (type === 'n') kind = firstChild(cell, 'v') ? 'number' : 'empty';
      const id = format?.numberFormatId ?? 0;
      cells.push({
        reference,
        kind,
        style: format ? styleOfFormat(format) : null,
        numberFormat: styles.codes.get(id) ?? BUILTIN_NUMBER_FORMATS[id] ?? `numFmtId ${id}`,
      });
    }
  }
  return cells;
}

/**
 * Reads the layout of an .xlsx. Refuses what `readWorkbook` refuses, under the same limits, and
 * a cell that does not carry its reference.
 */
export async function readLayout(
  bytes: Uint8Array,
  options: ReadWorkbookOptions,
): Promise<WorkbookLayout> {
  const { readPart, baseDir, related, sheetElements, date1904, openSheet } = await openWorkbook(
    bytes,
    options,
  );
  const stylesRelationship = related.find((r) => r.type.endsWith('/styles'));
  const styles = readStyles(
    await readPart(
      stylesRelationship
        ? resolvePartPath(baseDir, stylesRelationship.target)
        : `${baseDir}styles.xml`,
    ),
  );
  const sheets: LayoutSheet[] = [];
  for (const element of sheetElements) {
    const { name, root } = await openSheet(element);
    if (localName(root.name) !== 'worksheet') {
      sheets.push({ name, columnWidths: [], frozen: null, cells: [] });
      continue;
    }
    sheets.push({
      name,
      columnWidths: readColumnWidths(root, name),
      frozen: readFrozenPane(root, name),
      cells: readCells(root, name, styles),
    });
  }
  return { sheets, date1904 };
}
