import { all, flag, notSameAs, requireReason } from './machine.js';
import type { Check, Machine, TransitionContext } from './machine.js';
import type { DealStage } from './machines.js';

/**
 * The front office records of decision 0040 (docs/18 section 25), as typed tables shared by the
 * API, the static preview and the tests. Section 25.1, the background check, is built with its
 * migration (0060); 25.2 to 25.4 join this file with their slices.
 */

// ---- 25.1 Background check (deal.background_check.state) -------------------------------------
export type BackgroundCheckState =
  | 'none'
  | 'requested'
  | 'submitted'
  | 'in_progress'
  | 'failed'
  | 'complete'
  | 'reviewed'
  | 'cancelled';

/**
 * `request`, `review`, `cancel` and `resubmit` are sent by people; `submit`, `accept`, `fail` and
 * `complete` are the provider's steps, sent by the system actor (the route's `poll` sends
 * `accept` and `complete` as the service, and the runbook `resubmit_background_check` sends
 * `resubmit`).
 */
export type BackgroundCheckCommand =
  'request' | 'submit' | 'accept' | 'fail' | 'resubmit' | 'complete' | 'review' | 'cancel';

export type BackgroundCheckSubjectKind = 'contact' | 'sponsor' | 'company';
export type BackgroundCheckOutcome = 'clear' | 'accepted_with_conditions' | 'not_accepted';

export const BACKGROUND_CHECK_OUTCOMES: readonly BackgroundCheckOutcome[] = [
  'clear',
  'accepted_with_conditions',
  'not_accepted',
];

/** The deal stages in which a check may be requested. */
export const BACKGROUND_CHECK_STAGES: readonly DealStage[] = [
  'Screening',
  'Prescreen',
  'Diligence',
  'IC',
];

/**
 * A check is open from requested to complete and closed once reviewed or cancelled (decision
 * 0040, As built, amendment 3). One open check per deal and subject: the partial unique index of
 * migration 0060 holds it too.
 */
export const BACKGROUND_CHECK_OPEN_STATES: readonly BackgroundCheckState[] = [
  'requested',
  'submitted',
  'in_progress',
  'failed',
  'complete',
];

export function isOpenBackgroundCheck(state: BackgroundCheckState): boolean {
  return BACKGROUND_CHECK_OPEN_STATES.includes(state);
}

/**
 * The workstream of a check's task. Migration 0060 keeps every other task out of it, so no task
 * typed by hand sits there under a title that could name the person checked.
 */
export const BACKGROUND_CHECK_WORKSTREAM = 'diligence_workstream.background_check';

/**
 * The title of the task a check makes names the subject's kind and never a person: every reader
 * of the deal reads its tasks (D6). Migration 0060 refuses any other title on a linked task.
 */
export const BACKGROUND_CHECK_TASK_TITLES: Readonly<Record<BackgroundCheckSubjectKind, string>> = {
  contact: 'Background check: sponsor contact',
  sponsor: 'Background check: sponsor',
  company: 'Background check: company',
};

export function backgroundCheckTaskTitle(kind: BackgroundCheckSubjectKind): string {
  return BACKGROUND_CHECK_TASK_TITLES[kind];
}

/**
 * The words a cancelled check's task is waived with. Every reader of the deal reads its tasks, so
 * the reason a person gives stays on the check (`cancel_reason`); migration 0060 refuses any other
 * waiver on a linked task.
 */
export const BACKGROUND_CHECK_CANCELLED_WAIVER = 'Background check cancelled';

/**
 * What a review does to the linked task, in the same transaction (D6, D10): done for clear and
 * accepted with conditions; open for not accepted, so the IC gate keeps counting it and only an
 * approver's override takes the deal to IC.
 */
export function backgroundCheckTaskStatusAfterReview(
  outcome: BackgroundCheckOutcome,
): 'done' | 'open' {
  return outcome === 'not_accepted' ? 'open' : 'done';
}

