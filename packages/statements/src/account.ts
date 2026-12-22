import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { choose } from './answers.js';
import { BALANCE_KEYS, NO_TIME, readBalances } from './balances.js';
import { commitmentLines, readCommitment } from './commitment.js';
import { doubt, draftOf } from './draft.js';
import type { Draft } from './draft.js';
import { wholeUnits } from './facts.js';
import { gap } from './reading.js';
import { readReturns } from './returns.js';
import { said } from './say.js';
import type { Sheet } from './sheet.js';
import { stripsOf } from './strips.js';
import type { Strip } from './strips.js';
import { withOwners } from './whose.js';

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
  const strips = stripsOf(sheet);
  Object.assign(draft.figures, sheet.period.figures);
  readBalances(sheet, strips, draft);
  const silent = readCommitment(strips, LINES, draft);
  doubt(draft, silent, NO_TIME);
  leaveSinceInception(draft, silent);
  readRecallable(strips, draft);
  readReturns(strips, draft);
  doubtSize(draft);
  return draft;
}

/** What was paid in and out since inception is not what moved in the period as well. */
function leaveSinceInception({ figures }: Draft, silent: readonly string[]): void {
  for (const [period, toDate] of [
    ['contributions_in_period', 'contributions_to_date'],
    ['distributions_in_period', 'distributions_to_date'],
  ] as const) {
    const [one, other] = [figures[period], figures[toDate]];
    if (one === undefined || one.page === null || one.quote === null) continue;
    if (silent.includes(toDate) || one.page !== other?.page || one.quote !== other.quote) continue;
    figures[period] = gap(SINCE_INCEPTION, { page: one.page, quote: one.quote });
  }
}
const SINCE_INCEPTION = 'The paper gives it since inception and not for the period.';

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
  for (const key of OF_AN_ACCOUNT) {
    const amount = amountOf(key);
    if (amount?.gt(committed.times(TIMES)) !== true) continue;
    const times = said(amount.div(committed), 1);
    doubt(draft, [key], `It is ${times} times the commitment, so one of the two may not be ours.`);
  }
}

/** What was paid out and may be called again, since inception where the paper says so. */
function readRecallable(strips: readonly Strip[], draft: Draft): void {
  const answer = choose(
    strips.flatMap(({ owner, facts }) =>
      owner === 'other'
        ? []
        : facts
            .filter(
              ({ name, kind, moment, span, single }) =>
                name.concept === 'recallable' &&
                kind === 'plain' &&
                !single &&
                moment !== 'opening' &&
                (span === null || span === 'to_date'),
            )
            .map((fact) => ({
              fact,
              rank: (owner === 'whole' ? 2 : 0) + (fact.span === 'to_date' ? 0 : 1),
              adds: wholeUnits(fact)?.abs(),
            })),
    ),
  );
  if (answer !== null) draft.figures.recallable_to_date = answer.figure;
}
