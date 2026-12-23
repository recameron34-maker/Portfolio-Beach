import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { choose, figureOf } from './answers.js';
import type { Answer, Candidate } from './answers.js';
import { meets, whole } from './balances.js';
import { holdUnfunded } from './commitment.js';
import { check, doubt } from './draft.js';
import type { Draft } from './draft.js';
import type { Fact } from './facts.js';
import { gap } from './reading.js';
import type { ReadFigure } from './reading.js';
import { shownFor } from './say.js';
import { WHOLE, bestRank, isCurrent, isToDate, of, ranked } from './stated.js';
import type { Half, Stated } from './stated.js';
import { OF_THE_WHOLE } from './strips.js';
import type { Concept } from './vocabulary.js';
import { sizeOf } from './whose.js';

/*
 * Where the commitment stands. A notice gives what was called and what is left before this notice,
 * after it, or both, and sometimes does not say which. What is asked for is what holds after it;
 * a figure that does not say is taken for that only when the sums prove it.
 */

/** One balance at the two moments, and as the paper gives it without saying which. */
interface Stages {
  before: Answer | null;
  after: Answer | null;
  bare: Answer | null;
}

/** What may be called again: of this notice, as an answer and as a sum, and of all payments so far. */
interface Again {
  figure: ReadFigure;
  /** Null when the paper prints no size for it. */
  value: DecimalValue | null;
  facts: Fact[];
  soFar: Fact | null;
}

interface Known {
  payment: boolean;
  amount: Fact | null;
  commitment: Fact | null;
  /** What this notice takes off the commitment that is left, or adds to it. */
  moved: { value: DecimalValue; facts: Fact[]; words: string } | null;
}

const MORE_THAN_COMMITTED = 'The call is more than the commitment, so one of the two is not ours.';

/** Answers whether the balances before this notice and after it are apart by its amount. */
export function readStanding(
  stated: readonly Stated[],
  amount: Fact | null,
  /** The other half of a notice that sets a payment off against a call. */
  against: Half | null,
  draft: Draft,
  payment: boolean,
): boolean {
  const open = stagesOf(stated.filter(of('unfunded')), stated);
  const sumsOf = (...concepts: readonly Concept[]): Stages =>
    stagesOf(
      stated.filter((one) => of(...concepts)(one) && (isToDate(one) || one.stage !== null)),
      stated,
    );
  const sums = sumsOf(payment ? 'distributions' : 'contributions', 'amount');
  const commitment = choose(ranked(stated.filter(of('commitment')), stated));
  const isWhole = ({ fact }: Answer): boolean =>
    stated.find((one) => one.fact === fact)?.owner === 'whole';
  const { figures } = draft;
  if (commitment !== null)
    figures.total_commitment = isWhole(commitment)
      ? gap(OF_THE_WHOLE, commitment.fact.found)
      : commitment.figure;
  const own = commitment !== null && !isWhole(commitment) ? commitment.fact : null;
  const [called, most] = [payment ? null : sizeOf(amount), sizeOf(own)];
  if (called !== null && most?.lt(called) === true)
    doubt(draft, ['amount', 'total_commitment'], MORE_THAN_COMMITTED);
  const again = againIn(stated, payment);
  figures.recallable = again.figure;
  const moved = movedBy(stated, { amount, again, against }, payment);
  const known: Known = { payment, amount, commitment: own, moved };
  const paid = payment ? null : sums;
  const proven = provesOpen(open, paid, known);
  figures.remaining_commitment = standing(open, proven, known);
  figures[payment ? 'cumulative_distributed' : 'cumulative_called'] = standing(
    sums,
    provesSum(sums, paid === null ? null : open, known),
    known,
  );
  checkMoves(open, sums, known, draft);
  // A payment leaves what was paid in alone, so there it is of no moment.
  const given = payment ? sumsOf('contributions') : sums;
  const contributed = (given.after ?? given.bare ?? (payment ? given.before : null))?.fact;
  const unfunded = (open.after ?? open.bare)?.fact;
  const now = ({ after, bare }: Stages): Answer | null => after ?? bare;
  const isMoved =
    isApartBy(amount, sums.before, now(sums)) ||
    (!payment && isApartBy(amount, now(open), open.before));
  if (own === null || contributed === undefined || unfunded === undefined) return isMoved;
  // Before this call and after it are not to be mixed: the two have to be of one moment.
  if (!payment && (given.after === null) !== (open.after === null) && !proven) return isMoved;
  const beside = [
    {
      value: again.soFar === null ? again.value : sizeOf(again.soFar),
      words: 'that may be called again',
    },
    { value: sizeOf(totalOf(stated, 'outside_commitment')), words: 'called outside it' },
  ];
  const facts = { commitment: own, contributed, unfunded };
  holdUnfunded(facts, beside, draft, {
    keys: ['total_commitment', 'cumulative_called', 'remaining_commitment'],
    why: 'The commitment less what was called is another figure.',
    doubted: open.before === null ? ['remaining_commitment'] : [],
  });
  return isMoved;
}

