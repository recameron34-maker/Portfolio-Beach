import type { Check, Machine, Transition, TransitionContext } from './machine.js';
import { all, flag, isAmong, notAmong, notSameAs, requireReason } from './machine.js';
import { disclosureClashRefusal } from './controls-disclosure.js';
import {
  joinWords,
  OVERRIDE_PACKAGE_STATES,
  overrideSinceGenerationRefusal,
} from './controls-override.js';
import { sameFigure, statisticExpired } from './controls-statistic.js';
import {
  backgroundCheckMachine,
  conflictCheckMachine,
  dealAnswerMachine,
  splitMachine,
  voteRoundMachine,
} from './machines-deal.js';

// ---- 1. Valuation (docs/18 section 1) --------------------------------------------------------
export type ValuationState = 'Draft' | 'OpsPrepared' | 'DealTeamApproved' | 'Locked' | 'Reopened';
export type ValuationCommand = 'prepare' | 'sendBack' | 'dealTeamApprove' | 'lock' | 'reopen';

const notPreparer = notSameAs(
  'preparedBy',
  'the preparer cannot approve their own valuation (SEC-5.6)',
);

/**
 * A version that carries a suggested mark (section 14) names its source reviewers: whoever
 * approved a run behind a suggestion accepted onto it, and whoever typed one of its figures. None
 * of them takes either approval of the valuation, so the figures and the mark are never judged by
 * the same person. The record key sourceReviewers is the union over every Accepted suggestion
 * whose valuation is a version of the same investment and quarter (a reopen copies the mark to
 * the next version, and the rule follows the mark); a version with none bars nobody.
 */
const notSourceReviewer = notAmong(
  'sourceReviewers',
  'whoever approved or typed a figure behind the suggestion on this valuation cannot approve the valuation (SEC-5.6)',
);

/**
 * The states in which a version is still on its way to Locked: someone still has to prepare,
 * approve or lock it. One chain per investment and quarter is in flight at a time. Named once,
 * for the API, the pages and the static preview.
 */
export const VALUATION_IN_FLIGHT_STATES: readonly ValuationState[] = [
  'Draft',
  'OpsPrepared',
  'DealTeamApproved',
];

export const valuationMachine: Machine<ValuationState, ValuationCommand> = {
  name: 'valuation',
  states: ['Draft', 'OpsPrepared', 'DealTeamApproved', 'Locked', 'Reopened'],
  commands: ['prepare', 'sendBack', 'dealTeamApprove', 'lock', 'reopen'],
  initial: 'Draft',
  terminal: ['Reopened'],
  transitions: [
    {
      from: 'Draft',
      to: 'OpsPrepared',
      command: 'prepare',
      roles: ['operations'],
      precondition: all(
        flag('inputsComplete', true, 'inputs are incomplete'),
        flag('validationPassed', true, 'validation has not passed'),
      ),
    },
    {
      from: 'OpsPrepared',
      to: 'Draft',
      command: 'sendBack',
      roles: ['operations', 'deal_team'],
      precondition: requireReason,
    },
    {
      from: 'OpsPrepared',
      to: 'DealTeamApproved',
      command: 'dealTeamApprove',
      roles: ['deal_team'],
      precondition: all(notPreparer, notSourceReviewer),
    },
    {
      from: 'DealTeamApproved',
      to: 'Locked',
      command: 'lock',
      roles: ['approver'],
      precondition: all(notPreparer, notSourceReviewer, (ctx) =>
        typeof ctx.record.lockHash === 'string' && ctx.record.lockHash.length > 0
          ? null
          : 'lock hash must be computed over inputs and value',
      ),
      note: 'Reports read Locked only; one Locked version per investment and period.',
    },
    {
      from: 'Locked',
      to: 'Reopened',
      command: 'reopen',
      roles: ['operations', 'approver'],
      precondition: requireReason,
      note: 'Creates a new Draft version and alerts prior approvers.',
    },
  ],
};

// ---- 1b. A value others state (docs/18 section 1, decision 0041 D9) ---------------------------
export type StatedValueState = 'Stated' | 'Locked';
export type StatedValueCommand = 'record' | 'replace';

/** What both steps check last: where the value comes from, that nobody is preparing one, and the seal. */
const sealable: readonly Check[] = [
  flag('sourceNamed', true, 'a value others state names where it comes from'),
  flag(
    'versionInProgress',
    false,
    'a valuation for this date is being prepared: finish it, or take the value into it there',
  ),
  (ctx) =>
    typeof ctx.record.lockHash === 'string' && ctx.record.lockHash.length > 0
      ? null
      : 'lock hash must be computed over inputs and value',
];

/**
 * A value a manager, an administrator or the team's own schedule states for a date, taken in with
 * the record that carries it and approved with it. It is one version of mon.valuation, written
 * Locked: nobody here prepared it, so it names no preparer, and its approver and its source stand
 * on it. A machine of its own, because the valuation machine is the team's own work on a mark
 * (prepared, approved twice) and its pages offer every step that machine has.
 *
 * Over a value already locked there is one way, `replace`, and it is an approver's: the version
 * on record is reopened by the valuation machine, with the same reason, in the same write.
 */
export const statedValueMachine: Machine<StatedValueState, StatedValueCommand> = {
  name: 'stated value',
  states: ['Stated', 'Locked'],
  commands: ['record', 'replace'],
  initial: 'Stated',
  terminal: ['Locked'],
  transitions: [
    {
      from: 'Stated',
      to: 'Locked',
      command: 'record',
      roles: ['operations', 'deal_team', 'approver'],
      precondition: all(
        flag(
          'valueLocked',
          false,
          'a value is already locked for this date: changing it takes an approver and a reason',
        ),
        ...sealable,
      ),
      note: 'The first value for its date. It names its source and its approver, and no preparer.',
    },
    {
      from: 'Stated',
      to: 'Locked',
      command: 'replace',
      roles: ['approver'],
      precondition: all(
        requireReason,
        flag(
          'lockedVersionReopened',
          true,
          'the locked version is reopened before another takes its place',
        ),
        ...sealable,
      ),
      note: 'The version it replaces stays on record, reopened with the same reason.',
    },
  ],
};

// ---- 2. Staging records (docs/18 section 2) --------------------------------------------------
export type StagingState = 'new' | 'validated' | 'flagged' | 'approved' | 'rejected' | 'promoted';
export type StagingCommand =
  'validate' | 'flag' | 'revalidate' | 'reject' | 'withdraw' | 'approve' | 'promote';

/**
 * A flagged row reads well once it is put right itself; a row of the book also once it is compared
 * again and the record has what the row lacked (decision 0041).
 */
const rowIsSettled: Check = (ctx) =>
  ctx.record.edited === true || ctx.record.comparedAgain === true
    ? null
    : 'a flagged row must be edited before revalidation';

/** A row that still waits when its file is taken back, or when a newer reading takes its place. */
const goesWithItsFile = (
  from: readonly StagingState[],
): Transition<StagingState, StagingCommand>[] =>
  from.map((state) => ({
    from: state,
    to: 'rejected',
    command: 'withdraw',
    roles: ['service'],
    precondition: requireReason,
    note: 'A step of the system, with the reason the file has (section 28).',
  }));

export const stagingMachine: Machine<StagingState, StagingCommand> = {
  name: 'staging',
  states: ['new', 'validated', 'flagged', 'approved', 'rejected', 'promoted'],
  commands: ['validate', 'flag', 'revalidate', 'reject', 'withdraw', 'approve', 'promote'],
  initial: 'new',
  terminal: ['rejected', 'promoted'],
  transitions: [
    { from: 'new', to: 'validated', command: 'validate', roles: ['service', 'operations'] },
    { from: 'new', to: 'flagged', command: 'flag', roles: ['service', 'operations'] },
    {
      from: 'flagged',
      to: 'validated',
      command: 'revalidate',
      roles: ['operations'],
      precondition: rowIsSettled,
    },
    {
      from: 'flagged',
      to: 'rejected',
      command: 'reject',
      roles: ['operations'],
      precondition: requireReason,
    },
    ...goesWithItsFile(['flagged', 'validated']),
    {
      from: 'validated',
      to: 'approved',
      command: 'approve',
      roles: ['operations', 'deal_team', 'approver'],
    },
    {
      from: 'validated',
      to: 'rejected',
      command: 'reject',
      roles: ['operations', 'deal_team', 'approver'],
      precondition: requireReason,
      note: 'A row that reads well and is not wanted.',
    },
    {
      from: 'approved',
      to: 'promoted',
      command: 'promote',
      roles: ['service'],
      note: 'Single transaction with an audit event.',
    },
  ],
};

