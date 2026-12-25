import { addDays, containingQuarterEnd, daysBetween, nextQuarterEnd } from '@pb/calc';
import { reportDueDay } from './controls-calendar.js';
import { isSettled, weekdayOf } from './controls-capital.js';
import { dealDue } from './controls-deal.js';
import type { ConflictGate, DealDates, DealDue } from './controls-deal.js';
import { dueQuarter, quarterlyStanding } from './controls-due.js';
import type { ReportDays } from './controls-expected.js';
import { hasOurAnswer, isLiveStage } from './controls-pipeline.js';
import { statisticExpired } from './controls-statistic.js';
import type { Machine } from './machine.js';
import {
  backgroundCheckMachine,
  conflictCheckMachine,
  splitMachine,
  voteRoundMachine,
} from './machines-deal.js';
import type { BackgroundCheckState, SplitState } from './machines-deal.js';
import {
  approvedStatisticMachine,
  bookCorrectionMachine,
  capitalNoticeMachine,
  closingMachine,
  dealChangeRequestMachine,
  dealStageMachine,
  disclosureMachine,
  documentClassificationMachine,
  exceptionMachine,
  nextStepMachine,
  reportingPackageMachine,
  stagingMachine,
  taskMachine,
  underwritingCaseMachine,
  VALUATION_IN_FLIGHT_STATES,
  valuationMachine,
  valuationSuggestionMachine,
  wireInstructionMachine,
} from './machines.js';
import type {
  ApprovedStatisticState,
  CapitalNoticeCommand,
  CapitalNoticeState,
  ChangeRequestState,
  ClosingState,
  DealCommand,
  DealStage,
  DisclosureState,
  DocumentState,
  ExceptionState,
  ExtractionState,
  NextStepState,
  ReportingPackageState,
  StagingCommand,
  StagingState,
  TaskState,
  UnderwritingCaseState,
  ValuationState,
  ValuationSuggestionState,
  WireInstructionState,
} from './machines.js';

/*
 * My work (docs/18 section 26, decision 0041 D32): what waits for a person over the whole book,
 * worked out when it is read, by the rules that exist. What a record asks for next and of whom is
 * what its transition table says, never what a page thinks, and whoever is barred from a step
 * by the two-person rule is told so in place of being asked for it.
 *
 * The API (apps/api/src/work) reads the rule over the database and the preview over its session,
 * and the Tasks tab of a position is the same list for one position. Plain data in, plain data
 * out: no database, no clock, and no words, which are the page's.
 */

/* ---- What a line can be ---- */

/** In the order lines of one day are listed. */
export const WORK_KINDS = [
  'notice',
  'valuation',
  'value_to_propose',
  'suggestion',
  'file',
  'correction',
  'extraction',
  'document',
  'late_documents',
  'change_request',
  'deal',
  'closing',
  'diligence',
  'package',
  'base_case',
  'disclosure',
  'statistic',
  'wire',
  'exception',
  'question',
  'task',
  'next_step',
  'mention',
] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

/** The one thing a line asks for. */
export const WORK_STEPS = [
  'review_notice',
  'settle_notice',
  'record_payment',
  'draft_ticket',
  'approve_ticket',
  'confirm_funding',
  'reconcile_notice',
  'propose_value',
  'prepare_value',
  'approve_value',
  'lock_value',
  'decide_suggestion',
  'settle_rows',
  'approve_rows',
  'decide_correction',
  'review_figures',
  'classify_document',
  'ask_manager',
  'route_request',
  'start_request',
  'apply_request',
  'answer_deal',
  'look_again',
  'close_deal',
  'take_next_step',
  'look_for_conflict',
  'record_check',
  'cast_vote',
  'record_decision',
  'move_deal',
  'approve_split',
  'receive_paper',
  'settle_allocations',
  'confirm_closing',
  'generate_package',
  'correct_package',
  'submit_package',
  'approve_package',
  'release_package',
  'confirm_case',
  'name_source',
  'approve_wording',
  'approve_statistic',
  'withdraw_statistic',
  'verify_wire',
  'settle_exception',
  'finish_task',
  'answer_client',
  'finish_step',
  'open_comment',
  /** The next step is the system's: nobody is asked for anything. */
  'wait',
] as const;
export type WorkStep = (typeof WORK_STEPS)[number];

/** What is known of the payment of a notice that is still open. */
export type WorkPayment = 'to_confirm' | 'other_amount' | 'none';

export interface WorkPerson {
  id: string;
  name: string;
  /** They cannot open it any more: they left, or a wall stands before its record now. */
  gone?: boolean | undefined;
}

/** Two records somebody asked to join, or to make two again: the one that stays, and the other. */
export interface WorkPair {
  kind: 'sponsor' | 'fund' | 'company' | 'client' | 'contact';
  stays: WorkAbout & { sponsor: string | null };
  leaves: WorkAbout & { sponsor: string | null };
}

/** What the page writes a line's title and its small print from. */
export interface WorkFacts {
  /** The record's own words: a title, a summary, a file name, what a comment says. */
  text: string | null;
  /**
   * A code: the type of a notice, a paper, a change or a note, the rule of an exception, a wording's
   * own, what a correction asks for, why a deal is to be moved.
   */
  code: string | null;
  /** The quarter end a value, a package or a report is for. */
  periodEnd: string | null;
  version: number | null;
  amount: string | null;
  currency: string | null;
  /** How many: the late papers of a manager, the rows that wait in a file, the checks that failed. */
  count: number | null;
  /** The day somebody last did something about it: a manager was asked, a client asked, a call was held. */
  on: string | null;
  /** Who, by name: who wrote the comment, who asked at the client, who asked for a correction. */
  by: string | null;
  payment: WorkPayment | null;
  pair: WorkPair | null;
}

