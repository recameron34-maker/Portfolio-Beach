import { addDays } from '@pb/calc';
import { latestReopen } from './controls-closing.js';
import type { StageMove } from './controls-closing.js';
import { DEAL_TAKEN, hasOurAnswer, isLiveStage } from './controls-pipeline.js';
import type {
  ConflictCommand,
  ConflictState,
  DealAnswerCommand,
  DealAnswerState,
} from './machines-deal.js';

/*
 * Rules of a deal beside its stage (docs/18 section 4, decision 0041 D33), which the API and the
 * pages both follow. Pure functions: today comes from the caller, and nothing here reads a database.
 */

/* ---- What a deal is due ---- */

export interface DealDates {
  stage: string;
  stageEnteredOn: string;
  /** The day the sponsor wants our answer by. */
  answerBy: string | null;
  /** The day somebody expects it to close. */
  expectedClose: string | null;
  /** The day its closing says; null while it has none. */
  closeDate: string | null;
  /** Set aside until this day. */
  parkedUntil: string | null;
}

export interface DealDue {
  what: 'answer' | 'close' | 'look_again';
  on: string;
  state: 'overdue' | 'due_soon' | 'later';
  /** Set aside for now: nothing is asked of it before that day. */
  isParked: boolean;
}

/**
 * Whether a deal at this stage closes by the closing it has. One that was passed, or begins again at
 * an earlier stage, keeps that on record, but its date is of the round before.
 */
export const closesByClosing = (stage: string): boolean =>
  stage === 'Closing' || stage === 'Closed';

/** The day a deal closes: what its closing says, once it closes by one, else what somebody expects. */
export const closesOn = ({
  stage,
  closeDate,
  expectedClose,
}: Pick<DealDates, 'stage' | 'closeDate' | 'expectedClose'>): string | null =>
  (closesByClosing(stage) ? closeDate : null) ?? expectedClose;

/** Whether a deal that was set aside was taken up again: its day has come, and its stage has moved since. */
export const isTakenUp = (
  { parkedUntil, stageEnteredOn }: Pick<DealDates, 'parkedUntil' | 'stageEnteredOn'>,
  today: string,
): boolean => parkedUntil !== null && parkedUntil <= today && stageEnteredOn >= parkedUntil;

/**
 * What a live deal is due first, from the dates on its record; null when none asks for anything.
 * A deal that is parked asks for nothing until its day, and from then on to be looked at again,
 * until its stage has moved.
 */
export function dealDue(deal: DealDates, today: string, soonDays: number): DealDue | null {
  const { stage, answerBy, parkedUntil } = deal;
  if (!isLiveStage(stage)) return null;
  if (parkedUntil !== null && parkedUntil > today)
    return { what: 'look_again', on: parkedUntil, state: 'later', isParked: true };
  const asked: { what: DealDue['what']; on: string }[] = [];
  if (answerBy !== null && !hasOurAnswer(stage)) asked.push({ what: 'answer', on: answerBy });
  const close = closesOn(deal);
  if (close !== null) asked.push({ what: 'close', on: close });
  if (parkedUntil !== null && !isTakenUp(deal, today))
    asked.push({ what: 'look_again', on: parkedUntil });
  // Of two on one day the first asked stays first: the sort is stable.
  const first = asked.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0))[0];
  if (first === undefined) return null;
  const state =
    first.on < today
      ? ('overdue' as const)
      : first.on <= addDays(today, soonDays)
        ? ('due_soon' as const)
        : ('later' as const);
  return { ...first, state, isParked: false };
}

/** The order of a column of deals: what is due first, then the longest in its stage, then what is parked. */
export function compareDue(
  a: { name: string; daysInStage: number; due: DealDue | null },
  b: { name: string; daysInStage: number; due: DealDue | null },
): number {
  const rank = ({ due }: { due: DealDue | null }): number =>
    due === null ? 1 : due.isParked ? 2 : 0;
  const byRank = rank(a) - rank(b);
  if (byRank !== 0) return byRank;
  const [onA, onB] = [a.due?.on ?? '', b.due?.on ?? ''];
  if (onA !== onB) return onA < onB ? -1 : 1;
  return b.daysInStage - a.daysInStage || a.name.localeCompare(b.name);
}

/* ---- Is there a conflict? (docs/18 section 4.1) ---- */

export type ConflictAnswer = 'none' | 'cleared_with_conditions' | 'not_cleared';

/**
 * The look for a conflict that is in force: the last one since the deal was last reopened. A deal
 * that comes back is looked at anew, because what we hold may have changed since it was passed.
 */
export function conflictInForce<T extends { at: string }>(
  checks: readonly T[],
  history: readonly StageMove[],
): T | null {
  const since = latestReopen(history);
  return checks
    .filter((check) => since === null || check.at > since)
    .reduce<T | null>((last, check) => (last === null || check.at > last.at ? check : last), null);
}

/** The look in force as the gate reads it. */
export interface ConflictLook {
  result: ConflictAnswer;
  /** Whether it was of the company or the fund the deal names now. */
  isOfNow: boolean;
}

