import type { OpsDropTemplate } from '@pb/contracts';
import { HOLDINGS_FIELDS, HOLDINGS_SOURCES, holdingsColumns } from './config.js';
import type { HoldingsField, HoldingsLayout, HoldingsMoneyField } from './config.js';

/*
 * The rows of the Team holdings read (decision 0034, Option A, slice A2): what one row of a
 * holdings source carries, and how the text of a source becomes rows. Cost, currency and vehicle
 * are fields of this row beside the four an accounting row has. A table gives its rows as they
 * are; a workbook's sheet also holds the totals its template points to, and those are taken out
 * here, so a total is never read as a holding and never added to the rows it totals.
 *
 * Everything here is text in and text out: nothing is parsed, rounded or filled in, so a rule
 * (rules.ts) reports exactly what the source said. Nothing here reads a file or contacts anything.
 */

/**
 * One row of a holdings source as text: a blank cell is null and nothing is parsed yet. It holds
 * the seven fields the read shows and no other cell of the source.
 */
export interface HoldingsRow extends Record<HoldingsField, string | null> {
  /**
   * The row's own number in its source, for a reader to find it: the sheet's row number as a
   * spreadsheet shows it (the header is row 1), or the row's place in a table's answer, from 1.
   */
  rowNo: number;
}

/** The cells of one row of a source as text, by the layout's column names. */
export type HoldingsRecord = ReadonlyMap<string, string | null>;

const blankToNull = (value: string | null | undefined): string | null => {
  const text = (value ?? '').trim();
  return text === '' ? null : text;
};

/** The fields that key a row, from the layout's key columns, in the layout's order. */
export function holdingsKeyFields(layout: HoldingsLayout): HoldingsField[] {
  const columns = holdingsColumns(layout);
  return layout.import.keyColumns.map((name) => {
    const field = HOLDINGS_FIELDS.find((candidate) => columns[candidate] === name);
    if (field === undefined) throw new Error('A key column of the layout carries no field');
    return field;
  });
}

/**
 * The rows of a table's answer: each record is one row, in the order given, numbered from 1. A
 * column the record lacks reads as a blank cell, which the rules then report. A table holds no
 * total of its own, so its read is never tied to one.
 */
export function holdingsRowsOf(
  records: readonly HoldingsRecord[],
  layout: HoldingsLayout,
): HoldingsRow[] {
  const columns = holdingsColumns(layout);
  return records.map((record, i) => {
    const cell = (field: HoldingsField): string | null => blankToNull(record.get(columns[field]));
    return {
      rowNo: i + 1,
      investmentNumber: cell('investmentNumber'),
      companyName: cell('companyName'),
      periodEnd: cell('periodEnd'),
      fairValue: cell('fairValue'),
      vehicle: cell('vehicle'),
      currency: cell('currency'),
      cost: cell('cost'),
    };
  });
}

/**
 * What a source's own totals say for one currency and one money field, as text. `found` holds one
 * entry per place the source holds such a total: none when the place the template points to is
 * not in the source, more than one when it is there twice. A blank cell is null. Nothing is
 * compared here: the tie-out is a rule (rules.ts).
 */
export interface HoldingsControlTotal {
  currency: string;
  field: HoldingsMoneyField;
  found: { value: string | null; where: string }[];
  /**
   * Set when the cell the template points to sits on a row that also holds a holding (a table
   * that grew into the total): the row is kept as a holding and the total is not compared.
   */
  amongHoldings?: string;
}

export interface HoldingsSheetRead {
  /** The holdings: every row below the header that is neither blank nor a total. */
  rows: HoldingsRow[];
  /** The totals the template points to, one entry per currency and money column; null when it points to none. */
  controlTotals: HoldingsControlTotal[] | null;
}

/** The value a record of the configuration holds under a key of its own, never one it inherits. */
function own(record: Readonly<Record<string, string>>, key: string): string | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** The row number an address such as F42 names, or null for text that is not a cell address. */
function rowOfAddress(address: string): number | null {
  const match = /^[A-Z]{1,3}([1-9][0-9]{0,6})$/.exec(address);
  return match === null ? null : Number(match[1]);
}

