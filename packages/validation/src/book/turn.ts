import type { BookCell } from './reading.js';
import type { GridTable, Place, SaidOver, TableColumn } from './table.js';

/*
 * A table put together from one that is laid out another way (decision 0041, D7). From there on it
 * is read like any other, and every row and cell of it is still called what it is on the sheet.
 */

/** A cell of a table that is put together. */
export interface Placed {
  /** Where it stands on the sheet. */
  at: Place;
  /** What it holds, where that is not all that stands there. */
  cell?: BookCell;
}

/** A row of such a table. */
export interface Laid {
  /** The row of the sheet its record stands on, zero-based. */
  row: number;
  /** Its cells, by their column in the table. */
  cells: ReadonlyMap<number, Placed>;
  /** What the heading over its figures says of their currency. */
  currency?: SaidOver<string> | null;
  /** The name its figures stand under, where the row of the sheet has those of several. */
  under?: string;
}

const EMPTY: BookCell = { text: '', kind: 'empty', percent: false };

/**
 * The table of some columns and some rows. A column of the sheet keeps the index it has there, so
 * that a cell nobody placed is still known; one that is made up has every cell of it placed.
 */
export function laidOut(
  { name, grid }: GridTable,
  columns: readonly TableColumn[],
  rows: readonly Laid[],
): GridTable {
  const width = Math.max(-1, ...columns.map(({ index }) => index)) + 1;
  const cellOf = ({ cells }: Laid, index: number): BookCell => {
    const placed = cells.get(index);
    if (placed === undefined) return EMPTY;
    const { at, cell } = placed;
    return cell ?? grid.rows[at.row]?.[at.column] ?? EMPTY;
  };
  const rowOf = (row: number): number => rows[row - 1]?.row ?? 0;
  return {
    name,
    grid: {
      name: grid.name,
      rows: [
        [],
        ...rows.map((row) => Array.from({ length: width }, (_, index) => cellOf(row, index))),
      ],
    },
    top: 0,
    headerTop: 0,
    header: 0,
    columns: [...columns],
    end: rows.length + 1,
    repeats: new Set(),
    origin: {
      row: rowOf,
      cell: (row, column) => rows[row - 1]?.cells.get(column)?.at ?? { row: rowOf(row), column },
      currency: (row) => rows[row - 1]?.currency ?? null,
      under: (row) => rows[row - 1]?.under ?? null,
    },
  };
}
