import type { BookFinding } from '@pb/contracts';
import { placeOf } from './columns.js';
import type { Contents } from './contents.js';
import { afterPayday } from './paydays.js';
import type { ColumnUse } from './recognize.js';
import { say } from './say.js';
import { FIELDS } from './two-ways.js';
import { wayOf } from './way-words.js';
import type { Way } from './way-words.js';

/*
 * Two payments on one line, each with a day of its own (decision 0041, D7 and D51): "Call date,
 * Call amount, Dist. date, Dist. amount". Read as one record both would have one day, and what was
 * paid in 2021 would have been paid when the first money came back. So a line gives two payments,
 * and each amount goes with its own day.
 */

const WAYS: readonly Way[] = ['paid', 'back'];
/** What makes a heading one of days: "Dist. date" is the day of a "Dist.". */
const OF_DAYS = /\b(?:dates?|day|on|of|when)\b/gi;

interface Pair {
  day: ColumnUse;
  amount: ColumnUse;
}

/** The column of a way, where it is the only one. */
function amountOf(uses: readonly ColumnUse[], way: Way): ColumnUse | null {
  const [amount, another] = uses.filter(({ field }) => field === FIELDS[way]);
  return another === undefined ? (amount ?? null) : null;
}

/** The day and the amount of each way, where all four are plain; null when one is not. */
function pairsAmong(
  uses: readonly ColumnUse[],
  contentsOf: (use: ColumnUse) => Contents,
): Record<Way, Pair> | null {
  const isOfDays = (use: ColumnUse): boolean => {
    const { filled, numbers, dates } = contentsOf(use);
    return dates > 0 && numbers === 0 && dates * 2 > filled;
  };
  // A day that a person left out is none, and the other is then the one of both.
  const days = uses.filter(
    (use) => (use.strength !== 'given' || use.field === 'date') && isOfDays(use),
  );
  const [out, into] = WAYS.map((way) => amountOf(uses, way));
  if (!out || !into) return null;
  const dayOf = (way: Way): ColumnUse | undefined =>
    days
      .filter(({ column }) => wayOf(column.heading.text.replace(OF_DAYS, ' ')) === way)
      .sort((a, b) => afterPayday(a.column.heading.key) - afterPayday(b.column.heading.key))[0];
  const [paid, back] = WAYS.map(dayOf);
  if (paid && back) return { paid: { day: paid, amount: out }, back: { day: back, amount: into } };
  return besideEachOther(days, out, into);
}

const at = ({ column }: ColumnUse): number => column.index;

/** "Date, Company, Called, Date, Company, Received": the same word over both days. */
function besideEachOther(
  days: readonly ColumnUse[],
  out: ColumnUse,
  into: ColumnUse,
): Record<Way, Pair> | null {
  const [one, other, third] = days;
  if (one === undefined || other === undefined || third !== undefined) return null;
  if (bare(one) !== bare(other)) return null;
  const before = (amount: ColumnUse): ColumnUse | undefined =>
    days.findLast((day) => at(day) < at(amount));
  const behind = (amount: ColumnUse): ColumnUse | undefined =>
    days.find((day) => at(day) > at(amount));
  for (const dayOf of [before, behind]) {
    const [paid, back] = [dayOf(out), dayOf(into)];
    if (paid && back && paid !== back)
      return { paid: { day: paid, amount: out }, back: { day: back, amount: into } };
  }
  return null;
}

/** A heading without the name of its list: "Distributions Fund" is "fund". */
const bare = ({ column: { heading } }: ColumnUse): string =>
  heading.text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word !== '' && wayOf(word) === null)
    .join(' ');

const startOf = ({ day, amount }: Pair): number => Math.min(at(day), at(amount));
const endOf = ({ day, amount }: Pair): number => Math.max(at(day), at(amount));
/** The payment on the left of a line, and the one on its right. */
const inOrder = ({ paid, back }: Record<Way, Pair>): [Way, Way] =>
  at(paid.amount) < at(back.amount) ? ['paid', 'back'] : ['back', 'paid'];

/**
 * Two lists beside each other have a name in each, and more: "Date, Fund, USD" and again "Date,
 * Fund, USD". The one of the list on the right is of its payments, and of no other.
 */
function splitTwins(uses: readonly ColumnUse[], pairs: Record<Way, Pair>): void {
  const [left, right] = inOrder(pairs);
  const [end, start] = [endOf(pairs[left]), startOf(pairs[right])];
  const rest = uses.filter(({ of, column }) => of === undefined && column.heading.text !== '');
  for (const one of rest) {
    const [first, second, third] = rest.filter((use) => bare(use) === bare(one));
    if (first !== one || second === undefined || third !== undefined || bare(one) === '') continue;
    if (at(first) >= start || at(second) <= end) continue;
    const { field, strength } = first.field === null ? second : first;
    for (const use of [first, second]) {
      use.of = use === first ? left : right;
      if (use.strength === 'given' || field === null) continue;
      delete use.unknown;
      delete use.differs;
      Object.assign(use, { field, strength, reason: null });
    }
  }
}

/** What comes with a payment, and is of the same day. */
const WITH_IT: ReadonlySet<string> = new Set(['fee', 'expense', 'recallable']);

/**
 * A fee between the call and what came back is the one of the call. Behind both it can be of
 * either, and is left out rather than put on a wrong day.
 */
function placeFees(uses: readonly ColumnUse[], pairs: Record<Way, Pair>): void {
  const [left, right] = inOrder(pairs);
  for (const use of uses) {
    if (!WITH_IT.has(use.field ?? '')) continue;
    if (use.field === 'recallable') use.of = 'back';
    else if (at(use) > endOf(pairs[left]) && at(use) < startOf(pairs[right])) use.of = left;
    else if (at(use) > startOf(pairs[right]) && at(use) < endOf(pairs[right])) use.of = right;
    else if (at(use) > startOf(pairs[left]) && at(use) < endOf(pairs[left])) use.of = left;
    else if (use.strength !== 'given')
      Object.assign(use, {
        field: null,
        reason: 'nothing says which of the two days of its line it is of',
        unknown: true,
      });
  }
}

/** Gives each of two amounts on a line its own day, and says so; nothing where they have one day. */
export function takeOwnDays(
  uses: readonly ColumnUse[],
  contentsOf: (use: ColumnUse) => Contents,
): BookFinding[] {
  // With a type on the line it gives one payment, and one of the two days is of something else.
  if (uses.some(({ field }) => field === 'amount' || field === 'flowType')) return [];
  const pairs = pairsAmong(uses, contentsOf);
  if (pairs === null) return [];
  for (const way of WAYS) {
    const { day, amount } = pairs[way];
    delete day.unknown;
    // "Received" beside "Received on" is as plain as can be.
    for (const use of [day, amount]) if (use.strength !== 'given') use.strength = 'strong';
    Object.assign(day, { field: 'date', reason: null, of: way });
    amount.of = way;
  }
  placeFees(uses, pairs);
  splitTwins(uses, pairs);
  const { paid, back } = pairs;
  const said = ({ day, amount }: Pair): string =>
    `the amount in ${placeOf(amount.column)} is of the day in ${placeOf(day.column)}`;
  const message = `A line gives two payments, each with its own day: ${said(paid)}, and ${said(back)}.`;
  return [say('own_days', 'note', message, null, paid.day.column.cell)];
}
