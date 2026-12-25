import { D } from '@pb/calc';
import { normalizeName } from '@pb/validation';
import {
  DEAL_PASSED,
  DEAL_TAKEN,
  answeredStage,
  dealEntry,
  dealEntryRefusal,
  dealStageCode,
  dealStageMachine,
  dealStanding,
  isDealEntryStage,
  isLiveStage,
} from '@pb/workflows';
import type { DealStage } from '@pb/workflows';
import { fmtDate } from '../common/dates.js';
import { joinList } from '../common/format.js';
import { factNow, finding, labelOf } from './model.js';
import type { Deal, DraftRow, Facts, Text } from './model.js';
import type { Plan } from './plan.js';

/*
 * What a row says of a deal beyond what the deal is (decision 0041, D22 and D33): who leads it, what
 * is offered, at which stage it stands, and how it ended when it was over before it was brought in.
 * Where the pipeline holds the deal, only the pipeline moves it.
 */

/** What comes next and what is offered: facts like any other, by the field that gives them. */
export const DEAL_FACTS = [
  'answerBy',
  'expectedClose',
  'nextStep',
  'parkedUntil',
  'strategy',
  'roundSize',
  'offeredAmount',
  'offeredFee',
  'offeredCarry',
  'offeredCostShare',
  'termsFrom',
] as const;
/** What is said of an answer beside the answer itself. */
const OF_AN_ANSWER = ['decidedOn', 'passReason', 'askedAmount', 'receivedAmount'] as const;

/** The terms that are shares, held against what is usual where the portal knows it. */
export function offeredShares(plan: Plan, row: DraftRow): void {
  const usual = plan.input.unusualTerms;
  plan.charge(row, 'offeredFee', usual.managementFee, 'the terms');
  plan.charge(row, 'offeredCarry', usual.carriedInterest, 'the terms');
  plan.share(row, 'offeredCostShare');
}

/** A deal is led by a member of the portal: the name is looked up among them, and never made. */
export function leadOf(plan: Plan, row: DraftRow, deal: Deal): void {
  const name = row.values.owner ?? null;
  if (name === null) {
    if (!deal.onRecord || !plan.speaks(row, 'owner')) return;
    plan.fact(row, deal, 'owner');
    plan.fact(row, deal, 'ownerId', { from: 'owner', after: null, silent: true });
    return;
  }
  const wanted = normalizeName(name);
  const found = plan.input.record.people.filter((p) => normalizeName(p.name) === wanted);
  const [person] = found;
  if (person === undefined || found.length > 1) {
    const kept = deal.onRecord
      ? 'the lead on record stays'
      : 'the deal is led by whoever approves this row';
    const why =
      person === undefined
        ? `"${name}" is not a member of the portal`
        : `${found.length} members of the portal are called "${name}"`;
    const message = `${why}, so ${kept}. Name another in the deal's form.`;
    finding(row, 'warning', 'lead_unknown', message, 'owner');
    return;
  }
  plan.fact(row, deal, 'owner', { after: person.name });
  plan.fact(row, deal, 'ownerId', { from: 'owner', after: person.id, silent: true });
}

const STAGES = new Map(dealStageMachine.states.map((stage) => [dealStageCode(stage), stage]));
/** A stage as the pipeline names it: "Diligence". */
const stageOf = (code: Text): DealStage | null => STAGES.get(code ?? '') ?? null;
const label = (row: DraftRow, field: string): string => labelOf(row, field).toLowerCase();
const areKept = (row: DraftRow, fields: readonly string[], not: string): string =>
  `${joinList(fields.map((field) => `its ${label(row, field)}`))} ${fields.length === 1 ? 'is' : 'are'} ${not}`;

/**
 * Where a deal stands, by the stage and the outcome its row gives (docs/18 sections 4 and 4.5): at
 * a stage of the pipeline, or over with its answer. A deal the pipeline holds is moved there alone;
 * one that was brought in with its answer has that put right by the next row that gives another.
 */
export function standingOf(plan: Plan, row: DraftRow, deal: Deal): void {
  const outcome = row.values.outcome ?? null;
  const stage = stageOf(row.values.stage ?? null);
  const saidBy: Said['saidBy'] =
    outcome !== null
      ? 'outcome'
      : stage !== 'Passed' && (row.values.passReason ?? null) !== null
        ? 'passReason'
        : stage !== null
          ? 'stage'
          : null;
  const standing = dealStanding(stage, saidBy === 'passReason' ? DEAL_PASSED : outcome);
  if (standing === null) {
    const message = `The stage is ${stage ?? ''} and the outcome is Taken. Correct one of the two.`;
    finding(row, 'error', 'stage_against_outcome', message, 'outcome');
    return;
  }
  const said: Said = {
    stage,
    outcome,
    saidBy,
    standing,
    details: OF_AN_ANSWER.filter((field) => (row.values[field] ?? null) !== null),
  };
  if (!deal.onRecord) entersPipeline(plan, row, deal, said);
  else if ((deal.facts.outcome ?? null) === null) heldByPipeline(row, deal, said, plan.input.today);
  else answerPutRight(plan, row, deal, said);
}