/** What a line is about, as the caller names records: it needs an id and the name to show. */
export interface WorkAbout {
  id: string;
  name: string;
}

export interface WorkItem<A extends WorkAbout> {
  /** The kind and the record: no two lines have the same. */
  key: string;
  kind: WorkKind;
  step: WorkStep;
  /** The record its step is taken on. */
  id: string;
  about: A | null;
  facts: WorkFacts;
  /** A person when it was given to one, else whoever holds one of the roles; neither when it is nobody's yet. */
  with: { person: WorkPerson | null; roles: readonly string[] };
  /** Who the two-person rule keeps from this step. */
  bars: readonly string[];
  since: string | null;
  due: string | null;
  rowVersion: number | null;
}

/* ---- The day and the week ---- */

/** In the order they are read: what has no date waits already, and what comes later does not. */
export const WORK_GROUPS = ['overdue', 'this_week', 'no_date', 'later'] as const;
export type WorkGroup = (typeof WORK_GROUPS)[number];

/** The Sunday the week ends on; on a Saturday or a Sunday, the week that comes counts as this one. */
export function weekEnd(today: string): string {
  const weekday = weekdayOf(today);
  return addDays(today, weekday === 6 ? 8 : 7 - weekday);
}

/** Overdue once the day has passed: what is due today can still be done today. */
export function workGroup(due: string | null, today: string): WorkGroup {
  if (due === null) return 'no_date';
  if (due < today) return 'overdue';
  return due <= weekEnd(today) ? 'this_week' : 'later';
}

/**
 * The day the list is read on: the reader's own, while their calendar can say so (no place on
 * earth is more than a day from the clock's), else the clock's. Near midnight the two differ.
 */
export function readersDay(asked: string | undefined, clockDay: string): string {
  return asked !== undefined && Math.abs(daysBetween(clockDay, asked)) <= 1 ? asked : clockDay;
}

/* ---- What a table says comes next ---- */

/** The role of a step no person takes: a job of the platform. */
const SYSTEM_ROLE = 'service';

/**
 * The steps ahead of a record, in the table's order: a move to a later state in the machine's own
 * order. A send-back is not a step ahead, and a state at rest has none. `counts` leaves out a
 * command that is no step of the record's own.
 */
function movesAhead<S extends string, C extends string>(
  machine: Machine<S, C>,
  state: S,
  counts: (command: C) => boolean = () => true,
): { command: C; roles: string[] }[] {
  const at = machine.states.indexOf(state);
  return machine.transitions
    .filter((t) => t.from === state && counts(t.command) && machine.states.indexOf(t.to) > at)
    .map((t) => ({ command: t.command, roles: t.roles.filter((role) => role !== SYSTEM_ROLE) }));
}

/** The first of the moves and everyone who may take one of them; the system's when no person may. */
function nextOf<C extends string>(
  moves: readonly { command: C; roles: readonly string[] }[],
  steps: Partial<Record<C, WorkStep>>,
): { step: WorkStep; roles: string[] } | null {
  const [first] = moves;
  if (first === undefined) return null;
  const roles = [...new Set(moves.flatMap((move) => move.roles))];
  return { step: roles.length === 0 ? 'wait' : (steps[first.command] ?? 'wait'), roles };
}

const NO_FACTS: WorkFacts = {
  text: null,
  code: null,
  periodEnd: null,
  version: null,
  amount: null,
  currency: null,
  count: null,
  on: null,
  by: null,
  payment: null,
  pair: null,
};

/** A line of a record that waits for whoever holds a role. */
function lineOf<A extends WorkAbout>(
  kind: WorkKind,
  record: { id: string; about: A | null; rowVersion?: number },
  line: {
    step: WorkStep;
    facts: Partial<WorkFacts>;
    roles?: readonly string[];
    person?: WorkPerson | null;
    bars?: readonly (string | null)[];
    since: string | null;
    due?: string | null;
    /** Where one record has a line for each quarter. */
    part?: string;
  },
): WorkItem<A> {
  return {
    key: [kind, record.id, ...(line.part === undefined ? [] : [line.part])].join(':'),
    kind,
    step: line.step,
    id: record.id,
    about: record.about,
    facts: { ...NO_FACTS, ...line.facts },
    with: { person: line.person ?? null, roles: line.roles ?? [] },
    bars: (line.bars ?? []).filter((one) => one !== null),
    since: line.since,
    due: line.due ?? null,
    rowVersion: record.rowVersion ?? null,
  };
}

/** What every record that waits is read with. */
interface Waiting<A extends WorkAbout> {
  id: string;
  about: A | null;
  since: string | null;
  rowVersion: number;
}

/* ---- Capital ---- */

/** How the desk works, where a rule depends on it (the private portal drafts no ticket). */
export interface WorkDesk {
  tradeTickets: boolean;
  /** Who puts a payment on record. */
  recordPayment: readonly string[];
}

const NOTICE_STEPS: Partial<Record<CapitalNoticeCommand, WorkStep>> = {
  review: 'review_notice',
  settle: 'settle_notice',
  draftTicket: 'draft_ticket',
  approveTicket: 'approve_ticket',
  confirmFunding: 'confirm_funding',
  reconcile: 'reconcile_notice',
};

/**
 * What is known of the payment of a notice that is still open. An overdue one may well have been
 * paid without anybody saying so here: that no payment is on record is all that can be said.
 */
