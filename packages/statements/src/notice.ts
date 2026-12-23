import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { alsoSays, choose, doubted, sameFigure } from './answers.js';
import type { Candidate } from './answers.js';
import { meets, sumOf } from './balances.js';
import { readDays } from './days.js';
import { doubt, draftOf, note } from './draft.js';
import type { Draft } from './draft.js';
import type { Fact } from './facts.js';
import {
  UNSAID_SIGN,
  answerParts,
  checkParts,
  courseOf,
  distinct,
  doubtSigns,
  keysBeside,
  makes,
  partsIn,
  sumOfParts,
} from './notice-parts.js';
import { listsAccounts, withoutOthers } from './notice-lists.js';
import { readStanding } from './notice-standing.js';
import { gap } from './reading.js';
import { shownFor } from './say.js';
import type { Sheet } from './sheet.js';
import { withSoFar } from './so-far.js';
import { WHOLE, bestRank, isCurrent, of, ranked, statedIn } from './stated.js';
import type { Half, Stated } from './stated.js';
import { OF_THE_WHOLE } from './strips.js';
import { apart, noticeLines } from './notice-whose.js';
import { goesBack, wayOf } from './ways.js';
import { sizeOf } from './whose.js';

/*
 * A notice: money asked for, or money on its way. It says one amount that is ours, what it is made
 * up of, and where the commitment stands. One notice may set a distribution off against a call:
 * the money that moves is the difference, and the record needs both halves, so the amount answered
 * is the whole of its own half and the difference is said beside it.
 */

export function readNotice(
  paper: Sheet,
  payment: boolean,
  /** The investor the notice names, whose lines are ours. */
  investor: string | null = null,
): Draft {
  const draft = draftOf(payment ? 'distribution' : 'capital_call');
  const sheet = { ...paper, facts: noticeLines(paper, investor) };
  const all = withSoFar(apart(statedIn(sheet, payment, investor), sheet, payment), payment);
  draft.said.push(...all.filter(({ written }) => written).map(({ fact }) => fact));
  const stated = withoutOthers(all, investor, draft);
  if (!listsAccounts(stated, draft)) {
    const half = otherHalf(stated, payment);
    const isOfThis = half.some(isOfOne) || stated.some((one) => of('amount')(one) && saysNet(one));
    const against = isOfThis ? sizeOfHalf(half) : null;
    const [open] = isOfThis ? [] : half;
    if (open !== undefined)
      note(
        draft,
        `The paper also has "${open.fact.found.quote}" and does not say whether that is of this notice or of all so far.`,
      );
    const amount = readAmount(stated, against, draft, payment);
    const parts = partsIn(stated, amount, payment);
    // Beside the other half a sign says no more than which of the two is taken off.
    const isAlone = against === null;
    const course = amount && (isAlone ? courseOf(parts, amount) : 'own');
    if (amount !== null && course === 'back')
      draft.figures.amount = gap(payment ? ASKED_OF_US : PAID_TO_US, amount.found);
    answerParts(parts, draft);
    if (amount !== null) {
      checkParts(parts, amount, draft);
      const rival = rivalOf(amount, stated);
      if (rival !== null) doubt(draft, keysBeside(parts, amount), rival);
    }
    if (isAlone) doubtSigns(parts, amount, draft);
    const moved = course === 'back' ? null : amount;
    const isMoved = readStanding(stated, moved, against, draft, payment);
    if (course === null && !isMoved) doubt(draft, ['amount'], UNSAID_SIGN);
  }
  readDays(
    sheet,
    stated.filter(of('amount')).map(({ fact }) => fact),
    draft,
  );
  return draft;
}

const PAID_TO_US =
  'This is paid to you, and not asked of you: read the paper as a distribution notice.';
const ASKED_OF_US = 'This is asked of you, and not paid to you: read the paper as a capital call.';

const NET = /\bnet\b/i;
const saysNet = ({ fact: { label, heading } }: Stated): boolean =>
  NET.test(label.text) || NET.test(heading.text);