/** Whether the smaller balance with the amount is the larger one. */
function isApartBy(amount: Fact | null, small: Answer | null, large: Answer | null): boolean {
  const [step, from, to] = [amount, small?.fact, large?.fact].map(sizeOf);
  if (!step || !from || !to || !amount || !small || !large) return false;
  return meets(from.plus(step), to, [amount, small.fact, large.fact]);
}

/** Of several of one kind the best that are not the whole fund's. */
const notWhole = (able: readonly Stated[], all: readonly Stated[]): Candidate[] =>
  ranked(able, all).filter(({ rank }) => rank < WHOLE);

/**
 * What may be called again. A call may give it for the account; a payment gives its own part, in
 * a line of its own, by marking the lines it is in, or by its effect on the commitment. What a
 * payment's paper gives of all payments so far is not that part.
 */
function againIn(stated: readonly Stated[], payment: boolean): Again {
  const named = stated.filter(of('recallable'));
  const own = choose(notWhole(payment ? named.filter(isCurrent) : named, stated));
  const soFar = payment
    ? (choose(
        notWhole(
          named.filter((one) => !isCurrent(one)),
          stated,
        ),
      )?.fact ?? null)
    : null;
  const answer = (figure: ReadFigure, facts: Fact[]): Again => {
    const sizes = facts.map(sizeOf);
    const value = sizes.reduce<DecimalValue | null>(
      (sum, size) => (sum === null || size === null ? null : sum.plus(size)),
      facts.length === 0 ? null : ZERO,
    );
    return { figure, value, facts, soFar };
  };
  if (own !== null) return answer(own.figure, [own.fact]);
  if (!payment) return answer(gap(), []);
  const marked = notWhole(
    stated.filter((one) => isCurrent(one) && one.fact.label.recall === 'with'),
    stated,
  );
  const lines = marked.filter(({ rank }) => rank === bestRank(marked)).map(({ fact }) => fact);
  if (lines.length > 0)
    return answer(
      whole(lines, (fact) => sizeOf(fact) ?? undefined, 'part that may be called again'),
      lines,
    );
  const effect = totalOf(stated, 'impact');
  if (effect !== null && sizeOf(effect)?.isZero() === false)
    return answer(figureOf({ fact: effect, adds: sizeOf(effect) ?? undefined }, 'money'), []);
  if (soFar === null) return answer(gap(), []);
  const why =
    'The paper gives what may be called again of all payments so far, and not of this one.';
  return answer(gap(why, soFar.found), []);
}

function stagesOf(able: readonly Stated[], all: readonly Stated[]): Stages {
  const at = (stage: Stated['stage']): Answer | null =>
    choose(
      ranked(
        able.filter((one) => one.stage === stage),
        all,
      ).filter(({ rank }) => rank < WHOLE),
    );
  return { before: at('before'), after: at('after'), bare: at(null) };
}

/** An effect is given for each part and for all of them, and only the total is the whole of it. */
function totalOf(
  stated: readonly Stated[],
  concept: 'impact' | 'inside_commitment' | 'outside_commitment',
): Fact | null {
  const found = stated.filter(
    (one) => of(concept)(one) && isCurrent(one) && (!one.fact.across || one.fact.total),
  );
  return choose(ranked(found, stated).filter(({ rank }) => rank < WHOLE))?.fact ?? null;
}

/**
 * How far the notice moves the commitment that is left. A part called outside the commitment
 * leaves it alone, so where the paper prints the effect itself, or that part, it is taken from
 * there; a payment only gives back what may be called again. A notice of both halves does both.
 */
function movedBy(
  stated: readonly Stated[],
  { amount, again, against }: { amount: Fact | null; again: Again; against: Half | null },
  payment: boolean,
): Known['moved'] {
  const impact =
    totalOf(stated, 'impact') ?? (payment ? null : totalOf(stated, 'inside_commitment'));
  const effect = sizeOf(impact);
  const called = payment ? null : sizeOf(amount);
  if (impact !== null && effect !== null) {
    const words = payment ? 'given back' : called?.eq(effect) === true ? 'called' : 'taken off it';
    return { value: effect, facts: [impact], words };
  }
  if (again.facts.length > 0 && again.value === null) return null;
  const back = again.value ?? ZERO;
  if (payment) {
    const taken = against?.value ?? ZERO;
    const facts = [...again.facts, ...(against?.facts ?? [])];
    const words = taken.isZero() ? 'that may be called again' : 'called, less what comes back';
    return {
      value: back.minus(taken),
      facts,
      words: back.isZero() && !taken.isZero() ? 'called' : words,
    };
  }
  if (amount === null || called === null) return null;
  const outside = totalOf(stated, 'outside_commitment');
  const beside = sizeOf(outside);
  if (outside !== null && beside?.isZero() === false)
    return {
      value: called.minus(beside),
      facts: [amount, outside],
      words: 'called inside the commitment',
    };
  return { value: called, facts: [amount], words: 'called' };
}