/** The gate of the look for a conflict as the detail shows it; the machine reads `ok`. */
export interface ConflictGate {
  /** Config says whether a look is asked for at all. */
  required: boolean;
  ok: boolean;
  /** What was said; null while nobody has said it of the deal as it is now. */
  result: ConflictAnswer | null;
}

/** Whether the next step of a deal at this stage waits for the gate: each one from Diligence on. */
export const waitsForConflict = (stage: string): boolean =>
  stage === 'Diligence' || stage === 'IC' || (hasOurAnswer(stage) && isLiveStage(stage));

/**
 * Whether a deal nobody looked at is past the question: it went to the committee by its steps
 * before anybody was asked. One that was brought in at the committee, whose last move leads from
 * no stage, took no step to it. A deal without any history is taken to have gone by its steps.
 */
function wentOnUnasked(stage: string, history: readonly StageMove[]): boolean {
  if (stage !== 'IC') return hasOurAnswer(stage);
  const last = history.reduce<StageMove | null>(
    (newest, move) => (newest === null || move.at > newest.at ? move : newest),
    null,
  );
  return last?.fromStage !== null;
}

/**
 * Whether a deal may go on by the look that is in force. A look at another company or fund is none
 * at this deal, so it is asked again, and one that is not cleared holds it wherever it stands.
 */
export function conflictGate(
  stage: string,
  last: ConflictLook | null,
  history: readonly StageMove[],
  isRequired: boolean,
): ConflictGate {
  const result = last !== null && (last.isOfNow || !isLiveStage(stage)) ? last.result : null;
  const isOpen =
    result === null ? last === null && wentOnUnasked(stage, history) : result !== 'not_cleared';
  return { required: isRequired, ok: !isRequired || isOpen, result };
}

/** A record with the name of a deal: a position, another deal, what a fund holds, a restricted name. */
export interface NamedRecord {
  entity: string;
  entityId: string;
}

/** The records whose name is the deal's now and that were not among those before: a new conflict. */
export function newNames<T extends NamedRecord>(
  matches: readonly T[],
  before: readonly NamedRecord[],
): T[] {
  const keyOf = ({ entity, entityId }: NamedRecord): string => `${entity} ${entityId}`;
  const known = new Set(before.map(keyOf));
  return matches.filter((match) => !known.has(keyOf(match)));
}

export const NEW_NAMES_REFUSAL =
  'another name on record is the same as one of this deal since you opened the page: look at it and answer again';

const CONFLICT_STATES: Record<ConflictAnswer, ConflictState> = {
  none: 'Clear',
  cleared_with_conditions: 'ClearedWithConditions',
  not_cleared: 'NotCleared',
};
const CONFLICT_COMMANDS: Record<ConflictAnswer, ConflictCommand> = {
  none: 'clear',
  cleared_with_conditions: 'clearWithConditions',
  not_cleared: 'refuse',
};

/** Where conflictCheckMachine stands for a deal at this stage, after what was said last. */
export const conflictStateOf = (stage: string, result: ConflictAnswer | null): ConflictState =>
  !isLiveStage(stage) ? 'Settled' : result === null ? 'Unchecked' : CONFLICT_STATES[result];
export const conflictCommandOf = (result: ConflictAnswer): ConflictCommand =>
  CONFLICT_COMMANDS[result];

/* ---- What a command on a deal is refused for, in the words of the API and the preview ---- */

export const BACKGROUND_TASK_REFUSAL =
  'this task closes when the outcome of its background check is recorded, or the check is cancelled (docs/18 section 4.4)';
export const NO_COMMITTEE_REFUSAL =
  'this team has no committee that votes: an approver sets who votes under Pipeline, Decisions';
export const NOT_AT_IC_REFUSAL = 'members vote while the deal is at IC (docs/18 section 4.2)';
/** A decision of a later day would stay the latest, whatever is decided after it (section 4). */
export const DECISION_TO_COME_REFUSAL =
  'A decision is recorded once it is made: this day is still to come';
export const VOTE_LATE_REFUSAL =
  'the decision is recorded: a vote after it does not count. An approver can defer it to vote again';
export const NO_MORE_CHECKS_REFUSAL = 'a deal that is closed or passed needs no more checks';
export const NO_COMPANY_REFUSAL =
  'a fund has no company to check: ask for the sponsor or one of its people';
export const NO_MORE_SPLITS_REFUSAL = 'a deal that is closed or passed is shared out no more';
export const SPLIT_WAITS_REFUSAL =
  'a split of this deal waits for an approver: it is answered or withdrawn first';
export const NOT_PASSED_REFUSAL = 'what became of a deal is recorded once we passed on it';

/* ---- A deal brought in with its answer ---- */

export const answerOf = (outcome: string | null): DealAnswerState =>
  outcome === null ? 'Open' : outcome === DEAL_TAKEN ? 'Taken' : 'Passed';
export const answerCommand = (outcome: string): DealAnswerCommand =>
  outcome === DEAL_TAKEN ? 'take' : 'pass';
/** The stage a deal stands at with its answer. */
export const answeredStage = (outcome: string): 'Closed' | 'Passed' =>
  outcome === DEAL_TAKEN ? 'Closed' : 'Passed';
