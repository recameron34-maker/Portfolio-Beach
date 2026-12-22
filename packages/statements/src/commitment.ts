import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { choose } from './answers.js';
import type { Answer, Candidate } from './answers.js';
import { meets, nameOn, severalAccounts, sumOf, whole } from './balances.js';
import { doubt, isUnread } from './draft.js';
import type { Draft } from './draft.js';
import { saysTime, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { gap } from './reading.js';
import { shownFor } from './say.js';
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

/** Answers with the keys of the lines that say no time and that nothing here proves to be since inception. */
export function readCommitment(
  strips: readonly Strip[],
  lines: readonly CommitmentLine[],
  draft: Draft,
  /** The paper is about the whole vehicle, so its figures are the answer and not a stand-in for ours. */
  ofWhole = false,
): string[] {
  const owned = strips.some(({ owner }) => owner === 'ours');
  const timed = timedStripsOf(strips, { start: null, end: null });
  // A line of the account over the period is no figure since inception.
  const rolled = new Set(
    timed.flatMap(({ roll, span }) =>
      roll.opening === null || span === 'to_date' ? [] : [...roll.adds.keys()],
    ),
  );
  // "Contributions" beside "Commitment" and "Unfunded" is since inception, though it does not say so.
  const summed = new Set(
    strips.flatMap(({ table, facts }) =>
      facts.some(({ name }) => name.concept === 'commitment' || name.concept === 'unfunded')
        ? [table]
        : [],
    ),
  );
  const proven = new Set(strips.flatMap((strip) => provenIn(strip, rolled)));
  const chosen = new Map<Concept, Fact>();
  for (const { key, concept, flow, words } of lines) {
    const candidates = strips.flatMap((strip): Placed[] =>
      strip.owner === 'other'
        ? []
        : strip.facts.flatMap((fact): Placed[] => {
            if (conceptOf(fact) !== concept || !isPlain(fact)) return [];
            const open = fact.span === null && !rolled.has(fact);
            const said =
              !flow ||
              fact.span === 'to_date' ||
              proven.has(fact) ||
              (open && STANDS.test(nameOn(fact)));
            if (!said && !(open && summed.has(fact.table))) return [];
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
    const answer =
      overAccounts(candidates, { key, words }, draft) ?? inParts(timed, concept, key, draft);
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
    return flow && fact?.span === null && !proven.has(fact) ? [{ key, fact }] : [];
  });
  const stands = flows.some(({ fact }) => STANDS.test(nameOn(fact)));
  return stands ? [] : flows.map(({ key }) => key);
}

/**
 * What was committed less what was paid in can still be called only when all of it is counted, so
 * the lines are since inception where that comes out, whatever time stands over them.
 */
function provenIn({ facts }: Strip, rolled: ReadonlySet<Fact>): Fact[] {
  const of = (...concepts: readonly Concept[]): Fact[] =>
    facts.filter((fact) => concepts.includes(conceptOf(fact)) && isPlain(fact));
  const moved = of('contributions', 'distributions').filter(
    (fact) => !rolled.has(fact) && !saysTime(fact),
  );
  const [again] = of('recallable');
  const proves = moved.some(
    (paid) =>
      paid.name.concept === 'contributions' &&
      of('commitment').some((all) =>
        of('unfunded').some((open) => {
          const [whole, less, left] = [all, paid, open].map(wholeUnits);
          if (!whole || !less || !left || less.isZero()) return false;
          const rest = whole.minus(less.abs());
          const ways = [rest, rest.plus((again && wholeUnits(again)?.abs()) ?? ZERO)];
          return ways.some((way) => meets(way, left, [all, paid, open]));
        }),
      ),
  );
  return proves ? moved : [];
}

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
  { key, words }: { key: string; words: string },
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
  const total = wholeUnits(answer.fact);
  if (sum === null || total === null) return answer;
  const agrees = meets(sum, total, [answer.fact, ...parts]);
  const { show, unit } = shownFor([answer.fact, ...parts]);
  draft.checks.push({
    name: `${words} of the accounts`,
    agrees,
    says: agrees
      ? `The ${String(accounts.length)} accounts add to ${show(sum)}, as the total says${unit}.`
      : `The ${String(accounts.length)} accounts add to ${show(sum)}, and the total says ${show(total)}: ${show(sum.minus(total).abs())} apart${unit}.`,
  });
  if (agrees) return answer;
  const why = 'The accounts do not add up to this total.';
  return { ...answer, figure: { ...answer.figure, sure: false, why } };
}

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
  const again = strips
    .flatMap((strip) => strip.facts)
    .find((fact) => fact.name.concept === 'recallable' && isPlain(fact) && fact.value !== null);
  const key = lines.find(({ concept }) => concept === 'unfunded')?.key;
  if (commitment === undefined || contributed === undefined || unfunded === undefined) return;
  const value = again === undefined ? null : (wholeUnits(again)?.abs() ?? null);
  const beside = [{ value, words: 'that may be called again' }];
  const agrees = holdUnfunded({ commitment, contributed, unfunded }, beside, draft);
  if (agrees === false && key !== undefined)
    doubt(draft, [key], 'The commitment less the contributions is another figure.');
}

/** What can stand between what is committed less what was paid in, and what can still be called. */
export interface Beside {
  value: DecimalValue | null;
  /** "that may be called again". */
  words: string;
}

/**
 * What is committed, less what was paid in, can still be called, give or take what may be called
 * again and what was called outside the commitment. Answers whether it does, or null when the
 * unit of one of them is not known.
 */
export function holdUnfunded(
  { commitment, contributed, unfunded }: { commitment: Fact; contributed: Fact; unfunded: Fact },
  beside: readonly Beside[],
  draft: Draft,
): boolean | null {
  const facts = [commitment, contributed, unfunded];
  const [all, paid, open] = facts.map(wholeUnits);
  if (!all || !paid || !open) return null;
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
  draft.checks.push({
    name: 'Commitment less contributions',
    agrees,
    says: agrees
      ? `${sum}, as the unfunded commitment says${unit}.`
      : `${sum}, and the paper says ${show(open)} is unfunded: ${show(made.minus(open).abs())} apart${unit}. Fees paid outside the commitment, or distributions that may be called again, can explain it.`,
  });
  return agrees;
}
