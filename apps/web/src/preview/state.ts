import {
  capitalNoticePage,
  changeRequestPage,
  closingDetail,
  opportunityDetail,
  opportunityPage,
  tradeTicketPage,
  underwritingRead,
  valuationPage,
  wireInstructionPage,
} from '@pb/contracts';
import type {
  AllocationRow,
  ApprovedStatistic,
  BackgroundCheck,
  BankDetails,
  CapitalNoticeDetail,
  CapitalNoticeRow,
  ChangeRequestRow,
  ClassifierEvidence,
  ClosingItem,
  ClosingMonthRow,
  ClosingState,
  CommentRow,
  Committee,
  ConflictCheck,
  ConflictResult,
  DataExceptionState,
  DealFollowUp,
  DealOffer,
  DealPosition,
  DecisionRow,
  DiligenceTask,
  DisclosureVersion,
  DocumentReviewStatus,
  ExtractionBatchState,
  ExtractionDecision,
  ExtractionErrorKind,
  ExtractionFinding,
  ExtractionRunState,
  ExtractionUnit,
  ExtractionValidationState,
  IcDecision,
  IcVote,
  IntakeFinding,
  IntakeLink,
  IntakeRow,
  IntakeSource,
  InvestmentDetail,
  LegalTerm,
  LookthroughDifference,
  LookthroughRow,
  OpportunityDetail,
  OpportunityRow,
  PaperPart,
  Person,
  QuarterSource,
  RealizationOutlookCode,
  RecordKey,
  ReportPackageDetail,
  ReportFile,
  ReportPackageFile,
  ScheduleEntryRow,
  SplitVersion,
  StageHistoryEntry,
  StagingState,
  SuggestionBasis,
  SuggestionReason,
  SuggestionSupersededReason,
  TaskRow,
  TradeTicketState,
  UnderwritingCaseVersion,
  ValuationApproval,
  ValuationRow,
  ValuationStoredInputs,
  ValuationSuggestionState,
  WeeklyIssueContent,
  WeeklyIssueSummary,
  WeeklyPriorSource,
  WireInstructionRow,
} from '@pb/contracts';
import type { PdfErrorCode } from '@pb/pdf';
import type { AllocationTotals, VoteGiven, WorkingInput } from '@pb/workflows';
import type { z } from 'zod';
import { LIST_LIMIT } from '../app/queries.js';
import type { PreviewUser, Recordings } from './fixtures.js';

/**
 * What the simulation remembers for one page session: in memory only (never storage), shared by
 * every role the switcher picks, since it is keyed by record id rather than by credential. Who may
 * see a record is decided again on every read from that credential's own recordings (overlay.ts).
 */

/** The acting user, from the credential's recorded GET /api/v1/auth/me. */
export interface SimActor {
  userId: string;
  externalId: string;
  displayName: string;
  roles: readonly string[];
  /**
   * The clients the user is entitled to, from the recorded sign-in (GET /api/v1/auth/me). Absent
   * when it is not known: such a reader is entitled to no client (fail closed).
   */
  clientIds?: readonly string[];
}

export interface SimValuation {
  /** The record as the API would serve it; display fields hold display names. */
  row: ValuationRow;
  /** 'recorded' rows were seeded from a recorded list; 'created' rows exist only in this session. */
  origin: 'recorded' | 'created';
  /** True once a simulated command changed the record; overlays touch only changed or created records. */
  changed: boolean;
  /** The investment's vehicle, for vehicle-filtered lists; known for created records. */
  vehicleId: string | null;
  /** User ids behind the display fields, for segregation-of-duties checks. */
  preparedByIds: readonly string[];
  dealTeamApprovedByIds: readonly string[];
  approvedByIds: readonly string[];
  /** The approval rows this session's commands wrote (mon.valuation_approval); the recorded trail comes first on the detail. */
  approvals: ValuationApproval[];
  /**
   * The method inputs (mon.valuation.inputs) a create, an edit or a reopen of this session gave
   * the version; null for a version as recorded, whose inputs are its recorded detail's.
   */
  inputs: ValuationStoredInputs | null;
}

/** The SEC-12.4 flags of a notice (mon.capital_notice.urgency_flag, wire_change_flag). */
export interface SimNoticeFlags {
  urgencyFlag: boolean;
  wireChangeFlag: boolean;
}

export interface SimNotice {
  row: CapitalNoticeRow;
  changed: boolean;
  /** The flags as read from the recorded detail on first use; null until a read or a command needs them. */
  flags: SimNoticeFlags | null;
  /** The approved cash flow a simulated reconcile wrote (mon.cash_flow), none until then. */
  cashFlows: CapitalNoticeDetail['cashFlows'];
  /**
   * The payment that names the notice since a person settled it, none once it was opened again;
   * null while that is as recorded. It was on record before, so it is no new money (`cashFlows` is).
   */
  payment: CapitalNoticeDetail['cashFlows'] | null;
  /** Who confirmed funding, once a simulated confirmFunding did. */
  fundedBy: string | null;
}

/* ---- The Phase 3 controls (decision 0013): the register, the tickets, the change requests, the pipeline, the closings ---- */

/** One version of the simulated wire register (mon.wire_instruction), masked as the API serves it. */
export interface SimWireInstruction {
  row: WireInstructionRow;
  origin: 'recorded' | 'created';
  changed: boolean;
  /**
   * The details a person typed in this session (a propose), shown back to that session's clear
   * readers; null for a recorded version: the preview holds its masked form only (WEB-1).
   */
  bankDetails: BankDetails | null;
}

/** A trade ticket (mon.trade_ticket); the release check is computed per reader when served (SEC-12.3). */
export interface SimTicket {
  id: string;
  capitalNoticeId: string;
  amount: string;
  currency: string;
  fundingDate: string;
  preparedBy: Person;
  preparedAt: string;
  approvedBy: Person | null;
  approvedAt: string | null;
  /** The register version the ticket was approved against; null until approved. */
  wireInstructionId: string | null;
  state: TradeTicketState;
  rowVersion: number;
  origin: 'recorded' | 'created';
  changed: boolean;
}

export interface SimChangeRequest {
  row: ChangeRequestRow;
  origin: 'recorded' | 'created';
  changed: boolean;
}

