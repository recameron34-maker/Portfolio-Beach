import type { TypedCashFlow } from './cashflows.js';
import { summarizeFlows, toSignedFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { compareIso, laterOf } from './dates.js';
import type { Decimal } from './decimal.js';
import { D, ZERO } from './decimal.js';
import type { Side, StatedTotals } from './payments.js';
import { saidInForce } from './payments.js';
import type { PositionOnDate, PositionOnDateInput, ValuedMark } from './value.js';
import { latestLocked, positionOnDate, positionValue, returnFlows } from './value.js';

/*
 * What a figure of a position is made of (decision 0041 D28): each payment, each stated total and
 * the mark, with the record it stands on, so that a reader can follow a figure down to a row of a
 * file or a page of a paper. No figure is worked out here a second time: the parts are read off
 * what `positionOnDate` and `positionValue` say they counted, over which days, and add up to the
 * figure exactly. Where a figure is open the parts are what is on record of it and are said not to
 * make it.
 */

/** One part of a figure: what it adds to it, and the day that amount is counted on. */
export type TracePart<
  F extends TypedCashFlow = TypedCashFlow,
  M extends ValuedMark = ValuedMark,
  S extends StatedTotals = StatedTotals,
> = { amount: Decimal; on: IsoDate } & (
  | { kind: 'payment'; record: F }
  /** A total as a statement gives it, in the place of the payments it holds. */
  | { kind: 'stated'; side: Side; record: S }
  /** A Locked value; at the end of a return, on the day the return is counted to. */
  | { kind: 'mark'; record: M }
  /** What moved since the mark as the totals stated tell it, beyond the payments named one by one. */
  | { kind: 'moved'; side: Side; record: S }
  /** More came back than the value could hold: what brings it from below zero to zero. */
  | { kind: 'floor' }
);

/** A figure's parts, and whether they are all of it. */
export interface Traced<
  F extends TypedCashFlow = TypedCashFlow,
  M extends ValuedMark = ValuedMark,
  S extends StatedTotals = StatedTotals,
> {
  /** False while the figure is open: the parts are what is on record of it, and no sum of them is it. */
  isWhole: boolean;
  parts: TracePart<F, M, S>[];
}

/** The figures of a position that are made of records; a multiple is made of the first three. */
export interface PositionTrace<
  F extends TypedCashFlow = TypedCashFlow,
  M extends ValuedMark = ValuedMark,
  S extends StatedTotals = StatedTotals,
> {
  held: PositionOnDate;
  invested: Traced<F, M, S>;
  distributions: Traced<F, M, S>;
  nav: Traced<F, M, S>;
  grossIrr: Traced<F, M, S>;
}

/** A position's record with whatever each of its rows is known by. */
export interface TraceInput<
  F extends TypedCashFlow,
  M extends ValuedMark,
  S extends StatedTotals,
> extends PositionOnDateInput {
  flows: readonly F[];
  marks: readonly M[];
  statements: readonly S[];
}

const SIDES: readonly Side[] = ['paidIn', 'received'];

/** What a payment counts as in one of the two totals; zero for one that is in neither, as a fee is. */
const countedIn = (side: Side, flow: TypedCashFlow): Decimal => {
  const { contributions, distributions } = summarizeFlows([flow]);
  return side === 'paidIn' ? contributions : distributions;
};

const sumOf = (parts: readonly Pick<TracePart, 'amount'>[]): Decimal =>
  parts.reduce((sum, { amount }) => sum.plus(amount), ZERO);

/** The same part taken off a figure and not added to it. */
const taken = <P extends Pick<TracePart, 'amount'>>(part: P): P => ({
  ...part,
  amount: part.amount.neg(),
});

/** What a position's figures are made of on a date (docs/08 sections 2, 3 and 18). */
export function traceOf<F extends TypedCashFlow, M extends ValuedMark, S extends StatedTotals>(
  input: TraceInput<F, M, S>,
): PositionTrace<F, M, S> {
  const { asOf, statements } = input;
  const held = positionOnDate(input);
  // By day, and in the order they were handed in on one day, as every list of payments is.
  const flows = input.flows
    .map((record, at) => ({ record, at }))
    .sort((a, b) => compareIso(a.record.date, b.record.date) || a.at - b.at)
    .map(({ record }) => record);
  type Part = TracePart<F, M, S>;

  /** The payments of one total after a day, or from the first on, and by another. */
  const paidBetween = (side: Side, after: IsoDate | null, by: IsoDate): Part[] =>
    flows.flatMap((record): Part[] => {
      if (record.date > by || (after !== null && record.date <= after)) return [];
      const amount = countedIn(side, record);
      return amount.isZero() ? [] : [{ kind: 'payment', amount, on: record.date, record }];
    });
  const said = saidInForce(statements, asOf);

  const totalOf = (side: Side): Traced<F, M, S> => {
    const figure = side === 'paidIn' ? held.totals.contributions : held.totals.distributions;
    const isWhole = figure !== null;
    const total = side === 'paidIn' ? held.stated?.paidIn : held.stated?.distributions;
    const after = held.addedAfter?.[side] ?? null;
    if (after === null || said === null || total === undefined || total === null)
      return { isWhole, parts: paidBetween(side, null, asOf) };
    const stated: Part = { kind: 'stated', side, amount: total, on: said.asOf, record: said };
    return { isWhole, parts: [stated, ...paidBetween(side, after, asOf)] };
  };

  const { reported } = held;
  const mark = reported === null ? null : markBehind(input.marks, reported.date);
  const valueParts = (): Part[] => {
    if (reported === null || mark === null) return [];
    const { movedOver } = positionValue(input);
    const since = SIDES.flatMap((side): Part[] => {
      if (movedOver === null) return [];
      const [after, by] = [movedOver.after[side], movedOver.upTo[side]];
      const moved = side === 'paidIn' ? reported.paidInSince : reported.receivedSince;
      const onRecord = paidBetween(side, after, by);
      const parts = ((): Part[] => {
        if (sumOf(onRecord).eq(moved) || said === null) return onRecord;
        // The totals tell what moved: the payments after them are counted one by one, and the
        // rest is by their word, also where that is nothing.
        const later = paidBetween(side, laterOf(after, movedOver.totalsHold[side]), by);
        const amount = moved.minus(sumOf(later));
        return [{ kind: 'moved', side, amount, on: said.asOf, record: said }, ...later];
      })();
      return side === 'paidIn' ? parts : parts.map(taken);
    });
    const { amount, date, usedUp } = reported;
    const parts: Part[] = [{ kind: 'mark', amount, on: date, record: mark }, ...since];
    return usedUp ? [...parts, { kind: 'floor', amount: sumOf(parts).neg(), on: date }] : parts;
  };

  /** Each flow of the return beside the payment it is; the one that is none is the mark. */
  const returnParts = (): Part[] => {
    const signed = flows
      .filter(({ date }) => date <= asOf)
      .flatMap((record) => toSignedFlows([record]).map((flow) => ({ flow, record })));
    const recordOf = new Map(signed.map(({ flow, record }) => [flow, record]));
    const ofReturn = returnFlows(
      signed.map(({ flow }) => flow),
      reported,
    );
    return ofReturn.flatMap((flow): Part[] => {
      const amount = D(flow.amount);
      const record = recordOf.get(flow);
      if (record !== undefined) return [{ kind: 'payment', amount, on: flow.date, record }];
      return mark === null ? [] : [{ kind: 'mark', amount, on: flow.date, record: mark }];
    });
  };

  return {
    held,
    invested: totalOf('paidIn'),
    distributions: totalOf('received'),
    nav: { isWhole: held.nav !== null, parts: valueParts() },
    grossIrr: { isWhole: held.nav !== null && held.payments === 'dated', parts: returnParts() },
  };
}

/** The mark behind a value: the Locked one of its day that counts. */
const markBehind = <M extends ValuedMark>(marks: readonly M[], day: IsoDate): M | null =>
  latestLocked(
    marks.filter(({ periodEnd }) => periodEnd === day),
    day,
  );

/** What a position puts into the return of a pool, in one line. */
export interface ReturnInShort {
  /** How many payments the return runs over. */
  payments: number;
  /** What went out, fees and expenses among it, and what came back: both as positive sums. */
  paid: Decimal;
  received: Decimal;
  /** The value it ends in, on the day it is counted to; null where the cash is the whole of it. */
  end: { amount: Decimal; on: IsoDate } | null;
}

/** The flows of one position's return (`returnFlows`), added up by what they are. */
export function returnInShort({
  signed,
  reported,
}: Pick<PositionOnDate, 'signed' | 'reported'>): ReturnInShort {
  const flows = returnFlows(signed, reported);
  const hasEnd = reported !== null && !reported.usedUp;
  const last = hasEnd ? flows[flows.length - 1] : undefined;
  const amounts = flows.filter((flow) => flow !== last).map(({ amount }) => D(amount));
  const sum = (which: (amount: Decimal) => boolean): Decimal =>
    amounts.filter(which).reduce((acc, amount) => acc.plus(amount.abs()), ZERO);
  return {
    payments: amounts.length,
    paid: sum((amount) => amount.lt(ZERO)),
    received: sum((amount) => amount.gt(ZERO)),
    end: last === undefined ? null : { amount: D(last.amount), on: last.date },
  };
}