export function noticePayment(
  notice: {
    id: string;
    state: CapitalNoticeState;
    settledAmount: string | null;
    daysToDue: number;
  },
  beside: { toConfirm: readonly string[]; otherAmounts: readonly string[] },
): WorkPayment | null {
  if (isSettled(notice.state) || notice.settledAmount !== null) return null;
  if (beside.toConfirm.includes(notice.id)) return 'to_confirm';
  if (beside.otherAmounts.includes(notice.id)) return 'other_amount';
  return notice.daysToDue < 0 ? 'none' : null;
}

/**
 * A notice waits for whoever says whether a payment on record is its own, where one might be; else
 * for its next step. Where no ticket is drafted, one that was reviewed waits for its payment.
 */
export function noticeWork<A extends WorkAbout>(
  notice: {
    id: string;
    about: A | null;
    state: CapitalNoticeState;
    noticeType: string;
    issueDate: string;
    dueDate: string;
    amount: string;
    currency: string;
    payment: WorkPayment | null;
    rowVersion: number;
  },
  desk: WorkDesk,
): WorkItem<A> | null {
  const { state } = notice;
  const settles = movesAhead(capitalNoticeMachine, state, (command) => command === 'settle');
  const own = movesAhead(capitalNoticeMachine, state, (command) =>
    desk.tradeTickets
      ? command !== 'settle' && command !== 'reopen'
      : command === 'extract' || command === 'review',
  );
  const next =
    notice.payment === 'to_confirm' && settles.length > 0
      ? nextOf(settles, NOTICE_STEPS)
      : own.length === 0 && !desk.tradeTickets && !isSettled(state)
        ? { step: 'record_payment' as const, roles: [...desk.recordPayment] }
        : nextOf(own, NOTICE_STEPS);
  if (next === null) return null;
  return lineOf('notice', notice, {
    ...next,
    facts: {
      code: notice.noticeType,
      amount: notice.amount,
      currency: notice.currency,
      payment: notice.payment,
    },
    since: notice.issueDate,
    due: notice.dueDate,
  });
}

/** An instruction for a payment, checked by a call to a number found elsewhere, by a second person. */
export function wireWork<A extends WorkAbout>(
  wire: Waiting<A> & {
    /** The counterparty it is for. */
    name: string;
    state: WireInstructionState;
    proposedBy: string;
  },
): WorkItem<A> | null {
  if (wire.state !== 'Proposed') return null;
  const next = nextOf(movesAhead(wireInstructionMachine, wire.state), { verify: 'verify_wire' });
  return next === null
    ? null
    : lineOf('wire', wire, {
        ...next,
        facts: { text: wire.name },
        bars: [wire.proposedBy],
        since: wire.since,
      });
}

/* ---- Values ---- */

/** A version on its way to Locked, due the days a value may take after its quarter ends. */
export function valuationWork<A extends WorkAbout>(
  version: Waiting<A> & {
    state: ValuationState;
    /** The quarter it reports for. */
    quarterEnd: string;
    version: number;
    fairValue: string;
    currency: string;
    preparedBy: string | null;
    /** Whoever approved or typed a figure behind a suggested value on it. */
    sourceReviewers: readonly string[];
  },
  missingValuationDays: number,
): WorkItem<A> | null {
  if (!VALUATION_IN_FLIGHT_STATES.includes(version.state)) return null;
  const next = nextOf(movesAhead(valuationMachine, version.state), {
    prepare: 'prepare_value',
    dealTeamApprove: 'approve_value',
    lock: 'lock_value',
  });
  if (next === null) return null;
  return lineOf('valuation', version, {
    ...next,
    facts: {
      periodEnd: version.quarterEnd,
      version: version.version,
      amount: version.fairValue,
      currency: version.currency,
    },
    // Preparing a value bars nobody; approving one does.
    bars: next.step === 'prepare_value' ? [] : [version.preparedBy, ...version.sourceReviewers],
    since: version.since,
    due: addDays(version.quarterEnd, missingValuationDays),
  });
}

/** A position we hold, with what is on record of its value. */
export interface ValuedPosition<A extends WorkAbout> {
  id: string;
  about: A;
  dealType: string;
  /** As a person or a file gave it; null while nobody has. */
  entryDate: string | null;
  /** The newest period end with a value that is locked or on its way there; null with none. */
  newest: string | null;
  /** The quarters a suggested value waits to be decided for: that is the line then. */
  suggested: readonly string[];
}

/**
 * The values nobody has begun: of the quarter that is due, and of each that has ended since, so
 * that a value can be put on record before anybody misses it. What a position owes and when is
 * the rule of the watchlist and of What is missing (controls-due.ts).
 */
export function valuesToPropose<A extends WorkAbout>(
  positions: readonly ValuedPosition<A>[],
  today: string,
  { days, toleranceDays, roles }: { days: number; toleranceDays: number; roles: readonly string[] },
): WorkItem<A>[] {
  const due = dueQuarter(today, days);
  const quarters: string[] = [];
  for (let quarter = due.quarterEnd; quarter < today; quarter = nextQuarterEnd(quarter))
    quarters.push(quarter);
  return positions.flatMap((position) =>
    quarters.flatMap((quarterEnd) => {
      const standing = quarterlyStanding(
        { item: 'valuation', ...position },
        { ...due, quarterEnd },
        toleranceDays,
      );
      if (standing === 'on_time' || standing === 'not_owed') return [];
      if (position.suggested.includes(quarterEnd)) return [];
      return [
        lineOf('value_to_propose', position, {
          step: 'propose_value',
          roles,
          facts: { periodEnd: quarterEnd },
          since: quarterEnd,
          due: addDays(quarterEnd, days),
          part: quarterEnd,
        }),
      ];
    }),
  );
}

