import { D } from '@pb/calc';
import { FUND_COMMITMENT_DEAL_TYPE } from './controls-suggestion.js';
import { DEAL_ENTRY_STAGES } from './machines.js';
import type { DealEntryStage, DealStage } from './machines.js';

/*
 * Rules of the pipeline that the API and the web preview both follow (docs/04 M5 and M7,
 * decision 0033). Pure functions over what the caller already holds: nothing here reads a
 * database or a clock.
 */

/** The fit measure that says whether the firm has a commitment with the deal's sponsor. */
const FUND_RELATIONSHIP = 'fund_relationship';

/** The stages a deal is settled in: it has become a position, or it was passed. */
const SETTLED_STAGES: readonly string[] = ['Closed', 'Passed'];

/** Whether a deal at this stage is live: in flight, neither closed nor passed. */
export function isLiveStage(stage: string): boolean {
  return !SETTLED_STAGES.includes(stage);
}

/** Whether the sponsor has our answer at this stage: from the committee's yes on, and once we passed. */
export const hasOurAnswer = (stage: string): boolean =>
  stage === 'Approved' || stage === 'Closing' || !isLiveStage(stage);

const ENTRIES: readonly DealStage[] = DEAL_ENTRY_STAGES;

/**
 * Whether a new deal may start at a stage (docs/18 section 4). From Approved on a deal rests on a decision of the
 * committee, and then on the record of its closing: neither can be brought in from outside.
 */
export const isDealEntryStage = (stage: DealStage): stage is DealEntryStage =>
  ENTRIES.includes(stage);

/** Why it may not start at any other, with what to do instead. */
export const dealEntryRefusal = (stage: DealStage): string =>
  `A new deal cannot start at ${stage}, because its approval is recorded here. Bring it in at IC and approve it here, or, if it has been bought, record the holding itself.`;

/** The term a stage goes by in a file and in a form (the list `deal_stage`). */
export const dealStageCode = (stage: DealStage): string => `deal_stage.${stage.toLowerCase()}`;

/** How a deal ended that was over before it was on record (the list `deal_outcome`, docs/18 section 4.5). */
export const DEAL_TAKEN = 'deal_outcome.taken';
export const DEAL_PASSED = 'deal_outcome.passed';

/**
 * Where a deal that is brought in stands, by the stage and the outcome that are given of it; null
 * when they cannot both be right. It is over once it was passed, at whatever stage it had come to,
 * or has closed. That we mean to take one is no close: such a deal stands at its stage.
 */
export function dealStanding(
  stage: DealStage | null,
  outcome: string | null,
): { stage: DealStage; outcome: string | null } | null {
  if (outcome === DEAL_PASSED) return { stage: 'Passed', outcome };
  if (stage === 'Passed')
    return outcome === DEAL_TAKEN ? null : { stage, outcome: DEAL_PASSED };
  if (stage === 'Closed' || (stage === null && outcome === DEAL_TAKEN))
    return { stage: 'Closed', outcome: DEAL_TAKEN };
  return { stage: stage ?? 'Sourced', outcome: null };
}

/**
 * What the first step of a new deal's history says, and what one that is over is kept with. A pass
 * without a reason of the list has the words of its note for one. Without those it has none: that
 * nobody said why is a gap, and is shown as one.
 */
export function dealEntry(
  stage: DealEntryStage | 'Closed',
  note: string | null,
  passReasonCode: string | null = null,
): {
  reason: string | null;
  outcome: string | null;
  passReasonCode: string | null;
  passNote: string | null;
} {
  const said = note === null || note.trim() === '' ? null : note.trim();
  const open = { reason: said, outcome: null, passReasonCode: null, passNote: null };
  if (stage === 'Closed') return { ...open, outcome: DEAL_TAKEN };
  if (stage !== 'Passed') return open;
  return {
    reason: said,
    outcome: DEAL_PASSED,
    passReasonCode: passReasonCode ?? (said === null ? null : 'pass_reason.other'),
    passNote: said,
  };
}

/**
 * Whether the fund-fit flag is worked out for a deal at this stage: only while it is in flight.
 * A closed deal is a position of the book its fit would be measured against, and a passed one is
 * no longer a question.
 */
export function fitFlagApplies(stage: string): boolean {
  return isLiveStage(stage);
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

/** What the pipeline list may be searched by: every one optional, all must hold. */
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

/** Where a condition of an IC approval is filed as a task (config/definitions.json pipeline.icConditionTask). */
export interface IcConditionTaskConfig {
  /** A diligence_workstream code. */
  workstream: string;
  /** What the task's title starts with, so a reader sees it came from the committee. */
  titlePrefix: string;
}

/**
 * The longest title a diligence task carries: the bound the task contract sets
 * (diligenceTaskCreateBody in @pb/contracts; a test holds the two equal).
 */
export const DILIGENCE_TASK_TITLE_MAX = 200;

/** A task an approval makes of one of its conditions: the title, and which condition by its place in the list. */
export interface IcConditionTask {
  condition: number;
  title: string;
}

/**
 * The diligence tasks an IC decision makes of its conditions (docs/04 M7). Only an approval makes
 * any: the conditions of a decision that declines or defers are a record, not work. Each condition
 * is made once only: not again when a task of the deal already carries its title, whatever that
 * task's status (a later approval that repeats a condition leaves the first task as it stands),
 * and not twice from one list. A condition may be longer than a task title: its whole text stays
 * on the decision, and the title is cut at the task's bound and ends in three periods. The caller
 * creates what this answers through the task path, in the same write as the decision.
 */
export function icConditionTasks(
  decision: { decision: string; conditions: readonly string[] },
  existingTitles: readonly string[],
  config: IcConditionTaskConfig,
): IcConditionTask[] {
  if (decision.decision !== 'approved') return [];
  const taken = new Set(existingTitles);
  const made: IcConditionTask[] = [];
  decision.conditions.forEach((text, condition) => {
    const words = text.trim();
    const whole = `${config.titlePrefix}${words}`;
    const title =
      whole.length <= DILIGENCE_TASK_TITLE_MAX
        ? whole
        : // Never half of a two-unit character at the cut.
          `${whole.slice(0, DILIGENCE_TASK_TITLE_MAX - 3).replace(/[\uD800-\uDBFF]$/, '')}...`;
    if (words === '' || taken.has(title)) return;
    taken.add(title);
    made.push({ condition, title });
  });
  return made;
}