/** The other half of a notice that does both, for the reader of this half. */
const otherHalf = (stated: readonly Stated[], payment: boolean): Stated[] =>
  stated.filter(
    (one) =>
      of(
        ...(payment
          ? (['contributions', 'contributions_part'] as const)
          : (['distributions', 'distributions_part'] as const)),
      )(one) &&
      isCurrent(one) &&
      one.owner !== 'whole' &&
      sizeOf(one.fact)?.isZero() === false,
  );

/** Whether a line speaks of one payment: "Less: distribution", where "Distributions" may be all of them. */
const ONE = /\b(?:call|draw ?down|contribution|distribution|payment|repayment)\b/i;
const isOfOne = ({ written, fact: { name, label, value } }: Stated): boolean =>
  written ||
  label.sign === '-' ||
  value?.startsWith('-') === true ||
  name.concept.endsWith('_part') ||
  ONE.test(label.text);

/** What the other half comes to: its own line, or its parts together. */
function sizeOfHalf(half: readonly Stated[]): Half | null {
  const facts = half.map(({ fact }) => fact);
  const totals = facts.filter(({ name }) => !name.concept.endsWith('_part'));
  const [total] = totals;
  if (total !== undefined) return { value: sizeOf(total) ?? ZERO, facts: [total] };
  if (facts.length === 0) return null;
  return { value: facts.reduce((sum, fact) => sum.plus(sizeOf(fact) ?? ZERO), ZERO), facts };
}

function readAmount(
  stated: readonly Stated[],
  against: Half | null,
  draft: Draft,
  payment: boolean,
): Fact | null {
  const able = stated.filter((one) => of('amount')(one) && isCurrent(one));
  const { gross: own, net } =
    against === null
      ? { gross: sayWhatGoesBack(able, draft, payment), net: [] }
      : halves(able, stated, against.value, payment);
  // "Distribution of proceeds from Trial Cedar Holdings" is the amount where no line sums it up,
  // and "Total called", which may be every call so far, where the parts come to it.
  const bare = stated.filter(
    (one) => of(payment ? 'distributions' : 'contributions')(one) && isCurrent(one),
  );
  const isMade = ({ fact }: Stated): boolean => makes(partsIn(stated, fact, payment), fact);
  const lines = payment ? bare : bare.filter(isMade);
  // So is "Gross distribution", where its parts come to it: nothing is taken off then.
  const steps = stated.filter(
    (one) => of('gross')(one) && isCurrent(one) && one.owner !== 'whole' && against === null,
  );
  const proven = steps.filter(isMade);
  const gross = [own, lines, proven].find((some) => some.length > 0) ?? [];
  if (against !== null) saySetOff(gross, net, against, draft, payment);
  if (gross.length === 0 && net.length > 0) return null;
  // After tax and other money kept back, what is paid is the net amount.
  const isLeft = against === null ? leftOf(gross, stated) : null;
  const candidates = withoutSteps(
    ranked(gross, stated, (one) => (isLeft === null || isLeft(one) ? 0 : 1)),
  );
  const best = bestRank(candidates);
  const answer = choose(candidates);
  const [[step], [called]] = [steps, bare];
  if (answer === null && called !== undefined)
    draft.figures.amount = gap(
      'The paper does not say whether this is called now or was called so far.',
      called.fact.found,
    );
  else if (answer === null && step !== undefined)
    draft.figures.amount = gap(
      `The paper gives an amount before what is taken off, and not what is ${payment ? 'paid' : 'due'} in the end.`,
      step.fact.found,
    );
  if (answer === null) return null;
  if (best >= WHOLE) {
    draft.figures.amount = gap(OF_THE_WHOLE, answer.fact.found);
    return null;
  }
  const less = isLeft === null ? lesserThan(answer.fact, gross) : null;
  draft.figures.amount =
    less === null ? answer.figure : doubted(answer.figure, alsoSays(answer.fact, less));
  return answer.fact;
}