/**
 * The order of a deal's events as its gates read it (routes/pipeline.ts). The contract shapes
 * carry no instant for a task's last change or for the moment a decision was recorded, and a
 * test clock may stand still, so the simulation keeps its own sequence: each key is text that
 * sorts as the events happened, which is all the shared gate rules compare (controls-closing.ts
 * in @pb/workflows).
 */
export interface SimEventOrder {
  /** How many keys were handed out; the next event takes the next one. */
  count: number;
  /** One key per stage history row, in the same order. */
  history: string[];
  /** The key of each task's last change, by task id. */
  tasks: Map<string, string>;
  /** The key each IC decision was recorded at, by decision id. */
  decisions: Map<string, string>;
}

/** The n-th key of a deal's event order: fixed width, so the text sorts as the numbers do. */
export const eventKey = (n: number): string => String(n).padStart(9, '0');

/** The key of the next event of a deal; every simulated change to its history, tasks or decisions takes one. */
export function nextEventKey(order: SimEventOrder): string {
  order.count += 1;
  return eventKey(order.count);
}

/**
 * The event order of a recorded deal, from the gates the API recorded for it: the stage history
 * keeps its recorded order; as many tasks required for IC as the recorded gate counts as carried
 * over predate the whole history (the first such done or waived tasks in list order, since the
 * record does not say which), every other task follows it; and the recorded decisions fall in the
 * current IC round unless the recorded gate is closed while the latest decision is an approval,
 * which only a decision from before the round can explain. A deal with no recorded detail has no
 * child rows to order.
 */
export function seedEventOrder(
  detail:
    | Pick<OpportunityDetail, 'stageHistory' | 'diligenceTasks' | 'icDecisions' | 'gates'>
    | undefined,
): SimEventOrder {
  const history = (detail?.stageHistory ?? []).map((_row, i) => eventKey(i + 1));
  const before = eventKey(0);
  const after = eventKey(history.length + 1);
  let carried = detail?.gates.diligence.carriedOver ?? 0;
  const tasks = new Map<string, string>();
  for (const task of detail?.diligenceTasks ?? []) {
    const carriedOver = carried > 0 && task.requiredForIc && task.status !== 'open';
    if (carriedOver) carried -= 1;
    tasks.set(task.id, carriedOver ? before : after);
  }
  const inRound =
    detail === undefined ||
    detail.gates.icDecision.ok ||
    detail.icDecisions[0]?.decision !== 'approved';
  const decisions = new Map(
    (detail?.icDecisions ?? []).map((d) => [d.id, inRound ? after : before]),
  );
  return { count: history.length + 1, history, tasks, decisions };
}

/**
 * What was said of a deal beside its record in this session (routes/deals.ts), newest first and the
 * same for every reader. What the API said of a recorded deal is each reader's own recording, and
 * these are laid over it.
 */
export interface SimDealWords {
  /** What the form of a deal logged in this session gave beyond its row; null for a recorded one. */
  given: { offer: DealOffer; previousFundId: string | null } | null;
  /** What the gate reads: the last look for a conflict since the deal was last reopened. */
  conflict: ConflictResult | null;
  checks: ConflictCheck[];
  followUps: DealFollowUp[];
  /** Each with its place in the order of events (SimEventOrder), which says what round it counts in. */
  votes: (VoteGiven & Omit<IcVote, 'vote' | 'counts'>)[];
  /** How many said what when a decision was recorded, by the decision. */
  decided: Map<string, NonNullable<DecisionRow['votes']>>;
  splits: SplitVersion[];
  background: BackgroundCheck[];
  /** The parts of the papers written in this session, each in place of the one of its name. */
  parts: PaperPart[];
}

export const nothingSaid = (): SimDealWords => ({
  given: null,
  conflict: null,
  checks: [],
  followUps: [],
  votes: [],
  decided: new Map(),
  splits: [],
  background: [],
  parts: [],
});

/** A view somebody keeps of a page's list (ops.kept_view), with everybody whose page opens on it. */
export interface SimView {
  id: string;
  owner: Pick<SimActor, 'userId' | 'displayName'>;
  page: string;
  name: string;
  filters: Record<string, string>;
  shared: boolean;
  firstFor: Set<string>;
}

/** An opportunity (deal.opportunity) with the child rows its detail shows. */
export interface SimOpportunity {
  row: OpportunityRow;
  source: string | null;
  passNote: string | null;
  stageHistory: StageHistoryEntry[];
  tasks: DiligenceTask[];
  /** The one that counts first (decisionsInOrder in routes/deal-record.ts), as the API lists them. */
  decisions: IcDecision[];
  /**
   * The allocation lines the simulation holds: every line of the deal once its list was replaced
   * in the session, and before that the lines of the recording that shows the most (a recording
   * is one reader's view, and a client line follows the client's entitlement). Each answer shows
   * a reader the lines that reader may read (routes/closings.ts, linesShownTo).
   */
  allocations: AllocationRow[];
  /**
   * The totals of every line as the API recorded them (the same for every reader), while the
   * lines are as recorded; null once the list was replaced in the session or for a deal created
   * in it, when the totals are those of the lines held.
   */
  recordedTotals: AllocationTotals | null;
  closingId: string | null;
  /** What the deal became when it closed: as recorded, or as this session opened them. */
  positions: DealPosition[];
  /** When each stage move, task change and decision happened, relative to one another. */
  order: SimEventOrder;
  said: SimDealWords;
  origin: 'recorded' | 'created';
  changed: boolean;
}

/** A closing record (deal.closing) with its checklist and legal terms. */
export interface SimClosing {
  id: string;
  opportunityId: string;
  investmentId: string | null;
  closeDate: string;
  commitmentAmount: string;
  currency: string;
  state: ClosingState;
  opsConfirmedBy: Person | null;
  opsConfirmedAt: string | null;
  items: ClosingItem[];
  legalTerms: LegalTerm[];
  /** The lines recorded with the closing, read when no opportunity sim carries them (a closing that predates the pipeline). */
  allocations: AllocationRow[];
  rowVersion: number;
  origin: 'recorded' | 'created';
  changed: boolean;
}

/** A position a simulated close created (core.investment), as its one-pager serves it; the lists derive their row from it. */
export interface SimInvestment {
  detail: InvestmentDetail;
  opportunityId: string;
  closingId: string;
}