// ---- 3. Capital notice and funding (docs/18 section 3) ---------------------------------------
export type CapitalNoticeState =
  | 'Received'
  | 'Extracted'
  | 'Reviewed'
  | 'TicketDrafted'
  | 'TicketApproved'
  | 'Funded'
  | 'Reconciled';
export type CapitalNoticeCommand =
  | 'extract'
  | 'review'
  | 'draftTicket'
  | 'approveTicket'
  | 'wireChanged'
  | 'confirmFunding'
  | 'reconcile'
  | 'settle'
  | 'reopen';

/**
 * What a notice says is read from its document. One from the team's own file or a form names no
 * document: it was read in the row a person approved (decision 0041, D6), which only the approval
 * itself says of the notice it opens.
 */
const noticeIsRead: Check = (ctx) =>
  ctx.record.documentIndexed === true || ctx.record.rowApproved === true
    ? null
    : 'the notice document must be indexed first';

/**
 * The payment left through somebody else's bank or administrator, and the record of it is what says
 * so (decision 0041, D14; which cash flow answers a notice is controls-settlement.ts). It is asked
 * before the ticket is approved: from there on our own release is under way, and settling a notice
 * releases nothing (SEC-12.2 and SEC-12.3 stand as they are).
 */
const PAYMENT_ON_RECORD = flag(
  'paymentOnRecord',
  true,
  'no payment on record answers this notice: it takes an approved cash flow of the same investment or commitment, the same way, for the whole amount',
);
const settles = (
  from: CapitalNoticeState,
): Transition<CapitalNoticeState, CapitalNoticeCommand> => ({
  from,
  to: 'Reconciled',
  command: 'settle',
  roles: ['service', 'operations'],
  precondition: PAYMENT_ON_RECORD,
  note: 'Its payment is on record. A drafted ticket is withdrawn, and no money is released.',
});

export const capitalNoticeMachine: Machine<CapitalNoticeState, CapitalNoticeCommand> = {
  name: 'capital_notice',
  states: [
    'Received',
    'Extracted',
    'Reviewed',
    'TicketDrafted',
    'TicketApproved',
    'Funded',
    'Reconciled',
  ],
  commands: [
    'extract',
    'review',
    'draftTicket',
    'approveTicket',
    'wireChanged',
    'confirmFunding',
    'reconcile',
    'settle',
    'reopen',
  ],
  initial: 'Received',
  terminal: [],
  transitions: [
    {
      from: 'Received',
      to: 'Extracted',
      command: 'extract',
      roles: ['service'],
      precondition: noticeIsRead,
    },
    {
      from: 'Extracted',
      to: 'Reviewed',
      command: 'review',
      roles: ['operations'],
      precondition: flag(
        'bankFieldsExtracted',
        false,
        'bank fields are never taken from extraction (SEC-12.1)',
      ),
    },
    { from: 'Reviewed', to: 'TicketDrafted', command: 'draftTicket', roles: ['operations'] },
    {
      from: 'TicketDrafted',
      to: 'TicketApproved',
      command: 'approveTicket',
      roles: ['approver', 'operations'],
      precondition: all(
        flag('ticketExists', true, 'no trade ticket is drafted'),
        notSameAs('ticketPreparedBy', 'the ticket preparer cannot approve it (SEC-12.3)'),
        flag('wireVerified', true, 'the wire instruction is not verified (SEC-12.2)'),
        flag(
          'wireChangedWithinHold',
          false,
          'the wire instruction changed recently and needs a second approval (SEC-12.3)',
        ),
        // A change verified inside the hold window: its proposer and the person whose callback
        // verified it are the first two people, the release takes a third. Both keys are null
        // when the active instruction was proposed before the window.
        notSameAs(
          'wireProposedByWithinHold',
          'the wire instruction changed recently: the person who proposed the change cannot approve the release, a third person must (SEC-12.3)',
        ),
        notSameAs(
          'wireVerifiedByWithinHold',
          'the wire instruction changed recently: the person who verified the change cannot approve the release, a third person must (SEC-12.3)',
        ),
      ),
    },
    {
      from: 'TicketApproved',
      to: 'TicketDrafted',
      command: 'wireChanged',
      roles: ['service', 'operations'],
      note: 'Any wire change returns the ticket to draft and requires callback verification.',
    },
    {
      from: 'TicketApproved',
      to: 'Funded',
      command: 'confirmFunding',
      roles: ['operations'],
      precondition: flag('ticketApproved', true, 'the ticket is not approved'),
    },
    {
      from: 'Funded',
      to: 'Reconciled',
      command: 'reconcile',
      roles: ['service', 'operations'],
      note: 'Cash Flow row promoted; unfunded recalculated.',
    },
    settles('Received'),
    settles('Extracted'),
    settles('Reviewed'),
    settles('TicketDrafted'),
    {
      // One of the two records was wrong, so a person looks at the notice again: it goes back to
      // before its review, wherever it was settled from, and its own form can still put it right.
      from: 'Reconciled',
      to: 'Extracted',
      command: 'reopen',
      roles: ['service', 'operations'],
      precondition: all(
        flag(
          'fundedHere',
          false,
          'this notice was funded through its trade ticket, so it stays reconciled',
        ),
        requireReason,
      ),
      note: 'Its payment was corrected and answers it no more, or was not its payment. It is reviewed again.',
    },
  ],
};

// ---- 4. Deal stage (docs/18 section 4) -------------------------------------------------------
export type DealStage =
  | 'Sourced'
  | 'Screening'
  | 'Prescreen'
  | 'Diligence'
  | 'IC'
  | 'Approved'
  | 'Closing'
  | 'Closed'
  | 'Passed';
export type DealCommand = 'advance' | 'pass' | 'reopen';

/** The stages a deal may enter the pipeline at, in pipeline order: none that rests on a decision made here. */
export const DEAL_ENTRY_STAGES = [
  'Sourced',
  'Screening',
  'Prescreen',
  'Diligence',
  'IC',
  'Passed',
] as const satisfies readonly DealStage[];
export type DealEntryStage = (typeof DEAL_ENTRY_STAGES)[number];

const requirePassReason = (ctx: TransitionContext): string | null =>
  typeof ctx.record.passReasonCode === 'string' && ctx.record.passReasonCode.length > 0
    ? null
    : 'a pass reason code is required';

const diligenceGate = (ctx: TransitionContext): string | null => {
  if (ctx.record.requiredTasksDone === true) return null;
  if (
    ctx.actorRoles.includes('approver') &&
    ctx.reason !== undefined &&
    ctx.reason.trim().length > 0
  )
    return null;
  return 'required diligence tasks are open; an Approver may override with a reason';
};

/**
 * It stands before each step from Diligence to the close, after what the step asks of its own. No
 * role goes past it with a reason: an approver who does not lead the deal can say in the same
 * minute what it asks for (section 4.1).
 */
const conflictGate = flag(
  'conflictCleared',
  true,
  'somebody other than the deal lead records first that there is no conflict, or one that is cleared',
);

