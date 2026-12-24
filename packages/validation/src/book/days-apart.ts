import { dateWords, daysBetween } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { areSisters, isSameWay, samenessOf, textOf } from './payment-lists.js';
import type { List, Part, Payment, Standing } from './payment-lists.js';
import type { BookReadRow } from './reading.js';
import { listed, say } from './say.js';

/*
 * The same amount for the same investment on two sheets, a few days apart (decision 0041, D51): the
 * one list has the day a call is due, and the other the day the money left the bank. Two equal
 * payments within days do happen, and nothing says which it is. So both are read, and a person is
 * told where to look.
 */

/** A notice gives ten business days until the money is due. */
const DAYS_APART = 15;
/** A payment, and the one of another sheet that it can be. */
interface Near {
  payment: Payment;
  part: Part;
  as: Standing;
}

const apart = (one: Part, other: Part): number => Math.abs(daysBetween(one.date, other.date));

/** The payments of a list that others have with another day, each with the closest one. */
function nearOnes(
  list: List,
  others: readonly List[],
  isKnown: (row: BookReadRow) => boolean,
  isTurned: boolean,
): Near[] {
  const byAmount = new Map<string, (Standing & { on: List })[]>();
  for (const on of others)
    for (const standing of [...on.byDay.values()].flat()) {
      if (isKnown(standing.payment.row)) continue;
      const key = standing.part.amount.toFixed(2);
      const known = byAmount.get(key) ?? [];
      known.push({ ...standing, on });
      byAmount.set(key, known);
    }
  const sameness = new Map(others.map((on) => [on, samenessOf(list, on)]));
  // Two vehicles that share a deal in halves pay the same, each on its own day.
  const areOne = (on: List, both: readonly Payment[]): boolean => {
    const sisters = areSisters(list, on);
    const isSaid = both.every((payment) => textOf(payment, 'vehicle') !== null);
    return sisters === 'no' || (sisters === 'maybe' && isSaid);
  };
  const taken = new Set<Part>();
  return list.payments.flatMap((payment) => {
    const [part, ...more] = payment.parts;
    if (part === undefined || more.length > 0 || isKnown(payment.row)) return [];
    const [as] = (byAmount.get(part.amount.toFixed(2)) ?? [])
      .filter(
        (one) =>
          !taken.has(one.part) &&
          apart(part, one.part) <= DAYS_APART &&
          (part.type === null || one.part.type === null || part.type === one.part.type) &&
          isSameWay(part, one.part, isTurned) &&
          sameness.get(one.on)?.(payment, one.payment) === 'named' &&
          areOne(one.on, [payment, one.payment]),
      )
      .sort((a, b) => apart(part, a.part) - apart(part, b.part));
    if (as === undefined) return [];
    taken.add(as.part);
    return [{ payment, part, as }];
  });
}

/** What is said of the payments of a list that others have with another day. */
export function daysApart(
  list: List,
  others: readonly List[],
  isKnown: (row: BookReadRow) => boolean,
  code: string,
): BookFinding[] {
  // One list writes what is paid as negative, and the next what is received.
  const [straight, turned] = [false, true].map((isTurned) =>
    nearOnes(list, others, isKnown, isTurned),
  );
  const near = (turned ?? []).length > (straight ?? []).length ? turned : straight;
  const [first, ...rest] = near ?? [];
  if (first === undefined) return [];
  const { payment, part, as } = first;
  const { row, sheet } = as.payment.row;
  const [here, there] = [part, as.part].map(({ date }) => dateWords(date));
  if (rest.length === 0) {
    const message = `Row ${payment.row.row} has ${here ?? ''} where row ${row} of "${sheet}" has ${there ?? ''}, for the same amount and the same investment. Both are read: if they are one payment, leave one of the two out.`;
    return [say(code, 'warning', message)];
  }
  const [count, all] = [rest.length + 1, list.payments.length];
  const who = count === all ? `Its ${all} payments` : `${count} of its ${all} payments`;
  const sheets = new Set([first, ...rest].map((one) => one.as.payment.row.sheet));
  const on = listed([...sheets].map((name) => `"${name}"`));
  const message = `${who} have the amount and the investment of payments on ${on} a few days apart: row ${payment.row.row} has ${here ?? ''}, and row ${row} of "${sheet}" has ${there ?? ''}. All of them are read: if they are the same payments, leave them out on one of the two sheets.`;
  return [say(code, 'warning', message)];
}
