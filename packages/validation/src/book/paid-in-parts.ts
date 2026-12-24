import { isNumbered } from './contents.js';
import { isKnownOn, isSameWay, isVehicle, samenessOf, textOf, ZERO } from './payment-lists.js';
import type { Amount, List, Part, Payment, Standing } from './payment-lists.js';
import type { BookReadRow } from './reading.js';

/*
 * The same money once in full and once in its parts (decision 0041, D51): a call on the list of all
 * payments, and on another sheet what each of our vehicles paid of it, or how much of it was for
 * the investment and how much for fees. Both would count. Where payments of other sheets on the
 * same day and for the same investment add up to one payment to the cent, it is their sum: that
 * does not come about by chance. The parts are read, because they say more.
 *
 * Vehicles that commit in round shares can pay the sum of what two others pay. So a sheet called
 * "Programme I" is not the sum of what "Programme II" and "Programme III" paid.
 */

/** A payment, and those of other sheets that add up to it. */
export interface Sum {
  payment: Payment;
  parts: readonly Payment[];
  /** They add up to it but for rounding. */
  isRounded: boolean;
}
interface Found extends Sum {
  /** Its parts do not say all that it says itself, so it is not left out for them. */
  isMore: boolean;
}
/** A payment of another sheet that can be a part. */
interface Piece extends Standing {
  list: List;
}
/** The payments of other sheets that can be parts of one on a day. */
type PiecesOf = (payment: Payment, date: string) => readonly Piece[];

/** The payments of a sheet that are for the investment of one, looked up once for all of a day. */
function piecesOn(list: List, other: List): PiecesOf {
  const sameness = samenessOf(list, other);
  const known = new Map<string, Piece[]>();
  return (payment, date) => {
    const key = `${date} ${payment.who}`;
    const pieces =
      known.get(key) ??
      (other.byDay.get(date) ?? []).flatMap((one) =>
        sameness(payment, one.payment) === 'named' ? [{ ...one, list: other }] : [],
      );
    known.set(key, pieces);
    return pieces;
  };
}

const vehicleOf = ({ payment }: Piece): string | null => textOf(payment, 'vehicle');

/**
 * The payments that can be the parts of one, the closest first: those of the same type, those that
 * moved the same way, then all of the day, of which a net payment is what is left. Where nothing
 * says which vehicle paid it, it can be that of any one of them.
 */
function groupsFor(of: Part, pieces: readonly Piece[], isTurned: boolean): Piece[][] {
  const groups = [
    ...(of.type === null ? [] : [pieces.filter(({ part }) => part.type === of.type)]),
    ...(of.way === null ? [] : [pieces.filter(({ part }) => isSameWay(of, part, isTurned))]),
    [...pieces],
  ];
  const vehicles = new Set(pieces.map(vehicleOf));
  if (vehicles.size < 2) return groups;
  const ofOne = [...vehicles].flatMap((vehicle) =>
    groups.map((group) => group.filter((one) => vehicleOf(one) === vehicle)),
  );
  return [...groups, ...ofOne];
}

/** What payments come to for one that moved a way: those that moved the other way are taken off. */
function comeTo(of: Part, pieces: readonly Piece[], isTurned: boolean): Amount {
  // An amount that does not say which way it moved is held against the first of them.
  const against = of.way === null ? (pieces[0]?.part ?? of) : of;
  const sum = pieces.reduce(
    (total, { part }) =>
      isSameWay(against, part, isTurned) ? total.plus(part.amount) : total.minus(part.amount),
    ZERO,
  );
  return of.way === null ? sum.abs() : sum;
}

/** The payments that come to an amount, and whether they do but for rounding. */
function partsOf(
  of: Part,
  pieces: readonly Piece[],
  { step }: List,
  isTurned: boolean,
): { group: Piece[]; isRounded: boolean } | null {
  for (const group of groupsFor(of, pieces, isTurned)) {
    if (group.length === 0) continue;
    const rest = comeTo(of, group, isTurned).minus(of.amount).abs();
    // A sum of rounded amounts can be off by half of the last digit of each.
    if (rest.lte(group.reduce((sum, piece) => sum.plus(piece.list.step), step).div(2)))
      return { group, isRounded: !rest.isZero() };
  }
  return null;
}

/** Types that say no more than which way the money went. */
const WIDE: ReadonlySet<string> = new Set(['flow_type.contribution', 'flow_type.distribution']);
/** Whether a payment says something of itself that one of its parts does not. */
const saysMore = (
  payment: Payment,
  { type }: Part,
  { isBookCurrency }: List,
  parts: readonly Piece[],
): boolean =>
  parts.some(
    (one) =>
      (textOf(payment, 'vehicle') !== null && vehicleOf(one) === null) ||
      (!isBookCurrency && textOf(one.payment, 'currency') !== textOf(payment, 'currency')) ||
      (type !== null && (one.part.type === null || (one.part.type !== type && !WIDE.has(type)))),
  );