export const dealStageMachine: Machine<DealStage, DealCommand> = {
  name: 'deal_stage',
  states: [
    'Sourced',
    'Screening',
    'Prescreen',
    'Diligence',
    'IC',
    'Approved',
    'Closing',
    'Closed',
    'Passed',
  ],
  commands: ['advance', 'pass', 'reopen'],
  initial: 'Sourced',
  entries: DEAL_ENTRY_STAGES,
  terminal: ['Closed'],
  transitions: [
    { from: 'Sourced', to: 'Screening', command: 'advance', roles: ['deal_team'] },
    { from: 'Screening', to: 'Prescreen', command: 'advance', roles: ['deal_team'] },
    { from: 'Prescreen', to: 'Diligence', command: 'advance', roles: ['deal_team'] },
    {
      from: 'Diligence',
      to: 'IC',
      command: 'advance',
      roles: ['deal_team', 'approver'],
      precondition: all(diligenceGate, conflictGate),
    },
    {
      from: 'IC',
      to: 'Approved',
      command: 'advance',
      roles: ['approver'],
      precondition: all(
        flag('icDecisionRecorded', true, 'an IC decision record is required'),
        conflictGate,
      ),
    },
    {
      from: 'Approved',
      to: 'Closing',
      command: 'advance',
      roles: ['deal_team', 'operations'],
      precondition: all(
        flag(
          'closingRecordReady',
          true,
          'a close date and commitment are required to open closing',
        ),
        conflictGate,
      ),
      note: 'Opens the closing record (section 12) with the close date and commitment given.',
    },
    {
      from: 'Closing',
      to: 'Closed',
      command: 'advance',
      roles: ['operations'],
      precondition: all(
        flag('closingChecklistComplete', true, 'the closing checklist is incomplete'),
        flag('allocationTiedOut', true, 'allocations do not tie to the closing commitment (M22)'),
        conflictGate,
      ),
    },
    ...(
      ['Sourced', 'Screening', 'Prescreen', 'Diligence', 'IC', 'Approved', 'Closing'] as const
    ).map((from) => ({
      from,
      to: 'Passed' as const,
      command: 'pass' as const,
      roles: ['deal_team', 'approver'],
      precondition: requirePassReason,
    })),
    {
      from: 'Passed',
      to: 'Screening',
      command: 'reopen',
      roles: ['deal_team'],
      precondition: requireReason,
    },
  ],
};

// ---- 5. Reporting package (docs/18 section 5) ------------------------------------------------
export type ReportingPackageState =
  'Draft' | 'Generated' | 'QAFailed' | 'QAPassed' | 'InReview' | 'Approved' | 'Released';
export type ReportingPackageCommand =
  | 'generate'
  | 'qaFail'
  | 'qaPass'
  | 'regenerate'
  | 'overrideQa'
  | 'submit'
  | 'approve'
  | 'release'
  | 'sendBack';

/*
 * Segregation of duties on a package (SEC-5.6). Its figures are the reading of whoever generated
 * it, so preparing a package is starting it or running any of its generations: none of those
 * people overrides its failed checks or approves it. Whoever submitted it for review does not
 * approve it either, so the hand-over to review is always between two people. The record names
 * them: preparedBy, generatedBy (everyone who ran a generation) and submittedBy
 * (packageCommandRecord in controls-package.ts builds it for the API and the static preview).
 * Setting or withdrawing an override of the package prepares it as well (overriddenBy, decision
 * 0031 D23), and an override takes effect at the next generation, so while one is newer than the
 * latest generation (overriddenSinceGeneration, the elements by id) the failed checks are not
 * overridden and the package is not submitted: it is generated again first.
 */
const notPackageStarter = (action: string): Check =>
  notSameAs('preparedBy', `the package preparer cannot ${action} (SEC-5.6)`);
const notPackageGenerator = (action: string): Check =>
  notAmong('generatedBy', `whoever ran a generation of the package cannot ${action} (SEC-5.6)`);
const notPackageSubmitter = notSameAs(
  'submittedBy',
  'whoever submitted the package for review cannot approve it (SEC-5.6)',
);
const notPackageOverrider = (action: string): Check =>
  notAmong(
    'overriddenBy',
    `whoever set or withdrew an override of the package cannot ${action} (SEC-5.6)`,
  );
/** The company of each position a record names (positionNames, pairs of number and company), by number. */
function positionNamesOf(value: unknown): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  if (!Array.isArray(value)) return names;
  for (const pair of value as unknown[]) {
    if (!Array.isArray(pair)) continue;
    const [ref, name] = pair as unknown[];
    if (typeof ref === 'string' && typeof name === 'string') names.set(ref, name);
  }
  return names;
}

/**
 * No override is newer than the latest generation; a record that names no list holds none. The
 * refusal is overrideSinceGenerationRefusal, which the package page words the same way beside
 * the step it does not offer: it names each box by its position, with the company where the
 * record gives it (positionNames), and says who generates the package again.
 */
const noOverrideSinceGeneration =
  (step: 'overrideQa' | 'submit'): Check =>
  (ctx) => {
    const listed = ctx.record.overriddenSinceGeneration;
    if (listed === undefined || listed === null) return null;
    if (!Array.isArray(listed))
      return "the record's overriddenSinceGeneration must be a list of elements";
    if (listed.length === 0) return null;
    const names = positionNamesOf(ctx.record.positionNames);
    return overrideSinceGenerationRefusal(listed.map(String), step, (ref) => names.get(ref));
  };

/**
 * Every position or no package (decision 0031 S11). A generation builds the content from what
 * its preparer reads, so a preparer outside a deal wall would leave the walled positions of the
 * client out of the package and nobody would know. The record says whether the preparer reads
 * every position of the client entered by the period end, sold since or not (readsEveryPosition, which
 * packageCommandRecord in controls-package.ts works out from the preparer's own read and the
 * count on record, which the API knows only when pb.client_position_counts answers that the two
 * are equal); a record that does not say so is refused, so the control never passes by default.
 * The sentence names no position, company, deal or wall, and gives no count.
 */
export const PACKAGE_POSITIONS_UNREAD =
  "Some of this client's positions are behind a deal wall you are not on. The package must be prepared by someone who can read every one of them (a member of each wall on them).";
const readsEveryPosition = flag('readsEveryPosition', true, PACKAGE_POSITIONS_UNREAD);

/**
 * The true last release or no package (decision 0031, "Amended: S11, the prior release"). A
 * package ties each begin NAV to the last package released to its client on its basis for an
 * earlier quarter (docs/08 section 7, QA-TIE-01), and it reads the releases as its preparer
 * does. A preparer outside the wall of a position that release holds does not read it, so the
 * package would tie to an older release, or state that none was released, and nobody would
 * know: the walled position may have left the book since, so every position can be read and the
 * release still not. The record says whether the last release on record is the last release the
 * preparer reads (readsPriorRelease, which packageCommandRecord in controls-package.ts works out
 * from the two picks); a record that does not say so is refused, so the control never passes by
 * default. The sentence names no position, company, deal, wall, quarter or version.
 */
export const PACKAGE_PRIOR_RELEASE_UNREAD =
  'The package last released to this client on this basis, for an earlier quarter, holds a position behind a deal wall you are not on. This package ties to that release, so it must be prepared by someone who can read it (a member of each wall on its positions).';
const readsPriorRelease = flag('readsPriorRelease', true, PACKAGE_PRIOR_RELEASE_UNREAD);
/** What a generation asks of its preparer's read: every position first, then the last release. */
const readsTheWholeRecord = all(readsEveryPosition, readsPriorRelease);

