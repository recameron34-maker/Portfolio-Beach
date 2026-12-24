import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { choose } from './answers.js';
import type { Answer, Candidate } from './answers.js';
import { meets, nameOn, severalAccounts, sumOf, whole } from './balances.js';
import { check, doubt, isUnread } from './draft.js';
import type { Draft } from './draft.js';
import { ownSpan, saysTime, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { gap } from './reading.js';
import { listed, shownFor } from './say.js';
import { MIXED, timedStripsOf } from './strips.js';
import type { Strip, TimedStrip } from './strips.js';
import type { Concept } from './vocabulary.js';

/*
 * Where a commitment stands: what was committed, paid in, paid back and can still be called. The
 * four stand in a summary of their own or in the column since inception. When a statement lists
 * several accounts, their total is the answer.
 */

interface CommitmentLine {
  key: string;
  concept: Concept;
  /** Money that moved: it has to be since inception, and not of the quarter. */
  flow: boolean;
  /** "Commitments", for the words of a check. */
  words: string;
}
/** The four lines under the keys one kind of paper uses. */
export const commitmentLines = (keys: {
  commitment: string;
  contributed: string;
  distributed: string;
  unfunded: string;
}): readonly CommitmentLine[] => [
  { key: keys.commitment, concept: 'commitment', flow: false, words: 'Commitments' },
  { key: keys.contributed, concept: 'contributions', flow: true, words: 'Contributions to date' },
  { key: keys.distributed, concept: 'distributions', flow: true, words: 'Distributions to date' },
  { key: keys.unfunded, concept: 'unfunded', flow: false, words: 'Unfunded commitments' },
];

/** "Paid-in capital" stands, as a commitment does; "Contributions" moved, and may be of any time. */
const STANDS = /\bpaid[- ]in\b|\b(?:called|drawn|contributed|funded) (?:capital|commitments?)\b/i;

interface CommitmentOptions {
  /** The paper is about the whole vehicle, so its figures are the answer and not a stand-in for ours. */
  ofWhole?: boolean;
  /** Something on the paper says that the accounts it lists are not all ours. */
  others?: boolean;
}

/** Answers with the keys of the lines that say no time and that nothing here proves to be since inception. */
export function readCommitment(
  strips: readonly Strip[],
  lines: readonly CommitmentLine[],
  draft: Draft,
  { ofWhole = false, others = false }: CommitmentOptions = {},
): string[] {
  const owned = strips.some(({ owner }) => owner === 'ours');
  const timed = timedStripsOf(strips, { start: null, end: null });
  const { rolled, proven, beside } = sinceInception(strips, timed);
  // "Contributions" beside "Commitment" and "Unfunded" is since inception, though it does not say so.
  const summed = new Set(
    strips.flatMap(({ table, facts }) =>
      facts.some(({ name }) => name.concept === 'commitment' || name.concept === 'unfunded')
        ? [table]
        : [],
    ),
  );
  const chosen = new Map<Concept, Fact>();
  for (const { key, concept, flow, words } of lines) {
    const candidates = strips.flatMap((strip): Placed[] =>
      strip.owner === 'other'
        ? []
        : strip.facts.flatMap((fact): Placed[] => {
            if (conceptOf(fact) !== concept || !isPlain(fact)) return [];
            // "Q2 2026" over the commitments and the value of a fund is the day they stand at.
            const untimed = fact.span === null || (ofWhole && ownSpan(fact) === null);
            const open = (untimed || beside.has(fact)) && !rolled.has(fact);
            const said = !flow || fact.span === 'to_date' || proven.has(fact);
            if (!said && !(open && (ofWhole || summed.has(fact.table)))) return [];
            const rank = ofWhole
              ? 0
              : strip.owner === 'whole'
                ? 4
                : strip.owner === 'unknown' && owned
                  ? 2
                  : 0;
            const total = strip.total || fact.total;
            return [
              {
                fact,
                strip,
                total,
                rank: rank + (said ? 0 : 1),
                order: total ? 0 : strip.account === null ? 1 : 2,
                // What is unfunded may be below nought: more was called than was committed.
                adds: concept === 'unfunded' ? undefined : wholeUnits(fact)?.abs(),
                doubt: strip.mixed ? MIXED : null,
              },
            ];
          }),
    );
    // A dash on our own line is no reason to give what the whole fund has.
    const isOurs = !ofWhole && candidates.some(({ strip }) => strip.owner === 'ours');
    const able = isOurs ? candidates.filter(({ strip }) => strip.owner !== 'whole') : candidates;
    const answer =
      overAccounts(able, { key, words, ofWhole, others }, draft) ??
      inParts(timed, concept, key, draft);
    if (answer === null) continue;
    draft.figures[key] = answer.figure;
    chosen.set(concept, answer.fact);
    const strip = candidates.find(({ fact }) => fact === answer.fact)?.strip;
    if (!ofWhole && strip?.owner === 'whole' && draft.figures.investor_share_pct?.value === null)
      doubt(draft, [key], 'It is the whole vehicle\u2019s, and the paper does not give our share.');
  }
  checkUnfunded(strips, chosen, lines, draft);
  // Beside the commitment a line without a time is since inception, when a sum or a name says so.
  const flows = lines.flatMap(({ flow, key, concept }) => {
    const fact = chosen.get(concept);
    return flow && fact && fact.span !== 'to_date' && !proven.has(fact) ? [{ key, fact }] : [];
  });
  const stands = flows.some(({ fact }) => STANDS.test(nameOn(fact)));
  return stands ? [] : flows.map(({ key }) => key);
}

interface SinceInception {
  /** Lines of the account over the period, which are none since inception. */
  rolled: ReadonlySet<Fact>;
  /** What the sum of a commitment shows to be since inception, whatever time stands over it. */
  proven: ReadonlySet<Fact>;
  /** What stands among the lines of such a sum and says no time of its own. */
  beside: ReadonlySet<Fact>;
}

/**
 * What was committed less what was paid in can still be called only when all of it is counted, so
 * the lines are since inception where that comes out, whatever time stands over them.
 */
export function sinceInception(
  strips: readonly Strip[],
  timed = timedStripsOf(strips, { start: null, end: null }),
): SinceInception {
  const rolls = timed.filter(({ roll, span }) => roll.opening !== null && span !== 'to_date');
  const rolled = new Set(rolls.flatMap(({ roll }) => [...roll.adds.keys()]));
  const paidOut = rolls.flatMap(({ roll }) => roll.distributions);
  const [proven, beside] = [new Set<Fact>(), new Set<Fact>()];
  for (const { facts } of strips) {
    const of = (...concepts: readonly Concept[]): Fact[] =>
      facts.filter((fact) => concepts.includes(conceptOf(fact)) && isPlain(fact));
    const open = (fact: Fact): boolean => !rolled.has(fact) && ownSpan(fact) === null;
    for (const fact of of('contributions').filter(open))
      if (fact.span === null && STANDS.test(nameOn(fact))) proven.add(fact);
    const again = of('recallable').find(({ value }) => value !== null);
    for (const paid of of('contributions')) {
      if (rolled.has(paid) || ![null, 'to_date'].includes(ownSpan(paid))) continue;
      const sum = of('commitment')
        .flatMap((all) => of('unfunded').map((left) => ({ all, paid, left })))
        .find((lines) => comesOut(lines, again) !== null);
      if (sum === undefined) continue;
      const rows = [sum.all, paid, sum.left].map(({ row }) => row);
      const near = ({ row }: Fact): boolean =>
        row >= Math.min(...rows) - 1 && row <= Math.max(...rows) + 1;
      if (open(paid)) proven.add(paid);
      if (again !== undefined && comesOut(sum, again) === 'with') proven.add(again);
      for (const fact of of('contributions', 'distributions', 'recallable').filter(open)) {
        if (saysTime(fact) && !near(fact)) continue;
        beside.add(fact);
        // What the period paid out is another figure, so this one is of all of them.
        const isOther =
          conceptOf(fact) === 'distributions' &&
          paidOut.length > 0 &&
          paidOut.every((one) => !sameSize(one, fact));
        if (conceptOf(fact) !== 'recallable' && (open(paid) || isOther)) proven.add(fact);
      }
    }
  }
  return { rolled, proven, beside };
}

/** Whether a commitment less what was paid in is what is unfunded, by itself or with what may be called again. */
function comesOut(
  { all, paid, left }: Record<'all' | 'paid' | 'left', Fact>,
  again: Fact | undefined,
): 'alone' | 'with' | null {
  const facts = [all, paid, left];
  const [whole, less, open] = facts.map(wholeUnits);
  if (!whole || !less || !open || less.isZero()) return null;
  const rest = whole.minus(less.abs());
  if (meets(rest, open, facts)) return 'alone';
  const more = again === undefined ? null : wholeUnits(again);
  return more !== null && meets(rest.plus(more.abs()), open, facts) ? 'with' : null;
}

const sameSize = (one: Fact, other: Fact): boolean => {
  const [a, b] = [one, other].map((fact) => (fact.value === null ? ZERO : wholeUnits(fact)?.abs()));
  return a !== undefined && b !== undefined && a.eq(b);
};

type Placed = Candidate & { strip: Strip; total: boolean };

const isPlain = ({ kind, single, moment, label }: Fact): boolean =>
  kind === 'plain' && !single && moment !== 'opening' && label.call !== 'before';

/** "Ending balance" under "Unfunded commitment" is what is unfunded, though its own name is a balance. */
function conceptOf({ name, under }: Fact): Concept {
  const above = under?.concept;
  return name.bare && name.concept === 'balance' && (above === 'unfunded' || above === 'commitment')
    ? 'unfunded'
    : name.concept;
}

/** One answer, or the total where a statement lists several accounts, held against their sum. */
function overAccounts(
  candidates: readonly Placed[],
  { key, words, ofWhole, others }: { key: string; words: string } & Required<CommitmentOptions>,
  draft: Draft,
): Answer | null {
  const single = candidates.filter(({ total }) => !total);
  const accounts = [...new Set(single.flatMap(({ strip }) => strip.account ?? []))];
  if (accounts.length < 2) return choose(candidates);
  const answer = choose(candidates.filter(({ total }) => total));
  if (answer === null) {
    draft.figures[key] = gap(severalAccounts(accounts, true));
    return null;
  }
  const parts = [
    ...new Set(single.filter(({ strip }) => strip.account !== null).map(({ fact }) => fact)),
  ];
  const sum = sumOf(parts);
  // Distributions in brackets, or with a minus, are added up by their size, and so is their total.
  const total = wholeUnits(answer.fact)?.abs() ?? null;
  const unsure = (why: string): Answer => ({
    ...answer,
    figure: { ...answer.figure, sure: false, why: answer.figure.why ?? why },
  });
  // The accounts of a statement that names nobody else are the ones it is made for.
  const isOpen = !ofWhole && (others || accounts.some((account) => MANAGER.test(account)));
  const all = isOpen ? unsure(ofAll(accounts)) : answer;
  if (sum === null || total === null) return all;
  const agrees = meets(sum, total, [answer.fact, ...parts]);
  const { show, unit } = shownFor([answer.fact, ...parts]);
  draft.checks.push({
    name: `${words} of the accounts`,
    agrees,
    says: agrees
      ? `The ${String(accounts.length)} accounts add to ${show(sum)}, as the total says${unit}.`
      : `The ${String(accounts.length)} accounts add to ${show(sum)}, and the total says ${show(total)}: ${show(sum.minus(total).abs())} apart${unit}.`,
  });
  return agrees ? all : unsure('The accounts do not add up to this total.');
}
/** "Example Growth GP, L.L.C.": where the manager has an account, the list is of all partners. */
const MANAGER = /\b(?:GP|general partner)\b/i;
const ofAll = (accounts: readonly string[]): string =>
  `It is the total of ${String(accounts.length)} accounts, ${listed(accounts)}, and may be more than what is ours.`;

/** The column since inception may give contributions in parts only: then the parts are said and nothing is answered. */
function inParts(strips: readonly TimedStrip[], concept: Concept, key: string, draft: Draft): null {
  const what = concept === 'contributions' ? 'contributions' : 'distributions';
  if (concept !== what || !isUnread(draft, key)) return null;
  const strip = strips.find(
    ({ owner, span, roll }) => owner !== 'other' && span === 'to_date' && roll[what].length > 1,
  );
  if (strip !== undefined)
    draft.figures[key] = whole(
      strip.roll[what],
      (fact) => wholeUnits(fact)?.abs(),
      `${what} to date`,
    );
  return null;
}

function checkUnfunded(
  strips: readonly Strip[],
  chosen: ReadonlyMap<Concept, Fact>,
  lines: readonly CommitmentLine[],
  draft: Draft,
): void {
  const [commitment, contributed, unfunded] = (
    ['commitment', 'contributions', 'unfunded'] as const
  ).map((concept) => chosen.get(concept));
  const key = lines.find(({ concept }) => concept === 'unfunded')?.key;
  if (commitment === undefined || contributed === undefined || unfunded === undefined) return;
  // What may be called again is of the same owner as what was paid in, and of the same time.
  const from = strips.find(({ facts }) => facts.includes(contributed));
  const [again] = strips
    .flatMap(({ owner, facts }) =>
      facts
        .filter(
          (fact) => fact.name.concept === 'recallable' && isPlain(fact) && fact.value !== null,
        )
        .map((fact) => ({
          fact,
          far: (owner === from?.owner ? 0 : 2) + (fact.span === contributed.span ? 0 : 1),
        })),
    )
    .toSorted((a, b) => a.far - b.far);
  const value = again === undefined ? null : (wholeUnits(again.fact)?.abs() ?? null);
  const beside = [{ value, words: 'that may be called again' }];
  holdUnfunded({ commitment, contributed, unfunded }, beside, draft, {
    keys: lines.map((line) => line.key),
    why: 'The commitment less the contributions is another figure.',
    doubted: key === undefined ? [] : [key],
  });
}

/** What can stand between what is committed less what was paid in, and what can still be called. */
export interface Beside {
  value: DecimalValue | null;
  /** "that may be called again". */
  words: string;
}

/**
 * What is committed, less what was paid in, can still be called, give or take what may be called
 * again and what was called outside the commitment. Says whether it does, unless the unit of one
 * of them is not known.
 */
export function holdUnfunded(
  { commitment, contributed, unfunded }: { commitment: Fact; contributed: Fact; unfunded: Fact },
  beside: readonly Beside[],
  draft: Draft,
  about: { keys: readonly string[]; why: string; doubted: readonly string[] },
): void {
  const facts = [commitment, contributed, unfunded];
  const [all, paid, open] = facts.map(wholeUnits);
  if (!all || !paid || !open) return;
  const { show, unit } = shownFor(facts);
  const left = all.minus(paid.abs());
  const parts = beside.flatMap(({ value, words }) =>
    value === null || value.isZero() ? [] : [{ value, words }],
  );
  const sumOf = (some: typeof parts): DecimalValue =>
    some.reduce((sum, { value }) => sum.plus(value), left);
  // The plainest sum that comes out: without them, with one of them, or with all.
  const ways = [[], ...parts.map((part) => [part]), parts];
  const way = ways.find((some) => meets(sumOf(some), open, facts));
  const made = sumOf(way ?? []);
  const agrees = way !== undefined;
  const added = (way ?? []).map(({ value, words }) => ` + ${show(value)} ${words}`).join('');
  const sum = `${show(all)} committed - ${show(paid.abs())} paid in${added} = ${show(made)}`;
  const says = agrees
    ? `${sum}, as the unfunded commitment says${unit}.`
    : `${sum}, and the paper says ${show(open)} is unfunded: ${show(made.minus(open).abs())} apart${unit}. Fees paid outside the commitment, or distributions that may be called again, can explain it.`;
  const { keys, why, doubted } = about;
  check(draft, { name: 'Commitment less contributions', agrees, says }, keys, why, doubted);
}