/** A value the figures on record suggest, until operations take it or set it aside. */
export function suggestionWork<A extends WorkAbout>(
  suggestion: Waiting<A> & {
    state: ValuationSuggestionState;
    quarterEnd: string;
    /** Null where the figures give none. */
    value: string | null;
    currency: string;
  },
): WorkItem<A> | null {
  const next = nextOf(movesAhead(valuationSuggestionMachine, suggestion.state), {
    accept: 'decide_suggestion',
  });
  return next === null
    ? null
    : lineOf('suggestion', suggestion, {
        ...next,
        facts: {
          periodEnd: suggestion.quarterEnd,
          amount: suggestion.value,
          currency: suggestion.currency,
        },
        since: suggestion.since,
      });
}

/** A base case for a second person; one that names no source waits for whoever may say where it is from. */
export function caseWork<A extends WorkAbout>(
  base: Waiting<A> & {
    state: UnderwritingCaseState;
    version: number;
    hasSource: boolean;
    enteredBy: string;
  },
): WorkItem<A> | null {
  if (base.state !== 'Draft') return null;
  const confirm = underwritingCaseMachine.transitions.find((t) => t.command === 'confirm');
  const change = underwritingCaseMachine.transitions.find((t) => t.command === 'withdraw');
  return lineOf('base_case', base, {
    step: base.hasSource ? 'confirm_case' : 'name_source',
    roles: (base.hasSource ? confirm : change)?.roles ?? [],
    facts: { version: base.version },
    bars: base.hasSource ? [base.enteredBy] : [],
    since: base.since,
  });
}

/* ---- Files and papers ---- */

/** The rows of a file nobody has decided on. */
export interface WaitingRows {
  /** They read well and would add something to the record. */
  toAdd: number;
  /** Those of them only an approver may add: they change a value that is locked. */
  forApprover: number;
  /** They cannot be added as they are. */
  toSettle: number;
}

/**
 * A file whose rows wait: to be added, then for somebody to put a row right first, then for an
 * approver. Its page takes the commands of its own source (`decidedBy`), and a source that takes
 * none waits for nobody. A row that is on record already is not counted: it adds nothing.
 */
export function fileWork<A extends WorkAbout>(
  file: {
    id: string;
    fileName: string;
    source: string;
    rows: WaitingRows;
    since: string | null;
    rowVersion: number;
  },
  decidedBy: readonly string[] | null,
): WorkItem<A> | null {
  if (decidedBy === null) return null;
  const { toAdd, forApprover, toSettle } = file.rows;
  const among = (roles: readonly string[]) => roles.filter((role) => decidedBy.includes(role));
  const rolesFor = (state: StagingState, command: StagingCommand) =>
    among(
      stagingMachine.transitions.find((t) => t.from === state && t.command === command)?.roles ??
        [],
    );
  const asks: { step: WorkStep; roles: string[]; count: number }[] = [
    { step: 'approve_rows', roles: rolesFor('validated', 'approve'), count: toAdd - forApprover },
    { step: 'settle_rows', roles: rolesFor('flagged', 'reject'), count: toSettle },
    { step: 'approve_rows', roles: among(['approver']), count: forApprover },
  ];
  const [first, ...rest] = asks.filter(({ count, roles }) => count > 0 && roles.length > 0);
  if (first === undefined) return null;
  return lineOf<A>(
    'file',
    { ...file, about: null },
    {
      step: first.step,
      roles: [...new Set([first, ...rest].flatMap(({ roles }) => roles))],
      facts: { text: file.fileName, code: file.source, count: first.count },
      since: file.since,
    },
  );
}

/**
 * What somebody asked to put right in the book, for a second person: a file or a form to take back,
 * two records to join, or two that were joined to make two again (docs/18 section 28).
 */
export function correctionWork<A extends WorkAbout>(asked: {
  /** The file, or the request about two records. */
  id: string;
  what: 'take_back' | 'join' | 'part';
  /** Null for two records: they are the pair. */
  fileName: string | null;
  pair: WorkPair | null;
  askedBy: string;
  askerName: string | null;
  since: string;
}): WorkItem<A> | null {
  const next = nextOf(
    movesAhead(bookCorrectionMachine, 'Asked', (command) => command === 'approve'),
    { approve: 'decide_correction' },
  );
  return next === null
    ? null
    : lineOf<A>(
        'correction',
        { id: asked.id, about: null },
        {
          ...next,
          facts: { text: asked.fileName, code: asked.what, by: asked.askerName, pair: asked.pair },
          bars: [asked.askedBy],
          since: asked.since,
        },
      );
}

/** Figures read from a paper that nobody has approved. A run that failed has opened an exception. */
export function runWork<A extends WorkAbout>(
  run: Waiting<A> & {
    state: ExtractionState;
    approved: boolean;
    /** The paper they were read from. */
    title: string;
    periodEnd: string | null;
  },
  reviewers: readonly string[],
): WorkItem<A> | null {
  if (run.state !== 'Succeeded' || run.approved) return null;
  return lineOf('extraction', run, {
    step: 'review_figures',
    roles: reviewers,
    facts: { text: run.title, periodEnd: run.periodEnd },
    since: run.since,
  });
}