export const reportingPackageMachine: Machine<ReportingPackageState, ReportingPackageCommand> = {
  name: 'reporting_package',
  states: ['Draft', 'Generated', 'QAFailed', 'QAPassed', 'InReview', 'Approved', 'Released'],
  commands: [
    'generate',
    'qaFail',
    'qaPass',
    'regenerate',
    'overrideQa',
    'submit',
    'approve',
    'release',
    'sendBack',
  ],
  initial: 'Draft',
  terminal: ['Released'],
  transitions: [
    {
      from: 'Draft',
      to: 'Generated',
      command: 'generate',
      roles: ['investor_relations', 'service'],
      precondition: readsTheWholeRecord,
    },
    { from: 'Generated', to: 'QAFailed', command: 'qaFail', roles: ['service'] },
    { from: 'Generated', to: 'QAPassed', command: 'qaPass', roles: ['service'] },
    {
      from: 'QAFailed',
      to: 'Generated',
      command: 'regenerate',
      roles: ['investor_relations', 'service'],
      precondition: readsTheWholeRecord,
    },
    {
      from: 'QAFailed',
      to: 'QAPassed',
      command: 'overrideQa',
      roles: ['approver'],
      precondition: all(
        notPackageStarter('override its failed checks'),
        notPackageGenerator('override its failed checks'),
        notPackageOverrider('override its failed checks'),
        noOverrideSinceGeneration('overrideQa'),
        requireReason,
      ),
      note: 'Audited override of a failed QA check, never by someone who prepared the package.',
    },
    {
      from: 'QAPassed',
      to: 'InReview',
      command: 'submit',
      roles: ['investor_relations'],
      precondition: noOverrideSinceGeneration('submit'),
    },
    {
      from: 'InReview',
      to: 'Approved',
      command: 'approve',
      roles: ['approver'],
      precondition: all(
        notPackageStarter('approve it'),
        notPackageGenerator('approve it'),
        notPackageOverrider('approve it'),
        notPackageSubmitter,
      ),
    },
    {
      from: 'Approved',
      to: 'Released',
      command: 'release',
      roles: ['investor_relations', 'operations'],
      note: 'Released is immutable; corrections create a new version.',
    },
    // The way back (D18): a package found wrong returns to Draft with a reason. The submitter,
    // the reviewer, the approval time and the content hash are cleared; a kept file stays as a
    // record and is no longer listed or served. Who started or generated it still never
    // approves it, so sending back takes no second person.
    {
      from: 'QAPassed',
      to: 'Draft',
      command: 'sendBack',
      roles: ['investor_relations', 'approver'],
      precondition: requireReason,
    },
    {
      from: 'InReview',
      to: 'Draft',
      command: 'sendBack',
      roles: ['approver'],
      precondition: requireReason,
    },
    {
      from: 'Approved',
      to: 'Draft',
      command: 'sendBack',
      roles: ['approver'],
      precondition: requireReason,
      note: 'The kept files stay as records and are no longer listed or served.',
    },
  ],
};

// ---- 6. Document classification (docs/18 section 6) ------------------------------------------
export type DocumentState = 'Received' | 'Classified' | 'NeedsReview' | 'Duplicate';
export type DocumentCommand = 'autoClassify' | 'flagForReview' | 'classify' | 'markDuplicate';

export const documentClassificationMachine: Machine<DocumentState, DocumentCommand> = {
  name: 'document_classification',
  states: ['Received', 'Classified', 'NeedsReview', 'Duplicate'],
  commands: ['autoClassify', 'flagForReview', 'classify', 'markDuplicate'],
  initial: 'Received',
  terminal: ['Classified', 'Duplicate'],
  transitions: [
    {
      from: 'Received',
      to: 'Classified',
      command: 'autoClassify',
      roles: ['service'],
      precondition: flag(
        'confidenceAboveThreshold',
        true,
        'classifier confidence is below the threshold',
      ),
    },
    { from: 'Received', to: 'NeedsReview', command: 'flagForReview', roles: ['service'] },
    {
      from: 'Received',
      to: 'Duplicate',
      command: 'markDuplicate',
      roles: ['service'],
      precondition: flag(
        'sameHashAsExisting',
        true,
        'only a matching content hash marks a duplicate',
      ),
    },
    {
      from: 'NeedsReview',
      to: 'Classified',
      command: 'classify',
      roles: ['deal_team', 'operations'],
    },
  ],
};

// ---- 7. Extraction run (docs/18 section 7) ---------------------------------------------------
export type ExtractionState = 'Queued' | 'Running' | 'Succeeded' | 'Failed' | 'NeedsRetry';
export type ExtractionCommand = 'start' | 'succeed' | 'fail' | 'scheduleRetry' | 'retry';

const retryBudget = (ctx: TransitionContext): string | null => {
  const schemaRetries = Number(ctx.record.schemaRetries ?? 0);
  const transientRetries = Number(ctx.record.transientRetries ?? 0);
  if (ctx.record.lastErrorKind === 'schema' && schemaRetries >= 1)
    return 'schema failures retry once, then flag';
  if (ctx.record.lastErrorKind === 'transient' && transientRetries >= 3)
    return 'transient failures retry three times, then fail';
  return null;
};

export const extractionRunMachine: Machine<ExtractionState, ExtractionCommand> = {
  name: 'extraction_run',
  states: ['Queued', 'Running', 'Succeeded', 'Failed', 'NeedsRetry'],
  commands: ['start', 'succeed', 'fail', 'scheduleRetry', 'retry'],
  initial: 'Queued',
  terminal: ['Succeeded', 'Failed'],
  transitions: [
    { from: 'Queued', to: 'Running', command: 'start', roles: ['service'] },
    { from: 'Running', to: 'Succeeded', command: 'succeed', roles: ['service'] },
    {
      from: 'Running',
      to: 'Failed',
      command: 'fail',
      roles: ['service'],
      note: 'Surfaced as a Data Exception.',
    },
    {
      from: 'Running',
      to: 'NeedsRetry',
      command: 'scheduleRetry',
      roles: ['service'],
      precondition: retryBudget,
      note: 'A schema failure retries once and a transient one three times; after that the run fails.',
    },
    { from: 'NeedsRetry', to: 'Running', command: 'retry', roles: ['service'] },
  ],
};

// ---- 8. Deal change request (docs/18 section 8) ----------------------------------------------
export type ChangeRequestState = 'Submitted' | 'Routed' | 'InProgress' | 'Applied' | 'Rejected';
export type ChangeRequestCommand = 'route' | 'start' | 'apply' | 'reject';

export const dealChangeRequestMachine: Machine<ChangeRequestState, ChangeRequestCommand> = {
  name: 'deal_change_request',
  states: ['Submitted', 'Routed', 'InProgress', 'Applied', 'Rejected'],
  commands: ['route', 'start', 'apply', 'reject'],
  initial: 'Submitted',
  terminal: ['Applied', 'Rejected'],
  transitions: [
    { from: 'Submitted', to: 'Routed', command: 'route', roles: ['deal_team', 'service'] },
    { from: 'Routed', to: 'InProgress', command: 'start', roles: ['operations'] },
    {
      from: 'Routed',
      to: 'Rejected',
      command: 'reject',
      roles: ['operations'],
      precondition: requireReason,
    },
    {
      from: 'InProgress',
      to: 'Applied',
      command: 'apply',
      roles: ['operations'],
      precondition: (ctx) =>
        typeof ctx.record.appliedPeriod === 'string' ? null : 'the applied-in period is required',
    },
    {
      from: 'InProgress',
      to: 'Rejected',
      command: 'reject',
      roles: ['operations'],
      precondition: requireReason,
    },
  ],
};

// ---- 9. Data exception (docs/18 section 9) --------------------------------------------------
export type ExceptionState = 'open' | 'acknowledged' | 'resolved' | 'wont_fix';
export type ExceptionCommand = 'acknowledge' | 'resolve' | 'wont_fix';

/**
 * ops.data_exception.state. Operations owns the queue: an exception is acknowledged while someone
 * works it, then resolved (the record or the source was fixed) or closed as wont_fix, each with a
 * reason on record. Setting the external ticket is not a transition and goes through no command
 * here. Resolved and wont_fix are terminal: a problem that comes back opens a new exception.
 */
export const exceptionMachine: Machine<ExceptionState, ExceptionCommand> = {
  name: 'data_exception',
  states: ['open', 'acknowledged', 'resolved', 'wont_fix'],
  commands: ['acknowledge', 'resolve', 'wont_fix'],
  initial: 'open',
  terminal: ['resolved', 'wont_fix'],
  transitions: [
    { from: 'open', to: 'acknowledged', command: 'acknowledge', roles: ['operations'] },
    {
      from: 'open',
      to: 'resolved',
      command: 'resolve',
      roles: ['operations'],
      precondition: requireReason,
    },
    {
      from: 'acknowledged',
      to: 'resolved',
      command: 'resolve',
      roles: ['operations'],
      precondition: requireReason,
    },
    {
      from: 'open',
      to: 'wont_fix',
      command: 'wont_fix',
      roles: ['operations'],
      precondition: requireReason,
      note: 'The difference stays as it is; the reason is the record of why.',
    },
    {
      from: 'acknowledged',
      to: 'wont_fix',
      command: 'wont_fix',
      roles: ['operations'],
      precondition: requireReason,
      note: 'The difference stays as it is; the reason is the record of why.',
    },
  ],
};

