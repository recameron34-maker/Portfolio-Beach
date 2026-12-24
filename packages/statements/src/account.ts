import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { choose } from './answers.js';
import { BALANCE_KEYS, NO_TIME, OPENING_TO_CLOSING, readBalances } from './balances.js';
import { commitmentLines, readCommitment, sinceInception } from './commitment.js';
import { startOf } from './dates.js';
import { doubt, draftOf, isGap, isUnread } from './draft.js';
import type { Draft } from './draft.js';
import { wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { NOT_STATED, dateFigure, gap } from './reading.js';
import { readReturns } from './returns.js';
import { listed, said } from './say.js';
import type { Sheet } from './sheet.js';
import { stripsOf } from './strips.js';
import type { Strip } from './strips.js';
import {
  MAY_BE_ALL,
  isFine,
  isOurShare,
  percentProofs,
  strangersBeside,
  totalBeside,
  withOurAccount,
  withOwners,
} from './whose.js';

const LINES = commitmentLines({
  commitment: 'total_commitment',
  contributed: 'contributions_to_date',
  distributed: 'distributions_to_date',
  unfunded: 'unfunded_commitment',
});

/** A capital account statement: where the commitment stands, the account over the period, and its returns. */
export function readAccount(
  paper: Sheet,
  /** The investor the statement names, whose lines are ours. */
  investor: string | null = null,
): Draft {
  const draft = draftOf('capital_account');
  const sheet = withOwners(paper, investor);
  const strips = withOurAccount(stripsOf(sheet), investor);
  Object.assign(draft.figures, sheet.period.figures);
  const { proven, beside } = sinceInception(strips);
  readBalances(sheet, strips, draft, new Set([...proven, ...beside]));
  readFirstDay(sheet, draft);
  const silent = readCommitment(strips, LINES, draft, { others: investor !== null });
  doubt(draft, silent, NO_TIME);
  leaveSinceInception(proven, silent, draft);
  readRecallable(strips, draft);
  readReturns(strips, draft);
  sayStrangers(sheet, draft);
  doubtSize(draft);
  doubtShare(sheet, draft);
  return draft;
}

/** "Opening balance, April 1, 2026": the first day of the period, printed beside the balance it starts from. */
function readFirstDay({ facts, period: { end, start } }: Sheet, { figures }: Draft): void {
  const { beginning_capital_balance: opening, period_start: first } = figures;
  if (end === null || first?.value !== null || opening === undefined) return;
  const { page, quote } = opening;
  const fact = facts.find(({ found }) => found.page === page && found.quote === quote);
  const day = fact?.label.asOf ?? fact?.heading.asOf ?? null;
  const days = start === null ? [1, 3, 6, 12].map((months) => startOf(end, months)) : [start];
  if (fact !== undefined && day !== null && days.includes(day))
    figures.period_start = dateFigure(day, fact.found, null);
}

/** A line that says no time and is known to be since inception is not of the period as well. */
function leaveSinceInception(
  proven: ReadonlySet<Fact>,
  silent: readonly string[],
  draft: Draft,
): void {
  const { figures } = draft;
  const quotes = new Set([...proven].map(({ found }) => found.quote));
  for (const [period, toDate] of [
    ['contributions_in_period', 'contributions_to_date'],
    ['distributions_in_period', 'distributions_to_date'],
  ] as const) {
    const { page = null, quote = null } = figures[toDate] ?? {};
    if (page === null || quote === null || silent.includes(toDate)) continue;
    const same = figures[period]?.page === page && figures[period].quote === quote;
    const unsaid = isUnread(draft, period) && figures[period]?.why === gap().why;
    if (same || (unsaid && quotes.has(quote)))
      figures[period] = gap(SINCE_INCEPTION, { page, quote });
  }
}
const SINCE_INCEPTION = 'The paper gives it since inception and not for the period.';

/**
 * A balance or a movement that was not found may stand in the account under a name that is not
 * known here, so the lines with such names are said with it. An account that adds up to its
 * closing balance misses none, and a paper of balances alone has no movements to miss.
 */
function sayStrangers(sheet: Sheet, draft: Draft): void {
  const { figures, checks } = draft;
  if (checks.some(({ name, agrees }) => name === OPENING_TO_CLOSING && agrees)) return;
  const { facts } = sheet;
  const isOneOf = (keys: readonly string[], { found: { page, quote } }: Fact): boolean =>
    keys.some((key) => figures[key]?.page === page && figures[key].quote === quote);
  const read = facts.filter((fact) => isOneOf(['total_commitment', ...OF_AN_ACCOUNT], fact));
  const known = new Set(facts.map(({ found }) => found.quote));
  const lines = read
    .flatMap((fact) => strangersBeside(fact, sheet))
    .flatMap(({ found }) => (known.has(found.quote) ? [] : `"${found.quote}"`));
  const strangers = [...new Set(lines)];
  if (strangers.length === 0) return;
  const what = strangers.length === 1 ? 'a line whose name is not' : 'lines whose names are not';
  const why = `The account has ${what} known here: ${listed(strangers)}.`;
  const moves = BALANCE_KEYS.filter((key) => key !== CLOSING);
  const hasMoves = moves.some((key) => !isGap(draft, key));
  for (const key of hasMoves ? BALANCE_KEYS : [CLOSING])
    if (figures[key]?.why === NOT_STATED && isUnread(draft, key)) figures[key] = gap(why);
}

/** How many times what was committed an account may come to before one of the two is hard to believe. */
const TIMES = '5';
const OF_AN_ACCOUNT = [
  ...BALANCE_KEYS,
  'contributions_to_date',
  'distributions_to_date',
  'unfunded_commitment',
] as const;

/** The whole fund's figures without a word that says so show by their size, beside what we committed. */
function doubtSize(draft: Draft): void {
  const amountOf = (key: string): DecimalValue | null => {
    const amount = draft.figures[key]?.amount ?? null;
    return amount === null ? null : D(amount).abs();
  };
  const committed = amountOf('total_commitment');
  if (committed === null || committed.isZero()) return;
  // Beside our share the balances are the whole fund's, and our part of them is what has to fit.
  const share = draft.figures.investor_share_pct?.value ?? '1';
  const wholes: readonly string[] = BALANCE_KEYS;
  for (const key of OF_AN_ACCOUNT) {
    const amount = amountOf(key)?.times(wholes.includes(key) ? share : '1');
    if (amount?.gt(committed.times(TIMES)) !== true) continue;
    const times = said(amount.div(committed), 1);
    doubt(draft, [key], `It is ${times} times the commitment, so one of the two may not be ours.`);
  }
}

/**
 * An amount no word calls ours, on a paper that gives our share of the fund. It is not sure when a
 * line of an unknown name is exactly that share of it, or when it calls itself a total.
 */
function doubtShare(sheet: Sheet, draft: Draft): void {
  const { figures } = draft;
  const shares = sheet.facts.filter(isOurShare);
  const [share] = shares;
  if (share === undefined || (figures.investor_share_pct?.value ?? null) !== null) return;
  const proofs = percentProofs(shares.filter(isFine));
  const factOf = (key: string): Fact | undefined => {
    const { page = null, quote = null } = figures[key] ?? {};
    return sheet.facts.find(
      ({ scope, found }) => scope === null && found.page === page && found.quote === quote,
    );
  };
  for (const key of ['total_commitment', ...OF_AN_ACCOUNT]) {
    const fact = factOf(key);
    const whole = fact?.value ? D(fact.value).abs() : null;
    if (fact === undefined || whole === null || whole.isZero()) continue;
    const part = strangersBeside(fact, sheet).find(({ value }) =>
      proofs.some((proves) => proves(value, whole)),
    );
    if (part !== undefined)
      doubt(
        draft,
        [key],
        `Another line, "${part.found.quote}", is our share of it: ${MAY_BE_ALL}.`,
      );
  }
  // "Total net asset value" of a summary. A total of our own classes has its parts beside it.
  const closing = figures.beginning_capital_balance?.amount ? undefined : factOf(CLOSING);
  if (closing?.label.total === true && sheet.parts.length === 0)
    doubt(draft, [CLOSING], totalBeside(share));
}
const CLOSING = 'ending_capital_balance';

/** What was paid out and may be called again, since inception where the paper says so. */
function readRecallable(strips: readonly Strip[], draft: Draft): void {
  const { proven, beside } = sinceInception(strips);
  const isOpen = (fact: Fact): boolean => fact.span === null || beside.has(fact);
  const answer = choose(
    strips.flatMap(({ owner, facts }) =>
      owner === 'other'
        ? []
        : facts
            .filter(
              ({ name, kind, moment, single }) =>
                name.concept === 'recallable' &&
                kind === 'plain' &&
                !single &&
                moment !== 'opening',
            )
            .filter((fact) => fact.span === 'to_date' || proven.has(fact) || isOpen(fact))
            .map((fact) => {
              const said = fact.span === 'to_date' || proven.has(fact);
              return {
                fact,
                rank: (owner === 'whole' ? 2 : 0) + (said ? 0 : 1),
                adds: wholeUnits(fact)?.abs(),
                doubt: said || fact.span === null ? null : NO_TIME,
              };
            }),
    ),
  );
  if (answer !== null) draft.figures.recallable_to_date = answer.figure;
}
