import { D } from '@pb/calc';
import { FUND_COMMITMENT_DEAL_TYPE } from './controls-suggestion.js';

/*
 * Rules of the pipeline that the API and the web preview both follow (docs/04 M5 and M7,
 * decision 0033). Pure functions over what the caller already holds: nothing here reads a
 * database or a clock.
 */

/** The fit measure that says whether the firm has a commitment with the deal's sponsor. */
const FUND_RELATIONSHIP = 'fund_relationship';

/** The stages a deal is settled in: it has become a position, or it was passed. */
const SETTLED_STAGES: readonly string[] = ['Closed', 'Passed'];

/**
 * Whether the fund-fit flag is worked out for a deal at this stage: only while it is in flight.
 * A closed deal is a position of the book its fit would be measured against, and a passed one is
 * no longer a question.
 */
export function fitFlagApplies(stage: string): boolean {
  return !SETTLED_STAGES.includes(stage);
}

/**
 * The fund-fit flag (docs/08 section 8): the fit measures whose score sits at or below the floor
 * configuration gives them (config/definitions.json dealFit.flagAtOrBelow), in the order they were
 * answered. A measure with no score raises nothing, since a missing input is not a finding, and
 * neither does one configuration gives no floor. The fund relationship is not read on a fund
 * commitment deal: the deal is itself the commitment it would ask for.
 */
export function fundFitFlags<K extends string>(
  measures: readonly { key: K; score: string | null }[],
  floors: Readonly<Partial<Record<K, string>>>,
  dealType: string,
): K[] {
  return measures
    .filter((m) => {
      const floor = floors[m.key];
      if (m.score === null || floor === undefined) return false;
      if (m.key === FUND_RELATIONSHIP && dealType === FUND_COMMITMENT_DEAL_TYPE) return false;
      return D(m.score).lte(D(floor));
    })
    .map((m) => m.key);
}
