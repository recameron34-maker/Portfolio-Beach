import { sameFigure } from './answers.js';
import { meets } from './balances.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { isCurrent } from './stated.js';
import type { Stated } from './stated.js';
import type { Concept } from './vocabulary.js';
import { sizeOf } from './whose.js';

/*
 * What was called or paid out in all, on a notice where no word of its line says so. "Total
 * called" may be this call or every call so far, and "Contributions" over what is left of the
 * commitment is the second. The sums tell: it is what was called before and what is called now, or
 * what is gone from the commitment.
 */

/** Marks what is of all notices so far, and leaves the rest as it was. */
export function withSoFar(stated: readonly Stated[], payment: boolean): Stated[] {
  const stages = new Map([...allCalls(stated, payment), ...goneFrom(stated, payment)]);
  return stated.map((one) => {
    const stage = stages.get(one);
    return stage === undefined ? one : { ...one, stage, fact: { ...one.fact, span: 'to_date' } };
  });
}

type Timed = [Stated, Stated['stage']];

const named = (stated: readonly Stated[], ...concepts: readonly Concept[]): Stated[] =>
  stated.filter(({ fact }) => concepts.includes(fact.name.concept));

/** Whether another amount is one of this notice, of the same owner. */
const isBeside =
  (one: Stated) =>
  (other: Stated): boolean =>
    isCurrent(other) && other.owner === one.owner && !sameFigure(other.fact, one.fact);

const adds = (a: Stated, b: Stated, sum: Stated): boolean => {
  const [one, two, all] = [sizeOf(a.fact), sizeOf(b.fact), sizeOf(sum.fact)];
  if (one === null || two === null || all === null || one.isZero() || two.isZero()) return false;
  return meets(one.plus(two), all, [a.fact, b.fact, sum.fact]);
};

/** "Total called" under "Previously called" and "This call", where it is the two together. */
function allCalls(stated: readonly Stated[], payment: boolean): Timed[] {
  const called = named(stated, payment ? 'distributions' : 'contributions', 'amount');
  const before = called.filter(({ stage }) => stage === 'before');
  const amounts = named(called, 'amount');
  return called
    .filter(isCurrent)
    .filter((one) => {
      // A list has the three of each partner in one row.
      const isWith = ({ fact }: Stated): boolean =>
        !one.fact.across || placeOf(fact).line === placeOf(one.fact).line;
      const isNow = isBeside(one);
      return before
        .filter(isWith)
        .some((was) => amounts.some((now) => isWith(now) && adds(was, now, one) && isNow(now)));
    })
    .map((one) => [one, 'after']);
}

/**
 * "Contributions" between the commitment and what is left of it, where it is the difference, and
 * the distributions that stand with them. A call needs its own amount somewhere else: the first
 * call of all is what is gone from the commitment too.
 */
function goneFrom(stated: readonly Stated[], payment: boolean): Timed[] {
  const lines = groupedBy(stated, ({ fact }) => placeOf(fact).line);
  const amounts = named(stated, 'amount').filter((one) => !saysSeveral(one));
  return named(stated, 'contributions', ...(payment ? [] : (['amount'] as const)))
    .filter(isCurrent)
    .flatMap((one): Timed[] => {
      const block = blockOf(one, lines);
      if (block === null) return [];
      const isOwn = isBeside(one);
      if (amounts.some((other) => isWithin(other.fact, block) && isOwn(other))) return [];
      if (!payment && !amounts.some(isOwn)) return [];
      const paid = named(stated, 'distributions', 'amount').filter(
        (line) => isCurrent(line) && saysSeveral(line) && isWithin(line.fact, block, 1),
      );
      return [one, ...paid].map((line) => [line, block.stage]);
    });
}
const saysSeveral = ({ fact: { across, heading, label } }: Stated): boolean =>
  /\bdistribut(?:ions|ed)\b/i.test(across ? heading.text : label.text);

/** From the first to the last line of a sum, down one column or along one row. */
interface Block {
  line: string;
  from: number;
  to: number;
  /** When what is left of the commitment is of. */
  stage: Stated['stage'];
}
const placeOf = ({ across, table, row, column }: Fact): { line: string; at: number } =>
  across
    ? { line: `${String(table)} row ${String(row)}`, at: column }
    : { line: `${String(table)} column ${String(column)}`, at: row };
const isWithin = (fact: Fact, { line, from, to }: Block, room = 0): boolean => {
  const place = placeOf(fact);
  return place.line === line && place.at >= from - room && place.at <= to + room;
};

/** Where a figure stands with a commitment and what is left of it, and is what is gone from it. */
function blockOf(one: Stated, lines: ReadonlyMap<string, readonly Stated[]>): Block | null {
  const { line } = placeOf(one.fact);
  const inLine = lines.get(line) ?? [];
  for (const left of named(inLine, 'unfunded').filter(({ stage }) => stage !== 'before'))
    for (const most of named(inLine, 'commitment'))
      if (adds(one, left, most)) {
        const places = [one, left, most].map(({ fact }) => placeOf(fact).at);
        return { line, from: Math.min(...places), to: Math.max(...places), stage: left.stage };
      }
  return null;
}
