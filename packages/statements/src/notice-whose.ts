import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { meets } from './balances.js';
import type { Fact } from './facts.js';
import { partsIn, sumOfParts } from './notice-parts.js';
import type { Sheet } from './sheet.js';
import { isCurrent, of } from './stated.js';
import type { Stated } from './stated.js';
import type { Name } from './vocabulary.js';
import {
  commitmentProofs,
  isWhole,
  ownLines,
  percentProofs,
  shareColumn,
  sizeOf,
} from './whose.js';
import type { Proof } from './whose.js';

/* The whole call and its parts told from ours, where one column of a notice holds both. */

const AMOUNT: Name = { concept: 'amount', loss: false, bare: false };

/** The figures of a notice with our own lines read: what says no more than whose it is, is the amount. */
export const noticeLines = (sheet: Sheet, investor: string | null): Fact[] =>
  ownLines(sheet, investor, ({ moment, span }) => ({ name: AMOUNT, moment, span }));

/** What a notice states, with the whole call and its parts told from ours where they share a column. */
export function apart(stated: readonly Stated[], { facts }: Sheet, payment: boolean): Stated[] {
  const amounts = stated.filter(
    (one) => of('amount')(one) && !one.written && (one.owner === 'ours' || one.owner === 'unknown'),
  );
  const ours = amounts.filter(isCurrent);
  const proofs = proofsIn(stated, facts, payment);
  const wholes = new Set<Fact>();
  const own = new Set<Fact>();
  // "Aggregate capital call" is of all partners together, or of all calls so far: only a proof tells.
  for (const large of amounts.filter(
    (one) => isCurrent(one) || AGGREGATE.test(one.fact.label.text),
  ))
    for (const { fact: small } of ours) {
      const says = (): boolean => isCurrent(large) && !adds(large.fact, small, stated);
      if (!isWhole(large.fact, small, proofs, says)) continue;
      wholes.add(large.fact);
      own.add(small);
    }
  if (wholes.size === 0) return [...stated];
  for (const amount of [...wholes])
    for (const { fact } of partsOf(amount, [...own], stated, payment)) wholes.add(fact);
  return stated.map((one): Stated => {
    if (wholes.has(one.fact)) return { ...one, owner: 'whole' };
    return own.has(one.fact) ? { ...one, owner: 'ours' } : one;
  });
}
const AGGREGATE = /\baggregate\b/i;

/** Our percentage, our commitment beside all of them, or an amount above what we committed. */
function proofsIn(stated: readonly Stated[], facts: readonly Fact[], payment: boolean): Proof[] {
  const commitments = stated.filter((one) => of('commitment')(one) && one.owner !== 'other');
  const sizes = (whole: boolean): DecimalValue[] =>
    commitments.flatMap(({ fact, owner }) => {
      const size = (owner === 'whole') === whole ? sizeOf(fact) : null;
      return size === null || size.isZero() ? [] : [size];
    });
  const [ours, all] = [sizes(false), sizes(true)];
  // No call is for more than was committed.
  const limits = payment
    ? []
    : ours.map(
        (most): Proof =>
          (part, whole) =>
            whole.gt(most) && part.lte(most),
      );
  return [...percentProofs(facts, ['share', 'amount']), ...commitmentProofs(ours, all), ...limits];
}

/** Whether the larger amount is the smaller one with the other lines of its column added: "Your contribution", "Interest", "Total due". */
function adds(large: Fact, small: Fact, stated: readonly Stated[]): boolean {
  const others = stated.filter(
    (one) =>
      isCurrent(one) &&
      shareColumn(one.fact, large) &&
      !of('amount', 'commitment', 'unfunded')(one),
  );
  const sum = others.reduce(
    (total, { fact }) => total.plus(sizeOf(fact) ?? ZERO),
    sizeOf(small) ?? ZERO,
  );
  return (
    others.length > 0 &&
    meets(sum, sizeOf(large) ?? ZERO, [large, small, ...others.map(({ fact }) => fact)])
  );
}

/** The lines over the whole call that make it, when they do not make our part. */
function partsOf(
  amount: Fact,
  own: readonly Fact[],
  stated: readonly Stated[],
  payment: boolean,
): Stated[] {
  const parts = partsIn(
    stated.filter(({ fact }) => shareColumn(fact, amount)),
    amount,
    payment,
  );
  const sum = sumOfParts(parts);
  const makes = (fact: Fact): boolean =>
    sum !== null &&
    meets(sum, sizeOf(fact) ?? ZERO, [fact, ...parts.lines.map((line) => line.fact)]);
  if (!makes(amount) || own.some(makes)) return [];
  const lines = new Set(parts.lines.map(({ fact }) => fact));
  return stated.filter(({ fact }) => lines.has(fact));
}
