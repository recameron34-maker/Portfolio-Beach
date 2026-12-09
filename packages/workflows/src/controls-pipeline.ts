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

/** What the pipeline list may be searched by (the pass log): every one optional, all must hold. */
export interface OpportunitySearch {
  /** Text found anywhere in the deal name or the company name, whatever the case. */
  q?: string | undefined;
  sponsorId?: string | undefined;
  passReasonCode?: string | undefined;
  /** The day the current stage was entered, both ends included; for a passed deal, the day it was passed. */
  enteredFrom?: string | undefined;
  enteredTo?: string | undefined;
}

/**
 * Whether a row of the pipeline list answers a search. The text is read as text (a wildcard
 * character is a character) against the deal's own two names only: never against a sponsor's
 * name, which a reader outside a wall is not given, so a search cannot be used to guess one. The
 * sponsor and the reason are matched exactly, and the dates are ISO days compared as text. The
 * API asks the database the same question (apps/api/src/pipeline/rows.ts) and its test holds the
 * two answers together.
 */
export function opportunityMatches(
  row: {
    name: string;
    companyName: string;
    sponsor: { id: string };
    passReasonCode: string | null;
    stageEnteredOn: string;
  },
  search: OpportunitySearch,
): boolean {
  if (search.q !== undefined) {
    const text = search.q.toLowerCase();
    if (!row.name.toLowerCase().includes(text) && !row.companyName.toLowerCase().includes(text))
      return false;
  }
  if (search.sponsorId !== undefined && row.sponsor.id !== search.sponsorId) return false;
  if (search.passReasonCode !== undefined && row.passReasonCode !== search.passReasonCode)
    return false;
  if (search.enteredFrom !== undefined && row.stageEnteredOn < search.enteredFrom) return false;
  if (search.enteredTo !== undefined && row.stageEnteredOn > search.enteredTo) return false;
  return true;
}