/**
 * An amount that is less than the one a sentence calls ours, on a line that does not say whose it
 * is: the whole fund's is never less than ours, so the two are both ours and one of them is old.
 */
function lesserThan(answer: Fact, amounts: readonly Stated[]): Fact | null {
  const size = sizeOf(answer);
  const own = amounts.find(({ fact }) => fact === answer);
  if (size === null || own?.written !== true || own.owner !== 'ours') return null;
  const less = amounts.find(({ fact, owner, written }) => {
    const other = sizeOf(fact);
    const isOpen = owner === 'unknown' && !written && isDueTotal(fact);
    return isOpen && other?.lt(size) === true && !sameFigure(fact, answer);
  });
  return less?.fact ?? null;
}
/** "Total amount due", and not one line of what it is made of. */
const isDueTotal = ({ label, total }: Fact): boolean => total || label.total;

/** "Capital call" beside "Amount payable to you": the second is money that goes the other way, and is said. */
function sayWhatGoesBack(able: readonly Stated[], draft: Draft, payment: boolean): Stated[] {
  const own = able.filter(({ fact }) => !goesBack(fact, payment));
  const [other] = able.filter(({ fact, owner }) => goesBack(fact, payment) && owner !== 'whole');
  if (own.length === 0 || other === undefined) return [...able];
  const [way, kind] = payment
    ? ['asked of you', 'capital call']
    : ['paid to you', 'distribution notice'];
  note(
    draft,
    `The paper also has "${other.fact.found.quote}", which is ${way}: read the paper as a ${kind} too, to record it.`,
  );
  return own;
}

/**
 * "Less: this capital call 250,000-" on the way from what was left to what is left now is the
 * amount taken off, and the line that prints it above nought is the one its parts stand with.
 */
function withoutSteps(candidates: readonly Candidate[]): Candidate[] {
  const isStep = ({ fact }: Candidate): boolean => fact.value?.startsWith('-') === true;
  const [steps, plain] = [candidates.filter(isStep), candidates.filter((one) => !isStep(one))];
  const same = (a: Candidate) => (b: Candidate) => sameFigure(a.fact, b.fact);
  const lone = steps.filter((step) => !plain.some(same(step)));
  return [
    ...plain.map((one) => ({ ...one, rank: bestRank([one, ...steps.filter(same(one))]) })),
    ...lone,
  ];
}

/** Another column or page with another amount, which could be ours as well as this one. */
function rivalOf(amount: Fact, stated: readonly Stated[]): string | null {
  const owner = stated.find(({ fact }) => fact === amount)?.owner;
  const others = stated.filter(
    (one) =>
      of('amount')(one) && isCurrent(one) && one.owner === owner && !sameFigure(one.fact, amount),
  );
  if (others.some(({ fact }) => fact.table === amount.table && fact.column !== amount.column))
    return 'Two columns have an amount of their own, and nothing says which is ours.';
  const page = others.find(({ fact }) => fact.found.page !== amount.found.page)?.fact.found.page;
  if (page === undefined) return null;
  return `Page ${String(page)} has another amount, and nothing says which of the two is ours.`;
}

/** Which of several amounts is what is left once tax, carry and the like are kept back, if one is. */
function leftOf(
  amounts: readonly Stated[],
  stated: readonly Stated[],
): ((one: Stated) => boolean) | null {
  const kept = stated.filter(
    (one) =>
      of('withheld', 'carried_interest', 'offsets')(one) && isCurrent(one) && one.owner !== 'whole',
  );
  if (kept.length > 0 && amounts.some(saysNet)) return saysNet;
  // "Your share is $3,150,000", "tax of $150,000 is deducted", "you will receive $3,000,000".
  const off = sumOf(distinct(kept.map(({ fact }) => fact)));
  if (off === null || off.isZero()) return null;
  const isLeft = ({ fact }: Stated): boolean => {
    const left = sizeOf(fact);
    return amounts.some((one) => {
      const all = sizeOf(one.fact);
      if (left === null || all === null || all.lte(off)) return false;
      return meets(all.minus(off), left, [one.fact, fact]);
    });
  };
  return amounts.some(isLeft) ? isLeft : null;
}

