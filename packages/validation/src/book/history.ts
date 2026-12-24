import { daysInMonth } from '@pb/calc';
import { oneDay } from './headings.js';
import type { GridTable } from './table.js';
import { dateParts, dayInYear, dayOfNoYear } from './values.js';

/*
 * What the days in a table say of its rows (decision 0041, D7). A column headed only "Date" gives
 * the day the figures are of, or the day a thing was bought: a schedule for each quarter and a
 * list of purchases look the same but for their days. Taken for purchases, the quarters of one
 * company would be added up.
 */

/** A row that gives a day, and whose it is. */
export interface DatedRow {
  /** The investment, as the column of names has it. */
  name: string;
  /** The same with the vehicle and the client beside it. */
  who: string;
  /** "2026-09-30", or as it is written when that can be two days. */
  day: string;
}

/** A year to put days in that name none: they are only compared with each other. */
const ANY_YEAR = 2001;
function dayAt(text: string): string | null {
  const parts = dateParts(text);
  if (parts !== null) return oneDay(parts) ?? text;
  const yearless = text === '' ? null : dayOfNoYear(text);
  return yearless === null ? null : dayInYear(yearless, ANY_YEAR);
}

/** The rows of a table that give a day. A name written once stands for the rows under it. */
export function datedRows(
  { grid, header, end, repeats }: GridTable,
  date: number,
  names: readonly number[],
): DatedRow[] {
  const last = names.map(() => '');
  const found: DatedRow[] = [];
  for (let at = header + 1; at < end; at += 1) {
    if (repeats.has(at)) continue;
    const cells = grid.rows[at] ?? [];
    names.forEach((column, i) => {
      const text = cells[column]?.text.trim() ?? '';
      if (text !== '') last[i] = text;
    });
    const text = cells[date]?.text.trim() ?? '';
    const day = dayAt(text);
    if (day !== null) found.push({ name: last[0] ?? '', who: last.join('|'), day });
  }
  return found;
}

/** Whether something stands on several rows with different days: a history, not a list. */
export function comesBack(rows: readonly DatedRow[]): boolean {
  const days = new Map<string, string>();
  return rows.some(({ who, name, day }) => {
    const before = days.get(who);
    if (before === undefined) days.set(who, day);
    return name !== '' && before !== undefined && before !== day;
  });
}

const partsOf = (day: string): [year: number, month: number, day: number] => {
  const [, year = '', month = '', date = ''] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) ?? [];
  return [Number(year), Number(month), Number(date)];
};
/** Books close on the last day of a month, or on the last working day before it. */
const DAYS_BEFORE_THE_END = 3;
export function closesMonth(text: string): boolean {
  const [year, month, day] = partsOf(text);
  return year > 0 && daysInMonth(year, month) - day <= DAYS_BEFORE_THE_END;
}
const monthsOf = (text: string): number => {
  const [year, month] = partsOf(text);
  return year * 12 + month;
};

/**
 * Whether the days are those the figures are of. One day on every row is. So are ends of months,
 * and days several names share, when a name comes back with another one. Names that stand once each
 * can be at different quarters, all within a year. Any other days are the names' own, as the days
 * are on which things were bought.
 */
export function areOfFigures(rows: readonly DatedRow[]): boolean {
  const namesOn = new Map<string, Set<string>>();
  for (const { day, name } of rows) namesOn.set(day, (namesOn.get(day) ?? new Set()).add(name));
  if (namesOn.size <= 1) return true;
  const most = (is: (day: string) => boolean): boolean =>
    rows.filter(({ day }) => is(day)).length * 5 >= rows.length * 4;
  if (comesBack(rows)) return most(closesMonth) || most((day) => (namesOn.get(day)?.size ?? 0) > 1);
  const months = [...namesOn.keys()].map(monthsOf);
  const inAYear = Math.max(...months) - Math.min(...months) <= 12;
  return namesOn.size < rows.length && inAYear && most(closesMonth);
}
