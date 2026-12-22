import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { meets, nameOn, whole } from './balances.js';
import { doubt, isUnread } from './draft.js';
import type { Draft } from './draft.js';
import { wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { gap } from './reading.js';
import { shownFor } from './say.js';
import { WHOLE, bestRank, isCurrent, isKnown, of, ranked } from './stated.js';
import type { Stated } from './stated.js';
import type { Concept } from './vocabulary.js';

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
const PAYMENT_PARTS: readonly Part[] = [
  { key: 'return_of_capital', concept: 'return_of_capital', words: 'of capital returned' },
  { key: 'realized_gain', concept: 'realized_gain', words: 'of gain' },
  { key: 'income', concept: 'income', words: 'of income' },
  { key: 'other', concept: 'other', words: 'of other proceeds' },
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
  /** Lines beside them whose names say nothing the list knows. */
  others: Fact[];
}

/** The lines the amount is made of: those that stand with it, or else the best there are. */
export function partsIn(stated: readonly Stated[], amount: Fact | null, payment: boolean): Parts {
  const all = stated.filter(isCurrent);
  const lines = (payment ? PAYMENT_PARTS : CALL_PARTS).flatMap((part) =>
    linesOf(part, all, amount).map((fact) => ({ part, fact })),
  );
  const others = all
    .filter((one) => !isKnown(one) && amount !== null && standsWith(one.fact, amount))
    .map(({ fact }) => fact);
  return { payment, flipped: amount?.value?.startsWith('-') === true, lines, others };
}

function linesOf({ concept }: Part, all: readonly Stated[], amount: Fact | null): Fact[] {
  const named = all.filter(of(concept));
  const tabled = named.filter(({ written }) => !written);
  const some = tabled.length > 0 ? tabled : named;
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
const distinct = (facts: readonly Fact[]): Fact[] =>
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
  return flipped ? value.neg() : value;
};
const valueOf = ({ part, fact }: PartLine, parts: Parts): DecimalValue =>
  part.off === true ? (wholeUnits(fact) ?? ZERO).abs().neg() : printed(fact, parts);
/** What the parts come to, or null when there are none. */
export const sumOfParts = (parts: Parts): DecimalValue | null =>
  parts.lines.length === 0
    ? null
    : parts.lines.reduce((sum, line) => sum.plus(valueOf(line, parts)), ZERO).abs();

export function answerParts(parts: Parts, draft: Draft): void {
  const { payment, lines } = parts;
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

/** Holds the parts to the amount, with a line of an unknown name taken in where the sum needs it. */
export function checkParts(parts: Parts, amount: Fact, draft: Draft): void {
  const { payment, lines, others } = parts;
  const total = wholeUnits(amount)?.abs();
  const sum = sumOfParts(parts);
  if (total === undefined || sum === null) return;
  const facts = [amount, ...lines.map(({ fact }) => fact)];
  const rest = others.reduce((made, fact) => made.plus(printed(fact, parts)), ZERO);
  const alone = meets(sum, total, facts);
  const filled = !alone && others.length > 0 && meets(sum.plus(rest), total, [...facts, ...others]);
  // "Of which $50,000 for expenses" leaves the rest unsaid, and unsaid is no contradiction.
  const main = lines.some(
    ({ part }) => part.concept === (payment ? 'return_of_capital' : 'investments'),
  );
  const listed = lines.some(({ fact }) => fact.table >= 0 && standsWith(fact, amount));
  if (!alone && !filled && (lines.length < 2 || !(main || listed))) return;
  if (lines.length + (filled ? others.length : 0) < 2) return;
  const [other] = others;
  if (filled && others.length === 1 && other !== undefined && isUnread(draft, 'other'))
    draft.figures.other = whole([other], (fact) => printed(fact, parts), 'other');
  const { show, unit } = shownFor([...facts, ...(filled ? others : [])]);
  const terms = [
    ...lines.map((line) => ({ value: valueOf(line, parts), words: line.part.words })),
    ...(filled
      ? others.map((fact) => ({ value: printed(fact, parts), words: `for "${nameOn(fact)}"` }))
      : []),
  ];
  const made = filled ? sum.plus(rest) : sum;
  const text = terms
    .map(({ value, words }, index) => {
      const sign = value.isNegative() ? '- ' : index === 0 ? '' : '+ ';
      return `${sign}${show(value.abs())} ${words}`;
    })
    .join(' ');
  const agrees = alone || filled;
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