/** What a row says of where a deal stands, and what follows from it. */
interface Said {
  stage: DealStage | null;
  outcome: Text;
  /** The field that says it: why a deal was passed says that it was, whatever its stage. Null: none does. */
  saidBy: 'outcome' | 'passReason' | 'stage' | null;
  standing: { stage: DealStage; outcome: Text };
  /** What is said of an answer beside the answer itself, by its field. */
  details: readonly string[];
}

/** A new deal: over with its answer, or at the stage it stands at, unless that takes a decision made here. */
function entersPipeline(plan: Plan, row: DraftRow, deal: Deal, said: Said): void {
  const { stage, saidBy } = said;
  const ended = said.standing.outcome;
  if (saidBy === 'passReason') {
    const message = 'A pass reason is given, so the deal is brought in as passed.';
    finding(row, 'note', 'outcome_from_reason', message, 'passReason');
  }
  if (ended === null) {
    if (stage !== null && !isDealEntryStage(stage))
      finding(row, 'error', 'decided_here', dealEntryRefusal(stage), 'stage');
    for (const field of ['stage', 'note']) if (plan.speaks(row, field)) plan.fact(row, deal, field);
    stillOpen(row, said, plan.input.today);
    return;
  }
  if (ended === DEAL_TAKEN && saidBy === 'stage')
    finding(
      row,
      'warning',
      'closed_is_taken',
      'Closed is read as a deal we took, and it is listed with the decisions. What we hold of it comes from Holdings and Commitments. If we passed on it, give Passed as its outcome.',
      'stage',
    );
  if (stage !== null && isLiveStage(stage))
    finding(
      row,
      'note',
      'stage_when_passed',
      `The deal was passed when it was at ${stage}. It is kept as Passed, and how far it had come is not kept.`,
      'stage',
    );
  if (plan.speaks(row, 'note')) plan.fact(row, deal, 'note');
  answered(plan, row, deal, ended);
}

/** What is said of the answer to an open deal, without the day a committee is still to meet on. */
function saidOfAnswer(row: DraftRow, details: readonly string[], today: string): readonly string[] {
  const day = row.values.decidedOn ?? null;
  if (day === null || day <= today) return details;
  const message = `${fmtDate(day)} has not come yet, so it is not kept as the decision date. The day is recorded with the decision.`;
  finding(row, 'note', 'decision_to_come', message, 'decidedOn');
  return details.filter((field) => field !== 'decidedOn');
}

/** Nobody says how it ended: it is taken in as open, and what only an answered deal has is not kept. */
function stillOpen(row: DraftRow, { standing, outcome, details }: Said, today: string): void {
  const said = saidOfAnswer(row, details, today);
  const notKept = outcome === null ? said : ['outcome', ...said];
  if (notKept.length === 0) return;
  const [why, how] =
    outcome === null
      ? [
          'No outcome is given, so the deal is taken in as still open',
          'Give Taken or Passed to bring it in as finished.',
        ]
      : [
          `The deal is at ${standing.stage} and has not closed, so it is taken in as still open`,
          'Give Closed as its stage to bring it in as finished.',
        ];
  const message = `${why}, and ${areKept(row, notKept, 'not kept')}. ${how}`;
  finding(row, 'warning', 'answer_not_kept', message, notKept[0]);
}

/** The answer of a deal that was over before it was on record, with its day, its reason and its amounts. */
function answered(plan: Plan, row: DraftRow, deal: Deal, outcome: string): void {
  const before = deal.onRecord ? (deal.facts.outcome ?? null) : null;
  const isNew = outcome !== before;
  plan.notYet(row, 'decidedOn');
  if (isNew) plan.fact(row, deal, 'outcome', { after: outcome });
  for (const field of OF_AN_ANSWER) if (plan.speaks(row, field)) plan.fact(row, deal, field);
  // What does not go with the new answer goes with the old one.
  if (isNew && before !== null)
    for (const field of outcome === DEAL_TAKEN ? ['passReason'] : ['receivedAmount'])
      if (!plan.speaks(row, field)) plan.fact(row, deal, field, { after: null });
  // Why it was passed in words of its own is a reason too, and the list has one for it.
  const { passReasonCode } = dealEntry('Passed', row.values.note ?? null);
  if (isNew && outcome === DEAL_PASSED && factNow(deal, 'passReason', row) === null)
    plan.fact(row, deal, 'passReason', { after: passReasonCode });
  fitsTogether(row, deal, outcome);
  if (isNew) saysItsGaps(row, deal, outcome);
}

