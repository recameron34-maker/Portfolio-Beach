import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { meets } from './balances.js';
import { saysWhere } from './bank.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { makes, partsIn } from './notice-parts.js';
import type { Sheet } from './sheet.js';
import { isCurrent, isKnown, of } from './stated.js';
import type { Stated } from './stated.js';
import type { Name } from './vocabulary.js';
import { goesBack } from './ways.js';
import {
  MAY_BE_ALL,
  commitmentProofs,
  isFine,
  isOurShare,
  isWhole,
  ownLines,
  percentProofs,
  shareColumn,
  sizeOf,
  totalBeside,
} from './whose.js';
import type { Proof } from './whose.js';

/* The whole call and its parts told from ours, where one column of a notice holds both. */

const AMOUNT: Name = { concept: 'amount', loss: false, bare: false };

/** The figures of a notice with our own lines read: what says no more than whose it is, is the amount. */
export const noticeLines = (sheet: Sheet, investor: string | null): Fact[] =>
  ownLines(sheet, investor, ({ moment, span }) => ({ name: AMOUNT, moment, span }));

/** What a notice states, with the whole call and its parts told from ours where they share a column. */
export function apart(all: readonly Stated[], { facts }: Sheet, payment: boolean): Stated[] {
  // The commitments first: their proportion tells the amounts apart.
  const committed = all.filter((one) => of('commitment')(one) && isOpen(one));
  const stated = marked(
    all,
    tell(committed, committed, percentProofs(facts, SHARES), () => true),
  );
  // What is paid to us in the end is no part of a call of everybody's.
  const amounts = stated.filter(
    (one) => of('amount')(one) && isOpen(one) && !goesBack(one.fact, payment),
  );
  const ours = amounts.filter(isCurrent);
  // "Aggregate capital call" is of all partners together, or of all calls so far: only a proof tells.
  const known = tell(
    amounts.filter((one) => isCurrent(one) || AGGREGATE.test(one.fact.label.text)),
    ours,
    proofsIn(stated, facts, payment),
    (large, small) => isCurrent(large) && !adds(large.fact, small.fact, stated),
  );
  const told = known.wholes.size > 0 ? known : hiddenIn(ours, stated, facts);
  if (told.wholes.size === 0) {
    const asked = new Set(ours);
    const beside = {
      stated,
      strangers: strangersIn(stated),
      share: facts.find(isOurShare),
      payment,
    };
    return stated.map((one): Stated => {
      const doubt = asked.has(one) ? doubtOf(one.fact, beside) : null;
      return doubt === null ? one : { ...one, doubt };
    });
  }
  for (const amount of [...told.wholes])
    for (const { fact } of partsOf(amount, [...told.own.keys()], stated, payment))
      told.wholes.add(fact);
  return marked(stated, told);
}
const AGGREGATE = /\baggregate\b/i;
const SHARES = ['share', 'amount'] as const;

const columnOf = ({ table, column }: Fact): string => `${String(table)}|${String(column)}`;

/** In a table, and not the whole fund's. */
const isOpen = ({ written, owner }: Stated): boolean => !written && owner !== 'whole';

interface Apart {
  wholes: Set<Fact>;
  /** What is ours, with the line of the whole it is a part of. */
  own: Map<Fact, Fact>;
}

function tell(
  larges: readonly Stated[],
  smalls: readonly Stated[],
  proofs: readonly Proof[],
  says: (large: Stated, small: Stated) => boolean,
): Apart {
  const told: Apart = { wholes: new Set(), own: new Map() };
  // A long paper has millions of pairs in different columns, and none of them is a whole and its part.
  const byColumn = groupedBy(smalls, ({ fact }) => columnOf(fact));
  for (const large of larges)
    for (const small of byColumn.get(columnOf(large.fact)) ?? []) {
      if (!isWhole(large.fact, small.fact, proofs, () => says(large, small))) continue;
      told.wholes.add(large.fact);
      told.own.set(small.fact, large.fact);
    }
  return told;
}

