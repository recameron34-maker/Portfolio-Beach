import { contentsOf, isOurs } from './contents.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';
import { isSponsorsRecord } from './whose-fund.js';

/*
 * What funds are worth (decision 0041, D51): "Fund | Manager | NAV" was called unclear, as both a
 * value and a fund can stand on such a line. A list of the funds there are has no place for what
 * one is worth to us, so where nothing else is said of them the lines are values.
 */

/** What is said of a fund, or of a vehicle, beside its value: who runs it, when it began, what it buys. */
const OF_ANY_FUND: ReadonlySet<string> = new Set([
  'fund',
  'vehicle',
  'sponsor',
  'vintage',
  'strategy',
  'geography',
  'currency',
]);

/**
 * Whether the lines of a list are what funds are worth. `marks` says what each column is when they
 * are values, and `others` what it is when they are funds or vehicles. Our own vehicles are on
 * record, and what they are worth is added up from what they hold.
 */
export function areWorthOfFunds(
  table: GridTable,
  marks: readonly ColumnUse[],
  others: readonly ColumnUse[],
  titles: readonly string[],
): boolean {
  const isWorth = marks.some(({ field, strength }) => field === 'value' && strength === 'strong');
  const saysMore = others.some(({ field }) => field !== null && !OF_ANY_FUND.has(field));
  const funds = marks.find(({ field }) => field === 'fund');
  if (!isWorth || saysMore || funds === undefined) return false;
  const { texts = new Set<string>() } = contentsOf(table).get(funds.column.index) ?? {};
  return ![...texts].some(isOurs) && !isSponsorsRecord(table, marks, titles);
}