/** A deal that was brought in with its answer: a row that gives another puts it right. */
function answerPutRight(plan: Plan, row: DraftRow, deal: Deal, said: Said): void {
  const onRecord = deal.facts.outcome ?? '';
  const { stage, outcome, saidBy, standing, details } = said;
  if (standing.outcome === null && saidBy !== null) {
    const field = stage === null ? 'outcome' : 'stage';
    standsElsewhere(row, answeredStage(onRecord), standing.stage, field);
    return;
  }
  if (outcome === null && plan.speaks(row, 'outcome')) {
    const message =
      'Outcome is never empty once a deal was brought in as finished, so the one on record is kept. Give another to change it.';
    finding(row, 'note', 'never_empty', message, 'outcome');
  }
  const now = standing.outcome ?? onRecord;
  if (now === onRecord) noteStays(row, deal);
  if (now !== onRecord || details.length > 0 || row.recordId !== null)
    answered(plan, row, deal, now);
}

/** The note goes with the step that brought a deal to its stage, so a later file does not change it. */
function noteStays(row: DraftRow, deal: Deal): void {
  const note = row.values.note ?? null;
  if (note === null || note === (deal.facts.note ?? null)) return;
  const message =
    'The note is not kept: it goes with the step that brought the deal to its stage, and the deal has not moved.';
  finding(row, 'note', 'note_not_taken', message, 'note');
}

/** A row that has a deal at another stage than it is at here is told where it is and what to do. */
function standsElsewhere(row: DraftRow, here: DealStage, there: DealStage, field: string): void {
  const how =
    here === 'Closed'
      ? 'A closed deal is not opened again.'
      : there === 'Passed'
        ? 'Pass it on its page: the day and the reason are kept with that step.'
        : there === 'Closed'
          ? 'Take it to its close on its page: the day is kept with that step.'
          : `If it has reached ${there}, take it there on its page.`;
  const message = `This deal is at ${here} here, and only the pipeline moves it. ${how}`;
  finding(row, 'warning', 'stage_not_moved', message, field);
}

/**
 * A deal the pipeline holds is moved and answered there, and a row that says what is known of it
 * already says nothing new.
 */
function heldByPipeline(row: DraftRow, deal: Deal, said: Said, today: string): void {
  const { saidBy, standing, details } = said;
  const here = stageOf(deal.facts.stage ?? null);
  if (here !== null && saidBy !== null && here !== standing.stage) {
    standsElsewhere(row, here, standing.stage, saidBy);
    return;
  }
  noteStays(row, deal);
  const known: Facts = { ...deal.facts, ...deal.ended };
  const given = deal.ended === null ? saidOfAnswer(row, details, today) : details;
  const other = given.filter((field) => row.values[field] !== (known[field] ?? null));
  if (other.length === 0) return;
  const message =
    deal.ended === null
      ? `This deal is still open here, so ${areKept(row, other, 'not kept')}. It is answered on its page.`
      : `This deal was answered on its page, and what was kept there stays: ${areKept(row, other, 'not taken over')}.`;
  finding(row, 'warning', 'answer_not_kept', message, other[0]);
}

/** The answer against the rest of what is known of it. */
function fitsTogether(row: DraftRow, deal: Deal, outcome: string): void {
  const now = (field: string): Text => factNow(deal, field, row);
  const came = now('receivedDate') ?? row.values.receivedDate ?? null;
  const decided = now('decidedOn');
  if (came !== null && decided !== null && decided < came)
    finding(
      row,
      'error',
      'decided_before',
      `The decision date (${fmtDate(decided)}) is before the day the deal came in (${fmtDate(came)}). Correct one of the two.`,
      'decidedOn',
    );
  if (outcome === DEAL_TAKEN && now('passReason') !== null)
    finding(
      row,
      'error',
      'reason_of_taken',
      'The deal was taken, and a pass reason is given. Take one of the two out.',
      'passReason',
    );
  const received = now('receivedAmount');
  if (outcome === DEAL_PASSED && received !== null && !D(received).isZero())
    finding(
      row,
      'error',
      'passed_and_received',
      'The deal was passed, and an amount received is given. Take one of the two out.',
      'receivedAmount',
    );
}

/** What an answer is without: a gap stays one, and the row says what it costs. */
function saysItsGaps(row: DraftRow, deal: Deal, outcome: string): void {
  if (factNow(deal, 'decidedOn', row) === null) {
    const message = 'No decision date is given, so how long the answer took cannot be worked out.';
    finding(row, 'note', 'no_decision_date', message, 'decidedOn');
  }
  if (outcome === DEAL_PASSED && factNow(deal, 'passReason', row) === null) {
    const message =
      'No pass reason is given. The deal is listed without one until somebody gives it.';
    finding(row, 'note', 'no_pass_reason', message, 'passReason');
  }
}
