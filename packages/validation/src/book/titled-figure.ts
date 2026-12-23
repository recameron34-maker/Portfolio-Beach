import type { BookFinding, BookKind } from '@pb/contracts';
import { OF_A_PERIOD, columnWords } from './columns.js';
import { contentsOf } from './contents.js';
import type { Contents } from './contents.js';
import { isUnitAlone } from './corner-units.js';
import {
  DATED_KINDS,
  figureAround,
  isOfFigures,
  isOnlyDay,
  isPaid,
  keysOf,
  sharesOut,
  wordsAround,
} from './figures.js';
import type { Named, Words } from './figures.js';
import { fieldsOfHeading, knownHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { closesMonth, datedRows } from './history.js';
import { bookField } from './kinds.js';
import type { BookField } from './kinds.js';
import { goBothWays } from './payments.js';
import type { SheetContext } from './recognize.js';
import { say, upper } from './say.js';
import { factsAround } from './sheet-facts.js';
import { areTotalsToDate, byDay } from './sums-by-period.js';
import type { GridTable, TableColumn } from './table.js';
import { wordsOfList } from './terms.js';
import { typeOfLines } from './types-by-cells.js';

/*
 * One column of amounts whose heading says nothing of them, under a title that does (decision
 * 0041, D7 and D51): "Fair values at 30 September 2026" over "Company | Amount". The heading alone
 * was asked, so the values of each quarter end were taken for payments, and a list of companies
 * lost its values. The words over the table are taken for the heading, and that is said.
 */

/** Headings that say an amount stands under them, and not which. */
const OF_ANYTHING = keysOf('amount|total|total amount|balance|figure|sum');
const saysNothing = (heading: Heading): boolean =>
  heading.text.trim() === '' ||
  isUnitAlone(heading) ||
  isOnlyDay(heading) ||
  (OF_ANYTHING.has(heading.core) && heading.flags.size === 0 && heading.period === null);

const hasDays = ({ dates = 0, filled = 0 }: Partial<Contents> = {}): boolean => dates * 2 > filled;

/** The one column with amounts of money, or the total of parts no list knows; null where there is none. */
function onlyAmounts(
  { columns }: GridTable,
  contents: ReadonlyMap<number, Contents>,
): { column: TableColumn; parts: readonly TableColumn[] } | null {
  const amounts = columns.filter(({ index, heading }) => {
    const held = contents.get(index);
    if (held === undefined || held.numbers * 2 <= held.filled || hasDays(held)) return false;
    if (heading.percent || heading.multiple) return false;
    // Numbers without a heading that count the rows, or under "Vintage", are of the row.
    if (saysNothing(heading)) return !(held.counting && heading.text.trim() === '');
    return knownHeading(heading) === null || isOfFigures(heading);
  });
  const [column, another] = amounts.filter(({ heading }) => saysNothing(heading));
  if (column === undefined || another !== undefined) return null;
  const parts = amounts.filter((one) => one !== column);
  const areParts = parts.every(({ heading }) => knownHeading(heading) === null);
  const isOne = parts.length === 0 || (column.heading.core === 'total' && areParts);
  return isOne ? { column, parts } : null;
}

/** The fields a heading is read as, in some kinds. */
const fieldsAs = (heading: Heading, kinds: readonly BookKind[]): BookField[] =>
  kinds.flatMap((kind) =>
    fieldsOfHeading(kind, heading).flatMap(({ field }) => bookField(kind, field ?? '') ?? []),
  );

/** Figures that are often below nought, where what an investment is worth is not. */
const CAN_BE_BELOW: ReadonlySet<string> = new Set(['ebitdaLtm', 'netDebt', 'totalEquity']);

/** Whether the amounts of a column are totals to date: at the end of a month each, and never less than before. */
function isToDate(
  table: GridTable,
  { index: amount }: TableColumn,
  others: readonly TableColumn[],
): boolean {
  const contents = contentsOf(table);
  const day = others.find(({ index }) => hasDays(contents.get(index)))?.index;
  if (day === undefined) return false;
  const rows = datedRows(table, day, []);
  if (!rows.every((row) => closesMonth(row.day))) return false;
  const whose = others.flatMap(({ index }) => (index === day ? [] : [index]));
  return areTotalsToDate(byDay(table, { whose, day, amount }));
}

/** What the amounts under "Allocations" are: what each vehicle or client is to put into a deal. */
function sharedOut(words: readonly Words[]): { named: Named; from: Words } | null {
  const from = words.find(({ text }) => sharesOut(text));
  const heading = readHeading('Commitment');
  return from === undefined
    ? null
    : { named: { is: 'figure', heading, label: 'commitment' }, from };
}

export interface UnderTitle {
  table: GridTable;
  note: BookFinding;
  /** What to say where the figures are a total of parts, and nothing at all says whose. */
  ofNobody: BookFinding | null;
}

/** A table with the figure its title names over its one column of amounts, or null where that is no help. */
export function underItsTitle(table: GridTable, context: SheetContext): UnderTitle | null {
  const { given, fileName, only, kind } = context;
  const contents = contentsOf(table);
  const amounts = onlyAmounts(table, contents);
  if (amounts === null) return null;
  const { column, parts } = amounts;
  if (given?.[column.letter] !== undefined) return null;
  const words = wordsAround(table, fileName, only);
  const found = figureAround(words) ?? sharedOut(words);
  if (found?.named.is !== 'figure') return null;
  const { heading, label } = found.named;
  const fields = fieldsAs(heading, kind === undefined ? DATED_KINDS : [kind]);
  // "Capital calls of our vehicles": what moved in a period is paid line by line, each on its day.
  if (fields.length === 0 || fields.some(({ key }) => OF_A_PERIOD.has(key))) return null;
  // Lines that say which payment each is, or go both ways, are payments whatever stands over them.
  const others = table.columns.filter((one) => one !== column);
  const types = wordsOfList(context, 'flow_type');
  if (typeOfLines(table, others, [column.index], types) !== null) return null;
  if (goBothWays(table, [column.index]) && !fields.some(({ key }) => CAN_BE_BELOW.has(key)))
    return null;
  // What was paid on each of several days makes the cost up, and is no cost to that day.
  if (label === 'cost' && others.some(({ index }) => hasDays(contents.get(index)))) return null;
  const says = others.filter(
    (one) =>
      !parts.includes(one) &&
      !hasDays(contents.get(one.index)) &&
      (contents.get(one.index)?.filled ?? 0) > 0,
  );
  const isOfNobody =
    parts.length > 0 &&
    says.length === 0 &&
    factsAround(table, 'mark', fileName).names.length === 0;
  const { text, unit, currency, period } = column.heading;
  const isBlank = text.trim() === '';
  const isSoFar = kind === undefined && isPaid(heading) && isToDate(table, column, others);
  const as = isSoFar ? readHeading(`${heading.text} to date`) : heading;
  const read: TableColumn = {
    ...column,
    heading: { ...as, text: isBlank ? heading.text : text, unit, currency, period },
    ...(isBlank ? { isMadeUp: true } : {}),
  };
  return {
    table: { ...table, columns: table.columns.map((one) => (one === column ? read : one)) },
    note: say(
      'figure_of_title',
      isSoFar ? 'warning' : 'note',
      `${upper(columnWords(column))} holds the ${label}, as ${found.from.from} says${isSoFar ? ', and what was paid in until each day: it rises from one end of a month to the next and never falls. If each amount was paid on its own day, say that the rows are cash flows' : ''}.`,
      null,
      column.cell,
    ),
    ofNobody: isOfNobody
      ? say(
          'not_recognized',
          'warning',
          `${upper(found.from.from)} says that its figures are the ${label}, and nothing says whose they are, so nothing on it is read. Name the companies or the funds in a column, or over the columns with "by company" in the title.`,
        )
      : null,
  };
}