/** The header every simulated intake file shares (stg.intake_file), whatever its source. */
export interface SimFileHeader {
  id: string;
  fileName: string;
  /** SHA-256 of the file's content: with the source, the idempotency key (docs/04 M2). */
  contentHash: string;
  receivedAt: string;
  receivedBy: string;
  rowCount: number;
  fileFindings: IntakeFinding[];
  rowVersion: number;
}

/**
 * One staged row of a simulated import: what stg.intake_row holds in the API (the row as the
 * file said it, how the system actor linked it, its diff and findings) plus its decision.
 */
export interface SimIntakeRow {
  id: string;
  rowNo: number;
  naturalKey: string;
  /** The approved quarter the row would replace, or the one its promotion created; null for a new quarter not yet promoted. */
  targetId: string | null;
  status: StagingState;
  decision: string | null;
  decidedBy: string | null;
  promotedAt: string | null;
  investmentNumber: string | null;
  companyName: string | null;
  periodEnd: string | null;
  /** The calendar quarter end the row reports for (alignedQuarterEnd), when the period end is a real date. */
  quarterEnd: string | null;
  figures: IntakeRow['figures'];
  /** As the system actor linked it, every candidate included; the detail filters them per credential. */
  link: IntakeLink;
  diff: IntakeRow['diff'];
  findings: IntakeFinding[];
}

/** A simulated file of accounting-shaped rows: the accounting export, or an operations workbook mapped onto its layout. */
export interface SimIntakeFile extends SimFileHeader {
  source: Extract<IntakeSource, 'accounting' | 'ops_drop'>;
  /** The ops-drop template the workbook matched (config/ops_drop_templates.json); null for the accounting export. */
  templateSignature: string | null;
  rows: SimIntakeRow[];
}

/** One staged weekly value (stg.valuation): the cells as written, the typed readings, the prior and the decision. */
export interface SimWeeklyRow {
  id: string;
  rowNo: number;
  investmentNumber: string | null;
  companyName: string | null;
  investmentId: string | null;
  /** The report date when it is a real day the intake reads; else null (the raw cell stays in `raw`). */
  reportDate: string | null;
  /** The value when it is a decimal the record holds as written; else null. */
  reportedValue: string | null;
  priorValue: string | null;
  priorSource: WeeklyPriorSource | null;
  priorDate: string | null;
  variancePct: string | null;
  flag: 'above_threshold' | null;
  status: StagingState;
  decision: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  promotedAt: string | null;
  /** The simulated Draft valuation the approval created, once promoted. */
  valuationId: string | null;
  link: IntakeLink;
  findings: IntakeFinding[];
  /** Every cell by its column name, as the file wrote it. */
  raw: Record<string, string>;
}

/** A simulated weekly values file (source weekly) with every staged value. */
export interface SimWeeklyFile extends SimFileHeader {
  rows: SimWeeklyRow[];
}

/** One provider row of a simulated reconcile run, with what the mapping and the comparison made of it. */
export interface SimLookthroughRow {
  id: string;
  rowNo: number;
  status: StagingState;
  provider: {
    investmentNumber: string | null;
    companyName: string;
    sector: string;
    geography: string;
    exposureAtCost: string;
    exposureAtNav: string;
    asOf: string;
  };
  mapped: LookthroughRow['mapped'];
  record: LookthroughRow['approved'] | null;
  differences: LookthroughDifference[];
  link: IntakeLink;
  findings: IntakeFinding[];
}

/** A simulated reconcile run (source lookthrough) with every provider row. */
export interface SimLookthroughRun extends SimFileHeader {
  asOf: string;
  rows: SimLookthroughRow[];
}

/**
 * A simulated data exception (ops.data_exception): what an intake could not decide, with the
 * staged row it is about. Visibility follows the row: a reader who cannot open the row's
 * investment never sees the exception (the select policy of migration 0010).
 */
export interface SimException {
  id: string;
  /** The intake or job that opened it, such as accounting_import, lookthrough_reconcile, documents or extraction. */
  source: string;
  entity:
    | 'stg.intake_row'
    | 'stg.valuation'
    | 'doc.document'
    | 'doc.extraction_run'
    | 'mon.deal_change_request';
  entityId: string;
  ruleId: string;
  expected: string | null;
  actual: string | null;
  severity: string;
  ownerId: string | null;
  ownerName: string | null;
  state: DataExceptionState;
  externalTicket: string | null;
  candidates: { reason: string }[];
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
  context: {
    /** The staged file and row it is about; null for an exception about a document or an extraction run. */
    intakeFileId: string | null;
    intakeFileName: string | null;
    rowNo: number | null;
    /** The investment the staged row links to; null for an unresolved link. */
    investmentId: string | null;
  };
}

/** One simulated change, kept for this page session only; never shown as the audit trail. */
export interface SimAuditEvent {
  at: string;
  actorId: string;
  actorExternalId: string;
  actorName: string;
  action: string;
  entity:
    | 'valuation'
    | 'capital_notice'
    | 'feature_flag'
    | 'intake_file'
    | 'quarterly_performance'
    | 'data_exception'
    | 'document'
    | 'expected_document'
    | 'expected_reminder'
    | 'extraction_batch'
    | 'extraction_run'
    | 'extracted_value'
    | 'realization_outlook'
    | 'wire_instruction'
    | 'trade_ticket'
    | 'change_request'
    | 'opportunity'
    | 'diligence_task'
    | 'ic_decision'
    | 'closing'
    | 'closing_item'
    | 'closing_confirmation'
    | 'legal_term'
    | 'pass_follow_up'
    | 'conflict_check'
    | 'committee'
    | 'ic_vote'
    | 'split'
    | 'background_check'
    | 'paper_part'
    | 'investment'
    | 'underwriting_case'
    | 'valuation_suggestion'
    | 'report_package'
    | 'weekly_issue'
    | 'disclosure'
    | 'approved_statistic'
    | 'distribution_log'
    | 'list'
    | 'kept_view'
    | 'task'
    | 'schedule_entry'
    | 'comment';
  entityId: string;
  reason: string | null;
  from: string | null;
  to: string | null;
  /**
   * Counts only, never row content (the intake events); for a file that left the product, what
   * names it beside its size (its code, format and hash).
   */
  details?: Readonly<Record<string, number | string>> | undefined;
}

/* ---- The document hub, the extraction engine and the monitoring board (Phase 2, decision 0012) ---- */