const stageAllowsCheck: Check = (ctx: TransitionContext) =>
  BACKGROUND_CHECK_STAGES.includes(ctx.record.dealStage as DealStage)
    ? null
    : 'a background check is requested while the deal is in Screening, Prescreen, Diligence or IC';

const noOpenCheckOnSubject: Check = (ctx: TransitionContext) =>
  ctx.record.openCheckOnSubject === false
    ? null
    : 'this subject already has an open background check on this deal';

const switchOn = flag(
  'switchOn',
  true,
  'the background check connection is switched off (adapter.background_check)',
);

const outcomeGiven: Check = (ctx: TransitionContext) =>
  BACKGROUND_CHECK_OUTCOMES.includes(ctx.record.outcome as BackgroundCheckOutcome)
    ? null
    : 'a review sets the outcome: clear, accepted with conditions or not accepted';

const reasonUnlessClear: Check = (ctx: TransitionContext) =>
  ctx.record.outcome === 'clear' ? null : requireReason(ctx);

/**
 * deal.background_check (docs/18 section 25.1, decision 0040 D6 to D10). `none` is the check
 * before its row exists (the table's "(none)"). The record a precondition reads is built by the
 * caller: `dealStage`, `subjectValid` (the subject is a contact of the deal's sponsor, the
 * sponsor, or its company once linked and never on a fund commitment), `openCheckOnSubject`,
 * `switchOn`, `resultWritten`, `outcome` (the one a review sets) and `requestedBy`.
 */
export const backgroundCheckMachine: Machine<BackgroundCheckState, BackgroundCheckCommand> = {
  name: 'background_check',
  states: [
    'none',
    'requested',
    'submitted',
    'in_progress',
    'failed',
    'complete',
    'reviewed',
    'cancelled',
  ],
  commands: ['request', 'submit', 'accept', 'fail', 'resubmit', 'complete', 'review', 'cancel'],
  initial: 'none',
  terminal: ['reviewed', 'cancelled'],
  transitions: [
    {
      from: 'none',
      to: 'requested',
      command: 'request',
      roles: ['deal_team', 'approver'],
      precondition: all(
        stageAllowsCheck,
        flag(
          'subjectValid',
          true,
          'the subject is not a contact, the sponsor or the company of this deal',
        ),
        noOpenCheckOnSubject,
      ),
      note: 'Makes one required diligence task, titled by the kind of subject only.',
    },
    {
      from: 'requested',
      to: 'submitted',
      command: 'submit',
      roles: ['service'],
      precondition: switchOn,
    },
    { from: 'submitted', to: 'in_progress', command: 'accept', roles: ['service'] },
    { from: 'submitted', to: 'failed', command: 'fail', roles: ['service'] },
    { from: 'in_progress', to: 'failed', command: 'fail', roles: ['service'] },
    {
      from: 'failed',
      to: 'submitted',
      command: 'resubmit',
      roles: ['deal_team', 'approver', 'service'],
      precondition: switchOn,
    },
    {
      from: 'in_progress',
      to: 'complete',
      command: 'complete',
      roles: ['service'],
      precondition: flag('resultWritten', true, 'the result is written in the same step'),
    },
    {
      from: 'complete',
      to: 'reviewed',
      command: 'review',
      roles: ['approver'],
      precondition: all(
        outcomeGiven,
        reasonUnlessClear,
        notSameAs('requestedBy', 'the person who requested a check does not review it'),
      ),
      note: 'A reason other than for clear is written first, for approvers and auditors only. Clear or accepted with conditions marks the task done; not accepted leaves it open.',
    },
    ...(['requested', 'submitted', 'in_progress', 'failed'] as const).map((from) => ({
      from,
      to: 'cancelled' as const,
      command: 'cancel' as const,
      roles: ['deal_team', 'approver'],
      precondition: requireReason,
      note: 'The reason stays on the check; the task is waived as "Background check cancelled".',
    })),
  ],
};