// ---- 11. Wire instruction (docs/18 section 11, SEC-12.2) -------------------------------------
export type WireInstructionState = 'Proposed' | 'Verified' | 'Rejected' | 'Superseded';
export type WireInstructionCommand = 'verify' | 'reject' | 'supersede';

/**
 * A Proposed version older than the counterparty's Verified one would supersede a newer
 * instruction if it were verified: olderThanVerified is true when such a newer version exists.
 */
const notOlderThanVerified = (ctx: TransitionContext): string | null =>
  ctx.record.olderThanVerified === true
    ? 'a newer version of this counterparty is already Verified; reject this older version instead (SEC-12.2)'
    : null;

/**
 * mon.wire_instruction.state. A new or changed instruction is a new Proposed version for its
 * counterparty. It becomes Verified only through a callback made by a person other than the
 * proposer, to an independently sourced number, that confirmed it (SEC-12.2); a later Verified
 * version supersedes it, and a Proposed version older than the Verified one is rejected, never
 * verified over it. Rejected and Superseded are terminal: a corrected instruction is proposed
 * again as a new version.
 */
export const wireInstructionMachine: Machine<WireInstructionState, WireInstructionCommand> = {
  name: 'wire_instruction',
  states: ['Proposed', 'Verified', 'Rejected', 'Superseded'],
  commands: ['verify', 'reject', 'supersede'],
  initial: 'Proposed',
  terminal: ['Rejected', 'Superseded'],
  transitions: [
    {
      from: 'Proposed',
      to: 'Verified',
      command: 'verify',
      roles: ['operations', 'approver'],
      precondition: all(
        notSameAs(
          'proposedBy',
          'the callback must be made by a person other than the proposer (SEC-12.2)',
        ),
        flag('callbackConfirmed', true, 'the callback did not confirm the instruction (SEC-12.2)'),
        notOlderThanVerified,
      ),
      note: 'The callback is logged with its date, number source and result; this version becomes the active instruction.',
    },
    {
      from: 'Proposed',
      to: 'Rejected',
      command: 'reject',
      roles: ['operations', 'approver'],
      precondition: requireReason,
    },
    {
      from: 'Verified',
      to: 'Superseded',
      command: 'supersede',
      roles: ['service', 'operations'],
      precondition: flag(
        'newerVerifiedExists',
        true,
        'only a newer Verified version supersedes this one',
      ),
    },
  ],
};

// ---- 12. Closing (docs/18 section 12, M8) ----------------------------------------------------
export type ClosingState = 'Open' | 'OpsConfirmed';
export type ClosingCommand = 'confirm' | 'changeCloseDate' | 'reopen';

/**
 * deal.closing.state. Operations confirms a closing once every required checklist item is received
 * or waived and the allocations tie to the closing commitment (M22). A close date change after
 * confirmation returns the record to Open with a reason and needs confirmation again (docs/04 M8).
 * What operations confirmed stays as confirmed: the checklist items and the allocation lines
 * change again only once the closing is reopened with a reason, by operations, or by the system
 * step when a deal that was passed and reopened reaches Closing again with a new close date and
 * commitment (section 4). No state is terminal.
 */
export const closingMachine: Machine<ClosingState, ClosingCommand> = {
  name: 'closing',
  states: ['Open', 'OpsConfirmed'],
  commands: ['confirm', 'changeCloseDate', 'reopen'],
  initial: 'Open',
  terminal: [],
  transitions: [
    {
      from: 'Open',
      to: 'OpsConfirmed',
      command: 'confirm',
      roles: ['operations'],
      precondition: all(
        flag('requiredItemsComplete', true, 'a required closing document is missing (M8)'),
        flag('allocationTiedOut', true, 'allocations do not tie to the closing commitment (M22)'),
      ),
    },
    {
      from: 'OpsConfirmed',
      to: 'Open',
      command: 'changeCloseDate',
      roles: ['operations'],
      precondition: requireReason,
      note: 'The close date is the single source for every report; the change is audited and the closing needs confirmation again.',
    },
    {
      from: 'OpsConfirmed',
      to: 'Open',
      command: 'reopen',
      roles: ['operations', 'service'],
      precondition: requireReason,
      note: 'The one way the checklist and the allocations change after confirmation; the closing needs confirmation again.',
    },
  ],
};

// ---- 13. Underwritten base case (docs/18 section 13, decision 0022) --------------------------
export type UnderwritingCaseState = 'Draft' | 'Confirmed' | 'Superseded' | 'Withdrawn';
export type UnderwritingCaseCommand = 'confirm' | 'withdraw' | 'supersede' | 'retire';

/**
 * mon.underwriting_case.state. The deal team records the sponsor's base case of a position as a
 * Draft (one per position) and may edit or withdraw it. A second person confirms it: someone on
 * the deal team or an approver, never the person who last changed the figures (record key
 * enteredBy, which every edit resets), and only once the case names its source (hasSource). Only
 * a Confirmed case is compared with the actuals, and it never changes: a later version dated as
 * it is corrects it, and the confirmation of that version supersedes it as a system step in the
 * same transaction (correctedBySameDate), never as a caller's command; a version with a later
 * date is a re-underwriting and both stay Confirmed. An approver retires a case confirmed in
 * error. Superseded and Withdrawn are terminal: a revision is always a new version.
 */
export const underwritingCaseMachine: Machine<UnderwritingCaseState, UnderwritingCaseCommand> = {
  name: 'underwriting_case',
  states: ['Draft', 'Confirmed', 'Superseded', 'Withdrawn'],
  commands: ['confirm', 'withdraw', 'supersede', 'retire'],
  initial: 'Draft',
  terminal: ['Superseded', 'Withdrawn'],
  transitions: [
    {
      from: 'Draft',
      to: 'Confirmed',
      command: 'confirm',
      roles: ['deal_team', 'approver'],
      precondition: all(
        notSameAs(
          'enteredBy',
          'the person who last changed the figures cannot confirm them (SEC-5.6)',
        ),
        flag(
          'hasSource',
          true,
          'a base case names its source before it is confirmed: a document of the position or a note on where the model is held (SEC-9.4)',
        ),
      ),
      note: 'Only a confirmed base case is compared with the actuals.',
    },
    {
      from: 'Draft',
      to: 'Withdrawn',
      command: 'withdraw',
      roles: ['deal_team'],
      precondition: requireReason,
    },
    {
      from: 'Confirmed',
      to: 'Superseded',
      command: 'supersede',
      roles: ['service'],
      precondition: flag(
        'correctedBySameDate',
        true,
        'only the confirmation of a later version with the same case date supersedes a base case',
      ),
      note: 'A step of that confirmation, in the same transaction; nobody sends it.',
    },
    {
      from: 'Confirmed',
      to: 'Withdrawn',
      command: 'retire',
      roles: ['approver'],
      precondition: requireReason,
      note: 'For a base case confirmed in error; a revision is a new version instead.',
    },
  ],
};

// ---- 14. Valuation suggestion (docs/18 section 14, decision 0023) ----------------------------
export type ValuationSuggestionState = 'Open' | 'Accepted' | 'Dismissed' | 'Superseded';
export type ValuationSuggestionCommand = 'accept' | 'applyToDraft' | 'dismiss' | 'supersede';

/**
 * Why an Open suggestion is superseded. The first two leave a replacement behind (a source earlier
 * in the order of sources arrived, or the figures behind the suggestion changed); the last two
 * leave none (a mark for the quarter or a later one is Locked, or the position is no longer one a
 * suggestion applies to).
 */
export const SUPERSEDED_REASONS = [
  'better_source',
  'figures_changed',
  'mark_locked',
  'position_closed',
] as const;
export type SupersededReason = (typeof SUPERSEDED_REASONS)[number];

const hasSuggestedValue = flag(
  'hasValue',
  true,
  'the suggestion has no value, so there is nothing to put on a valuation',
);

