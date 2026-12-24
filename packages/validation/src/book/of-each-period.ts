import { D } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { placesOf } from './columns.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import { amountIn } from './ledger-form.js';
import { IN_PERIOD, periodField } from './moved-between.js';
import type { BookCell } from './reading.js';
import type { ColumnUse } from './recognize.js';
import { say, upper } from './say.js';
import { OF_ALL_TIME, areSumsOfPeriods, areTotalsToDate } from './sums-by-period.js';
import type { GridTable } from './table.js';

/*
 * What moved in each quarter, under the quarters (decision 0041, D51). "Called", "Distributed" and
 * "NAV" under each of three quarters say of no figure whether it is of that quarter or of all time
 * until then. What was paid in until a day does not fall from one day to the next, and neither does
 * what came back: amounts that do are those of each quarter alone. Read as totals to date, a fund
 * that called nothing last quarter would never have called anything.
 */

/** A dash is how a sheet writes nought. An empty cell says nothing. */
const NOUGHT = /^[-\u2012-\u2015\u2212]+$/;
const amountOrNought = (cell: BookCell | undefined): string[] => {
  if (cell?.kind === 'text' && NOUGHT.test(cell.text.trim())) return ['0'];
  const amount = amountIn(cell);
  return amount === null ? [] : [amount];
};

/** The columns of one figure in the order of their days. */
const inOrder = (uses: readonly ColumnUse[]): ColumnUse[] =>
  [...uses].sort((a, b) => ((a.of ?? '') < (b.of ?? '') ? -1 : 1));

/**
 * The amounts of each row under the columns of one figure, in the order of their days. What a
 * company cost us is nought once it is sold, and so is its value: `values` tells those days.
 */
function alongDays(
  { grid, header, end, repeats }: GridTable,
  uses: readonly ColumnUse[],
  values: ReadonlyMap<string, number>,
): string[][] {
  const series: string[][] = [];
  for (let row = header + 1; row < end; row += 1) {
    if (repeats.has(row)) continue;
    const cells = grid.rows[row] ?? [];
    const isGone = (day: string | undefined): boolean => {
      const value = values.get(day ?? '');
      return value !== undefined && amountOrNought(cells[value]).every((one) => D(one).isZero());
    };
    series.push(
      inOrder(uses).flatMap(({ of, column }) =>
        isGone(of) ? [] : amountOrNought(cells[column.index]),
      ),
    );
  }
  return series;
}

/** A column with what moved in the period its heading names, as a statement keeps it. */
interface Moved {
  use: ColumnUse;
  moved: string;
}
const KEPT: ReadonlySet<string> = new Set(IN_PERIOD.values());

const WHY = 'fall from one date to the next, and a total to date does not';

/** What nobody has ever been paid back: ten times what was paid in, by every fund at every date. */
const TIMES_ITS_COST = 10;

/**
 * Takes amounts under several dates for what moved in each period, where they fall as no total to
 * date does. A list of holdings keeps such amounts since the start alone, so there they are left.
 */
