import type { BlockInput, CellInput, DocumentInput, DocumentLayout, LayoutCell } from '@pb/docx';
import type { ParagraphStyleName } from '@pb/docx';
import type { StyledCell, StyledWorkbookInput } from '@pb/xlsx';
import { DOCX_CHARACTER, docxFigureFits } from './document-page.js';
import type { DocumentPage } from './document-page.js';
import { pdfFigure } from './pdf-page.js';
import { TEMPLATE_TOKENS, isTemplateToken, templateKey } from './template.js';
import type { ReportTemplate, TemplateColumn } from './template.js';

export { DOCX_CHARACTER, DOCX_MEDIA_TYPE } from './document-page.js';

/*
 * The document binder (decision 0031, D22): the typed cells a template makes of its content,
 * the same cells a workbook is written from, set as the blocks of a Word document. A sheet of
 * the template is a section under its name as a heading (a sheet that opens with the title has
 * none); a run of fields is one table of two columns, the label beside what its token gives; a
 * note is a paragraph; a gap is an empty paragraph; a table is a header row, which repeats on
 * each page, and its rows. A figure is the content's decimal string shown to the places the
 * workbook shows it, set right; a document has no number format, so nothing passes through a
 * float. Nothing here reads a clock: the same cells give the same blocks.
 */

/** One block of a document as its template plans it, with the row of the bound cells it starts at. */
type Planned =
  | { kind: 'heading'; sheet: number }
  | { kind: 'paragraph'; sheet: number; row: number; style: ParagraphStyleName }
  | { kind: 'fields'; sheet: number; row: number; count: number }
  | { kind: 'table'; sheet: number; row: number; columns: readonly TemplateColumn[] };

/**
 * The blocks of a template's document, in order. Every block of a sheet before its table is
 * one row of the bound cells, and the lint holds the table to the last place, so a block's
 * place in its sheet is its row.
 */
function documentPlan(template: ReportTemplate): Planned[] {
  const plan: Planned[] = [];
  template.sheets.forEach((sheet, s) => {
    if (sheet.blocks[0]?.kind !== 'title') plan.push({ kind: 'heading', sheet: s });
    sheet.blocks.forEach((block, row) => {
      const last = plan[plan.length - 1];
      if (block.kind === 'field') {
        if (last?.kind === 'fields' && last.sheet === s && last.row + last.count === row)
          last.count += 1;
        else plan.push({ kind: 'fields', sheet: s, row, count: 1 });
      } else if (block.kind === 'table') {
        plan.push({ kind: 'table', sheet: s, row, columns: block.columns });
      } else {
        const style = block.kind === 'title' ? 'title' : block.kind === 'note' ? 'note' : 'body';
        plan.push({ kind: 'paragraph', sheet: s, row, style });
      }
    });
  });
  return plan;
}

/** A column of figures is set right, as its header is; words are set left. */
export const alignOf = (column: TemplateColumn): 'left' | 'right' =>
  isTemplateToken(column.token) && TEMPLATE_TOKENS[column.token].kind !== 'text' ? 'right' : 'left';

/** What a cell says in a document or on a slide: its words, or its figure to the places the workbook shows. */
export function textOf(cell: StyledCell | undefined): string {
  if (cell === undefined || cell.t === 'empty') return '';
  return cell.t === 'number' ? pdfFigure(cell.v, cell.style) : cell.v;
}

const BOLD: readonly string[] = ['label', 'header', 'title'];
function cellOf(cell: StyledCell | undefined, align: 'left' | 'right'): CellInput {
  const bold = cell?.t === 'text' && BOLD.includes(cell.style ?? 'text');
  return { text: textOf(cell), align, ...(bold ? { bold } : {}) };
}

/** A paragraph of one run, or of none: the writer keeps no empty run. */
function paragraph(style: ParagraphStyleName, text: string): BlockInput {
  return { kind: 'paragraph', style, runs: text === '' ? [] : [{ text }] };
}

/** The page and the font of a document's template. The lint refuses a document without them. */
function pageOf(template: ReportTemplate): { page: DocumentPage; font: string } {
  if (template.page === undefined || template.font === undefined)
    throw new Error(`${templateKey(template)} names no page or no font`);
  return { page: template.page, font: template.font };
}

/** Where each block of a bound document comes from: its section and the row of the cells it starts at. */
export interface DocumentPlace {
  section: string;
  /** The row of the sheet's cells the block starts at, from 0. */
  row: number;
  /** Whether the block is the section's table over rows of the content. */
  table: boolean;
}

/** Where each block of a template's document comes from, in the order of its blocks. */
export function documentPlaces(template: ReportTemplate): DocumentPlace[] {
  return documentPlan(template).map((planned) => ({
    section: template.sheets[planned.sheet]?.name ?? '',
    row: planned.kind === 'heading' ? 0 : planned.row,
    table: planned.kind === 'table',
  }));
}

/** A figure is wider than its column: the block, the row of its table and the column, never the figure. */
export class DocumentFitError extends Error {
  constructor(public readonly at: { block: number; row: number; column: number }) {
    super(`a figure of block ${at.block + 1} is wider than its column`);
    this.name = 'DocumentFitError';
  }
}