const supersededForAReason = (ctx: TransitionContext): string | null =>
  (SUPERSEDED_REASONS as readonly unknown[]).includes(ctx.record.supersededReason)
    ? null
    : 'a superseded suggestion names why: a better source, changed figures, a Locked mark or a closed position';

/**
 * mon.valuation_suggestion.state. The system actor opens a suggestion when a statement or a
 * sponsor report is approved for a position and quarter (one Open at most), and supersedes it
 * when a better source arrives, its figures change, a mark is Locked or the position stops being
 * one a suggestion applies to. Operations decide an Open one: accept opens a draft valuation at
 * the suggested value (record key versionInProgress: a Draft, OpsPrepared or DealTeamApproved
 * version already reports for the quarter), applyToDraft puts the value and its method on the
 * Draft already open for the quarter (draftOpen), and dismiss sets it aside with a reason. A
 * suggestion with no value (hasValue false: "not calculable" is data, never a state) can only be
 * dismissed or superseded. Accepting writes no mark: the Draft goes through the valuation
 * workflow of section 1 like any other. Accepted, Dismissed and Superseded are terminal.
 */
export const valuationSuggestionMachine: Machine<
  ValuationSuggestionState,
  ValuationSuggestionCommand
> = {
  name: 'valuation_suggestion',
  states: ['Open', 'Accepted', 'Dismissed', 'Superseded'],
  commands: ['accept', 'applyToDraft', 'dismiss', 'supersede'],
  initial: 'Open',
  terminal: ['Accepted', 'Dismissed', 'Superseded'],
  transitions: [
    {
      from: 'Open',
      to: 'Accepted',
      command: 'accept',
      roles: ['operations'],
      precondition: all(
        hasSuggestedValue,
        flag(
          'versionInProgress',
          false,
          'a version for this investment and quarter is already in progress; continue that version',
        ),
      ),
      note: 'Opens a draft valuation at the suggested value; it is prepared and approved like any other before it is Locked.',
    },
    {
      from: 'Open',
      to: 'Accepted',
      command: 'applyToDraft',
      roles: ['operations'],
      precondition: all(
        hasSuggestedValue,
        flag(
          'draftOpen',
          true,
          'no Draft is open for this investment and quarter; only a Draft can take a suggested value',
        ),
      ),
      note: 'Puts the suggested value and its method on the Draft already open for the quarter; the Draft keeps its date.',
    },
    {
      from: 'Open',
      to: 'Dismissed',
      command: 'dismiss',
      roles: ['operations'],
      precondition: requireReason,
    },
    {
      from: 'Open',
      to: 'Superseded',
      command: 'supersede',
      roles: ['service'],
      precondition: supersededForAReason,
      note: 'A step of the derivation that replaces or closes the suggestion, in the same transaction; nobody sends it.',
    },
  ],
};

// ---- 19. Report override (docs/18 section 19, decision 0031 D23) ---------------------
export type ReportOverrideState = 'NotSet' | 'Set' | 'Withdrawn';
export type ReportOverrideCommand = 'set' | 'withdraw';

/** The package is Draft or QA failed: an override is set or withdrawn then, and at no other time. */
const packageTakesOverrides: Check = (ctx) => {
  const state = ctx.record.packageState;
  return typeof state === 'string' && OVERRIDE_PACKAGE_STATES.includes(state)
    ? null
    : 'an override is set or withdrawn only while the package is Draft or QA failed';
};

const elementWords = (ctx: TransitionContext): string =>
  typeof ctx.record.elementWords === 'string' ? ctx.record.elementWords : 'the element';

const positionHeld: Check = (ctx) =>
  ctx.record.positionHeld === true
    ? null
    : `${elementWords(ctx)} names a position the package's latest content does not hold`;

/** A template of the package's files marks the element's kind with a closed list. */
const elementMarked: Check = (ctx) =>
  Array.isArray(ctx.record.allowedValues)
    ? null
    : `the templates of this package do not let ${elementWords(ctx)} be overridden`;

const valueInList: Check = (ctx) => {
  const allowed: unknown = ctx.record.allowedValues;
  if (!Array.isArray(allowed)) return elementMarked(ctx);
  const value = ctx.record.overrideValue;
  if (typeof value === 'string' && allowed.includes(value)) return null;
  return `${String(value)} is not a value of ${elementWords(ctx)}, which takes ${joinWords(allowed.map(String), 'or')}`;
};

/**
 * rpt.override: a person's decision on one element of a package its template lets be overridden.
 * Investor relations entitled to the client set it while the package is Draft or QA failed, with
 * a reason, naming a position the package's latest content holds, an element kind a template of
 * its files marks (packageState, positionHeld, allowedValues) and a value of that kind's closed
 * list (overrideValue). NotSet is the element before its row exists (the table's "(none)"). The
 * same people withdraw it while the package is Draft or QA failed, with a reason; the row stays,
 * withdrawn, and nothing leaves Withdrawn. One element has one live override: a second is
 * refused, and a new override after a withdrawal is a new row. It takes effect at the next
 * generation (section 5).
 */
export const reportOverrideMachine: Machine<ReportOverrideState, ReportOverrideCommand> = {
  name: 'report_override',
  states: ['NotSet', 'Set', 'Withdrawn'],
  commands: ['set', 'withdraw'],
  initial: 'NotSet',
  terminal: ['Withdrawn'],
  transitions: [
    {
      from: 'NotSet',
      to: 'Set',
      command: 'set',
      roles: ['investor_relations'],
      precondition: all(
        packageTakesOverrides,
        positionHeld,
        elementMarked,
        valueInList,
        requireReason,
      ),
      note: "In the setter's own name; it takes effect at the next generation.",
    },
    {
      from: 'Set',
      to: 'Withdrawn',
      command: 'withdraw',
      roles: ['investor_relations'],
      precondition: all(packageTakesOverrides, requireReason),
      note: 'The row stays, withdrawn; a new override is a new row.',
    },
  ],
};

// ---- 20. Disclosure (docs/18 section 20, decision 0031 D25) -----------------------------------
export type DisclosureState = 'NotWritten' | 'Draft' | 'Approved' | 'Retired';
export type DisclosureCommand = 'write' | 'approve' | 'retire' | 'edit';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The days of a version as a record names them: a first day, and a last day or null. */
function spanOf(value: unknown): { effectiveFrom: string; effectiveTo: string | null } | null {
  if (typeof value !== 'object' || value === null) return null;
  const { effectiveFrom, effectiveTo } = value as Record<string, unknown>;
  if (typeof effectiveFrom !== 'string' || !ISO_DATE.test(effectiveFrom)) return null;
  if (effectiveTo === null) return { effectiveFrom, effectiveTo };
  return typeof effectiveTo === 'string' && ISO_DATE.test(effectiveTo)
    ? { effectiveFrom, effectiveTo }
    : null;
}

/**
 * No other Approved or Retired version of the code is in effect on a day of this one. The
 * refusal is disclosureClashRefusal, which the page words the same way before it offers Approve:
 * it names the version in the way and says who can do what next, so it reads the days of that
 * version (clashingSpan) and this version's first day. A record that names a clashing version
 * without its days, or without the first day, is refused all the same.
 */
const noOtherVersionInEffect: Check = (ctx) => {
  const clash = ctx.record.clashingVersion;
  if (clash === null) return null;
  if (typeof clash !== 'number') return "the record's clashingVersion must be a version or null";
  const span = spanOf(ctx.record.clashingSpan);
  const from = ctx.record.effectiveFrom;
  if (span === null || typeof from !== 'string' || !ISO_DATE.test(from))
    return "the record's clashingSpan and effectiveFrom must be the days of the two versions";
  return disclosureClashRefusal({ version: clash, ...span }, from);
};

/** The end date of a retirement is a date on or after the version's first day; ISO dates order as text. */
const endOnOrAfterStart: Check = (ctx) => {
  const end = ctx.record.endDate;
  const start = ctx.record.effectiveFrom;
  const dates = typeof end === 'string' && typeof start === 'string';
  return dates && ISO_DATE.test(end) && ISO_DATE.test(start) && end >= start
    ? null
    : 'a version is retired with an end date on or after its first day';
};

