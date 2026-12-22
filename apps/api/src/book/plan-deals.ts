import { D } from '@pb/calc';
import { normalizeName } from '@pb/validation';
import { DEAL_PASSED, DEAL_TAKEN, answeredStage } from '@pb/workflows';
import { fmtDate } from '../common/dates.js';
import { joinList } from '../common/format.js';
import { factNow, finding, labelOf } from './model.js';
import type { Deal, DraftRow, Facts } from './model.js';
import type { Plan } from './plan.js';

/*
 * What a row says of a deal beyond what the deal is (decision 0041, D33): who leads it, what is
 * offered, and how it ended when it was over before it was brought in. Where the pipeline holds
 * the deal, only the pipeline moves it.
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
const SHARES = ['offeredFee', 'offeredCarry', 'offeredCostShare'] as const;
/** What is said of an answer beside the answer itself. */
const OF_AN_ANSWER = ['decidedOn', 'passReason', 'askedAmount', 'receivedAmount'] as const;

export function offerIsAShare(plan: Plan, row: DraftRow): void {
  for (const field of SHARES) plan.share(row, field);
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

/** How a deal ended. It is said of one that was over before it was on record, and put right there alone. */
export function answerOfDeal(plan: Plan, row: DraftRow, deal: Deal): void {
  const given = OF_AN_ANSWER.filter((field) => (row.values[field] ?? null) !== null);
  const onRecord = deal.onRecord ? (deal.facts.outcome ?? null) : null;
  let outcome = row.values.outcome ?? null;
  if (deal.onRecord && onRecord === null) return heldByPipeline(row, deal, outcome, given);
  if (outcome === null && onRecord === null && given.includes('passReason')) {
    outcome = DEAL_PASSED;
    const message = 'A pass reason is given, so the deal is brought in as passed.';
    finding(row, 'note', 'outcome_from_reason', message, 'passReason');
  }
  if (outcome === null && onRecord !== null && plan.speaks(row, 'outcome')) {
    const message =
      'Outcome is never empty once a deal was brought in as finished, so the one on record is kept. Give another to change it.';
    finding(row, 'note', 'never_empty', message, 'outcome');
  }
  if ((outcome ?? onRecord) === null) return open(row, given);
  plan.notYet(row, 'decidedOn');
  if (outcome !== null) plan.fact(row, deal, 'outcome', { after: outcome });
  for (const field of OF_AN_ANSWER) if (plan.speaks(row, field)) plan.fact(row, deal, field);
  // What does not go with the new answer goes with the old one.
  if (onRecord !== null && outcome !== null && outcome !== onRecord)
    for (const field of outcome === DEAL_TAKEN ? ['passReason'] : ['receivedAmount'])
      if (!plan.speaks(row, field)) plan.fact(row, deal, field, { after: null });
  fitsTogether(row, deal, outcome ?? onRecord ?? '');
}

const label = (row: DraftRow, field: string): string => labelOf(row, field).toLowerCase();

/** Nobody says how it ended: it is taken in as open, and what only an answered deal has is not kept. */
function open(row: DraftRow, given: readonly string[]): void {
  if (given.length === 0) return;
  const kept = joinList(given.map((field) => `its ${label(row, field)}`));
  finding(
    row,
    'warning',
    'answer_not_kept',
    `No outcome is given, so the deal is taken in as still open, and ${kept} ${given.length === 1 ? 'is' : 'are'} not kept. Give Taken or Passed to bring it in as finished.`,
    given[0],
  );
}

/**
 * A deal the pipeline holds is answered there, and a row that says what is known of its end already
 * says nothing new. One that says otherwise is told where the deal is and what is not taken over.
 */
function heldByPipeline(
  row: DraftRow,
  deal: Deal,
  outcome: string | null,
  given: readonly string[],
): void {
  if (outcome !== null && outcome !== deal.ended?.outcome) {
    const how =
      answeredStage(outcome) === 'Passed'
        ? 'Pass it on its page: the day and the reason are kept with that step.'
        : 'Take it to its close on its page: the day is kept with that step.';
    const message = `This deal is at ${deal.stage ?? 'a stage'} here, and only the pipeline moves it. ${how}`;
    finding(row, 'warning', 'stage_not_moved', message, 'outcome');
    return;
  }
  const known: Facts = { ...deal.facts, ...deal.ended };
  const other = given.filter((field) => row.values[field] !== (known[field] ?? null));
  if (other.length === 0) return;
  const kept = joinList(other.map((field) => `its ${label(row, field)}`));
  const isKept = other.length === 1 ? 'is' : 'are';
  const message =
    deal.ended === null
      ? `This deal is still open here, so ${kept} ${isKept} not kept. It is answered on its page.`
      : `This deal was answered on its page, and what was kept there stays: ${kept} ${isKept} not taken over.`;
  finding(row, 'warning', 'answer_not_kept', message, other[0]);
}

/** The answer against the rest of what is known of it. */
function fitsTogether(row: DraftRow, deal: Deal, outcome: string): void {
  const now = (field: string): string | null => factNow(deal, field);
  const [came, decided] = [
    now('receivedDate') ?? row.values.receivedDate ?? null,
    now('decidedOn'),
  ];
  if (came !== null && decided !== null && decided < came)
    finding(
      row,
      'error',
      'decided_before',
      `The decision date (${fmtDate(decided)}) is before the day the deal came in (${fmtDate(came)}). Correct one of the two.`,
      'decidedOn',
    );
  if (decided === null)
    finding(
      row,
      'warning',
      'no_decision_date',
      'No decision date is given, so how long the answer took cannot be worked out.',
      'decidedOn',
    );
  const reason = now('passReason');
  const received = now('receivedAmount');
  if (outcome === DEAL_TAKEN && reason !== null)
    finding(
      row,
      'error',
      'reason_of_taken',
      'The deal was taken, and a pass reason is given. Take one of the two out.',
      'passReason',
    );
  if (outcome !== DEAL_PASSED) return;
  if (reason === null)
    finding(
      row,
      'warning',
      'no_pass_reason',
      'No pass reason is given. The deal is listed without one until somebody gives it.',
      'passReason',
    );
  if (received !== null && !D(received).isZero())
    finding(
      row,
      'error',
      'passed_and_received',
      'The deal was passed, and an amount received is given. Take one of the two out.',
      'receivedAmount',
    );
}