/** One page of an indexed item as @pb/pdf read it: the text for search and the model, the lines for the pages viewer, the runs for click-to-source. */
export interface SimDocumentPage {
  number: number;
  width: number;
  height: number;
  text: string;
  lines: string[];
  runs: { x: number; y: number; size: number; text: string }[];
}

/** One indexed item of the simulated store (doc.document), with the pages read from its bundled PDF. */
export interface SimDocument {
  id: string;
  /** The store's id: the path relative to the root (inbox/<fileName>). */
  sourceItemId: string;
  fileName: string;
  folder: string;
  title: string;
  docType: string | null;
  reviewStatus: DocumentReviewStatus;
  sponsorId: string | null;
  sponsorFundId: string | null;
  investmentId: string | null;
  /** The deal it belongs to; it then names no position and no fund (decision 0041, D24). */
  opportunityId: string | null;
  periodEnd: string | null;
  contentHash: string;
  sizeBytes: number;
  pageCount: number | null;
  receivedAt: string;
  indexedAt: string;
  classificationConfidence: string | null;
  classifierEvidence: ClassifierEvidence;
  /** The person who classified it by hand (user id and display name); null when the classifier did, or nobody yet. */
  classifiedById: string | null;
  classifiedBy: string | null;
  classifiedAt: string | null;
  duplicateOfId: string | null;
  /** The first 2000 characters of the text, for search only. */
  textExcerpt: string | null;
  /** The pages as read; null for an item the reader refused. */
  pages: SimDocumentPage[] | null;
  /** The reader's refusal code for an unreadable item (PdfErrorCode), else null. */
  unreadableCode: PdfErrorCode | null;
  rowVersion: number;
}

/** That a person asked a manager for one paper (doc.expected_reminder), by the id of its line. */
export interface SimReminder {
  sendingId: string;
  lineId: string;
  sentOn: string;
  by: string;
  createdAt: string;
}

/** A task (ops.task) with what it is about by its key: the name is the reader's to be told or not. */
export type SimTask = Omit<TaskRow, 'about'> & { about: RecordKey | null };

/** What the team wrote on its schedule (ops.schedule_entry), with what it is about by its key. */
export type SimScheduleEntry = Omit<ScheduleEntryRow, 'about'> & { about: RecordKey | null };

/** A comment on a record (ops.comment), with the people it names who have had the record open since. */
export type SimComment = Omit<CommentRow, 'waitsForYou'> & {
  about: RecordKey;
  openedBy: Set<string>;
};

/** An extraction batch (ops.job of type extraction_batch). */
export interface SimBatch {
  id: string;
  state: ExtractionBatchState;
  progress: number;
  requestedById: string;
  requestedBy: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
}

/** An extraction run (doc.extraction_run). */
export interface SimRun {
  id: string;
  documentId: string;
  investmentId: string | null;
  periodEnd: string | null;
  schemaId: string;
  promptId: string;
  promptVersion: string;
  modelId: string | null;
  state: ExtractionRunState;
  batchId: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
  errorKind: ExtractionErrorKind | null;
  schemaRetries: number;
  transientRetries: number;
  requestedById: string | null;
  requestedBy: string | null;
  approvedById: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  /**
   * The place of the run among this session's approvals, set when it is approved: the later of
   * two approved statements counts (docs/18 section 14), and a clock that stamps two approvals
   * alike must not decide which that is.
   */
  approvalOrder?: number;
  promotedRecordId: string | null;
  createdAt: string;
  rowVersion: number;
}

/** One staged value of a run (stg.extracted_value): a schema field, or the highlights or commentary row. */
export interface SimValue {
  id: string;
  runId: string;
  investmentId: string | null;
  field: string;
  value: string | null;
  unit: ExtractionUnit | null;
  page: number | null;
  quote: string | null;
  confidence: string | null;
  validationState: ExtractionValidationState;
  findings: ExtractionFinding[];
  reviewerId: string | null;
  decidedBy: string | null;
  decision: ExtractionDecision | null;
  editedValue: string | null;
  /** The unit of editedValue; null until a reviewer edits the row (migration 0012, WF-1). */
  editedUnit: ExtractionUnit | null;
  decidedAt: string | null;
  rowVersion: number;
}

/** The figure columns a promotion writes into mon.quarterly_performance, in the record's order. */
export const QUARTERLY_FIGURE_KEYS = [
  'revenueLtm',
  'ebitdaLtm',
  'ev',
  'netDebt',
  'cash',
  'totalEquity',
] as const;
export type QuarterlyFigureKey = (typeof QUARTERLY_FIGURE_KEYS)[number];
export type QuarterlyFigures = Partial<Record<QuarterlyFigureKey, string | null>>;

/**
 * A quarter an approved extraction run promoted (mon.quarterly_performance as the promotion
 * writes it): the figures in dollars for the keys written, the approval and the lineage. The
 * Performance tab overlay lays it over the recorded quarter of the same period end, or adds it.
 */
export interface SimPromotedQuarter {
  /** The record's id: the quarter on record it replaced, or a new id for the quarter it created. */
  id: string;
  investmentId: string;
  periodEnd: string;
  created: boolean;
  figures: QuarterlyFigures;
  approvedById: string;
  approvedBy: string;
  approvedAt: string;
  approvalReason: string;
  /** The narrative written only when its rows were accepted; a key left out keeps the record's. */
  highlights?: string[] | undefined;
  commentary?: string | null | undefined;
  source: QuarterSource;
  promptVersion: string | null;
  modelId: string | null;
}

/** The realization outlook set by hand this session (mon.realization_outlook), one per investment. */
export interface SimOutlook {
  investmentId: string;
  outlook: RealizationOutlookCode;
  horizonMonths: number;
  note: string | null;
  setById: string;
  setBy: string;
  setAt: string;
  rowVersion: number;
}

/**
 * A valuation suggestion (mon.valuation_suggestion, docs/18 section 14, decision 0023) as the
 * session holds it: what the approval that produced it worked out, and what became of it. The
 * figures never change once written; a new suggestion replaces it. The mark on record, the
 * comparison, the checks, the other sources and the badges are worked out when it is read.
 */