/**
 * rpt.disclosure.state: one version of a sentence a report prints by code. Investor relations
 * write it as a Draft (NotWritten is the version before its row exists, the table's "(none)"),
 * of origin written: the reference wording is seeded by the migration, and no command writes that
 * origin (record key origin). An approver who did not write it (writtenBy) approves it, unless
 * another Approved or Retired version of its code is in effect on one of its days
 * (clashingVersion: the first such version, or null). An approver retires an Approved version
 * with an end date on or after its first day (endDate, effectiveFrom); it stays in effect to that
 * day. Nothing leaves Retired, and no version is edited in any state: a change of wording is a new
 * version, and edit is named so the table refuses it.
 */
export const disclosureMachine: Machine<DisclosureState, DisclosureCommand> = {
  name: 'disclosure',
  states: ['NotWritten', 'Draft', 'Approved', 'Retired'],
  commands: ['write', 'approve', 'retire', 'edit'],
  initial: 'NotWritten',
  terminal: ['Retired'],
  transitions: [
    {
      from: 'NotWritten',
      to: 'Draft',
      command: 'write',
      roles: ['investor_relations'],
      precondition: (ctx) =>
        ctx.record.origin === 'written'
          ? null
          : 'no command writes a version of origin reference: the reference wording is seeded by the migration',
      note: "In the writer's own name, with the next version number of its code.",
    },
    {
      from: 'Draft',
      to: 'Approved',
      command: 'approve',
      roles: ['approver'],
      precondition: all(
        notSameAs('writtenBy', 'whoever wrote a version does not approve it (SEC-5.6)'),
        noOtherVersionInEffect,
      ),
      note: 'Its text never changes from here: a change of wording is a new version.',
    },
    {
      from: 'Approved',
      to: 'Retired',
      command: 'retire',
      roles: ['approver'],
      precondition: endOnOrAfterStart,
      note: 'It stays in effect to its end date, both days included.',
    },
  ],
};

// ---- 21. Approved statistic (docs/18 section 21, decision 0031 D26) ---------------------------
export type ApprovedStatisticState = 'NotProposed' | 'Proposed' | 'Approved' | 'Withdrawn';
export type ApprovedStatisticCommand = 'propose' | 'approve' | 'withdraw' | 'edit';

/** The date a record holds under a key, or null when it holds none. */
const dateAt = (ctx: TransitionContext, key: string): string | null => {
  const value = ctx.record[key];
  return typeof value === 'string' && ISO_DATE.test(value) ? value : null;
};

/**
 * A proposal is as of a day that has ended (before the clock's day: a close booked later today
 * could still change the count, finding 6), and expires after that day and not before today.
 */
const proposalDates: Check = (ctx) => {
  const asOf = dateAt(ctx, 'asOf');
  const expiresAt = dateAt(ctx, 'expiresAt');
  const today = dateAt(ctx, 'today');
  if (asOf === null || expiresAt === null || today === null)
    return 'a statistic is proposed as of a day that has ended, and expires after that day and not before today';
  if (asOf >= today)
    return 'a statistic is proposed as of a day that has ended, never today or a day still to come';
  if (expiresAt <= asOf) return 'a statistic expires after its as-of date';
  return statisticExpired(expiresAt, today)
    ? 'a statistic is proposed with an expiry of today or later'
    : null;
};

/** Its expiry date has not passed on the clock's day (decision 0031 D26: the expiry is judged at approval). */
const notExpired: Check = (ctx) => {
  const expiresAt = dateAt(ctx, 'expiresAt');
  const today = dateAt(ctx, 'today');
  return expiresAt !== null && today !== null && !statisticExpired(expiresAt, today)
    ? null
    : 'a statistic is not approved once its expiry date has passed: withdraw it and propose it again with a later expiry';
};

/**
 * The register's rule, counted again at the statistic's as-of date when it is approved (record
 * keys value and recounted), still gives its stored value (finding 6). A record not counted again
 * never passes.
 */
const countStands: Check = (ctx) => {
  const { value, recounted } = ctx.record;
  return typeof value === 'string' && typeof recounted === 'string' && sameFigure(value, recounted)
    ? null
    : 'a statistic is approved only while the rule still gives its value at its as-of date: withdraw it and propose it again';
};

/**
 * rpt.approved_statistic.state: a number a client document states about the firm, from the
 * closed register (packages/contracts statistics.ts). Investor relations propose one in their own
 * name (NotProposed is the statistic before its row exists, the table's "(none)"), as of a day
 * that has ended (before the clock's day) and expiring after it and not before today (asOf, expiresAt, today: the clock's
 * day); its value is the register's rule at the as-of date, computed then. An approver who did
 * not propose it (proposedBy) approves it while its expiry has not passed and the rule, counted
 * again at its as-of date (recounted), still gives its value, and an approver
 * withdraws a Proposed or Approved one with a reason. Nothing leaves Withdrawn, and no statistic
 * is edited in any state: a new figure is a new statistic, and edit is named so the table
 * refuses it.
 */
export const approvedStatisticMachine: Machine<ApprovedStatisticState, ApprovedStatisticCommand> = {
  name: 'approved_statistic',
  states: ['NotProposed', 'Proposed', 'Approved', 'Withdrawn'],
  commands: ['propose', 'approve', 'withdraw', 'edit'],
  initial: 'NotProposed',
  terminal: ['Withdrawn'],
  transitions: [
    {
      from: 'NotProposed',
      to: 'Proposed',
      command: 'propose',
      roles: ['investor_relations'],
      precondition: proposalDates,
      note: "In the proposer's own name; the value is the register's rule at the as-of date, never typed.",
    },
    {
      from: 'Proposed',
      to: 'Approved',
      command: 'approve',
      roles: ['approver'],
      precondition: all(
        notSameAs('proposedBy', 'whoever proposed a statistic does not approve it (SEC-5.6)'),
        notExpired,
        countStands,
      ),
      note: 'Never by whoever proposed it; its figures never change from here.',
    },
    {
      from: 'Proposed',
      to: 'Withdrawn',
      command: 'withdraw',
      roles: ['approver'],
      precondition: requireReason,
      note: "In the approver's own name; the row stays as the record of it.",
    },
    {
      from: 'Approved',
      to: 'Withdrawn',
      command: 'withdraw',
      roles: ['approver'],
      precondition: requireReason,
      note: "In the approver's own name; the row stays as the record of it.",
    },
  ],
};

// ---- 23. Weekly issue (docs/18 section 23, decision 0031 D29) --------------------------------
export type WeeklyIssueState = 'NotIssued' | 'Issued';
export type WeeklyIssueCommand = 'issue';

/**
 * rpt.weekly_issue. The weekly report is each reader's live page until operations issue it for
 * an as-of date: the issue is the report as its issuer read it, frozen with its hash. NotIssued
 * is the report before any row exists (the table's "(none)"); Issued is every row, and nothing
 * leaves it. A second issue of a date is a new row with the next version, never a move of the
 * first. The files of an issue are kept by its own system step (section 18).
 */
export const weeklyIssueMachine: Machine<WeeklyIssueState, WeeklyIssueCommand> = {
  name: 'weekly_issue',
  states: ['NotIssued', 'Issued'],
  commands: ['issue'],
  initial: 'NotIssued',
  terminal: ['Issued'],
  transitions: [
    {
      from: 'NotIssued',
      to: 'Issued',
      command: 'issue',
      roles: ['operations'],
      note: 'Freezes the report as the issuer reads it; a second issue of a date is a new version.',
    },
  ],
};

// ---- 26. Task (docs/18 section 26) -----------------------------------------------------------
export type TaskState = 'open' | 'done';
export type TaskCommand = 'change' | 'done' | 'reopen';

/** Who gives, takes and finishes a task. A viewer, the auditor and a platform admin read. */
export const TASK_ROLES = ['deal_team', 'operations', 'approver', 'investor_relations'] as const;
/** The roles that only read. A task is given to a colleague, whatever they may do with the book. */
const TASK_READERS = ['viewer', 'auditor', 'platform_admin'];
const itsPerson = isAmong(
  'people',
  'only the person the task is given to, or somebody who works on the book, can do this',
);