/** A paper the classifier was not sure of. */
export function documentWork<A extends WorkAbout>(document: {
  id: string;
  about: A | null;
  reviewStatus: DocumentState;
  title: string;
  docType: string | null;
  since: string | null;
}): WorkItem<A> | null {
  const classify = documentClassificationMachine.transitions.find(
    (t) => t.from === document.reviewStatus && t.command === 'classify',
  );
  return classify === undefined
    ? null
    : lineOf('document', document, {
        step: 'classify_document',
        roles: classify.roles,
        facts: { text: document.title, code: document.docType },
        since: document.since,
      });
}

/**
 * The papers of one manager that are late, asked for together. Once every one of them has been
 * asked for, the manager has some days to answer, and then it is asked again.
 */
export function lateWork<A extends WorkAbout>(
  manager: {
    about: A;
    items: readonly { dueDate: string; reminded: { on: string } | null }[];
  },
  askAgainAfterDays: number,
  roles: readonly string[],
): WorkItem<A> | null {
  const [first, ...rest] = manager.items;
  if (first === undefined) return null;
  const oldest = rest.reduce((day, { dueDate }) => (dueDate < day ? dueDate : day), first.dueDate);
  const asked = manager.items.map(({ reminded }) => reminded?.on ?? null).toSorted(byDay);
  // One that was never asked for comes first in the order, and then nothing has been waited for.
  const askedOn = asked[0] ?? null;
  const again = askedOn === null ? null : addDays(askedOn, askAgainAfterDays);
  return lineOf(
    'late_documents',
    { id: manager.about.id, about: manager.about },
    {
      step: 'ask_manager',
      roles,
      facts: { count: manager.items.length, on: askedOn },
      since: oldest,
      due: again === null || again < oldest ? oldest : again,
    },
  );
}

/** A finding about the data, until it is put right or closed with a reason. */
export function exceptionWork<A extends WorkAbout>(
  exception: Waiting<A> & {
    state: ExceptionState;
    ruleId: string;
    /** The file it was found in; null for a finding about anything else. */
    fileName: string | null;
  },
): WorkItem<A> | null {
  const [first] = movesAhead(exceptionMachine, exception.state);
  return first === undefined
    ? null
    : lineOf('exception', exception, {
        step: 'settle_exception',
        roles: first.roles,
        facts: { code: exception.ruleId, text: exception.fileName },
        since: exception.since,
      });
}

/* ---- Deals ---- */

/** A change of a deal, applied before the quarter it falls in is closed (rule CR-QE-01). */
export function changeRequestWork<A extends WorkAbout>(
  request: Waiting<A> & {
    state: ChangeRequestState;
    changeType: string;
    summary: string;
    /** Whoever it was routed to. */
    owner: WorkPerson | null;
    effectiveDate: string;
  },
): WorkItem<A> | null {
  const next = nextOf(movesAhead(dealChangeRequestMachine, request.state), {
    route: 'route_request',
    start: 'start_request',
    apply: 'apply_request',
  });
  return next === null
    ? null
    : lineOf('change_request', request, {
        ...next,
        person: request.owner,
        facts: { text: request.summary, code: request.changeType },
        since: request.since,
        due: containingQuarterEnd(request.effectiveDate),
      });
}

/** A deal, as much of it as says what waits. */
export interface WaitingDeal<A extends WorkAbout> extends DealDates {
  id: string;
  about: A | null;
  rowVersion: number;
  stage: DealStage;
  /** Who leads it. */
  lead: WorkPerson | null;
  nextStep: string | null;
  /** The look for a conflict its next step waits for; null while no step does. */
  conflict: Pick<ConflictGate, 'ok' | 'result'> | null;
  /** Where the committee stands, while the deal is before it. */
  committee: {
    /** Null for a team where one recorded decision is the rule. */
    votes: { waiting: readonly WorkPerson[]; carries: boolean } | null;
    /** What it said in this round; null while it has not, or put it off. */
    decision: 'approved' | 'declined' | null;
  } | null;
  /** The day of its closing once operations have confirmed that; null before. */
  confirmedClose: string | null;
}

const DEAL_STEPS: Readonly<Record<DealDue['what'], WorkStep>> = {
  answer: 'answer_deal',
  close: 'close_deal',
  look_again: 'look_again',
};

/** Whoever moves a new deal on sees to one that nobody leads. */
const LEADS = movesAhead(
  dealStageMachine,
  dealStageMachine.initial,
  (command) => command === 'advance',
).flatMap(({ roles }) => roles);

/**
 * What a live deal waits for. Of whoever leads it, what it is due first (dealDue), or its next step
 * in words where no day is on record. Of everybody else, what the tables ask before it can go on:
 * a look for a conflict where the next step waits for one, the votes, the decision, and the move
 * that only a person makes once the committee or the closing has said its word. All of that is due
 * when the sponsor wants the answer. A deal that was set aside asks for nothing else before its
 * day, and one with a closing leaves its papers to that.
 */