export interface SimSuggestion {
  id: string;
  investmentId: string;
  /** The calendar quarter end the suggestion is for. */
  periodEnd: string;
  basis: SuggestionBasis;
  method: string;
  /** Dollars to the cent, as the column holds it; null when there is a reason instead. */
  suggestedValue: string | null;
  reasonCode: SuggestionReason | null;
  inputs: WorkingInput[];
  sourceDocumentId: string;
  extractionRunId: string;
  sourcePage: number | null;
  sourceLocator: string | null;
  /** The approver of each run an input came from, and whoever typed one: user ids. */
  sourceReviewerIds: string[];
  promptVersion: string | null;
  modelId: string | null;
  calcVersion: string;
  state: ValuationSuggestionState;
  /** The person who accepted or dismissed it; null while it is Open and for one the system superseded. */
  decidedBy: Person | null;
  decidedAt: string | null;
  decisionReason: string | null;
  valuationId: string | null;
  supersededReason: SuggestionSupersededReason | null;
  supersededById: string | null;
  createdAt: string;
  rowVersion: number;
}

/**
 * An issue of the weekly report with the content it froze (rpt.weekly_issue) and the files kept
 * when it was issued (rpt.report_file, decision 0031 D29), each with its bytes, held as a
 * package's are. `version` is the row's: the order of the date's issues, counted over every one
 * of them, which the session keeps as the order of its list and never answers (decision 0031,
 * D29 as amended, the version).
 */
export type SimWeeklyIssue = Omit<WeeklyIssueSummary, 'files' | 'positionsReadable'> & {
  version: number;
  content: WeeklyIssueContent;
  files: SimReportFile[];
};

/**
 * A reporting package (rpt.package, docs/18 section 5, decision 0024) as the session holds it,
 * with the findings of its latest QA run (rpt.qa_result): the package as its detail answers it,
 * less the counts of that run, which are read from the findings each time it is answered.
 * Nothing is recorded: the synthetic book seeds no package, so one exists only once investor
 * relations start it here. submittedBy is who sent it to review (rpt.package.submitted_by):
 * the machine reads it and no answer carries it. files are the files kept at its approval
 * (rpt.report_file, decision 0031 D10), each with its bytes: held in the page's memory and gone
 * with the session, never recorded. records are the files of an approval that was sent back
 * (D18): kept as the API keeps them, and never listed or served.
 */
export type SimReportPackage = Omit<
  ReportPackageDetail,
  'qa' | 'releasedOn' | 'files' | 'fileRefusal' | 'reviewCopies' | 'plannedFiles'
> & {
  submittedBy: string | null;
  files: SimPackageFile[];
  records: SimPackageFile[];
};

/** A kept file as an issue lists it, with the bytes the file route answers. */
export interface SimReportFile extends ReportFile {
  /** The file as it was rendered at the approval; `bytes` above is its size. */
  body: Uint8Array;
}

/** A kept file of a package: an issue's, and the vehicle a file of one vehicle is for. */
export interface SimPackageFile extends ReportPackageFile {
  /** The file as it was rendered at the approval; `bytes` above is its size. */
  body: Uint8Array;
}

/** The key of a promoted quarter: its investment and period end. */
export const quarterKey = (investmentId: string, periodEnd: string): string =>
  `${investmentId}|${periodEnd}`;

/** A successful answer kept for an Idempotency-Key (docs/17 section 3). */
export interface StoredResponse {
  status: number;
  headers: [string, string][];
  body: string;
  /** The request body it answered; the same key with another body is refused. */
  requestBody: string;
}

export interface PreviewState {
  flags: Map<string, boolean>;
  /** Seeded lazily from the recordings on the first simulated write; null until then. */
  valuations: Map<string, SimValuation> | null;
  notices: Map<string, SimNotice> | null;
  /** Files of accounting-shaped rows (the accounting export, the ops drop) staged this session, by id. */
  intakeFiles: Map<string, SimIntakeFile>;
  /** Weekly values files staged this session, by id. */
  weeklyFiles: Map<string, SimWeeklyFile>;
  /** Look-through reconcile runs staged this session, by id. */
  lookthroughRuns: Map<string, SimLookthroughRun>;
  /** Data exceptions the simulated intakes opened this session, by id. */
  exceptions: Map<string, SimException>;
  /** Documents the simulated index wrote this session, by id (insertion order is index order). */
  documents: Map<string, SimDocument>;
  /**
   * The quarters somebody opened this session, from before those that are followed by themselves:
   * their lines are worked out like any other's, so the quarter is all there is to keep.
   */
  openedQuarters: Set<string>;
  /** The reminders recorded this session, in the order they were. */
  reminders: SimReminder[];
  /** Tasks by id: those of the made-up book, laid in when the demo opens, and those added since. */
  tasks: Map<string, SimTask>;
  /** The team's own entries on its schedule by id, as the tasks are. */
  scheduleEntries: Map<string, SimScheduleEntry>;
  /** What was said about records this session, in the order it was. */
  comments: SimComment[];
  /** Extraction batches started this session, by id. */
  batches: Map<string, SimBatch>;
  /** Extraction runs queued this session, by id. */
  runs: Map<string, SimRun>;
  /** Staged values of every run, by id. */
  values: Map<string, SimValue>;
  /** Quarters promoted by approved runs this session, by investment and period end (quarterKey). */
  promotedQuarters: Map<string, SimPromotedQuarter>;
  /** Realization outlooks set this session, by investment id. */
  outlooks: Map<string, SimOutlook>;
  /** The wire register, seeded lazily from the recorded register on the first use; null until then. */
  wires: Map<string, SimWireInstruction> | null;
  /** Trade tickets, seeded lazily from the recorded ticket list; null until then. */
  tickets: Map<string, SimTicket> | null;
  /** Deal change requests, seeded lazily from the recorded queue; null until then. */
  changeRequests: Map<string, SimChangeRequest> | null;
  /** Opportunities, seeded lazily from the recorded board and details; null until then. */
  opportunities: Map<string, SimOpportunity> | null;
  /** Closings, seeded lazily from the recorded closing details the opportunities name; null until then. */
  closings: Map<string, SimClosing> | null;
  /** Who votes on a deal, once it was set in this session; null until then, when the recording says. */
  committee: Committee | null;
  /** The closings somebody confirmed for their month in this session, by closing id. */
  confirmedClosings: Map<string, NonNullable<ClosingMonthRow['confirmed']>>;
  /** Positions a simulated close created this session, by investment id. */
  investments: Map<string, SimInvestment>;
  /**
   * Every version of every position's underwritten base case, by id, seeded lazily from the
   * recorded reads; null until then. A version is held as it travels; its kind is derived again
   * from the versions beside it whenever it is answered.
   */
  underwritingCases: Map<string, UnderwritingCaseVersion> | null;
  /**
   * Valuation suggestions derived this session, by id, in the order they were written. Nothing
   * is recorded: one exists only once a statement or a sponsor report is approved here.
   */
  suggestions: Map<string, SimSuggestion>;
  /**
   * Reporting packages started this session, by id. Nothing is recorded, so a package released
   * here is the prior release of the next one only until the page is reloaded or reset.
   */
  reportPackages: Map<string, SimReportPackage>;
  /**
   * Weekly reports issued this session, by id (rpt.weekly_issue, decision 0031 D29): each the
   * recorded report of its issuer, frozen. Gone with the session, never recorded.
   */
  weeklyIssues: Map<string, SimWeeklyIssue>;
  /**
   * The making of the package the reporting area opens on (decision 0031, D34): null until the
   * area first loads in the session and again after a reset, so the package is made once and
   * every request of the area waits for it.
   */
  openingPackage: Promise<void> | null;
  /**
   * The making of the issued weekly report the area opens on, kept the same way: null until an
   * issue is first asked for in the session and again after a reset.
   */
  openingIssue: Promise<void> | null;
  /**
   * The disclosure library, by version id (rpt.disclosure, decision 0031 D25): seeded lazily from
   * the recorded library, with every version written, approved or retired this session; null
   * until then and again after a reset.
   */
  disclosures: Map<string, DisclosureVersion> | null;
  /**
   * The approved statistics register, by id (rpt.approved_statistic, decision 0031 D26): seeded
   * lazily from the recorded register, with every statistic proposed, approved or withdrawn this
   * session; null until then and again after a reset.
   */
  statistics: Map<string, ApprovedStatistic> | null;
  /** The views that are kept of a page's list in this session, by id (ops.kept_view, decision 0041 D31). */
  views: Map<string, SimView>;
  audit: SimAuditEvent[];
  idempotency: Map<string, StoredResponse>;
}

