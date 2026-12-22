import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { meets, nameOn, whole } from './balances.js';
import { doubt, isUnread } from './draft.js';
import type { Draft } from './draft.js';
import { wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { gap } from './reading.js';
import { shownFor } from './say.js';
import { UNSAID, WHOLE, bestRank, isCurrent, isKnown, of, ranked } from './stated.js';
import type { Stated } from './stated.js';
import { OF_THE_WHOLE } from './strips.js';
import type { Concept } from './vocabulary.js';
import { sizeOf } from './whose.js';

/*
 * What the amount of a notice is made up of: investments, fees and expenses for a call; capital
 * returned, gain and income for a distribution, less what is kept back. The parts have to make the
 * amount, and a line with a name nobody expected is one more part when the sum needs it.
 */

interface Part {
  key: string | null;
  concept: Concept;
  words: string;
  /** It is taken off. */
  off?: boolean;
}
const CALL_PARTS: readonly Part[] = [
  { key: 'investments', concept: 'investments', words: 'for investments' },
  { key: 'management_fees', concept: 'management_fees', words: 'for management fees' },
  { key: 'partnership_expenses', concept: 'partnership_expenses', words: 'for expenses' },
  { key: null, concept: 'fees_and_expenses', words: 'for fees and expenses' },
  { key: 'other', concept: 'other', words: 'for other purposes' },
  { key: null, concept: 'offsets', words: 'of fee offsets', off: true },
];
const RETURNED: Part = {
  key: 'return_of_capital',
  concept: 'return_of_capital',
  words: 'of capital returned',
};
const PAYMENT_PARTS: readonly Part[] = [
  RETURNED,
  { key: 'realized_gain', concept: 'realized_gain', words: 'of gain' },
  { key: 'income', concept: 'income', words: 'of income' },
  { key: 'other', concept: 'other', words: 'of other items' },
  { key: 'withheld', concept: 'withheld', words: 'of tax withheld', off: true },
  { key: 'carried_interest', concept: 'carried_interest', words: 'of carried interest', off: true },
];

interface PartLine {
  part: Part;
  fact: Fact;
}
export interface Parts {
  payment: boolean;
  /** The amount is printed below nought, as "called / (distributed)" has it, and its parts with it. */
  flipped: boolean;
  lines: PartLine[];
  /** The amount before anything is kept back, where the paper prints it as a step on the way. */
  gross: Fact | null;
  /** Lines beside them whose names say nothing the list knows. */
  others: Fact[];
  /** What the paper gives of a part for the whole fund alone. */
  whole: PartLine[];
  /** Those of a sentence that does not say whose they are. */
  unsaid: ReadonlySet<Fact>;
}

/** The lines the amount is made of: those that stand with it, or else the best there are. */
export function partsIn(stated: readonly Stated[], amount: Fact | null, payment: boolean): Parts {
  const every = stated.filter(isCurrent);
  const size = sizeOf(amount);
  // A part of which no word says whose it is, and which is more than our amount, is not ours.
  const isWhole = ({ owner, doubt, fact }: Stated): boolean =>
    owner === 'whole' || (doubt === UNSAID && size !== null && sizeOf(fact)?.gt(size) === true);
  const all = every.filter((one) => !isWhole(one));
  const names = payment ? PAYMENT_PARTS : CALL_PARTS;
  const named = names.flatMap((part) => linesOf(part, all, amount).map((fact) => ({ part, fact })));
  const beside = all.filter(({ fact }) => amount !== null && standsWith(fact, amount));
  const parts: Parts = {
    payment,
    flipped: amount?.value?.startsWith('-') === true && areBelow(named),
    lines: named,
    gross: beside.find(of('gross'))?.fact ?? null,
    others: beside.filter((one) => !isKnown(one)).map(({ fact }) => fact),
    whole: [],
    unsaid: new Set(all.filter(({ doubt }) => doubt === UNSAID).map(({ fact }) => fact)),
  };
  // "Recallable return of capital" is a line of its own where the sum needs it, and else says how
  // much of the line above it may be called again.
  const again = beside
    .filter(of('recallable'))
    .map(({ fact }): PartLine => ({ part: RETURNED, fact }));
  const needed = payment && again.length > 0 && !makes(parts, amount);
  const lines =
    needed && makes({ ...parts, lines: [...again, ...named] }, amount)
      ? [...again, ...named]
      : named;
  const whole = names.flatMap((part) => {
    const fact = lines.some((line) => line.part === part)
      ? undefined
      : every.find((one) => isWhole(one) && of(part.concept)(one))?.fact;
    return fact === undefined ? [] : [{ part, fact }];
  });
  return { ...parts, lines, whole };
}

/** Whether the parts are printed below nought: what is taken off is not, or not that alone. */
const areBelow = (lines: readonly PartLine[]): boolean =>
  lines
    .filter(({ part }) => part.off !== true)
    .reduce((sum, { fact }) => sum.plus(wholeUnits(fact) ?? ZERO), ZERO)
    .isNegative();

/** Whether the parts come to the amount. */
export function makes(parts: Parts, amount: Fact | null): boolean {
  const [sum, total] = [sumOfParts(parts), sizeOf(amount)];
  return (
    sum !== null &&
    total !== null &&
    amount !== null &&
    meets(sum, total, [amount, ...parts.lines.map(({ fact }) => fact)])
  );
}

function linesOf({ concept }: Part, all: readonly Stated[], amount: Fact | null): Fact[] {
  const named = all.filter(of(concept));
  const tabled = named.filter(({ written }) => !written);
  const said = named.filter(({ doubt }) => doubt !== UNSAID);
  const some = [tabled, said].find((ones) => ones.length > 0) ?? named;
  const beside = some.filter(({ fact }) => amount !== null && standsWith(fact, amount));
  if (beside.length > 0) return distinct(beside.map(({ fact }) => fact));
  const order = ranked(some, all);
  const best = bestRank(order);
  if (best >= WHOLE) return [];
  return distinct(order.filter(({ rank }) => rank === best).map(({ fact }) => fact));
}

/** In the same column of the same table, or in the same letter. */
const standsWith = (a: Fact, b: Fact): boolean =>
  a.table === b.table && (a.column === b.column || a.across !== b.across);

/** The same line printed twice, on a summary and on its detail, is one line. */
export const distinct = (facts: readonly Fact[]): Fact[] =>
  facts.filter(
    (fact, index) =>
      facts.findIndex(
        (other) =>
          nameOn(other) === nameOn(fact) &&
          other.value === fact.value &&
          other.scale === fact.scale,
      ) === index,
  );

const printed = (fact: Fact, { flipped }: Parts): DecimalValue => {
  const value = wholeUnits(fact) ?? ZERO;
  if (flipped) return value.neg();
  return fact.label.sign === '-' ? value.abs().neg() : value;
};
const valueOf = ({ part, fact }: PartLine, parts: Parts): DecimalValue =>
  part.off === true ? (wholeUnits(fact) ?? ZERO).abs().neg() : printed(fact, parts);
/** What the parts come to, or null when there are none. */
export const sumOfParts = (parts: Parts): DecimalValue | null =>
  parts.lines.length === 0
    ? null
    : parts.lines.reduce((sum, line) => sum.plus(valueOf(line, parts)), ZERO).abs();

/** The parts that stand in the column of the amount, a line of an unknown name with them. */
export const keysBeside = ({ lines, others }: Parts, amount: Fact): string[] => {
  const isBeside = ({ table, column }: Fact): boolean =>
    table === amount.table && column === amount.column;
  const named = lines.flatMap(({ part, fact }) => (isBeside(fact) ? (part.key ?? []) : []));
  return others.some(isBeside) ? [...new Set([...named, 'other'])] : named;
};

export function answerParts(parts: Parts, draft: Draft): void {
  const { payment, lines } = parts;
  for (const { part, fact } of parts.whole)
    if (part.key !== null) draft.figures[part.key] = gap(OF_THE_WHOLE, fact.found);
  for (const { key, concept, off, words } of payment ? PAYMENT_PARTS : CALL_PARTS) {
    const facts = lines.flatMap(({ part, fact }) => (part.concept === concept ? [fact] : []));
    const [first] = facts;
    if (first === undefined) continue;
    if (key !== null)
      draft.figures[key] = whole(
        facts,
        (fact) =>
          wholeUnits(fact) === null
            ? undefined
            : off === true
              ? wholeUnits(fact)?.abs()
              : printed(fact, parts),
        `amount ${words}`,
      );
    else if (concept === 'fees_and_expenses')
      for (const one of ['management_fees', 'partnership_expenses'])
        if (isUnread(draft, one))
          draft.figures[one] = gap(
            'The paper gives fees and expenses in one line and not apart.',
            first.found,
          );
  }
}

/** One line of the sum: what it adds, and what for. */
interface Term {
  fact: Fact;
  value: DecimalValue;
  words: string;
}

/**
 * The sums that could make the amount, the plainest first: the parts, the parts with the lines of
 * unknown names, and the gross amount less what is kept back.
 */
function waysOf(parts: Parts): Term[][] {
  const lines = parts.lines.map((line): Term => ({
    fact: line.fact,
    value: valueOf(line, parts),
    words: line.part.words,
  }));
  const others = parts.others.map((fact): Term => ({
    fact,
    value: printed(fact, parts),
    words: `for "${nameOn(fact)}"`,
  }));
  const kept = lines.filter(({ value }) => value.isNegative());
  const { gross } = parts;
  const top: Term[] =
    gross === null
      ? []
      : [{ fact: gross, value: printed(gross, parts), words: 'before what is kept back' }];
  return [
    lines,
    ...(others.length > 0 ? [[...lines, ...others]] : []),
    ...(top.length > 0 ? [[...top, ...kept]] : []),
  ];
}

/** Holds the parts to the amount, with a line of an unknown name taken in where the sum needs it. */
export function checkParts(parts: Parts, amount: Fact, draft: Draft): void {
  const { payment, lines, others, unsaid } = parts;
  const total = wholeUnits(amount)?.abs();
  if (total === undefined) return;
  const sumOf = (way: readonly Term[]): DecimalValue =>
    way.reduce((sum, { value }) => sum.plus(value), ZERO);
  const fits = (way: readonly Term[]): boolean =>
    way.length > 0 && meets(sumOf(way).abs(), total, [amount, ...way.map(({ fact }) => fact)]);
  const ways = waysOf(parts);
  const fitting = ways.find(fits);
  // Parts that make our amount are ours, whether their sentence says so or not. Where they do not,
  // they say nothing against it.
  if (fitting === undefined && unsaid.size > 0) {
    const keys = lines.flatMap(({ part, fact }) => (unsaid.has(fact) ? (part.key ?? []) : []));
    doubt(draft, keys, UNSAID);
    return;
  }
  // "Of which $50,000 for expenses" leaves the rest unsaid, and unsaid is no contradiction.
  const main = lines.some(
    ({ part }) => part.concept === (payment ? 'return_of_capital' : 'investments'),
  );
  const listed = lines.some(({ fact }) => fact.table >= 0 && standsWith(fact, amount));
  if (fitting === undefined && (lines.length < 2 || !(main || listed))) return;
  const way = fitting ?? (main ? ways[0] : ways.at(-1)) ?? [];
  if (way.length < 2) return;
  const [other] = others;
  if (others.length === 1 && way.some(({ fact }) => fact === other) && isUnread(draft, 'other'))
    draft.figures.other = whole(others, (fact) => printed(fact, parts), 'other');
  const { show, unit } = shownFor([amount, ...way.map(({ fact }) => fact)]);
  const text = way
    .map(({ value, words }, index) => {
      const sign = value.isNegative() ? '- ' : index === 0 ? '' : '+ ';
      return `${sign}${show(value.abs())} ${words}`;
    })
    .join(' ');
  const made = sumOf(way).abs();
  const agrees = fitting !== undefined;
  draft.checks.push({
    name: payment ? 'Parts of the payment' : 'Parts of the call',
    agrees,
    says: `${text} = ${show(made)}, ${agrees ? 'as the amount says' : `and the amount says ${show(total)}: ${show(made.minus(total).abs())} apart`}${unit}.`,
  });
  if (!agrees)
    doubt(
      draft,
      ['amount', ...lines.flatMap(({ part }) => part.key ?? [])],
      'The parts do not add up to the amount.',
    );
}