export function dealWork<A extends WorkAbout>(deal: WaitingDeal<A>, today: string): WorkItem<A>[] {
  const { stage, lead, nextStep, committee, expectedClose, confirmedClose } = deal;
  if (!isLiveStage(stage)) return [];
  type Says = Partial<Parameters<typeof lineOf<A>>[2]>;
  const line = (part: string, step: WorkStep, says: Says): WorkItem<A> =>
    lineOf('deal', deal, {
      step,
      facts: {},
      since: deal.stageEnteredOn,
      due: deal.answerBy,
      part,
      ...says,
    });
  // Which day comes first does not depend on how soon it is.
  const due = dealDue(
    hasOurAnswer(stage) ? { ...deal, expectedClose: null, closeDate: null } : deal,
    today,
    0,
  );
  const next =
    due === null && nextStep === null
      ? []
      : [
          line('next', due === null ? 'take_next_step' : DEAL_STEPS[due.what], {
            person: lead,
            roles: LEADS,
            facts: { text: nextStep },
            due: due?.on ?? null,
          }),
        ];
  if (due?.isParked === true) return next;

  /** A step for whoever the table names for a command. */
  const asked = <S extends string, C extends string>(
    part: string,
    step: WorkStep,
    [machine, state, command]: [Machine<S, C>, S, C],
    says: Says = {},
  ): WorkItem<A> =>
    line(part, step, {
      roles: movesAhead(machine, state, (one) => one === command).flatMap(({ roles }) => roles),
      ...says,
    });
  const moveOn = (command: DealCommand, code: string, says: Says = {}): WorkItem<A> =>
    asked('move', 'move_deal', [dealStageMachine, stage, command], { facts: { code }, ...says });

  // Nobody is asked to take a step that waits for it.
  const isHeld = deal.conflict?.ok === false;
  if (isHeld && deal.conflict?.result === null)
    next.push(
      asked('conflict', 'look_for_conflict', [conflictCheckMachine, 'Unchecked', 'clear'], {
        bars: [lead?.id ?? null],
      }),
    );
  if (stage === 'IC' && committee !== null) {
    const { votes, decision } = committee;
    if (decision === 'approved') return isHeld ? next : [...next, moveOn('advance', decision)];
    if (decision === 'declined') return [...next, moveOn('pass', decision)];
    // Nobody waits for a member who cannot open the deal: an approver sets the committee anew.
    const waiting = (votes?.waiting ?? []).filter(({ gone }) => gone !== true);
    next.push(...waiting.map((person) => line(`vote:${person.id}`, 'cast_vote', { person })));
    // The votes carry it already, or everybody has voted and an approver says what comes of a tie.
    if (votes === null || votes.carries || waiting.length === 0)
      next.push(asked('decision', 'record_decision', [voteRoundMachine, 'Voting', 'decide']));
  }
  if (stage === 'Approved' && !isHeld)
    next.push(moveOn('advance', 'no_closing', { due: expectedClose }));
  if (stage === 'Closing' && confirmedClose !== null && !isHeld)
    next.push(moveOn('advance', 'closing_confirmed', { due: confirmedClose }));
  return next;
}

/** The shares of a deal that were sent to an approver, by somebody other than who answers them. */
export function splitWork<A extends WorkAbout>(split: {
  id: string;
  about: A | null;
  state: SplitState;
  amount: string;
  currency: string;
  preparedBy: string;
  answerBy: string | null;
  since: string | null;
}): WorkItem<A> | null {
  if (split.state !== 'Sent') return null;
  const next = nextOf(
    movesAhead(splitMachine, split.state, (command) => command !== 'withdraw'),
    { approve: 'approve_split' },
  );
  return next === null
    ? null
    : lineOf('deal', split, {
        ...next,
        facts: { amount: split.amount, currency: split.currency },
        bars: [split.preparedBy],
        since: split.since,
        due: split.answerBy,
        part: 'split',
      });
}

/**
 * A background check that was asked for, by its task on the deal: the task is done when somebody
 * other than who asked records the outcome, and never by hand (docs/18 section 4.4).
 */
export function checkWork<A extends WorkAbout>(check: {
  /** Of its task. */
  id: string;
  about: A | null;
  dealStage: string;
  state: BackgroundCheckState;
  title: string;
  requestedBy: string;
  answerBy: string | null;
  since: string | null;
}): WorkItem<A> | null {
  if (check.dealStage === 'Passed') return null;
  const next = nextOf(
    movesAhead(backgroundCheckMachine, check.state, (command) => command === 'record'),
    { record: 'record_check' },
  );
  return next === null
    ? null
    : lineOf('diligence', check, {
        ...next,
        facts: { text: check.title },
        bars: [check.requestedBy],
        since: check.since,
        due: check.answerBy,
      });
}

/**
 * What a closing waits for: each paper it cannot close without, then the amounts that do not add
 * up to the commitment, then its confirmation. All of it is due the day the deal closes.
 */
export function closingWork<A extends WorkAbout>(
  closing: {
    id: string;
    about: A | null;
    state: ClosingState;
    /** Where the deal stands; null for a closing of no deal. One reopened to an earlier stage waits there. */
    dealStage: string | null;
    closeDate: string;
    since: string | null;
    tiedOut: boolean;
    items: readonly {
      id: string;
      label: string;
      required: boolean;
      status: 'open' | 'received' | 'waived';
    }[];
  },
  roles: { papers: readonly string[]; allocations: readonly string[] },
): WorkItem<A>[] {
  const { about, since, closeDate: due } = closing;
  const [confirm] = movesAhead(closingMachine, closing.state);
  if (confirm === undefined || (closing.dealStage ?? 'Closing') !== 'Closing') return [];
  const missing = closing.items.filter((item) => item.required && item.status === 'open');
  if (missing.length > 0)
    return missing.map((item) =>
      lineOf(
        'closing',
        { id: item.id, about },
        {
          step: 'receive_paper',
          roles: roles.papers,
          facts: { text: item.label },
          since,
          due,
        },
      ),
    );
  return [
    lineOf('closing', closing, {
      step: closing.tiedOut ? 'confirm_closing' : 'settle_allocations',
      roles: closing.tiedOut ? confirm.roles : roles.allocations,
      facts: {},
      since,
      due,
    }),
  ];
}

