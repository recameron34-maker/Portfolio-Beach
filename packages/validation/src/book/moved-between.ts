import type { BookKind } from '@pb/contracts';
import { moveNamed } from './account-ends.js';
import { makersOf, rowsWith } from './adds-up.js';
import { isMoney, placeOf, placesOf } from './columns.js';
import { datesAmong, fieldsOfHeading, piecesOf, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { bookField } from './kinds.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * What moved between two balances (decision 0041, D7 and D51). A roll-forward gives the value at
 * the end of June, what was invested and received since, and the value at the end of September.
 * "Invested" there is of three months. Read as the total to date, as under the same word in a
 * list of holdings, a company we paid twenty million for would have cost us nothing.
 *
 * Two columns are the two balances when they are called the same but for their time. That the
 * columns between them are what moved shows in the amounts: they make the one out of the other.
 */

/** The words of a heading that say which of two times it is of, and nothing of what it gives. */
const AT_FIRST =
  /^(?:opening|open|beginning|begin|start|starting|initial|previous|prior|last|old|before|bf|bop|boq|boy)$/;
const AT_LAST = /^(?:closing|close|ending|end|current|latest|new|after|now|today|cf|eop|eoq|eoy)$/;
const OF_TIME =
  /^(?:at|as|of|on|the|in|for|per|to|this|period|quarter|month|year|half|date|day|brought|carried|forward|q[1-4]|h[12]|balance|balances|usd|eur|gbp|chf|m|mm|mn|k|bn|\d+)$/;
/** A month by itself, as in "30 Jun" where the year stands in the title. */
const A_MONTH =
  /^(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|tember|ober|ember)?$/;

/** A heading as a balance: what it is of, and the time it says. */
interface Balance {
  column: TableColumn;
  name: string;
  side: 'first' | 'last' | null;
  day: string | null;
}

function balanceOf(column: TableColumn): Balance {
  const { heading } = column;
  const words = piecesOf(
    heading.text.replace(/\b([bc])\/f\b/gi, '$1f').replace(/\([^()]*\)/g, ' '),
  ).map(({ word }) => word.toLowerCase());
  for (const { at, length } of datesAmong(words).reverse()) words.splice(at, length);
  const isForward = /\b(brought|carried) forward\b/i.exec(heading.text)?.[1]?.toLowerCase();
  const isFirst = words.some((word) => AT_FIRST.test(word)) || isForward === 'brought';
  const isLast = words.some((word) => AT_LAST.test(word)) || isForward === 'carried';
  return {
    column,
    name: words
      .filter((word) => ![AT_FIRST, AT_LAST, OF_TIME, A_MONTH].some((of) => of.test(word)))
      .join(' '),
    side: isFirst === isLast ? null : isFirst ? 'first' : 'last',
    day: dayOf(heading),
  };
}
const dayOf = ({ period, yearless }: Heading): string | null => period ?? yearless;

/** Whether two columns give one balance at two times: "Unfunded at start" and "Unfunded at end". */
function areOneBalance(one: Balance, other: Balance): boolean {
  const areSided = one.side !== null && other.side !== null;
  const isBare = one.name === '' || other.name === '';
  if (one.name !== other.name && !(isBare && areSided)) return false;
  if (areSided) return one.side !== other.side;
  if (one.day !== null && other.day !== null) return one.day !== other.day;
  const isTimed = one.side ?? other.side ?? one.day ?? other.day;
  return isTimed !== null || (!isBare && one.column.heading.key === other.column.heading.key);
}

/** Two balances of a table and the columns that say what moved between them. */
export interface Moved {
  ends: readonly [TableColumn, TableColumn];
  /** The one before what moved, and the one after it. */
  before: TableColumn;
  after: TableColumn;
  /** What both are balances of, without the time: "uncalled". */
  of: string;
  between: ReadonlySet<number>;
  /** The amounts prove it, and not the words alone. */
  isProven: boolean;
}

/** The columns of a table that give what moved between two others, for each two balances of it. */
export function movedBetween(
  table: GridTable,
  isOfNumbers: (column: TableColumn) => boolean,
): Moved[] {
  const balances = table.columns.filter(isOfNumbers).map(balanceOf);
  const found: Moved[] = [];
  const take = (i: number, j: number): boolean => {
    const [one, other] = [balances[i], balances[j]];
    if (one === undefined || other === undefined || j < i + 2) return false;
    const between = balances.slice(i + 1, j).map(({ column }) => column);
    const isTurned = one.side === 'last' || other.side === 'first' || isAfter(one.day, other.day);
    const inTurn = isTurned
      ? [other.column, ...between, one.column]
      : [one.column, ...between, other.column];
    const made = makersOf(
      rowsWith(
        table,
        inTurn.map(({ index }) => index),
      ),
    );
    const isSaid = one.side !== null && other.side !== null;
    if (made === null && !isSaid) return false;
    const moved = made === null ? between : made.flatMap((at) => between[at] ?? []);
    found.push({
      ends: [one.column, other.column],
      ...(isTurned
        ? { before: other.column, after: one.column }
        : { before: one.column, after: other.column }),
      of: one.name === '' ? other.name : one.name,
      between: new Set(moved.map(({ index }) => index)),
      isProven: made !== null,
    });
    return true;
  };
  balances.forEach((one, i) => {
    // The next one of the same balance: a list can go on from there to a third.
    take(
      i,
      balances.findIndex((other, at) => at > i && areOneBalance(one, other)),
    );
  });
  // "Opening" can come to a plain "NAV", which the amounts must prove.
  const first = balances.findIndex(({ side, name }) => side === 'first' && name === '');
  if (found.length === 0 && first >= 0)
    for (let last = balances.length - 1; last > first + 1; last -= 1)
      if (isPlainValue(balances[last]) && take(first, last)) break;
  return found;
}
/** Whether a balance is what an account is worth, and says no time. */
const isPlainValue = (balance: Balance | undefined): boolean =>
  balance?.side === null &&
  balance.day === null &&
  fieldsOfHeading('statement', balance.column.heading).some(({ field }) => field === 'value');
const isAfter = (day: string | null, other: string | null): boolean =>
  day !== null && other !== null && day > other;

/** What a statement calls the same for a period as it does for all time. */
export const IN_PERIOD: ReadonlyMap<string, string> = new Map([
  ['paidIn', 'contributionsInPeriod'],
  ['distributions', 'distributionsInPeriod'],
]);
/** The field of a statement for a heading between two of its balances that no list of it knows. */
export function periodField({ heading }: TableColumn): string | undefined {
  const named = moveNamed(heading);
  if (named !== undefined) return named;
  const total = fieldsOfHeading('holding', heading).find(({ strength }) => strength === 'strong');
  return IN_PERIOD.get(total?.field ?? '');
}
/** Totals to date that are called as what moved in a period is, and no balances of a day. */
const TOTALS: ReadonlySet<string> = new Set(['paidIn', 'distributions', 'recallable']);
const SAYS_ALL_TIME = /\b(?:todate|cumulative|total)\b/;

/** Whether nothing is said yet of why a column is not read, but that there is no place for it. */
const isUnsaid = ({ field, reason, unknown }: ColumnUse): boolean =>
  field === null && (reason === null || unknown === true);
/** What the kind has no place for stays marked so: it is lost all the same, and weighs as before. */
function leave(use: ColumnUse, reason: string): void {
  Object.assign(use, { field: null, reason });
}
function read(use: ColumnUse, field: string, strength: ColumnUse['strength']): void {
  delete use.unknown;
  Object.assign(use, { field, strength, reason: null });
}

/** Takes what moved between two balances for what it is, and for no total to date. */
export function leaveMoved(
  kind: BookKind,
  uses: readonly ColumnUse[],
  moved: readonly Moved[],
): void {
  if (kind === 'cash_flow') return;
  for (const use of uses) {
    const { column, strength } = use;
    const field = use.field === null ? undefined : bookField(kind, use.field);
    const of = moved.find(({ between }) => between.has(column.index));
    if (of === undefined || strength === 'given' || SAYS_ALL_TIME.test(column.heading.key))
      continue;
    const reason = betweenThem(of.ends);
    if (field === undefined) {
      if (!isUnsaid(use)) continue;
      // "Invested" is no word of a statement, and is what was paid in the period all the same.
      const own = kind === 'statement' ? periodField(column) : undefined;
      if (own !== undefined && !uses.some((other) => other.field === own)) read(use, own, 'strong');
      else if (kind !== 'statement') leave(use, reason);
      continue;
    }
    if (!(of.isProven || TOTALS.has(field.key))) continue;
    // "Multiple" in a bridge is what the value moved by with the multiple, and is no multiple.
    if (!isMoney(field)) {
      leave(use, `it gives what moved between ${placesOf(of.ends)}`);
      continue;
    }
    const same = kind === 'statement' ? IN_PERIOD.get(field.key) : undefined;
    if (same !== undefined) use.field = same;
    else if (kind !== 'statement') leave(use, reason);
  }
  for (const one of moved)
    if (kind === 'statement') close(uses, one);
    else takeLast(kind, uses, one);
}

/** The lines of an account between its balances. */
const OF_ACCOUNT: ReadonlySet<string> = new Set([
  ...IN_PERIOD.values(),
  'gainInPeriod',
  'feesInPeriod',
]);

/**
 * "Closing" is what an account comes to when "Opening" is what it began with. Where no line of an
 * account stands between the two they are the ends of a bridge, and an opening alone says nothing.
 */
function close(uses: readonly ColumnUse[], { before, after, between }: Moved): void {
  const useOf = (column: TableColumn): ColumnUse | undefined =>
    uses.find((use) => use.column.index === column.index);
  const [first, last] = [useOf(before), useOf(after)];
  if (first?.field !== 'opening' || first.strength === 'given') return;
  if (last === undefined || !isUnsaid(last) || uses.some(({ field }) => field === 'value')) return;
  const isLine = ({ field, column }: ColumnUse): boolean =>
    between.has(column.index) && OF_ACCOUNT.has(field ?? '');
  if (uses.some(isLine)) read(last, 'value', 'strong');
  else leave(first, `no line of an account stands between it and ${placeOf(after)}`);
}

/** Of the two balances the later one is read, whatever words it is told from the first by. */
function takeLast(kind: BookKind, uses: readonly ColumnUse[], { before, after, of }: Moved): void {
  const useOf = ({ index }: TableColumn): ColumnUse | undefined =>
    uses.find(({ column }) => column.index === index);
  const [first, last] = [useOf(before), useOf(after)];
  if (first === undefined || last === undefined) return;
  if (first.strength === 'given' || last.strength === 'given') return;
  const known = fieldsOfHeading(kind, readHeading(of)).find(
    ({ field, strength }) => field !== null && strength === 'strong',
  );
  const field = last.field ?? first.field ?? known?.field ?? null;
  const type = field === null ? undefined : bookField(kind, field);
  if (field === null || type === undefined || !isMoney(type)) return;
  if (uses.some((use) => use !== first && use !== last && use.field === field)) return;
  if (last.field === null) read(last, field, first.strength ?? 'strong');
  if (first.field === null && !isUnsaid(first)) return;
  leave(first, `it is from before what moved, and ${placeOf(after)} gives it after that`);
  // Nothing is lost with it: the later balance is on record.
  if (first.unknown === true) first.settled = true;
  delete first.unknown;
}

/** Why the columns between two balances are not read, by their place, where only the balances are. */
export function whyMoved(
  table: GridTable,
  isOfNumbers: (column: TableColumn) => boolean,
): ReadonlyMap<number, string> {
  const whys = new Map<number, string>();
  for (const { ends, between } of movedBetween(table, isOfNumbers)) {
    if (isWithinOne(table, ends, between)) continue;
    for (const index of between) whys.set(index, betweenThem(ends));
  }
  return whys;
}
/** Opening, called, distributed and closing all under one quarter: an account of that quarter. */
function isWithinOne(
  { columns }: GridTable,
  [one, other]: Moved['ends'],
  between: Moved['between'],
): boolean {
  const { period } = one.heading;
  if (period === null || other.heading.period !== period) return false;
  return columns.every(({ index, heading }) => !between.has(index) || heading.period === period);
}
const betweenThem = (ends: Moved['ends']): string =>
  `it gives what moved between ${placesOf(ends)}, and no total to date`;
