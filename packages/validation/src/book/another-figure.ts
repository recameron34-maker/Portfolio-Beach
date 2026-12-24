import { cellReference } from '@pb/xlsx';
import { figureAround } from './figures.js';
import type { GridTable } from './table.js';

/*
 * The same headings again under a title that names another figure (decision 0041, D51): "Cost by
 * vehicle" and, further down, "Fair value by vehicle" over the same vehicles. Headings that come
 * again go on with the list over them, as on each printed page. These begin another table.
 */

/** The figure a line of words right over some headings names, by its name; null where it names none. */
function figureOver({ grid }: GridTable, top: number, from: number): string | null {
  let row = top - 1;
  while (row >= from && (grid.rows[row] ?? []).every(({ kind }) => kind === 'empty')) row -= 1;
  if (row < from) return null;
  const [only, another] = (grid.rows[row] ?? []).filter(({ kind }) => kind !== 'empty');
  if (only?.kind !== 'text' || another !== undefined) return null;
  const named = figureAround([{ text: only.text, from: '', loose: false }])?.named;
  if (named === undefined) return null;
  if (named.is === 'figure') return named.label;
  return named.is === 'moved' ? named.what : named.reason;
}

/** The first row of the title over some headings: the last blank row before it ends the list. */
function topOf({ grid }: GridTable, top: number, from: number): number {
  const isBlank = (row: number): boolean =>
    (grid.rows[row] ?? []).every(({ kind }) => kind === 'empty');
  let row = top - 1;
  while (row > from && isBlank(row)) row -= 1;
  while (row > from && !isBlank(row - 1)) row -= 1;
  return row;
}

/** A table on its own, or the tables it is made of where a title over its headings names another figure. */
export function apartByFigure(table: GridTable): GridTable[] {
  const { grid, headerTop, header, repeats, lines } = table;
  const own = repeats.size === 0 ? null : figureOver(table, headerTop, table.top);
  if (own === null) return [table];
  const height = header - headerTop;
  const next = [...repeats]
    .sort((a, b) => a - b)
    .find((row) => {
      if (repeats.has(row - 1) || !repeats.has(row + height)) return false;
      const figure = figureOver(table, row, header + 1);
      return figure !== null && figure !== own;
    });
  if (next === undefined) return [table];
  const top = topOf(table, next, header + 1);
  const within = (from: number, to: number): Pick<GridTable, 'repeats' | 'lines'> => ({
    repeats: new Set([...repeats].filter((row) => row >= from && row < to)),
    lines:
      lines === undefined
        ? undefined
        : new Map([...lines].filter(([row]) => row >= from && row < to)),
  });
  const under: GridTable = {
    ...table,
    ...within(next + height + 1, table.end),
    name: `${grid.name}, from row ${top + 1}`,
    top,
    headerTop: next,
    header: next + height,
    corner: undefined,
    columns: table.columns.map((column) => ({
      ...column,
      cell: cellReference({ row: next + height, column: column.index }),
    })),
    titleRows: table.titleRows ?? headerTop,
  };
  return [{ ...table, ...within(0, top), end: top }, ...apartByFigure(under)];
}