/** A task of a deal that is still open. A deal that was passed asks for nothing more. */
export function diligenceWork<A extends WorkAbout>(task: {
  id: string;
  about: A | null;
  dealStage: string;
  title: string;
  owner: WorkPerson | null;
  dueDate: string | null;
  since: string | null;
}): WorkItem<A> | null {
  if (task.dealStage === 'Passed') return null;
  return lineOf('diligence', task, {
    step: 'finish_task',
    person: task.owner,
    facts: { text: task.title },
    since: task.since,
    due: task.dueDate,
  });
}

/* ---- Reports to clients ---- */

export function packageWork<A extends WorkAbout>(
  pack: Waiting<A> & {
    state: ReportingPackageState;
    periodEnd: string;
    version: number;
    /** The checks that failed and that nobody has overridden. */
    failed: number;
    /** Whoever started it, ran a generation of it or set an override (SEC-5.6). */
    preparers: readonly string[];
    submittedBy: string | null;
  },
  /** The days a report to a client may take after its quarter ends. */
  reportDays: ReportDays,
): WorkItem<A> | null {
  const next =
    pack.state === 'QAFailed'
      ? {
          // It is put right and generated again; an approver's override is on its own page.
          step: 'correct_package' as const,
          roles: (
            reportingPackageMachine.transitions.find((t) => t.command === 'regenerate')?.roles ?? []
          ).filter((role) => role !== SYSTEM_ROLE),
        }
      : nextOf(movesAhead(reportingPackageMachine, pack.state), {
          generate: 'generate_package',
          submit: 'submit_package',
          approve: 'approve_package',
          release: 'release_package',
        });
  if (next === null) return null;
  return lineOf('package', pack, {
    ...next,
    facts: { periodEnd: pack.periodEnd, version: pack.version, count: pack.failed },
    bars: next.step === 'approve_package' ? [...pack.preparers, pack.submittedBy] : [],
    since: pack.since,
    due: reportDueDay(pack.periodEnd, reportDays),
  });
}

/** A sentence reports print, approved by somebody who did not write it before the day it takes effect. */
export function disclosureWork<A extends WorkAbout>(
  wording: Omit<Waiting<A>, 'about'> & {
    state: DisclosureState;
    code: string;
    version: number;
    effectiveFrom: string;
    writtenBy: string | null;
  },
): WorkItem<A> | null {
  if (wording.state !== 'Draft') return null;
  const next = nextOf(movesAhead(disclosureMachine, wording.state), { approve: 'approve_wording' });
  return next === null
    ? null
    : lineOf<A>(
        'disclosure',
        { ...wording, about: null },
        {
          ...next,
          facts: { code: wording.code, version: wording.version },
          bars: [wording.writtenBy],
          since: wording.since,
          due: wording.effectiveFrom,
        },
      );
}

/** A number about the firm, approved before it expires; after that it can only be taken back. */
export function statisticWork<A extends WorkAbout>(
  statistic: Omit<Waiting<A>, 'about'> & {
    state: ApprovedStatisticState;
    name: string;
    asOf: string;
    expiresAt: string;
    proposedBy: string;
  },
  today: string,
): WorkItem<A> | null {
  if (statistic.state !== 'Proposed') return null;
  const expired = statisticExpired(statistic.expiresAt, today);
  const move = approvedStatisticMachine.transitions.find(
    (t) => t.from === 'Proposed' && t.command === (expired ? 'withdraw' : 'approve'),
  );
  return lineOf<A>(
    'statistic',
    { ...statistic, about: null },
    {
      step: expired ? 'withdraw_statistic' : 'approve_statistic',
      roles: move?.roles ?? [],
      facts: { text: statistic.name, periodEnd: statistic.asOf },
      bars: expired ? [] : [statistic.proposedBy],
      since: statistic.since,
      due: statistic.expiresAt,
    },
  );
}

/* ---- What people give each other ---- */

/** A task somebody was given, or a question of a client; one without an owner is nobody's yet. */
export function taskWork<A extends WorkAbout>(task: {
  id: string;
  about: A | null;
  title: string;
  state: TaskState;
  owner: WorkPerson | null;
  dueDate: string | null;
  createdOn: string;
  question: { askedBy: string; askedOn: string } | null;
  rowVersion: number;
}): WorkItem<A> | null {
  if (task.state !== taskMachine.initial) return null;
  const { question } = task;
  return lineOf(question === null ? 'task' : 'question', task, {
    step: question === null ? 'finish_task' : 'answer_client',
    person: task.owner,
    facts: { text: task.title, by: question?.askedBy ?? null, on: question?.askedOn ?? null },
    since: question?.askedOn ?? task.createdOn,
    due: task.dueDate,
  });
}

/**
 * What a call, a meeting or a note asks for next (docs/18 section 27), for whoever it was given to.
 * It is a task of that person that the note keeps: it is finished where the note is, or here.
 */
export function nextStepWork<A extends WorkAbout>(step: {
  id: string;
  /** What the note is about: a position, a deal, or its sponsor. */
  about: A | null;
  title: string;
  state: NextStepState;
  owner: WorkPerson | null;
  dueDate: string | null;
  since: string | null;
  note: { type: string; on: string };
}): WorkItem<A> | null {
  if (step.state !== nextStepMachine.initial) return null;
  return lineOf('next_step', step, {
    step: 'finish_step',
    person: step.owner,
    facts: { text: step.title, code: step.note.type, on: step.note.on },
    since: step.since,
    due: step.dueDate,
  });
}

/** The longest piece of a comment a line holds: the rest is under its record. */
const EXCERPT = 160;