const marked = (stated: readonly Stated[], { wholes, own }: Apart): Stated[] =>
  stated.map((one): Stated => {
    const whole = own.get(one.fact);
    if (wholes.has(one.fact)) return { ...one, owner: 'whole' };
    if (whole === undefined) return one;
    if (isKnown(one)) return { ...one, owner: 'ours' };
    const doubt = `Its line does not say what it is: it is our share of "${whole.found.quote}".`;
    return { ...one, fact: { ...one.fact, name: AMOUNT }, owner: 'ours', doubt };
  });

/** Lines whose names are not known, which may be ours. */
const strangersIn = (stated: readonly Stated[]): Stated[] =>
  stated.filter(
    (one) => isOpen(one) && !isKnown(one) && isCurrent(one) && !saysWhere(one.fact.found.quote),
  );

/** Ours under a name nobody knows: it is exactly our share of the call. */
const hiddenIn = (
  amounts: readonly Stated[],
  stated: readonly Stated[],
  facts: readonly Fact[],
): Apart =>
  tell(
    amounts,
    strangersIn(stated),
    [
      ...percentProofs(facts.filter(isFine), SHARES),
      ...commitmentProofs(sizesOf(stated, false), sizesOf(stated, true)),
    ],
    () => false,
  );

/** "Your cash requirement" may be the amount, and "Your remaining balance" is none. */
const OURS = /\byours?\b/i;
const STANDING =
  /\b(?:remain|balance|un(?:funded|drawn|called)|recall|commit|availab|cumulative|before|after|prior|previous|to date)/i;

/** "Total amount due" is asked of us, and "Total capital call" may be asked of everybody. */
const DUE = /\b(?:due|payable|owed|owing)\b/i;

/** Why an amount that no word of its own calls ours may be the one of all investors. */
function doubtOf(
  fact: Fact,
  {
    stated,
    strangers,
    share,
    payment,
  }: {
    stated: readonly Stated[];
    strangers: readonly Stated[];
    /** The line that gives our percentage, where the paper has one. */
    share: Fact | undefined;
    payment: boolean;
  },
): string | null {
  if (fact.scope !== null) return null;
  const half = sizeOf(fact)?.div('2');
  const own = strangers.find(
    ({ fact: other }) =>
      OURS.test(other.label.text) &&
      !STANDING.test(other.label.text) &&
      shareColumn(other, fact) &&
      half?.gte(sizeOf(other) ?? '0'),
  );
  if (own !== undefined)
    return `Another line is our own, "${own.fact.found.quote}": ${MAY_BE_ALL}.`;
  if (share === undefined || !fact.label.total || DUE.test(fact.label.text)) return null;
  // Last, because the whole paper is gone through for it.
  return makes(partsIn(stated, fact, payment), fact) ? null : totalBeside(share);
}

/** What we committed, or what everybody did. */
const sizesOf = (stated: readonly Stated[], whole: boolean): DecimalValue[] =>
  stated.flatMap((one) => {
    if (!of('commitment')(one)) return [];
    const size = (one.owner === 'whole') === whole ? sizeOf(one.fact) : null;
    return size === null || size.isZero() ? [] : [size];
  });

/** Our percentage, our commitment beside all of them, or an amount above what we committed. */
function proofsIn(stated: readonly Stated[], facts: readonly Fact[], payment: boolean): Proof[] {
  const [ours, all] = [sizesOf(stated, false), sizesOf(stated, true)];
  // No call is for more than was committed.
  const limits = payment
    ? []
    : ours.map(
        (most): Proof =>
          (part, whole) =>
            whole.gt(most) && part.lte(most),
      );
  return [...percentProofs(facts, SHARES), ...commitmentProofs(ours, all), ...limits];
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
  if (!makes(parts, amount) || own.some((fact) => makes(parts, fact))) return [];
  const lines = new Set(parts.lines.map(({ fact }) => fact));
  return stated.filter(({ fact }) => lines.has(fact));
}
