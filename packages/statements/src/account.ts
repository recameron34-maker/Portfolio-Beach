import { choose } from './answers.js';
import { readBalances } from './balances.js';
import { commitmentLines, readCommitment } from './commitment.js';
import { draftOf } from './draft.js';
import type { Draft } from './draft.js';
import { wholeUnits } from './facts.js';
import { readReturns } from './returns.js';
import type { Sheet } from './sheet.js';
import { stripsOf } from './strips.js';
import type { Strip } from './strips.js';

const LINES = commitmentLines({
  commitment: 'total_commitment',
  contributed: 'contributions_to_date',
  distributed: 'distributions_to_date',
  unfunded: 'unfunded_commitment',
});

/** A capital account statement: where the commitment stands, the account over the period, and its returns. */
export function readAccount(sheet: Sheet): Draft {
  const draft = draftOf('capital_account');
  const strips = stripsOf(sheet);
  Object.assign(draft.figures, sheet.period.figures);
  readBalances(sheet, strips, draft);
  readCommitment(strips, LINES, draft);
  readRecallable(strips, draft);
  readReturns(strips, draft);
  return draft;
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
