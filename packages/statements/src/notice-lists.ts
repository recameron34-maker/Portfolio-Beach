import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { meets, sumOf } from './balances.js';
import { note } from './draft.js';
import type { Draft } from './draft.js';
import type { Fact } from './facts.js';
import { wordsOf } from './names.js';
import { gap } from './reading.js';
import { listed, shownFor } from './say.js';
import type { Shown } from './say.js';
import { isCurrent, of } from './stated.js';
import type { Stated } from './stated.js';
import { sizeOf } from './whose.js';

/*
 * A notice that lists accounts by name, with the amount of each. Several accounts of ours are one
 * notice each in the record. A list of what every partner pays has our line in it, or is of
 * others alone: then our own amount stands apart from it.
 */

interface Listed extends Shown {
  names: string[];
  facts: Fact[];
  sum: DecimalValue;
  /** "3 accounts: Trial Pension Trust 1,200,000, ...". */
  each: string;
}

/** What the check is called that adds the accounts of a notice up. */
export const SUM_OF_ACCOUNTS = 'Amounts of the accounts';

const amountsIn = (stated: readonly Stated[]): Stated[] =>
  stated.filter(
    (one) =>
      of('amount')(one) && isCurrent(one) && one.owner !== 'whole' && one.fact.value !== null,
  );

function listIn(amounts: readonly Stated[]): Listed | null {
  const accounts = new Map(
    amounts.flatMap(({ fact }) =>
      fact.account === null || fact.total ? [] : [[fact.account, fact]],
    ),
  );
  if (accounts.size < 2) return null;
  const [names, facts] = [[...accounts.keys()], [...accounts.values()]];
  const shown = shownFor(facts);
  const each = [...accounts].map(([name, fact]) => `${name} ${shown.show(sizeOf(fact) ?? ZERO)}`);
  return {
    ...shown,
    names,
    facts,
    sum: sumOf(facts) ?? ZERO,
    each: `${String(names.length)} accounts: ${listed(each)}`,
  };
}

/**
 * The notice without the lines of other investors, where it gives an amount of ours beside them.
 * Accounts of our own come to that amount together, or are called like us.
 */
export function withoutOthers(
  stated: readonly Stated[],
  investor: string | null,
  draft: Draft,
): Stated[] {
  const amounts = amountsIn(stated);
  const list = listIn(amounts);
  if (list === null) return [...stated];
  const { names, facts, sum, each, unit } = list;
  const tables = new Set(facts.map(({ table }) => table));
  const isListed = ({ fact }: Stated): boolean =>
    tables.has(fact.table) && (fact.account !== null || fact.total);
  const own = amounts.filter(
    (one) =>
      !isListed(one) && one.doubt === undefined && (one.owner === 'ours' || investor !== null),
  );
  const isOurs =
    own.some(({ fact }) => meets(sum, sizeOf(fact) ?? ZERO, [fact, ...facts])) ||
    (investor !== null && names.some((name) => firstOf(name) === firstOf(investor)));
  if (own.length === 0 || isOurs) return [...stated];
  const also = `The notice also lists ${each}${unit}.`;
  const rest = stated.filter((one) => !isListed(one));
  if (investor === null) {
    const doubt = `${also} It does not say which is ours.`;
    return rest.map((one) => (own.includes(one) ? { ...one, doubt } : one));
  }
  note(
    draft,
    `${also} None has our name, and they do not come to the amount here, so they are taken for other investors.`,
  );
  return rest;
}
/** "Sample" of "The Sample Beach Master Fund". */
const firstOf = (name: string): string | undefined => wordsOf(name).find((word) => word !== 'the');

/**
 * Whether a notice is for several accounts of ours, or of investors it does not tell us from. None
 * of its figures is answered then: what each account pays is said, to be recorded on its own.
 */
export function listsAccounts(stated: readonly Stated[], draft: Draft): boolean {
  const amounts = amountsIn(stated);
  const list = listIn(amounts);
  if (list === null) return false;
  const { names, facts, sum, each, show, unit } = list;
  const why = `The notice lists ${each}, together ${show(sum)}${unit}. Record each of ours on its own.`;
  draft.figures.amount = gap(why);
  note(draft, why);
  const total = amounts.find(({ fact }) => fact.total)?.fact;
  const whole = sizeOf(total);
  if (total === undefined || whole === null) return true;
  const agrees = meets(sum, whole, [total, ...facts]);
  draft.checks.push({
    name: SUM_OF_ACCOUNTS,
    agrees,
    says: `The ${String(names.length)} accounts add to ${show(sum)}, ${agrees ? 'as the total says' : `and the total says ${show(whole)}: ${show(sum.minus(whole).abs())} apart`}${unit}.`,
  });
  return true;
}