/** Ids and clock for simulated records; injectable so tests are deterministic. */
export interface PreviewEnv {
  newId(): string;
  now(): string;
}

/**
 * A version 4 UUID. Browsers offer crypto.randomUUID only on secure pages (https or localhost);
 * elsewhere, such as a preview opened from a file, one is built from getRandomValues.
 */
export function newUuid(): string {
  const c: Crypto = globalThis.crypto;
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = c.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const defaultEnv: PreviewEnv = {
  newId: newUuid,
  now: () => new Date().toISOString(),
};

export function createPreviewState(): PreviewState {
  return {
    flags: new Map(),
    valuations: null,
    notices: null,
    intakeFiles: new Map(),
    weeklyFiles: new Map(),
    lookthroughRuns: new Map(),
    exceptions: new Map(),
    documents: new Map(),
    openedQuarters: new Set(),
    reminders: [],
    tasks: new Map(),
    scheduleEntries: new Map(),
    comments: [],
    batches: new Map(),
    runs: new Map(),
    values: new Map(),
    promotedQuarters: new Map(),
    outlooks: new Map(),
    wires: null,
    tickets: null,
    changeRequests: null,
    opportunities: null,
    closings: null,
    committee: null,
    confirmedClosings: new Map(),
    investments: new Map(),
    underwritingCases: null,
    suggestions: new Map(),
    reportPackages: new Map(),
    weeklyIssues: new Map(),
    openingPackage: null,
    openingIssue: null,
    disclosures: null,
    statistics: null,
    views: new Map(),
    audit: [],
    idempotency: new Map(),
  };
}

/** Forgets every simulated change; the next write seeds from the recordings again. */
export function resetPreviewState(state: PreviewState): void {
  state.flags.clear();
  state.valuations = null;
  state.notices = null;
  state.intakeFiles.clear();
  state.weeklyFiles.clear();
  state.lookthroughRuns.clear();
  state.exceptions.clear();
  state.documents.clear();
  state.openedQuarters.clear();
  state.reminders.length = 0;
  state.tasks.clear();
  state.scheduleEntries.clear();
  state.comments.length = 0;
  state.batches.clear();
  state.runs.clear();
  state.values.clear();
  state.promotedQuarters.clear();
  state.outlooks.clear();
  state.wires = null;
  state.tickets = null;
  state.changeRequests = null;
  state.opportunities = null;
  state.closings = null;
  state.committee = null;
  state.confirmedClosings.clear();
  state.investments.clear();
  state.underwritingCases = null;
  state.suggestions.clear();
  state.reportPackages.clear();
  state.weeklyIssues.clear();
  state.openingPackage = null;
  state.openingIssue = null;
  state.disclosures = null;
  state.statistics = null;
  state.views.clear();
  state.audit.length = 0;
  state.idempotency.clear();
}

/** The staged values of a run, in the order they were staged (schema order, then the narrative rows). */
export function valuesOfRun(state: PreviewState, runId: string): SimValue[] {
  return [...state.values.values()].filter((v) => v.runId === runId);
}

/** The newest run of a document by (createdAt, id), or null. */
export function latestRunOf(state: PreviewState, documentId: string): SimRun | null {
  let latest: SimRun | null = null;
  for (const run of state.runs.values()) {
    if (run.documentId !== documentId) continue;
    if (
      latest === null ||
      run.createdAt > latest.createdAt ||
      (run.createdAt === latest.createdAt && run.id > latest.id)
    )
      latest = run;
  }
  return latest;
}

/** The data exceptions opened about the rows of a file, whichever intake opened them (the file header's count). */
export function exceptionsOfFile(state: PreviewState, fileId: string): SimException[] {
  return [...state.exceptions.values()].filter((x) => x.context.intakeFileId === fileId);
}

/** The unfiltered lists the seeds read; the same paths the pages request (src/app/queries.ts). */
export const VALUATIONS_PATH = `/api/v1/valuations?limit=${LIST_LIMIT}`;
export const NOTICES_PATH = `/api/v1/capital-notices?limit=${LIST_LIMIT}`;
export const WIRES_PATH = `/api/v1/wire-instructions?limit=${LIST_LIMIT}`;
export const TICKETS_PATH = `/api/v1/trade-tickets?limit=${LIST_LIMIT}`;
export const CHANGE_REQUESTS_PATH = `/api/v1/change-requests?limit=${LIST_LIMIT}`;
export const OPPORTUNITIES_PATH = `/api/v1/opportunities?limit=${LIST_LIMIT}`;

/**
 * User ids behind a recorded display field. The API serves display names; a field that already
 * holds a user id maps to itself. A name two users share maps to both, so either one counts as
 * that person in segregation-of-duties checks.
 */
export function userIdsFor(users: readonly PreviewUser[], recorded: string | null): string[] {
  if (recorded === null) return [];
  const byId = users.filter((u) => u.userId === recorded).map((u) => u.userId);
  if (byId.length > 0) return byId;
  return users.filter((u) => u.displayName === recorded).map((u) => u.userId);
}

/** The id a precondition compares with the actor: the actor when they are one of the people behind the field. */
export function personFor(ids: readonly string[], actor: SimActor): string | null {
  return ids.includes(actor.userId) ? actor.userId : (ids[0] ?? null);
}

/**
 * Every recorded list for the path, largest first: the user who sees the most rows seeds the
 * records, and rows only other users see are added after. Lists that were not recorded with 200
 * (an endpoint answering 501, say) contribute nothing.
 */
function recordedLists<T extends { items: readonly unknown[] }>(
  recordings: Recordings,
  read: (credential: string) => T | undefined,
): T[] {
  const lists: T[] = [];
  for (const user of recordings.users) {
    const list = read(user.externalId);
    if (list !== undefined) lists.push(list);
  }
  return lists.sort((a, b) => b.items.length - a.items.length);
}

export function seedValuations(recordings: Recordings): Map<string, SimValuation> {
  const seeded = new Map<string, SimValuation>();
  const lists = recordedLists(recordings, (c) =>
    recordings.read(c, VALUATIONS_PATH, valuationPage),
  );
  for (const list of lists) {
    for (const row of list.items) {
      if (seeded.has(row.id)) continue;
      seeded.set(row.id, {
        row,
        origin: 'recorded',
        changed: false,
        vehicleId: null,
        preparedByIds: userIdsFor(recordings.users, row.preparedBy),
        dealTeamApprovedByIds: userIdsFor(recordings.users, row.dealTeamApprovedBy),
        approvedByIds: userIdsFor(recordings.users, row.approvedBy),
        approvals: [],
        inputs: null,
      });
    }
  }
  return seeded;
}

export function seedNotices(recordings: Recordings): Map<string, SimNotice> {
  const seeded = new Map<string, SimNotice>();
  const lists = recordedLists(recordings, (c) =>
    recordings.read(c, NOTICES_PATH, capitalNoticePage),
  );
  for (const list of lists) {
    for (const row of [...list.items, ...list.attention]) {
      if (!seeded.has(row.id))
        seeded.set(row.id, {
          row,
          changed: false,
          flags: null,
          cashFlows: [],
          payment: null,
          fundedBy: null,
        });
    }
  }
  return seeded;
}

/** The first recorded 200 body for the path among every user, parsed; undefined when nobody recorded one. */
export function readAny<T>(
  recordings: Recordings,
  path: string,
  schema: z.ZodType<T>,
): T | undefined {
  for (const user of recordings.users) {
    const found = recordings.read(user.externalId, path, schema);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * The recorded 200 body for the path that shows the most allocation lines: the one with the
 * fewest lines not shown (`hidden`), the first user's on a tie. A recording is one reader's view
 * and a client line follows the client's entitlement, so the first recording may hold none of a
 * deal's client lines while another holds them all. Undefined when nobody recorded a 200.
 */
export function readFullest<T>(
  recordings: Recordings,
  path: string,
  schema: z.ZodType<T>,
  hidden: (body: T) => number,
): T | undefined {
  let best: T | undefined;
  for (const user of recordings.users) {
    const found = recordings.read(user.externalId, path, schema);
    if (found !== undefined && (best === undefined || hidden(found) < hidden(best))) best = found;
  }
  return best;
}

/** The register as recorded (the roles that read it see every version; the register has no wall). */
export function seedWires(recordings: Recordings): Map<string, SimWireInstruction> {
  const seeded = new Map<string, SimWireInstruction>();
  for (const list of recordedLists(recordings, (c) =>
    recordings.read(c, WIRES_PATH, wireInstructionPage),
  )) {
    for (const row of list.items) {
      if (!seeded.has(row.id))
        seeded.set(row.id, { row, origin: 'recorded', changed: false, bankDetails: null });
    }
  }
  return seeded;
}

/**
 * The tickets as recorded: every row any user can see (a ticket follows its notice's wall). The
 * version a ticket was approved against is served to the register's readers only, so a list
 * recorded for another role names none: the first list that names it fills it in.
 */
export function seedTickets(recordings: Recordings): Map<string, SimTicket> {
  const seeded = new Map<string, SimTicket>();
  for (const list of recordedLists(recordings, (c) =>
    recordings.read(c, TICKETS_PATH, tradeTicketPage),
  )) {
    for (const row of list.items) {
      const seen = seeded.get(row.id);
      if (seen !== undefined) {
        seen.wireInstructionId ??= row.wireInstruction?.id ?? null;
        continue;
      }
      seeded.set(row.id, {
        id: row.id,
        capitalNoticeId: row.capitalNoticeId,
        amount: row.amount,
        currency: row.currency,
        fundingDate: row.fundingDate,
        preparedBy: row.preparedBy,
        preparedAt: row.preparedAt,
        approvedBy: row.approvedBy,
        approvedAt: row.approvedAt,
        wireInstructionId: row.wireInstruction?.id ?? null,
        state: row.state,
        rowVersion: row.rowVersion,
        origin: 'recorded',
        changed: false,
      });
    }
  }
  return seeded;
}

export function seedChangeRequests(recordings: Recordings): Map<string, SimChangeRequest> {
  const seeded = new Map<string, SimChangeRequest>();
  for (const list of recordedLists(recordings, (c) =>
    recordings.read(c, CHANGE_REQUESTS_PATH, changeRequestPage),
  )) {
    for (const row of list.items) {
      if (!seeded.has(row.id)) seeded.set(row.id, { row, origin: 'recorded', changed: false });
    }
  }
  return seeded;
}

/**
 * The board as recorded, each deal with the child rows of its recorded detail (the recording that
 * shows the most allocation lines, the first user's when they show the same); a deal with no
 * recorded detail carries its row alone. The totals of the lines are the recorded ones: the API
 * answers them over every line, whoever reads.
 */
export function seedOpportunities(recordings: Recordings): Map<string, SimOpportunity> {
  const seeded = new Map<string, SimOpportunity>();
  for (const list of recordedLists(recordings, (c) =>
    recordings.read(c, OPPORTUNITIES_PATH, opportunityPage),
  )) {
    for (const { fitFlags: _readerFlag, ...row } of list.items) {
      // The fund-fit flag is one reader's (decision 0033): the list route answers each reader
      // their own recorded one, so the record seeded here carries none.
      if (seeded.has(row.id)) continue;
      const detail = readFullest(
        recordings,
        `/api/v1/opportunities/${encodeURIComponent(row.id)}`,
        opportunityDetail,
        (d) => d.allocationTotals.hiddenLines,
      );
      seeded.set(row.id, {
        row,
        source: detail?.source ?? null,
        passNote: detail?.passNote ?? null,
        stageHistory: detail?.stageHistory ?? [],
        tasks: detail?.diligenceTasks ?? [],
        decisions: detail?.icDecisions ?? [],
        allocations: detail?.allocations ?? [],
        recordedTotals:
          detail === undefined
            ? null
            : {
                lines: detail.allocationTotals.lines,
                requested: detail.allocationTotals.requested,
                received: detail.allocationTotals.received,
                missingReceived: detail.allocationTotals.missingReceived,
              },
        closingId: detail?.closing?.id ?? null,
        positions: detail?.positions ?? [],
        order: seedEventOrder(detail),
        said: { ...nothingSaid(), conflict: detail?.gates.conflict.result ?? null },
        origin: 'recorded',
        changed: false,
      });
    }
  }
  return seeded;
}

/** The closings the recorded opportunities name, from their recorded details. */
export function seedClosings(
  recordings: Recordings,
  opportunities: ReadonlyMap<string, SimOpportunity>,
): Map<string, SimClosing> {
  const seeded = new Map<string, SimClosing>();
  for (const opp of opportunities.values()) {
    if (opp.closingId === null || seeded.has(opp.closingId)) continue;
    const detail = readFullest(
      recordings,
      `/api/v1/closings/${encodeURIComponent(opp.closingId)}`,
      closingDetail,
      (d) => d.allocationTieOut.hiddenLines,
    );
    if (detail === undefined) continue;
    seeded.set(detail.id, {
      id: detail.id,
      opportunityId: detail.opportunityId,
      investmentId: detail.investmentId,
      closeDate: detail.closeDate,
      commitmentAmount: detail.commitmentAmount,
      currency: detail.currency,
      state: detail.state,
      opsConfirmedBy: detail.opsConfirmedBy,
      opsConfirmedAt: detail.opsConfirmedAt,
      items: detail.items,
      legalTerms: detail.legalTerms,
      allocations: detail.allocations,
      rowVersion: detail.rowVersion,
      origin: 'recorded',
      changed: false,
    });
  }
  return seeded;
}

/**
 * Whether the credential may see a position a simulated close created (SEC-5.3): the position
 * sits behind every wall of the deal it came from, as the API carries the deal's walls to it. A
 * deal logged this session has no wall. A recorded deal is walled when any user's recording of
 * it answered 404; its position is then open only to the users whose own recording of the deal
 * answered 200 (the wall's members among the roles that read the pipeline).
 */
export function createdInvestmentVisible(
  state: PreviewState,
  recordings: Recordings,
  credential: string,
  sim: SimInvestment,
): boolean {
  const opportunity = state.opportunities?.get(sim.opportunityId);
  if (opportunity === undefined) return false;
  if (opportunity.origin === 'created') return true;
  const path = `/api/v1/opportunities/${encodeURIComponent(opportunity.row.id)}`;
  const walled = recordings.users.some((u) => recordings.status(u.externalId, path) === 404);
  return !walled || recordings.status(credential, path) === 200;
}

/** The key of a credential's recorded read of a position's base case: no query, any credential. */
const UNDERWRITING_READ_KEY = /^([^|]+)\|GET (\/api\/v1\/investments\/[^/?]+\/underwriting)$/;

/**
 * The base cases as recorded: every version in any user's recorded read of a position. A case
 * follows its position (a reader sees every version of it or none), so the first recording that
 * holds a version seeds it and the others add nothing. The reads have no list to start from, so
 * the recordings are found by their keys.
 */
export function seedUnderwritingCases(
  recordings: Recordings,
): Map<string, UnderwritingCaseVersion> {
  const seeded = new Map<string, UnderwritingCaseVersion>();
  for (const key of Object.keys(recordings.fixtures.responses)) {
    const match = UNDERWRITING_READ_KEY.exec(key);
    if (match === null) continue;
    const read = recordings.read(match[1] ?? '', match[2] ?? '', underwritingRead);
    for (const version of read?.versions ?? [])
      if (!seeded.has(version.id)) seeded.set(version.id, version);
  }
  return seeded;
}

export function ensureUnderwritingCases(
  state: PreviewState,
  recordings: Recordings,
): Map<string, UnderwritingCaseVersion> {
  return (state.underwritingCases ??= seedUnderwritingCases(recordings));
}

export function ensureValuations(
  state: PreviewState,
  recordings: Recordings,
): Map<string, SimValuation> {
  return (state.valuations ??= seedValuations(recordings));
}

export function ensureNotices(state: PreviewState, recordings: Recordings): Map<string, SimNotice> {
  return (state.notices ??= seedNotices(recordings));
}

export function ensureWires(
  state: PreviewState,
  recordings: Recordings,
): Map<string, SimWireInstruction> {
  return (state.wires ??= seedWires(recordings));
}

export function ensureTickets(state: PreviewState, recordings: Recordings): Map<string, SimTicket> {
  return (state.tickets ??= seedTickets(recordings));
}

export function ensureChangeRequests(
  state: PreviewState,
  recordings: Recordings,
): Map<string, SimChangeRequest> {
  return (state.changeRequests ??= seedChangeRequests(recordings));
}

export function ensureOpportunities(
  state: PreviewState,
  recordings: Recordings,
): Map<string, SimOpportunity> {
  return (state.opportunities ??= seedOpportunities(recordings));
}

export function ensureClosings(
  state: PreviewState,
  recordings: Recordings,
): Map<string, SimClosing> {
  return (state.closings ??= seedClosings(recordings, ensureOpportunities(state, recordings)));
}
