import { isStyleName, numberFormatOf, parseCellReference } from '@pb/xlsx';
import type { LayoutSheet, WorkbookLayout } from '@pb/xlsx';
import { templateKey } from './template.js';
import type { ReportTemplate, TemplateSheet } from './template.js';

/*
 * The geometry of a produced workbook (decision 0031, D8): what `readLayout` reads back from
 * the file, without what moves with the data. Sheet order and names, column widths, the frozen
 * pane, the cell and style of every fixed block, and the header row of each table with each
 * column's style and number format. It leaves out how many rows a table has, which is why a
 * table is the last block of its sheet: more lines only lengthen it. The template says where a
 * table's header is; everything else is read from the file.
 */

export interface GeometryCell {
  reference: string;
  /** The style of the closed list the cell is in, or null when it is in none. */
  style: string | null;
  numberFormat: string;
}

export interface TableGeometry {
  /** The row of the header, from 1. */
  headerRow: number;
  /** One per column: its header cell, and the style and number format every cell under it is in. */
  columns: { header: GeometryCell; style: string; numberFormat: string }[];
}

export interface SheetGeometry {
  name: string;
  columnWidths: { column: number; width: string }[];
  frozen: { rows: number; columns: number } | null;
  /** Every cell above the table, or every cell of a sheet without one. */
  fixed: GeometryCell[];
  table: TableGeometry | null;
}

export interface WorkbookGeometry {
  /** The template version the file was made from. */
  template: string;
  sheets: SheetGeometry[];
}

function sheetGeometry(sheet: LayoutSheet, template: TemplateSheet): SheetGeometry {
  const table = template.blocks.find((b) => b.kind === 'table');
  // Every block before the table is one row, and the lint holds the table to the last place.
  const headerRow = table === undefined ? null : template.blocks.indexOf(table);
  const fixed: GeometryCell[] = [];
  const headers = new Map<number, GeometryCell>();
  for (const cell of sheet.cells) {
    const at = parseCellReference(cell.reference);
    if (at === null) throw new Error(`${sheet.name}!${cell.reference} is not a cell reference`);
    const read = {
      reference: cell.reference,
      style: cell.style,
      numberFormat: cell.numberFormat,
    };
    if (headerRow === null || at.row < headerRow) fixed.push(read);
    else if (at.row === headerRow) headers.set(at.column, read);
    else {
      // A cell under the header is in its column's style, or is the missing placeholder: plain text.
      const style = table?.columns[at.column]?.style;
      const placeholder = cell.kind === 'text' && cell.style === 'text';
      if (cell.style !== style && !placeholder)
        throw new Error(`${sheet.name}!${cell.reference} is not in the style of its column`);
    }
  }
  return {
    name: sheet.name,
    columnWidths: sheet.columnWidths.map((c) => ({ column: c.column, width: c.width })),
    frozen:
      sheet.frozen === null ? null : { rows: sheet.frozen.rows, columns: sheet.frozen.columns },
    fixed,
    table:
      table === undefined || headerRow === null
        ? null
        : {
            headerRow: headerRow + 1,
            columns: table.columns.map((column, index) => {
              const header = headers.get(index);
              if (header === undefined)
                throw new Error(
                  `${sheet.name}: column ${index + 1} of the table has no header cell`,
                );
              if (!isStyleName(column.style))
                throw new Error(`${sheet.name}: "${column.style}" is not a style`);
              return { header, style: column.style, numberFormat: numberFormatOf(column.style) };
            }),
          },
  };
}

/**
 * The geometry of a workbook read back with `readLayout`, for the template version it was made
 * from. Throws when the file is not that template's: another number of sheets, a sheet under
 * another name, a table column without its header, or a cell outside the style of its column.
 */
export function workbookGeometry(
  layout: WorkbookLayout,
  template: ReportTemplate,
): WorkbookGeometry {
  if (layout.sheets.length !== template.sheets.length)
    throw new Error(
      `the file has ${layout.sheets.length} sheets and ${templateKey(template)} has ${template.sheets.length}`,
    );
  return {
    template: templateKey(template),
    sheets: template.sheets.map((sheet, index) => {
      const read = layout.sheets[index];
      if (read?.name !== sheet.name)
        throw new Error(`sheet ${index + 1} of the file is not ${sheet.name}`);
      return sheetGeometry(read, sheet);
    }),
  };
}
