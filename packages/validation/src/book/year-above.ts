import type { BookFinding } from '@pb/contracts';
import type { BookCell } from './reading.js';
import { listed, say } from './say.js';
import { cellAt } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { dayOfNoYear, isGap } from './values.js';

/*
 * The year that stands once over its days (decision 0041, D51). A history kept by hand has a line
 * "2025" and under it "20 Feb", "11 Jul", "2 Oct". Each of these days is one of that year, as a
 * person reads it, and none of them has to be written again. Without such a line a day that names
 * no year stays one that has to be asked for: the nearest year is not good enough for a payment.
 */

const A_YEAR = /^(?:fy ?|cy ?|calendar year |year )?((?:19|20)\d\d)$/i;

/** The year that a row gives and nothing else: "2025" alone on its line. */
function yearAlone(cells: readonly BookCell[]): string | null {
  const filled = cells.filter(({ kind, text }) => kind !== 'empty' && !isGap(text));
  const [only] = filled;
  if (only === undefined || filled.length > 1 || only.kind === 'date') return null;
  return A_YEAR.exec(only.text.trim())?.[1] ?? null;
}

const MONTH_FIRST = /^([a-z]{3,9})\.?[\s-]+(\d{1,2})(?:st|nd|rd|th)?$/i;
const WITH_DAY = /(?:^|[^a-z\d])(?:0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?(?:[^a-z\d]|$)/i;

/** The month and the day of a cell that gives no year: "14 Mar" and "March 14", and not "Q3" or "Sept". */
function dayOnly({ kind, text }: BookCell): string | null {
  if (kind !== 'text' || !/[a-z]/i.test(text) || !WITH_DAY.test(text)) return null;
  const own = dayOfNoYear(text);
  if (own !== null) return own;
  // By itself "March 14" is as well the March of 2014. Under a year it is that day of it.
  const [, month = '', day = ''] = MONTH_FIRST.exec(text.trim()) ?? [];
  const named = month === '' ? null : dayOfNoYear(`28 ${month}`);
  return named === null || Number(day) < 1 || Number(day) > 31
    ? null
    : `${named.slice(0, 3)}${day.padStart(2, '0')}`;
}

/** A table whose days have the year of the line over them, and what is said of it. */
export function withYearAbove(table: GridTable): { table: GridTable; findings: BookFinding[] } {
  const { grid, header, end, repeats } = table;
  const lines: { row: number; year: string }[] = [];
  for (let row = header + 1; row < end; row += 1) {
    const year = repeats.has(row) ? null : yearAlone(grid.rows[row] ?? []);
    if (year !== null) lines.push({ row, year });
  }
  if (lines.length === 0) return { table, findings: [] };
  const column = table.columns.find((one) => daysUnder(table, one, lines));
  if (column === undefined) return { table, findings: [] };
  let year: string | null = null;
  const rows = grid.rows.map((cells, row): readonly BookCell[] => {
    year = lines.find((line) => line.row === row)?.year ?? year;
    const cell = cells[column.index];
    const day = cell === undefined || row <= header || row >= end ? null : dayOnly(cell);
    if (year === null || day === null) return cells;
    const text = `${year}-${day}`;
    return cells.map((one, i) => (i === column.index ? { ...one, text } : one));
  });
  const from = lines.map(({ row }) =>
    cellAt(
      table,
      row,
      (grid.rows[row] ?? []).findIndex(({ kind }) => kind !== 'empty'),
    ),
  );
  return {
    table: { ...table, grid: { ...grid, rows } },
    findings: [
      say(
        'year_above',
        'note',
        `The days in column ${column.letter} name no year, and each is read as one of the year that stands over it, in ${listed(from)}.`,
        null,
        column.cell,
      ),
    ],
  };
}

/** Whether every line with something in a column that is under a year has a day there, without its year. */
function daysUnder(
  { grid, header, end, repeats }: GridTable,
  { index }: TableColumn,
  lines: readonly { row: number; year: string }[],
): boolean {
  const years = new Map(lines.map(({ row, year }) => [row, year]));
  let year: string | null = null;
  let [days, others] = [0, 0];
  for (let row = header + 1; row < end; row += 1) {
    year = years.get(row) ?? year;
    const cell = grid.rows[row]?.[index];
    if (repeats.has(row) || years.has(row)) continue;
    if (cell === undefined || cell.kind === 'empty' || isGap(cell.text)) continue;
    if (cell.kind === 'date') return false;
    if (dayOnly(cell) === null) continue;
    // A day over the first year belongs to none.
    if (year === null) return false;
    days += 1;
    // "Mar-26" on each line under 2026 is the month, with its year.
    if (!cell.text.trim().endsWith(year.slice(2))) others += 1;
  }
  return days > 1 && others > 0;
}