/** What the paper gives after this notice, or without saying so, or only before it. */
function standing(
  { before, after, bare }: Stages,
  proven: boolean,
  { payment }: Known,
): ReadFigure {
  const word = payment ? 'payment' : 'call';
  if (after !== null) return after.figure;
  if (bare !== null) {
    if (proven) return bare.figure;
    const why = `The paper does not say whether this ${word} is in it.`;
    const { figure } = bare;
    if (figure.value === null) return figure;
    return { ...figure, sure: false, why: figure.why === null ? why : `${figure.why} ${why}` };
  }
  if (before === null) return gap();
  return gap(`The paper gives it before this ${word} and not after.`, before.fact.found);
}

/** Whether the sums say that what is left, given without a moment, is what is left after this notice. */
function provesOpen({ before, bare }: Stages, sums: Stages | null, known: Known): boolean {
  const now = sizeOf(bare?.fact);
  if (bare === null || now === null) return false;
  const { commitment, amount, moved } = known;
  const facts = [bare.fact, amount, commitment].filter((fact) => fact !== null);
  const was = sizeOf(before?.fact);
  if (was !== null && moved !== null)
    return meets(known.payment ? was.plus(moved.value) : was.minus(moved.value), now, facts);
  const all = sizeOf(commitment);
  const paid = sizeOf(sums?.after?.fact);
  const earlier = sizeOf(sums?.before?.fact);
  if (all !== null && paid !== null) return meets(all.minus(paid), now, facts);
  if (all !== null && earlier !== null && moved !== null)
    return meets(all.minus(earlier).minus(moved.value), now, facts);
  return false;
}

/** The same for what was called or paid out so far. */
function provesSum({ before, bare }: Stages, open: Stages | null, known: Known): boolean {
  const now = sizeOf(bare?.fact);
  if (bare === null || now === null) return false;
  const { commitment, amount } = known;
  const facts = [bare.fact, amount, commitment].filter((fact) => fact !== null);
  const was = sizeOf(before?.fact);
  const step = sizeOf(amount);
  if (was !== null && step !== null) return meets(was.plus(step), now, facts);
  const all = sizeOf(commitment);
  const left = sizeOf(open?.after?.fact);
  return all !== null && left !== null && meets(all.minus(left), now, facts);
}

/** What stood before this notice and what stands after it have to differ by the notice. */
function checkMoves(open: Stages, sums: Stages, known: Known, draft: Draft): void {
  const { amount, moved, payment } = known;
  const word = payment ? 'payment' : 'call';
  const total = sizeOf(amount);
  const paid = total && {
    value: total,
    facts: amount === null ? [] : [amount],
    words: payment ? 'paid' : 'called',
  };
  const compare = (
    { before, after }: Stages,
    by: Known['moved'],
    sign: '+' | '-',
    texts: { name: string; key: string; explains: string },
  ): void => {
    const [was, now] = [sizeOf(before?.fact), sizeOf(after?.fact)];
    if (before === null || after === null || was === null || now === null || by === null) return;
    const facts = [before.fact, after.fact, ...by.facts];
    const made = sign === '-' ? was.minus(by.value) : was.plus(by.value);
    const agrees = meets(made, now, facts);
    const { show, unit } = shownFor(facts);
    const mark = (sign === '-') === by.value.isNegative() ? '+' : '-';
    const step =
      by.facts.length === 0 ? '' : ` ${mark} ${show(by.value.abs())} ${by.words} = ${show(made)}`;
    const says =
      by.facts.length === 0 && agrees
        ? `${show(was)} before this ${word} and after it${unit}.`
        : `${show(was)} before this ${word}${step}, ${agrees ? 'as the paper says' : `and the paper says ${show(now)} after it: ${show(made.minus(now).abs())} apart`}${unit}.${agrees ? '' : ` ${texts.explains}`}`;
    const why = `What stood before this ${word} and the ${word} do not make it.`;
    check(draft, { name: texts.name, agrees, says }, [texts.key], why);
  };
  compare(open, moved, payment ? '+' : '-', {
    name: `Commitment before and after this ${word}`,
    key: 'remaining_commitment',
    explains: payment
      ? 'A part that may be called again can explain it.'
      : 'A part called outside the commitment can explain it.',
  });
  compare(sums, paid, '+', {
    name: `${payment ? 'Distributed' : 'Called'} before and after this ${word}`,
    key: payment ? 'cumulative_distributed' : 'cumulative_called',
    explains: 'A part that is set off can explain it.',
  });
}