/** Which amounts are of this half alone, and which are what is left of the two. */
function halves(
  able: readonly Stated[],
  stated: readonly Stated[],
  against: DecimalValue,
  payment: boolean,
): { gross: Stated[]; net: Stated[] } {
  const sum = sumOfParts(partsIn(stated, able[0]?.fact ?? null, payment));
  const isNet = (one: Stated): boolean => {
    if (saysNet(one) || goesBack(one.fact, payment)) return true;
    const size = sizeOf(one.fact);
    if (sum === null || size === null || meets(sum, size, [one.fact])) return false;
    return meets(sum.minus(against).abs(), size, [one.fact]);
  };
  return { gross: able.filter((one) => !isNet(one)), net: able.filter(isNet) };
}

/** Says that the money that moves is less than the amount, and what it is. */
function saySetOff(
  gross: readonly Stated[],
  net: readonly Stated[],
  against: Half,
  draft: Draft,
  payment: boolean,
): void {
  const [own, other] = payment ? ['distribution', 'call'] : ['call', 'distribution'];
  const [first] = gross.filter(({ owner }) => owner !== 'whole');
  const [left] = net.filter(({ owner }) => owner !== 'whole');
  const [whole, rest] = [sizeOf(first?.fact), sizeOf(left?.fact)];
  const facts = [first?.fact, left?.fact, ...against.facts].filter((fact) => fact !== undefined);
  const { show, unit } = shownFor(facts);
  note(
    draft,
    `This notice sets a ${other} of ${show(against.value)}${unit} off against the ${own}. The amount here is the ${own} alone: read the paper as a ${payment ? 'capital call' : 'distribution notice'} too, to record the other half.`,
  );
  if (gross.length === 0 && left !== undefined && rest !== null)
    draft.figures.amount = gap(
      `The paper gives what is left of the two, ${show(rest)}${unit}, and not the ${own} alone.`,
      left.fact.found,
    );
  if (whole === null || rest === null) return;
  const sides = [
    { value: whole, words: `of ${own}` },
    { value: against.value, words: `of ${other}` },
  ].sort((a, b) => b.value.cmp(a.value));
  const made = whole.minus(against.value).abs();
  const agrees = meets(made, rest, facts);
  draft.checks.push({
    name: 'The two halves and the net amount',
    agrees,
    says: `${sides.map(({ value, words }) => `${show(value)} ${words}`).join(' - ')} = ${show(made)}, ${agrees ? 'as the net amount says' : `and the net amount says ${show(rest)}: ${show(made.minus(rest).abs())} apart`}${unit}.`,
  });
  if (!agrees) doubt(draft, ['amount'], 'The two halves do not make the net amount.');
}

/**
 * Which half a notice titled for both is mainly about: the one it has, or the larger. A form
 * titled "Capital call and distribution notice" is used for a call alone as well.
 */
export function mainHalf(call: Sheet): 'capital_call' | 'distribution' {
  const stated = withSoFar(statedIn(call, false), false);
  const paid = sizeOfHalf(otherHalf(stated, false));
  const amounts = stated.filter(
    (one) => of('amount')(one) && isCurrent(one) && one.owner !== 'whole',
  );
  if (paid === null)
    // An amount in brackets is money on its way to us, unless its name says something else.
    return amounts.some(({ fact }) =>
      wayOf(fact) === null ? fact.value?.startsWith('-') === true : wayOf(fact) === 'paid',
    )
      ? 'distribution'
      : 'capital_call';
  const called = sumOfParts(partsIn(stated, null, false));
  const named = amounts.filter((one) => !saysNet(one)).map(({ fact }) => sizeOf(fact) ?? ZERO);
  const size = called ?? named.find((one) => !one.eq(paid.value)) ?? ZERO;
  return size.gte(paid.value) ? 'capital_call' : 'distribution';
}