/** The cells of a table's rows. A figure is never broken across lines: one its column cannot hold on one refuses the document. */
function tableCells(
  block: number,
  rows: readonly (readonly StyledCell[])[],
  widths: readonly number[],
  aligns: readonly ('left' | 'right')[],
): CellInput[][] {
  return rows.map((row, r) =>
    aligns.map((align, column) => {
      const cell = row[column];
      if (cell?.t === 'number' && !docxFigureFits(textOf(cell), widths[column] ?? 0))
        throw new DocumentFitError({ block, row: r, column });
      return cellOf(cell, align);
    }),
  );
}

/** The document a template makes of its bound cells, and where each of its blocks comes from. */
export function bindDocument(
  template: ReportTemplate,
  cells: StyledWorkbookInput,
): { document: DocumentInput; places: DocumentPlace[] } {
  const blocks = documentPlan(template).map((planned, block): BlockInput => {
    const sheet = template.sheets[planned.sheet];
    if (sheet === undefined) throw new Error(`${templateKey(template)} has no such sheet`);
    const rows = cells.sheets[planned.sheet]?.rows ?? [];
    const widths = sheet.columnWidths.map((width) => width * DOCX_CHARACTER);
    switch (planned.kind) {
      case 'heading':
        return paragraph('heading1', sheet.name);
      case 'paragraph':
        return paragraph(planned.style, textOf(rows[planned.row]?.[0]));
      case 'fields': {
        const columnWidths = widths.slice(0, 2);
        const lines = rows.slice(planned.row, planned.row + planned.count);
        return {
          kind: 'table',
          columnWidths,
          rows: tableCells(block, lines, columnWidths, ['left', 'left']),
        };
      }
      case 'table': {
        const columnWidths = widths.slice(0, planned.columns.length);
        const aligns = planned.columns.map(alignOf);
        return {
          kind: 'table',
          columnWidths,
          headerRows: 1,
          rows: tableCells(block, rows.slice(planned.row), columnWidths, aligns),
        };
      }
    }
  });
  return { document: { ...pageOf(template), blocks }, places: documentPlaces(template) };
}

/*
 * The geometry of a produced document (decision 0031, D8): what `readDocumentLayout` reads
 * back from the file, without what moves with the data. The page, the font, the order of the
 * blocks and the style of each paragraph; the grid of each table; every cell of a table of
 * fields; and, of a table over lines, its header row and how each column under it is set. It
 * leaves out how many rows such a table has: more lines only lengthen it.
 */

export interface GeometryDocumentCell {
  align: LayoutCell['align'];
  bold: boolean;
  width: number | null;
}

export type DocumentBlockGeometry =
  | { kind: 'paragraph'; style: string | null; breakBefore: boolean }
  | {
      kind: 'table';
      columnWidths: (number | null)[];
      headerRows: number;
      /** Every row of a table of fields; the header row of a table over lines. */
      fixed: GeometryDocumentCell[][];
      /** How each column under the header is set; null for a table of fields. */
      columns: { align: 'left' | 'right' }[] | null;
    };

export interface DocumentGeometry {
  /** The template version the file was made from. */
  template: string;
  page: DocumentLayout['page'];
  font: string | null;
  blocks: DocumentBlockGeometry[];
}

const cellGeometry = ({ align, bold, width }: LayoutCell): GeometryDocumentCell => ({
  align,
  bold,
  width,
});

/**
 * The geometry of a document read back with `readDocumentLayout`, for the template version it
 * was made from. Throws when the file is not that template's: another run of blocks, a table of
 * fields with another number of rows, or a cell under a header set off its column.
 */
export function documentGeometry(
  layout: DocumentLayout,
  template: ReportTemplate,
): DocumentGeometry {
  const plan = documentPlan(template);
  if (layout.blocks.length !== plan.length)
    throw new Error(
      `the file has ${layout.blocks.length} blocks and ${templateKey(template)} has ${plan.length}`,
    );
  const blocks = plan.map((planned, index): DocumentBlockGeometry => {
    const block = layout.blocks[index];
    const section = template.sheets[planned.sheet]?.name ?? '';
    const where = `block ${index + 1} (${section})`;
    if (planned.kind === 'heading' || planned.kind === 'paragraph') {
      if (block?.kind !== 'paragraph') throw new Error(`${where} of the file is not a paragraph`);
      return { kind: 'paragraph', style: block.style, breakBefore: block.breakBefore };
    }
    if (block?.kind !== 'table') throw new Error(`${where} of the file is not a table`);
    const grid = { columnWidths: block.columnWidths, headerRows: block.headerRows };
    if (planned.kind === 'fields') {
      if (block.rows.length !== planned.count)
        throw new Error(
          `${where} has ${block.rows.length} rows and its fields are ${planned.count}`,
        );
      return {
        kind: 'table',
        ...grid,
        fixed: block.rows.map((r) => r.map(cellGeometry)),
        columns: null,
      };
    }
    const columns = planned.columns.map((column) => ({ align: alignOf(column) }));
    block.rows.slice(1).forEach((row, r) =>
      row.forEach((cell, c) => {
        if (cell.align !== columns[c]?.align || cell.bold)
          throw new Error(`${section}: row ${r + 2}, column ${c + 1} is not set as its column`);
      }),
    );
    return {
      kind: 'table',
      ...grid,
      fixed: block.rows.slice(0, 1).map((r) => r.map(cellGeometry)),
      columns,
    };
  });
  return { template: templateKey(template), page: layout.page, font: layout.font, blocks };
}