/** The payments of a list that others add up to, by the same day and investment. */
function sumsAmong(list: List, piecesOf: PiecesOf, isTurned: boolean): Found[] {
  // One payment is no sum, and most have none beside them that could be.
  const wanted = list.payments.filter(
    (payment) =>
      payment.parts.reduce((sum, { date }) => sum + piecesOf(payment, date).length, 0) > 1,
  );
  const taken = new Set<Part>();
  const found = new Map<Payment, Found>();
  for (const payment of wanted) {
    const used: Piece[] = [];
    let [isRounded, isMore, isSum] = [false, false, false];
    const isWhole = payment.parts.every((of) => {
      const free = piecesOf(payment, of.date).filter(
        ({ part }) => !taken.has(part) && !used.some((one) => one.part === part),
      );
      const parts = partsOf(of, free, list, isTurned);
      if (parts === null) return false;
      used.push(...parts.group);
      isRounded ||= parts.isRounded;
      isMore ||= saysMore(payment, of, list, parts.group);
      isSum ||= parts.group.length > 1;
      return true;
    });
    if (!isWhole || !isSum) continue;
    for (const { part } of used) taken.add(part);
    found.set(payment, { payment, parts: used.map((one) => one.payment), isRounded, isMore });
  }
  return [...found.values(), ...splitAnotherWay(list, wanted, found, piecesOf, isTurned)];
}

/**
 * Payments of one day that together are what those of another sheet come to: one sheet has the day
 * by vehicle and the other by type. Neither says all of it, so it is only said.
 */
function splitAnotherWay(
  list: List,
  wanted: readonly Payment[],
  found: ReadonlyMap<Payment, Found>,
  piecesOf: PiecesOf,
  isTurned: boolean,
): Found[] {
  const days = new Map<string, Standing[]>();
  for (const payment of wanted) {
    const [part, ...more] = payment.parts;
    if (part === undefined || more.length > 0 || found.has(payment)) continue;
    const key = `${part.date} ${part.way ?? ''} ${payment.who}`;
    days.set(key, [...(days.get(key) ?? []), { payment, part }]);
  }
  const taken = new Set([...found.values()].flatMap(({ parts }) => parts));
  return [...days.values()].flatMap((day): Found[] => {
    const [first] = day;
    if (first === undefined || day.length < 2) return [];
    const amount = day.reduce((sum, { part }) => sum.plus(part.amount), ZERO);
    const free = piecesOf(first.payment, first.part.date).filter((one) => !taken.has(one.payment));
    const parts = partsOf({ ...first.part, amount, type: null }, free, list, isTurned);
    if (parts === null || parts.group.length < 2) return [];
    const { isRounded, group } = parts;
    return day.map(({ payment }) => ({
      payment,
      parts: group.map((one) => one.payment),
      isRounded,
      isMore: true,
    }));
  });
}

/** Whether a sheet is called by a vehicle that the parts of its payment are not of. */
function isOfAnother(
  { names, isSame }: List,
  used: readonly List[],
  parts: readonly Payment[],
): 'yes' | 'maybe' | 'no' {
  const own = names.filter(
    (name) =>
      isVehicle(name) &&
      !used.some((one) => isKnownOn(name, one) || one.names.some((other) => isSame(name, other))),
  );
  if (own.length === 0) return 'no';
  const vehicles = new Set(parts.map((part) => textOf(part, 'vehicle')));
  const areNamed = !vehicles.has(null) || used.some((one) => one.names.some(isVehicle));
  // "Programme I" is one of several, and "Sample Lagoon Programmes" can be all of them.
  const isOne = own.some(isNumbered) || (vehicles.size === 1 && used.length === 1);
  return areNamed && isOne ? 'yes' : 'maybe';
}

/**
 * Which payments of a list stand in parts on others. Those are left out whose parts say all that
 * they say; of the rest it is only said.
 */
export function sumsOn(
  list: List,
  others: readonly List[],
  isSaid: (row: BookReadRow) => boolean,
): { left: Sum[]; said: Sum[] } {
  const [left, said]: [Sum[], Sum[]] = [[], []];
  const known = new Set<Payment>();
  // The parts stand on one other sheet, or on a page for each vehicle.
  const each = others.map((other) => piecesOn(list, other));
  const all: PiecesOf = (payment, date) => each.flatMap((piecesOf) => piecesOf(payment, date));
  for (const piecesOf of others.length > 1 ? [...each, all] : each) {
    const payments = list.payments.filter((one) => !known.has(one) && !isSaid(one.row));
    const rest = { ...list, payments };
    const [straight, turned] = [sumsAmong(rest, piecesOf, false), sumsAmong(rest, piecesOf, true)];
    for (const { isMore, ...sum } of turned.length > straight.length ? turned : straight) {
      const from = new Set(sum.parts.map(({ row }) => row.sheet));
      const used = others.filter(({ sheet }) => from.has(sheet.name));
      const isNamed = textOf(sum.payment, 'vehicle') !== null;
      const another = isNamed ? 'no' : isOfAnother(list, used, sum.parts);
      if (another === 'yes') continue;
      known.add(sum.payment);
      const isRead = isMore || another === 'maybe' || list.isChosen;
      (isRead ? said : left).push(sum);
    }
  }
  return { left, said };
}