/** The beginning of a text on one line, cut between words. */
function excerpt(text: string): string {
  const line = text.replaceAll(/\s+/g, ' ').trim();
  if (line.length <= EXCERPT) return line;
  const cut = line.slice(0, EXCERPT);
  const space = cut.lastIndexOf(' ');
  return `${space > 0 ? cut.slice(0, space) : cut}...`;
}

/** A comment that names the reader, until they have opened it. It is nobody else's. */
export function mentionWork<A extends WorkAbout>(comment: {
  id: string;
  about: A | null;
  body: string;
  by: WorkPerson;
  on: string;
  reader: WorkPerson;
}): WorkItem<A> {
  return lineOf('mention', comment, {
    step: 'open_comment',
    person: comment.reader,
    facts: { text: excerpt(comment.body), by: comment.by.name, on: comment.on },
    since: comment.on,
  });
}

/* ---- The list ---- */

export interface WorkReader {
  /** What names them where a record names a person: their id, and in the preview their name. */
  is: readonly string[];
  roles: readonly string[];
}

export interface WorkLine<A extends WorkAbout> extends Omit<WorkItem<A>, 'bars' | 'with'> {
  with: { person: WorkPerson | null; roles: string[] };
  when: WorkGroup;
  /** It was given to them, or it waits for a role they hold. */
  mine: 'owner' | 'role' | null;
  /** Their role would take the step, and the two-person rule leaves it to somebody else. */
  barred: boolean;
}

export interface WorkCounts {
  mine: number;
  everyone: number;
  /** Lines the reader is barred from: a second person has to take them. */
  secondPerson: number;
  /** Lines that wait with nobody (`isNobodys`): somebody has to take them first. */
  nobody: number;
}

export interface WorkList<A extends WorkAbout> {
  lines: WorkLine<A>[];
  counts: WorkCounts;
  /** Each kind there is something of, in the order of the kinds. */
  kinds: { kind: WorkKind; mine: number; everyone: number; nobody: number }[];
}

/** Earliest first, and a missing day before every other. */
function byDay(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Every line as the reader sees it, in the groups of the day: the earliest day first, and where
 * there is none the longest wait first. Whether they may in fact take a step is the API's to say
 * when they do; the list says whom the tables ask.
 */
export function workList<A extends WorkAbout>(
  items: readonly WorkItem<A>[],
  reader: WorkReader,
  today: string,
): WorkList<A> {
  const keys = new Set<string>();
  const lines = items.map((item): WorkLine<A> => {
    if (keys.has(item.key)) throw new Error(`My work holds ${item.key} twice`);
    keys.add(item.key);
    const { bars, ...line } = item;
    const { person, roles } = item.with;
    const holder = holderOf(item);
    const asked =
      holder === null
        ? roles.some((role) => reader.roles.includes(role))
          ? 'role'
          : null
        : reader.is.includes(holder.id)
          ? 'owner'
          : null;
    const barred = asked !== null && bars.some((one) => reader.is.includes(one));
    return {
      ...line,
      with: { person, roles: [...roles] },
      when: workGroup(item.due, today),
      mine: barred ? null : asked,
      barred,
    };
  });
  lines.sort(
    (a, b) =>
      WORK_GROUPS.indexOf(a.when) - WORK_GROUPS.indexOf(b.when) ||
      byDay(a.due, b.due) ||
      (a.due === null ? byDay(a.since, b.since) : 0) ||
      WORK_KINDS.indexOf(a.kind) - WORK_KINDS.indexOf(b.kind) ||
      byText(a.about?.name ?? '', b.about?.name ?? '') ||
      byText(a.key, b.key),
  );
  const count = (counts: (line: WorkLine<A>) => boolean): number => lines.filter(counts).length;
  return {
    lines,
    counts: {
      mine: count((line) => line.mine !== null),
      everyone: lines.length,
      secondPerson: count((line) => line.barred),
      nobody: count(isNobodys),
    },
    kinds: WORK_KINDS.map((kind) => ({
      kind,
      mine: count((line) => line.kind === kind && line.mine !== null),
      everyone: count((line) => line.kind === kind),
      nobody: count((line) => line.kind === kind && isNobodys(line)),
    })).filter(({ everyone }) => everyone > 0),
  };
}

/** The reader's own lines, everybody's, or those that wait with nobody. */
export type WorkWhose = 'mine' | 'everyone' | 'nobody';

/** The lines asked for, the most urgent first, and how many of them are left out over a limit. */
export function workShown<A extends WorkAbout>(
  { lines }: WorkList<A>,
  asked: { who: WorkWhose; kind?: WorkKind | undefined },
  most: number,
): { lines: WorkLine<A>[]; more: number } {
  const all = lines.filter(
    (line) =>
      (asked.who === 'everyone' ||
        (asked.who === 'nobody' ? isNobodys(line) : line.mine !== null)) &&
      (asked.kind === undefined || line.kind === asked.kind),
  );
  return { lines: all.slice(0, most), more: Math.max(0, all.length - most) };
}

/** Whoever it was given to, for as long as they can open it: what is with somebody who left is with nobody. */
const holderOf = ({ with: { person } }: Pick<WorkItem<WorkAbout>, 'with'>): WorkPerson | null =>
  person === null || person.gone === true ? null : person;

/**
 * With no person who can open it and asked of no role: somebody has to take it first. The system's
 * is not. What was given to somebody who has left since would else stand in no list of anybody's.
 */
export const isNobodys = (line: Pick<WorkItem<WorkAbout>, 'step' | 'with'>): boolean =>
  holderOf(line) === null && line.with.roles.length === 0 && line.step !== 'wait';
