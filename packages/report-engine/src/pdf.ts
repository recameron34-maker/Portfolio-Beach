import { measureText } from '@pb/pdf';
import type { PageItem, WritePdfInput } from '@pb/pdf';
import { NUMBER_STYLES } from '@pb/xlsx';
import type { StyledCell, StyledWorkbookInput } from '@pb/xlsx';
import {
  PDF_CHARACTER,
  PDF_FACES,
  PDF_PAGE,
  pdfColumnRoom,
  pdfFaceOf,
  pdfFigure,
  pdfWidth,
} from './pdf-page.js';
import type { PdfFace } from './pdf-page.js';
import { FileNotWritableError } from './render.js';
import type { ReportTemplate, TemplateSheet } from './template.js';

/*
 * The PDF binder (decision 0031, D29): the typed cells a template makes of its content, the
 * same cells a workbook is written from, set on pages. A sheet of the template is a section
 * under its name; a field is a label and what its token gives beside it; a table is a header
 * row and its rows, which goes on under its header where it passes the foot of a page. A text
 * wraps inside its column; a figure never wraps and never shrinks. Nothing here reads a clock:
 * the same cells give the same pages.
 */

const LEFT = PDF_PAGE.margin;
const RIGHT = PDF_PAGE.width - PDF_PAGE.margin;
const TOP = PDF_PAGE.height - PDF_PAGE.margin;
/** The baseline of the foot of a page, and the lowest baseline anything else is set on. */
const FOOT = PDF_PAGE.margin;
const LOWEST = FOOT + 18;

/** How far a baseline drops under the one before it, in points, by what is set on it. */
export const PDF_DROPS = {
  title: 22,
  heading: 26,
  header: 14,
  /** The first line of a row, and every further line a cell wraps to. */
  row: 12,
  line: 10,
  gap: 8,
} as const;

/**
 * Where a cell is: its section, and its row and column there, from 1. A row under a table's
 * header is counted from the first of them and carries `ref`: the number of the position the
 * row is about, or null where it is about none. A line outside a table is counted in its section.
 */
interface Place {
  section: string;
  row: number;
  column: number;
  ref?: string | null;
}

/** Refuses the file by the place of a cell, and by its position where it has one; never by its value. */
function refuse(place: Place, why: string): never {
  const { section, row, column, ref } = place;
  const where =
    ref === undefined
      ? `row ${row}, column ${column} of the section ${section}`
      : ref === null
        ? `row ${row} of the table in the section ${section}, column ${column},`
        : `the row of ${ref} in the section ${section} (row ${row} of its table, column ${column})`;
  throw new FileNotWritableError(
    { sheet: section, cell: `row ${row}, column ${column}` },
    { sentence: `The PDF cannot be made: ${where} holds ${why}.` },
  );
}

