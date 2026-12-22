import { D, ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { meets } from './balances.js';
import type { Fact } from './facts.js';
import type { LabelReader } from './lines.js';
import { FORMS, wordsOf } from './names.js';
import { partsIn, sumOfParts } from './notice-parts.js';
import type { Sheet } from './sheet.js';
import { isCurrent, of, sizeOf } from './stated.js';
import type { Stated } from './stated.js';
import type { Name } from './vocabulary.js';

/*
 * Whose the amounts of a notice are where one column holds the whole call and our part of it.
 * "Your share" is a share of the line above it, a line may be in our own name, and two amounts in
 * the proportion of our commitment to all commitments are the whole and the part. What nothing
 * tells apart stays as it was, and two amounts that differ are both said.
 */

const AMOUNT: Name = { concept: 'amount', loss: false, bare: false };

/** The figures of a notice with the lines read that are ours by what they are called. */
export function ownLines({ facts, label }: Sheet, investor: string | null): Fact[] {
  const own = investor === null ? [] : withoutForm(wordsOf(investor));
  return facts.map((fact) => {
    // "Your share | $250,000": a share in money is the amount, and "Share | 2.5" is a percentage.
    if (fact.name.concept === 'share' && fact.kind === 'plain' && isMoney(fact))
      return { ...fact, name: AMOUNT, scope: 'ours' };
    return (own.length > 1 ? inOurName(fact, own, label) : null) ?? fact;
  });
}

const isMoney = (fact: Fact): boolean => sizeOf(fact)?.gt('100') === true;

const withoutForm = (words: readonly string[]): string[] =>
  words.slice(0, words.findLastIndex((word) => !FORMS.has(word)) + 1);

/** "Sample Beach Co-Invest I | 250,000", "Amount due from Sample Beach Co-Invest I, L.P. | 250,000". */
function inOurName(fact: Fact, own: readonly string[], label: LabelReader): Fact | null {
  if (fact.across || fact.label.name !== null || fact.kind !== 'plain') return null;
  const words = wordsOf(fact.label.text);
  const from = words.findIndex((_word, index) =>
    own.every((word, at) => words[index + at] === word),
  );
  if (from === -1) return null;
  const behind = words.slice(from + own.length).filter((word) => !FORMS.has(word));
  const rest = [...words.slice(0, from), ...behind].filter((word) => /[a-z]/.test(word));
  if (rest.length === 0) return { ...fact, name: AMOUNT, scope: 'ours' };
  const read = label(rest.join(' '));
  // A name with a time of its own ("Contributions to date") is no amount of this notice.
  if (read.name === null || read.when !== null) return null;
  return { ...fact, name: read.name, label: { ...read, text: fact.label.text }, scope: 'ours' };
}

/** What a notice states, with the whole call and its parts told from ours where they share a column. */
export function apart(stated: readonly Stated[], { facts }: Sheet, payment: boolean): Stated[] {
  const amounts = stated.filter(
    (one) => of('amount')(one) && !one.written && (one.owner === 'ours' || one.owner === 'unknown'),
  );
  const ours = amounts.filter(isCurrent);
  const proofs = proofsIn(stated, facts, payment);
  const isWhole = (large: Stated, { fact: small }: Stated): boolean => {
    const [whole, part] = [sizeOf(large.fact), sizeOf(small)];
    if (whole === null || part === null || part.isZero() || whole.lte(part)) return false;
    if (large.fact.scope !== null || !shareColumn(large.fact, small)) return false;
    if ([...proofs, ...percentsIn(small.label.text)].some((proves) => proves(part, whole)))
      return true;
    // "Your contribution" under a call of forty times its size, which no other line helps to make.
    return (
      isCurrent(large) &&
      small.scope === 'ours' &&
      whole.gte(part.times('2')) &&
      !adds(large.fact, small, stated)
    );
  };
  const wholes = new Set<Fact>();
  const own = new Set<Fact>();
  // "Aggregate capital call" is of all partners together, or of all calls so far: only a proof tells.
  for (const large of amounts.filter(
    (one) => isCurrent(one) || AGGREGATE.test(one.fact.label.text),
  ))
    for (const small of ours)
      if (isWhole(large, small)) {
        wholes.add(large.fact);
        own.add(small.fact);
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

const shareColumn = (a: Fact, b: Fact): boolean => a.table === b.table && a.column === b.column;

type Proof = (part: DecimalValue, whole: DecimalValue) => boolean;
/** The one is this share of the other, as closely as the share is printed. */
const isShare =
  (share: DecimalValue, room: DecimalValue): Proof =>
  (part, whole) =>
    part.div(whole).minus(share).abs().lte(room);
/** A percentage as it is printed: "2.5%" is anything from 2.45% to 2.55%. */
function percentOf(share: DecimalValue, places: number): Proof[] {
  if (share.isZero() || share.gte('1')) return [];
  return [isShare(share, D('0.005').div(D('10').pow(places)))];
}
/** "Your share (2.5%)". */
const percentsIn = (text: string): Proof[] =>
  [...text.matchAll(/(\d{1,2}(?:\.(\d{1,8}))?) ?%/g)].flatMap(([, digits = '0', decimals = '']) =>
    percentOf(D(digits).div('100'), decimals.length),
  );

/** What shows that one amount is our part of another: our percentage, our commitment beside all of them, or its size. */
function proofsIn(stated: readonly Stated[], facts: readonly Fact[], payment: boolean): Proof[] {
  const percents = facts.flatMap(({ name, kind, value, scope, places }): Proof[] => {
    if (kind !== 'percent' || value === null || scope === 'fund') return [];
    if (scope !== 'ours' && name.concept !== 'share' && name.concept !== 'amount') return [];
    return percentOf(D(value).abs(), places);
  });
  const commitments = stated.filter((one) => of('commitment')(one) && one.owner !== 'other');
  const sizes = (isWhole: boolean): DecimalValue[] =>
    commitments.flatMap(({ fact, owner }) => {
      const size = (owner === 'whole') === isWhole ? sizeOf(fact) : null;
      return size === null || size.isZero() ? [] : [size];
    });
  const [ours, all] = [sizes(false), sizes(true)];
  const shares = ours.flatMap((part) =>
    all.flatMap((whole) => {
      const share = part.div(whole);
      return share.gte('1') ? [] : [isShare(share, share.times('0.005'))];
    }),
  );
  // No call is for more than was committed.
  const limits = payment
    ? []
    : ours.map(
        (most): Proof =>
          (part, whole) =>
            whole.gt(most) && part.lte(most),
      );
  return [...percents, ...shares, ...limits];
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
