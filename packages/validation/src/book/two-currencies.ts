import { D } from '@pb/calc';
import { placeOf } from './columns.js';
import { bookCurrencyOf } from './currencies.js';
import type { Heading } from './heading-text.js';
import { amountIn } from './ledger-form.js';
import type { BookCell } from './reading.js';
import type { ColumnUse } from './recognize.js';
import { counted } from './say.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * Amounts twice on a line (decision 0041, D7). Accounting systems give what an investment cost in
 * its own currency and again in the currency of the report: "Local cost" and "Base cost", or only
 * "Cost" for one of the two. A currency column says what the investment is in, so it speaks for the
 * first of them and not for the second. A row is read on one side only, because it has one
 * currency, and on the report's where that can be, because the book is kept in it.
 */

/** Whose currency an amount is in: that of the investment itself, or that of the report. */
export type Side = 'own' | 'report';

/** A column of money, and the likeliest field it gives. */
export interface MoneyColumn {
  at: number;
  field: string;
  column: TableColumn;
}

export interface Sides {
  /** The side of each column whose heading, or whose twin beside it, tells. */
  of: ReadonlyMap<number, Side>;
  /** The side that is read. */
  read: Side;
  /** The fields that side gives. */
  fields: ReadonlySet<string>;
  /** The column that gives the same as this one on the other side. */
  twin: (at: number) => TableColumn | null;
}

/** Both sides are read of a row only when somebody chose the columns by hand. */
export const LEFT_FOR: Readonly<Record<Side, string>> = {
  report:
    'it is in the currency of the investment, and the other amounts of its row are in that of the report',
  own: 'it is in the currency of the report, and the other amounts of its row are in that of the investment',
};

/** What a heading says of itself: "Cost (local)", "Cost (base)", "Cost (USD)" for a book in dollars. */
function sideOf({ currency, flags }: Heading, bookCurrency: string): Side | null {
  if (currency !== null)
    return bookCurrencyOf(currency, bookCurrency) === bookCurrency ? 'report' : null;
  return flags.has('local') ? 'own' : flags.has('base') ? 'report' : null;
}

/** Which side each column of money is on; null when no heading speaks of one. */
export function sidesOf(columns: readonly MoneyColumn[], bookCurrency: string): Sides | null {
  const of = new Map<number, Side>();
  for (const { at, column } of columns) {
    const side = sideOf(column.heading, bookCurrency);
    if (side !== null) of.set(at, side);
  }
  if (of.size === 0) return null;
  const fieldsOn = (side: Side): Set<string> =>
    new Set(columns.flatMap(({ at, field }) => (of.get(at) === side ? [field] : [])));
  // A bare "Cost" beside "Local cost" is the report's, and beside "Base cost" the investment's own.
  const bare = columns.filter(({ at, column }) => !of.has(at) && column.heading.currency === null);
  const isBeside = (side: Side): boolean => {
    const fields = fieldsOn(side);
    return bare.some(({ field }) => fields.has(field));
  };
  const bareIs = isBeside('own') ? 'report' : isBeside('report') ? 'own' : null;
  if (bareIs !== null) for (const { at } of bare) of.set(at, bareIs);

  const [own, report] = [fieldsOn('own'), fieldsOn('report')];
  // One figure of the report beside two of the investment's own would leave the row without them.
  const read = report.size >= Math.min(own.size, 2) ? 'report' : 'own';
  return {
    of,
    read,
    fields: read === 'own' ? own : report,
    twin: (at) => {
      const [side, field] = [of.get(at), columns.find((one) => one.at === at)?.field];
      const other = columns.find(
        (one) => one.field === field && of.has(one.at) && of.get(one.at) !== side,
      );
      return other?.column ?? null;
    },
  };
}

/** The column beside a column that is read, with the same amounts in the investment's own currency. */
export const twinOf = ({ field, twin }: ColumnUse): TableColumn | null =>
  field === null ? null : (twin ?? null);

/** What the currency of the report is, and what shows it. */
export interface ReportCurrency {
  value: string;
  from: string;
  /** The same as a reason: "as the row in USD shows, where ...". */
  shown: string;
}

/**
 * The currency of the report, when the rows prove it. Where an investment is in that currency, both
 * columns hold the same amount; where it is in any other, they do not. Anything else proves nothing.
 */
export function reportCurrencyOf(
  { grid }: GridTable,
  columns: readonly ColumnUse[],
  rows: readonly { index: number; code: string | null }[],
): ReportCurrency | null {
  const pairs = columns.flatMap((use) => {
    const [{ column }, twin] = [use, twinOf(use)];
    return twin?.heading.unit === column.heading.unit ? [{ column, twin }] : [];
  });
  const found = new Map<string, { same: number; other: number; by: (typeof pairs)[number] }>();
  for (const { index, code } of rows) {
    if (code === null) continue;
    const cells: readonly BookCell[] = grid.rows[index] ?? [];
    for (const by of pairs) {
      const [own, reported] = [amountIn(cells[by.twin.index]), amountIn(cells[by.column.index])];
      if (own === null || reported === null || D(own).isZero()) continue;
      const seen = found.get(code) ?? { same: 0, other: 0, by };
      if (D(own).eq(reported)) seen.same += 1;
      else seen.other += 1;
      found.set(code, seen);
      break;
    }
  }
  const [proven, ...more] = [...found].filter(([, { same }]) => same > 0);
  if (proven === undefined || more.length > 0 || proven[1].other > 0) return null;
  const [value, { same, by }] = proven;
  const letters = [by.twin, by.column].map((column) => placeOf(column).replace(/^column /, ''));
  const where = `where columns ${letters.join(' and ')} hold the same amount${same === 1 ? '' : 's'}`;
  const which = same === 1 ? `the row in ${value}` : `the ${counted(same, 'row')} in ${value}`;
  return {
    value,
    from: `${which}, ${where}`,
    shown: `as ${which} ${same === 1 ? 'shows' : 'show'}, ${where}`,
  };
}
