import type { BookFinding, BookSheet, BookSheetChoice } from '@pb/contracts';
import { columnWords } from './columns.js';
import { headingKey, onlyDay } from './headings.js';
import type { BookCell } from './reading.js';
import { say, upper } from './say.js';
import type { GridTable, TableColumn } from './table.js';
import { isGap } from './values.js';

/*
 * A year in one column and its quarter in another (decision 0041, D7): "2026 | Q2". The two are
 * one day, so they are put together before anything else is told of the table, and the column of
 * the years is said to give the year of the other.
 */

const keysOf = (words: string): ReadonlySet<string> => new Set(words.split('|').map(headingKey));
const YEARS = keysOf(
  'year|yr|fiscal year|fy|calendar year|cy|financial year|reporting year|period year|fiscal yr',
);
const QUARTERS = keysOf(
  'quarter|qtr|q|fiscal quarter|fiscal qtr|calendar quarter|reporting quarter|quarter end|' +
    'quarter ended|quarter ending|quarter number|quarter no|qtr no',
);
const MONTHS = keysOf('month|mth|fiscal month|calendar month|reporting month|month end|month no');
const OTHERS = keysOf(
  'period|reporting period|fiscal period|half|half year|as of|as of date|date|period end|' +
    'period ended|period ending|day|day and month',
);
/** The whole year, in a row beside its quarters. */
const WHOLE_YEAR = /^(?:fy|cy|full[ -]?year|year|annual|annually|12m|q1-q4|total year)$/i;

/** A column of years, and the column whose days are of them. */
export interface YearBeside {
  year: TableColumn;
  to: TableColumn;
}

/** The year a cell holds, as the file writes it; null when it holds anything else. */
function yearOf({ kind, text }: BookCell): string | null {
  if (kind !== 'number' && kind !== 'text') return null;
  const year = /^(?:(?:fy|cy)\W?)?((?:19|20)\d{2}|\d{2})$/i.exec(text.trim())?.[1];
  // Two digits alone could be anything: "FY26" says that they are a year.
  return year === undefined || /^\d{2}$/.test(text.trim()) ? null : year;
}

/** A day without its year and the year it is of, in one text; null when the cell is no such day. */
function together(part: string, year: string, heading: string): string | null {
  if (WHOLE_YEAR.test(part)) return `FY ${year}`;
  const number = /^\d{1,2}$/.test(part) ? Number(part) : 0;
  if (QUARTERS.has(heading) && number >= 1 && number <= 4) return `Q${number} ${year}`;
  if (MONTHS.has(heading) && number >= 1 && number <= 12)
    return `${year.length === 2 ? `20${year}` : year}-${String(number).padStart(2, '0')}`;
  const said = onlyDay(part);
  // One that names its own year needs none, and one of two readings is asked for as it stands.
  if (said?.day !== null || said.yearless === null) return null;
  // "9/30" goes on as "9/30/2026", and "Q2" as "Q2 2026".
  return /^\d{1,2}([/-])\d{1,2}$/.test(part)
    ? `${part}${part.includes('/') ? '/' : '-'}${year}`
    : `${part} ${year}`;
}

/** The cells of a column of days with the years beside them; null when one of them has none. */
function joined(
  table: GridTable,
  year: TableColumn,
  to: TableColumn,
): ReadonlyMap<number, BookCell> | null {
  const cells = new Map<number, BookCell>();
  let last: string | null = null;
  for (let row = table.header + 1; row < table.end; row += 1) {
    if (table.repeats.has(row)) continue;
    const beside = table.grid.rows[row]?.[year.index];
    const part = table.grid.rows[row]?.[to.index];
    if (beside !== undefined && beside.kind !== 'empty' && !isGap(beside.text)) {
      last = yearOf(beside);
      if (last === null) return null;
    }
    if (part === undefined || part.kind === 'empty' || isGap(part.text)) continue;
    const text: string | null =
      last === null || (part.kind !== 'text' && part.kind !== 'number')
        ? null
        : together(part.text.trim(), last, to.heading.key);
    if (text === null) return null;
    cells.set(row, { text, kind: 'text', percent: false });
  }
  return cells.size === 0 ? null : cells;
}

/** The table with each quarter in the year beside it, when it has a column for each. */
export function joinYears(
  table: GridTable,
  choice: BookSheetChoice | undefined,
): { table: GridTable; beside: YearBeside } | null {
  const isFree = ({ letter }: TableColumn): boolean => (choice?.columns?.[letter] ?? null) === null;
  const years = table.columns.filter((column) => YEARS.has(column.heading.key) && isFree(column));
  const [year] = years;
  if (year === undefined || years.length > 1) return null;
  for (const headings of [QUARTERS, MONTHS, OTHERS]) {
    const to = table.columns.find((one) => headings.has(one.heading.key) && isFree(one));
    const cells = to === undefined ? null : joined(table, year, to);
    if (to === undefined || cells === null) continue;
    const rows = table.grid.rows.map((row, at) => {
      const cell = cells.get(at);
      return cell === undefined ? row : row.map((own, index) => (index === to.index ? cell : own));
    });
    const columns = table.columns.filter((column) => column !== year);
    return { table: { ...table, grid: { ...table.grid, rows }, columns }, beside: { year, to } };
  }
  return null;
}

/** The entry of a sheet with the column of the years in its place, and what became of it. */
export function withYearColumn(
  sheet: BookSheet,
  { year, to }: YearBeside,
  entry: BookSheet['columns'][number],
  after: readonly TableColumn[],
): BookSheet {
  const at = after.filter(({ index }) => index < year.index).length;
  const columns = [...sheet.columns.slice(0, at), entry, ...sheet.columns.slice(at)];
  const why = `${upper(columnWords(year))} is not read: it gives the year of column ${to.letter}.`;
  const finding: BookFinding = say('column_left_out', 'note', why, null, year.cell);
  return { ...sheet, columns, findings: sheet.use ? [...sheet.findings, finding] : sheet.findings };
}