/**
 * ops.task (decision 0041 D32): something a person has to do, about a record or about none. Whoever
 * works on the book and reads the record may change it, finish it and open it again, since a small
 * team covers for each other; who did what is in the audit trail. Whoever it is given to says when
 * it is done, whatever their role. What it is about never changes.
 */
export const taskMachine: Machine<TaskState, TaskCommand> = {
  name: 'task',
  states: ['open', 'done'],
  commands: ['change', 'done', 'reopen'],
  initial: 'open',
  terminal: [],
  transitions: [
    { from: 'open', to: 'open', command: 'change', roles: TASK_ROLES },
    {
      from: 'open',
      to: 'done',
      command: 'done',
      roles: TASK_ROLES,
      note: 'A note says what came of it; for a question of a client, what was answered.',
    },
    { from: 'open', to: 'done', command: 'done', roles: TASK_READERS, precondition: itsPerson },
    {
      from: 'done',
      to: 'open',
      command: 'reopen',
      roles: TASK_ROLES,
      note: 'What was written when it was done stays until it is done again.',
    },
    { from: 'done', to: 'open', command: 'reopen', roles: TASK_READERS, precondition: itsPerson },
  ],
};

// ---- 26. What the team writes on its schedule (docs/18 section 26, decision 0041 D50) ----------
export type ScheduleEntryState = 'planned' | 'cancelled';
export type ScheduleEntryCommand = 'change' | 'leave_out' | 'put_back' | 'cancel';

/** Which days it has is worked out from all it says (controls-schedule.ts): a fault it was not asked for refuses. */
const dayIsOne = ({ record: { dayFault } }: TransitionContext): string | null =>
  dayFault === null
    ? null
    : typeof dayFault === 'string'
      ? dayFault
      : 'whether it has that day was not looked up';

/**
 * ops.schedule_entry (decision 0041 D50): a meeting, a trip, time away. Whoever may write a task
 * may write one, change it on all its days, leave out one day of a repeated one and take it off;
 * a day left out by mistake is put back. Nothing of it is deleted, and one that was taken off is
 * added again as a new one. Being on or off is all its state there is.
 */
export const scheduleEntryMachine: Machine<ScheduleEntryState, ScheduleEntryCommand> = {
  name: 'schedule_entry',
  states: ['planned', 'cancelled'],
  commands: ['change', 'leave_out', 'put_back', 'cancel'],
  initial: 'planned',
  terminal: ['cancelled'],
  transitions: [
    {
      from: 'planned',
      to: 'planned',
      command: 'change',
      roles: TASK_ROLES,
      note: 'On every day it comes on. What it is about never changes.',
    },
    {
      from: 'planned',
      to: 'planned',
      command: 'leave_out',
      roles: TASK_ROLES,
      precondition: dayIsOne,
      note: 'One day of an entry that repeats; its other days stay.',
    },
    {
      from: 'planned',
      to: 'planned',
      command: 'put_back',
      roles: TASK_ROLES,
      precondition: dayIsOne,
    },
    { from: 'planned', to: 'cancelled', command: 'cancel', roles: TASK_ROLES },
  ],
};

// ---- 27. Next step of a note (docs/18 section 27, decision 0041 D24) -------------------------
export type NextStepState = 'open' | 'done' | 'cancelled';
export type NextStepCommand = 'complete' | 'cancel' | 'reopen';

/**
 * ops.task.state, for the task a note asks for. It is the business of two people: whoever it is
 * given to, and whoever wrote the note. Either says that it is done or no longer needed, and
 * takes it up again: a wrong press is put right, so no state is the end. Taking the note back
 * drops a step that is still open.
 */
const oneOfTheTwo = isAmong(
  'people',
  'only the person the step is given to, or who wrote the note, can change it',
);
const NOTE_WRITERS = ['deal_team', 'approver', 'operations'];

export const nextStepMachine: Machine<NextStepState, NextStepCommand> = {
  name: 'next_step',
  states: ['open', 'done', 'cancelled'],
  commands: ['complete', 'cancel', 'reopen'],
  initial: 'open',
  terminal: [],
  transitions: [
    {
      from: 'open',
      to: 'done',
      command: 'complete',
      roles: NOTE_WRITERS,
      precondition: oneOfTheTwo,
    },
    {
      from: 'open',
      to: 'cancelled',
      command: 'cancel',
      roles: NOTE_WRITERS,
      precondition: oneOfTheTwo,
    },
    { from: 'done', to: 'open', command: 'reopen', roles: NOTE_WRITERS, precondition: oneOfTheTwo },
    {
      from: 'cancelled',
      to: 'open',
      command: 'reopen',
      roles: NOTE_WRITERS,
      precondition: oneOfTheTwo,
    },
  ],
};

// ---- 28. Taking back what a file wrote (docs/18 section 28, decision 0041 D39) ----------------
export type BookCorrectionState = 'Asked' | 'Approved' | 'Done' | 'Refused' | 'Withdrawn';
export type BookCorrectionCommand = 'approve' | 'refuse' | 'withdraw' | 'finish';

const notWhoAsked = notSameAs(
  'askedBy',
  'whoever asked for it cannot decide on it as well: a second person does (SEC-5.6)',
);

/**
 * core.book_correction.state: one person asks, with a reason, and another decides. An approval is
 * for what the approver was shown, so it is refused once that has changed, and while later work
 * rests on what would leave unless only the rest was asked for. Approved is no resting place: the
 * same transaction carries it out, or none of it happened.
 */
export const bookCorrectionMachine: Machine<BookCorrectionState, BookCorrectionCommand> = {
  name: 'book_correction',
  states: ['Asked', 'Approved', 'Done', 'Refused', 'Withdrawn'],
  commands: ['approve', 'refuse', 'withdraw', 'finish'],
  initial: 'Asked',
  terminal: ['Done', 'Refused', 'Withdrawn'],
  transitions: [
    {
      from: 'Asked',
      to: 'Approved',
      command: 'approve',
      roles: ['approver'],
      precondition: all(
        notWhoAsked,
        flag(
          'asAsked',
          true,
          'what it would do has changed since it was asked for: refuse this one, and have it asked for again',
        ),
        flag(
          'asShown',
          true,
          'what it would do has changed since this page was opened: read it again, then decide',
        ),
        flag(
          'nothingRestsOnIt',
          true,
          'something in the book rests on it now: withdraw or refuse this, and ask to take back the rest only',
        ),
      ),
    },
    {
      from: 'Asked',
      to: 'Refused',
      command: 'refuse',
      roles: ['approver'],
      precondition: all(notWhoAsked, requireReason),
    },
    {
      from: 'Asked',
      to: 'Withdrawn',
      command: 'withdraw',
      roles: ['operations', 'deal_team', 'approver'],
      precondition: isAmong('askers', 'only whoever asked for it withdraws it'),
    },
    {
      from: 'Approved',
      to: 'Done',
      command: 'finish',
      roles: ['service'],
      note: 'A step of the approval, in the same transaction; nobody sends it.',
    },
  ],
};

export const MACHINES = {
  valuation: valuationMachine,
  statedValue: statedValueMachine,
  staging: stagingMachine,
  capitalNotice: capitalNoticeMachine,
  dealStage: dealStageMachine,
  dealAnswer: dealAnswerMachine,
  conflictCheck: conflictCheckMachine,
  voteRound: voteRoundMachine,
  split: splitMachine,
  backgroundCheck: backgroundCheckMachine,
  reportingPackage: reportingPackageMachine,
  reportOverride: reportOverrideMachine,
  documentClassification: documentClassificationMachine,
  extractionRun: extractionRunMachine,
  dealChangeRequest: dealChangeRequestMachine,
  exception: exceptionMachine,
  wireInstruction: wireInstructionMachine,
  closing: closingMachine,
  underwritingCase: underwritingCaseMachine,
  valuationSuggestion: valuationSuggestionMachine,
  disclosure: disclosureMachine,
  approvedStatistic: approvedStatisticMachine,
  weeklyIssue: weeklyIssueMachine,
  task: taskMachine,
  scheduleEntry: scheduleEntryMachine,
  nextStep: nextStepMachine,
  bookCorrection: bookCorrectionMachine,
} as const;