export function takeOfEachPeriod(
  table: GridTable,
  kind: BookKind,
  uses: readonly ColumnUse[],
): BookFinding[] {
  const open = uses.flatMap((use) => {
    const { field, of, undated, strength, reason, unknown, column } = use;
    if (of === undefined || undated === true || strength === 'given') return [];
    // "Drawn" is no word of a statement, and is what was paid in the period all the same.
    const isUnsaid = field === null && (reason === null || unknown === true);
    const isOpen = isUnsaid && kind === 'statement';
    const alone = { ...column, heading: readHeading(column.heading.core) };
    const moved = isOpen ? periodField(alone) : IN_PERIOD.get(field ?? '');
    return moved === undefined || !KEPT.has(moved) ? [] : { use, moved };
  });
  const values = new Map(
    uses.flatMap(({ field, of, column }): [string, number][] =>
      field === 'value' && of !== undefined ? [[of, column.index]] : [],
    ),
  );
  const isCalledToDate = ({ use: { column } }: Moved): boolean =>
    OF_ALL_TIME.test(column.heading.text);
  return [false, true].flatMap((isCalled) => {
    const some = open.filter((one) => isCalledToDate(one) === isCalled);
    const [first] = some;
    if (first === undefined) return [];
    const under = (field: string): ColumnUse[] =>
      some.flatMap(({ use, moved }) => (moved === field ? [use] : []));
    const gone = kind === 'statement' ? new Map<string, number>() : values;
    const series = [...KEPT].flatMap((field) => alongDays(table, under(field), gone));
    const falls = fallAsSums(series, kind === 'holding' || isCalled);
    if (kind !== 'statement') {
      const reason =
        'its amounts fall from one date to the next, so it gives what moved in that period and no total to date';
      if (falls)
        for (const { use } of some) Object.assign(use, { field: null, strength: null, reason });
      return [];
    }
    const { cell } = first.use.column;
    const which = placesOf(some.map(({ use }) => use.column));
    const are = `${upper(which)} ${some.length === 1 ? 'is' : 'are'} read as`;
    const isSmall = !isCalled && areSmallBeside(table, under('contributionsInPeriod'), values);
    if (falls || isSmall) {
      for (const { use, moved } of some) {
        delete use.unknown;
        Object.assign(use, { field: moved, strength: use.strength ?? 'weak', reason: null });
      }
      const read = `${are} what moved in each period`;
      if (isCalled)
        return told(
          `${read}, and not to date as their headings say: amounts ${WHY}.`,
          'warning',
          cell,
        );
      if (falls) return told(`${read}: some amounts ${WHY}.`, 'note', cell);
      const why = `every fund is worth more than ${TIMES_ITS_COST} times what was paid in, which it would not be if that were the total to date`;
      return told(
        `${read}: ${why}. If it is the total to date, choose that for the columns.`,
        'warning',
        cell,
      );
    }
    if (isCalled || areTotalsToDate(series) || !some.every(saysNoTime)) return [];
    const message = `${are} totals to date, because no amount falls from one date to the next. If they are what moved in each period, choose that for the columns.`;
    return [say('to_date', 'warning', message, null, cell)];
  });
}
const told = (message: string, severity: 'note' | 'warning', cell: string): BookFinding[] => [
  say('in_period', severity, message, null, cell),
];

/** "Contributions" and "Called" are said of a period as well as of all time. "Paid in" is not. */
const saysNoTime = ({ use: { field, column }, moved }: Moved): boolean =>
  field !== null &&
  fieldsOfHeading('statement', readHeading(column.heading.core)).some((one) => one.field === moved);

/** Whether what was paid in is a small part of the value at every date, for every row that has both. */
function areSmallBeside(
  { grid, header, end, repeats }: GridTable,
  uses: readonly ColumnUse[],
  values: ReadonlyMap<string, number>,
): boolean {
  let isSeen = false;
  for (let row = header + 1; row < end; row += 1)
    for (const { of, column } of repeats.has(row) ? [] : uses) {
      const cells = grid.rows[row] ?? [];
      const [paid, value] = [column.index, values.get(of ?? '') ?? -1].map((at) =>
        D(amountIn(cells[at]) ?? '0').abs(),
      );
      if (paid === undefined || value === undefined || paid.isZero() || value.isZero()) continue;
      if (value.lt(paid.times(TIMES_ITS_COST))) return false;
      isSeen = true;
    }
  return isSeen;
}

/**
 * Whether amounts fall as sums of periods do. One that is put right falls by a little, and one that
 * is wrong stands among many that rise. `isDoubtful`: the headings say that they are totals, or the
 * list has what things cost, which stays the same from one date to the next as no sum does.
 */
function fallAsSums(series: readonly (readonly string[])[], isDoubtful: boolean): boolean {
  if (!areSumsOfPeriods(series, [])) return false;
  if (!isDoubtful) return true;
  let [falls, stays, rises] = [0, 0, 0];
  for (const amounts of series)
    for (const [i, amount] of amounts.entries()) {
      const before = amounts[i - 1];
      if (before === undefined || (D(amount).isZero() && D(before).isZero())) continue;
      const [now, last] = [D(amount).abs(), D(before).abs()];
      if (now.lt(last)) falls += 1;
      else if (now.eq(last)) stays += 1;
      else rises += 1;
    }
  return falls > stays && falls * 2 >= rises;
}