/** The width of a content's text, or a refusal that names the place and the character alone. */
function widthAt(text: string, face: PdfFace, place: Place): number {
  const width = pdfWidth(text, face);
  if (typeof width === 'number') return width;
  const point = (width.unwritable.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0');
  return refuse(place, `a character a PDF of this kind cannot write (U+${point})`);
}

/** A text in lines no wider than its column; a word wider than the column is cut where it stops fitting. */
function wrap(text: string, face: PdfFace, room: number): string[] {
  const fits = (part: string): boolean => measureText(part, face.font, face.size) <= room;
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const joined = line === '' ? word : `${line} ${word}`;
    if (fits(joined)) {
      line = joined;
      continue;
    }
    if (line !== '') lines.push(line);
    let rest = word;
    while (!fits(rest)) {
      let cut = 1;
      while (cut < rest.length - 1 && fits(rest.slice(0, cut + 1))) cut += 1;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  if (line !== '') lines.push(line);
  return lines;
}

/** A column of a row: where it starts, the room its text has, and whether it holds figures. */
interface Column {
  left: number;
  room: number;
  figures: boolean;
}

/** A cell ready to be set: its lines, its face and where each line starts. */
interface Laid {
  lines: string[];
  face: PdfFace;
  x: (line: string) => number;
}

function lay(cell: StyledCell | undefined, column: Column, place: Place): Laid {
  const at = (face: PdfFace): Laid['x'] =>
    column.figures
      ? (line) => column.left + column.room - measureText(line, face.font, face.size)
      : () => column.left;
  if (cell === undefined || cell.t === 'empty')
    return { lines: [], face: PDF_FACES.text, x: at(PDF_FACES.text) };
  const face = pdfFaceOf(cell.style ?? 'text');
  if (cell.t === 'number') {
    const figure = pdfFigure(cell.v, cell.style);
    if (widthAt(figure, face, place) > column.room) refuse(place, 'a figure wider than its column');
    return { lines: [figure], face, x: at(face) };
  }
  widthAt(cell.v, face, place);
  return { lines: wrap(cell.v, face, column.room), face, x: at(face) };
}

/** The pages as they fill: the baseline last set on, and a new page where the next would pass the foot. */
class Pages {
  readonly pages: PageItem[][] = [[]];
  y = TOP;

  fits(drop: number): boolean {
    return this.y - drop >= LOWEST;
  }
  turn(): void {
    this.pages.push([]);
    this.y = TOP;
  }
  put(item: PageItem): void {
    this.pages[this.pages.length - 1]?.push(item);
  }
  text(x: number, face: PdfFace, text: string): void {
    if (text !== '')
      this.put({ kind: 'text', x, y: this.y, size: face.size, font: face.font, text });
  }
}

/** The lines a row takes: those of its tallest cell, and one where every cell is empty. */
const linesOf = (cells: readonly Laid[]): number =>
  Math.max(1, ...cells.map((cell) => cell.lines.length));

/** How far a row takes the page down: the drop to its first line and a line's drop for each one more. */
const heightOf = (cells: readonly Laid[], first: number): number =>
  first + (linesOf(cells) - 1) * PDF_DROPS.line;

/** Sets one row; `again` is what stands at the top of a page the row goes on to. */
function setRow(pages: Pages, cells: readonly Laid[], first: number, again: () => void): void {
  const lines = linesOf(cells);
  const height = heightOf(cells, first);
  // A row stays whole on one page where a page can hold it at all.
  if (!pages.fits(height) && height <= TOP - LOWEST - PDF_DROPS.header) {
    pages.turn();
    again();
  }
  for (let line = 0; line < lines; line += 1) {
    const drop = line === 0 ? first : PDF_DROPS.line;
    if (!pages.fits(drop)) {
      pages.turn();
      again();
    }
    pages.y -= drop;
    for (const cell of cells) {
      const text = cell.lines[line];
      if (text !== undefined) pages.text(cell.x(text), cell.face, text);
    }
  }
}

const isFigureStyle = (style: string): boolean =>
  (NUMBER_STYLES as readonly string[]).includes(style);

/** The columns of a section: each starts where the widths before it end. */
function columnsOf(sheet: TemplateSheet, figures: (index: number) => boolean): Column[] {
  let left = LEFT;
  return sheet.columnWidths.map((characters, index) => {
    const column = { left, room: pdfColumnRoom(characters), figures: figures(index) };
    left += characters * PDF_CHARACTER;
    return column;
  });
}

function setSection(
  pages: Pages,
  sheet: TemplateSheet,
  rows: readonly (readonly StyledCell[])[],
  refs: readonly (string | null)[],
): void {
  const width = sheet.columnWidths.reduce((sum, characters) => sum + characters, 0);
  const across: Column = { left: LEFT, room: pdfColumnRoom(width), figures: false };
  const fields = columnsOf(sheet, () => false);
  const table = sheet.blocks.find((b) => b.kind === 'table');
  const tableAt = table === undefined ? -1 : sheet.blocks.indexOf(table);
  // A row under the header is told by its number among them and by its position; any other by its line.
  const place = (row: number, column: number): Place =>
    tableAt >= 0 && row > tableAt
      ? {
          section: sheet.name,
          row: row - tableAt,
          column: column + 1,
          ref: refs[row - tableAt - 1] ?? null,
        }
      : { section: sheet.name, row: row + 1, column: column + 1 };
  const layRow = (index: number, columns: readonly Column[]): Laid[] =>
    columns.map((column, c) => lay(rows[index]?.[c], column, place(index, c)));
  const none = (): void => undefined;

  // The title of the report stands for the heading of the section it opens.
  const titled = sheet.blocks[0]?.kind === 'title';
  const columns =
    table === undefined
      ? []
      : columnsOf(sheet, (c) => isFigureStyle(table.columns[c]?.style ?? ''));
  const header = tableAt < 0 ? [] : layRow(tableAt, columns);
  const setHeader = (): void => {
    pages.y -= PDF_DROPS.header;
    for (const cell of header) {
      const label = cell.lines[0];
      if (label !== undefined) pages.text(cell.x(label), cell.face, label);
    }
    pages.put({
      kind: 'line',
      x1: LEFT,
      y1: pages.y - 3,
      x2: LEFT + width * PDF_CHARACTER,
      y2: pages.y - 3,
      width: 0.5,
    });
  };

  // A header is never left at the foot of a page without a row under it: it goes on with its
  // first row, whole, however many lines that row wraps to (a row taller than a page aside).
  const firstRow =
    tableAt >= 0 && tableAt + 1 < rows.length
      ? heightOf(layRow(tableAt + 1, columns), PDF_DROPS.row)
      : PDF_DROPS.row;
  const headed =
    PDF_DROPS.header + (firstRow <= TOP - LOWEST - PDF_DROPS.header ? firstRow : PDF_DROPS.row);
  // Nor a heading without what it heads: a table's header and first row, or the first line.
  const under = tableAt === 0 ? headed : PDF_DROPS.row;
  if (!titled) {
    if (!pages.fits(PDF_DROPS.heading + under) && pages.y < TOP) pages.turn();
    pages.y -= PDF_DROPS.heading;
    pages.text(LEFT, PDF_FACES.heading, sheet.name);
  }
  sheet.blocks.forEach((block, index) => {
    switch (block.kind) {
      case 'gap':
        pages.y -= PDF_DROPS.gap;
        return;
      case 'title':
        setRow(pages, [lay(rows[index]?.[0], across, place(index, 0))], PDF_DROPS.title, none);
        return;
      case 'note':
        setRow(pages, [lay(rows[index]?.[0], across, place(index, 0))], PDF_DROPS.row, none);
        return;
      case 'field':
        setRow(pages, layRow(index, fields), PDF_DROPS.row, none);
        return;
      case 'table':
        if (!pages.fits(headed) && pages.y < TOP) pages.turn();
        setHeader();
        for (let row = index + 1; row < rows.length; row += 1)
          setRow(pages, layRow(row, columns), PDF_DROPS.row, setHeader);
    }
  });
}

/**
 * The pages of a template's bound cells. `issuedOn` is the day the file belongs to, as an ISO
 * date: the only date the document carries, with the template's title and no person. `refs`
 * gives, sheet by sheet, the position each row under the table's header is about (null for a
 * row about none): a refusal names a row by it, so the record to correct is told.
 */
export function bindPdf(
  template: ReportTemplate,
  bound: StyledWorkbookInput,
  issuedOn: string,
  refs: readonly (readonly (string | null)[])[] = [],
): WritePdfInput {
  const pages = new Pages();
  template.sheets.forEach((sheet, index) => {
    setSection(pages, sheet, bound.sheets[index]?.rows ?? [], refs[index] ?? []);
  });
  const count = pages.pages.length;
  const foot = PDF_FACES.footer;
  return {
    title: template.title,
    creationDate: `D:${issuedOn.replaceAll('-', '')}000000Z`,
    pages: pages.pages.map((items, index) => {
      const number = `${index + 1} / ${count}`;
      return {
        width: PDF_PAGE.width,
        height: PDF_PAGE.height,
        items: [
          ...items,
          {
            kind: 'text',
            x: LEFT,
            y: FOOT,
            size: foot.size,
            font: foot.font,
            text: template.title,
          },
          {
            kind: 'text',
            x: RIGHT - measureText(number, foot.font, foot.size),
            y: FOOT,
            size: foot.size,
            font: foot.font,
            text: number,
          },
        ],
      };
    }),
  };
}