/** The column index (A is 0) an address such as F42 names, or null for text that is not one. */
function columnOfAddress(address: string): number | null {
  const match = /^([A-Z]{1,3})[1-9][0-9]{0,6}$/.exec(address);
  if (match === null) return null;
  let index = 0;
  for (const letter of match[1] ?? '') index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

/**
 * Reads the header sheet of a workbook whose signature matched the template: `rows` are the rows
 * below the header, every cell as text, and column i is the template's header cell i (which is
 * what a matching signature means, so the caller checks the signature first). `cellAt` gives the
 * text of a cell of a sheet by its address, or null when the sheet holds nothing there; it is
 * asked only for the cells a template's control total names.
 *
 * A row with no text in any cell is not a row. A total row (its cell under the label column
 * reads one of the template's labels, spaces around it aside) and a row that holds a total cell
 * are kept out of the holdings and returned as control totals.
 */
export function readHoldingsSheet(
  rows: readonly (readonly string[])[],
  template: OpsDropTemplate,
  layout: HoldingsLayout,
  cellAt: (sheet: string, cell: string) => string | null,
): HoldingsSheetRead {
  const columns = holdingsColumns(layout);
  const fieldOfColumn = new Map(HOLDINGS_FIELDS.map((field) => [columns[field], field]));
  const fieldOfHeader = (header: string): HoldingsField | undefined =>
    fieldOfColumn.get(own(template.columns, header) ?? '');
  const position = new Map<HoldingsField, number>();
  for (const [i, header] of template.header.entries()) {
    const field = fieldOfHeader(header);
    if (field !== undefined) position.set(field, i);
  }
  for (const field of HOLDINGS_FIELDS)
    if (!position.has(field))
      throw new Error(`The template maps no header cell onto ${HOLDINGS_SOURCES[field]}`);

  const moneyFieldOf = (header: string): HoldingsMoneyField => {
    const field = fieldOfHeader(header);
    if (field !== 'cost' && field !== 'fairValue')
      throw new Error('A control total is of the cost column or the fair value column');
    return field;
  };

  const total = template.controlTotal;
  const controlTotals: HoldingsControlTotal[] = [];
  /** A total row's currency by its label, and where each totalled column sits. */
  const currencyOfLabel = new Map<string, string>();
  const totalled: { field: HoldingsMoneyField; index: number }[] = [];
  let labelIndex = -1;
  /** Sheet rows that hold a total cell, with the columns of their total cells and the totals they hold. */
  const totalCellRows = new Map<number, { columns: Set<number>; totals: HoldingsControlTotal[] }>();
  if (total?.kind === 'total_row') {
    labelIndex = template.header.indexOf(total.labelHeader);
    for (const header of total.totals)
      totalled.push({ field: moneyFieldOf(header), index: template.header.indexOf(header) });
    for (const row of total.rows) {
      const label = row.label.trim();
      if (label === '' || currencyOfLabel.has(label))
        throw new Error('Each total row of the template has a label of its own');
      currencyOfLabel.set(label, row.currency);
      for (const { field } of totalled)
        controlTotals.push({ currency: row.currency, field, found: [] });
    }
  }
  if (total?.kind === 'cells')
    for (const cell of total.cells) {
      const entry: HoldingsControlTotal = {
        currency: cell.currency,
        field: moneyFieldOf(cell.header),
        found: [
          {
            value: blankToNull(cellAt(cell.sheet, cell.cell)),
            where: `cell ${cell.cell} of the sheet ${cell.sheet}`,
          },
        ],
      };
      controlTotals.push(entry);
      const row = rowOfAddress(cell.cell);
      const column = columnOfAddress(cell.cell);
      if (cell.sheet === template.headerSheet && row !== null && column !== null) {
        const held = totalCellRows.get(row) ?? { columns: new Set<number>(), totals: [] };
        held.columns.add(column);
        held.totals.push(entry);
        totalCellRows.set(row, held);
      }
    }

  const holdings: HoldingsRow[] = [];
  for (const [i, cells] of rows.entries()) {
    const rowNo = i + 2;
    if (cells.every((cell) => cell.trim() === '')) continue;
    const held = totalCellRows.get(rowNo);
    if (held !== undefined) {
      // The totals' row holds its total cells and at most a label: no number, vehicle, currency,
      // date or other figure. A row that holds any of them is a holding (a table that grew into
      // the total's cell), never dropped, and the total on it is then not compared.
      const label = position.get('companyName');
      if (
        cells.every(
          (cell, column) => held.columns.has(column) || column === label || cell.trim() === '',
        )
      )
        continue;
      for (const entry of held.totals) entry.amongHoldings = `row ${rowNo}`;
    }
    const label = (cells[labelIndex] ?? '').trim();
    const currency = label === '' ? undefined : currencyOfLabel.get(label);
    if (currency !== undefined) {
      for (const { field, index } of totalled)
        controlTotals
          .find((entry) => entry.currency === currency && entry.field === field)
          ?.found.push({ value: blankToNull(cells[index]), where: `row ${rowNo}` });
      continue;
    }
    const cell = (field: HoldingsField): string | null =>
      blankToNull(cells[position.get(field) ?? -1]);
    holdings.push({
      rowNo,
      investmentNumber: cell('investmentNumber'),
      companyName: cell('companyName'),
      periodEnd: cell('periodEnd'),
      fairValue: cell('fairValue'),
      vehicle: cell('vehicle'),
      currency: cell('currency'),
      cost: cell('cost'),
    });
  }
  return { rows: holdings, controlTotals: total === undefined ? null : controlTotals };
}
