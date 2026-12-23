import {
  boolean,
  char,
  date,
  integer,
  jsonb,
  numeric,
  pgSchema,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { approvalColumns, lineageColumns, standardColumns } from './columns.js';

export const mon = pgSchema('mon');

export const valuationState = mon.enum('valuation_state', [
  'Draft',
  'OpsPrepared',
  'DealTeamApproved',
  'Locked',
  'Reopened',
]);
export const capitalNoticeState = mon.enum('capital_notice_state', [
  'Received',
  'Extracted',
  'Reviewed',
  'TicketDrafted',
  'TicketApproved',
  'Funded',
  'Reconciled',
]);
/** docs/18 section 11 (migration 0013). */
export const wireInstructionState = mon.enum('wire_instruction_state', [
  'Proposed',
  'Verified',
  'Rejected',
  'Superseded',
]);
export const tradeTicketState = mon.enum('trade_ticket_state', [
  'Drafted',
  'Approved',
  'Funded',
  'Withdrawn',
]);
/** docs/18 section 8. */
export const changeRequestState = mon.enum('change_request_state', [
  'Submitted',
  'Routed',
  'InProgress',
  'Applied',
  'Rejected',
]);

/** docs/18 section 13 (migration 0021). */
export const underwritingCaseState = mon.enum('underwriting_case_state', [
  'Draft',
  'Confirmed',
  'Superseded',
  'Withdrawn',
]);

/** docs/18 section 14 (migration 0023). */
export const valuationSuggestionState = mon.enum('valuation_suggestion_state', [
  'Open',
  'Accepted',
  'Dismissed',
  'Superseded',
]);

/** docs/18 section 24 (migration 0060): every versioned securities record. */
export const securityRecordState = mon.enum('security_record_state', [
  'Current',
  'Superseded',
  'Withdrawn',
]);

const money = (name: string) => numeric(name, { precision: 20, scale: 2 });
const rate = (name: string) => numeric(name, { precision: 12, scale: 8 });
const multiple = (name: string) => numeric(name, { precision: 12, scale: 6 });
/** A price or amount per share or unit (D24). */
const perShare = (name: string) => numeric(name, { precision: 24, scale: 10 });
/** A count of shares or units (D24). */
const shareCount = (name: string) => numeric(name, { precision: 24, scale: 8 });

export const quarterlyPerformance = mon.table('quarterly_performance', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id').notNull(),
  periodEnd: date('period_end').notNull(),
  revenueLtm: money('revenue_ltm'),
  ebitdaLtm: money('ebitda_ltm'),
  ev: money('ev'),
  netDebt: money('net_debt'),
  cash: money('cash'),
  totalEquity: money('total_equity'),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  highlights: jsonb('highlights').notNull().default([]),
  commentary: text('commentary'),
  isEntrySnapshot: boolean('is_entry_snapshot').notNull().default(false),
  status: text('status').notNull().default('record_status.draft'),
  ...lineageColumns,
  ...approvalColumns,
  calcVersion: text('calc_version'),
  ...standardColumns,
});

export const creditTerms = mon.table('credit_terms', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id').notNull().unique(),
  facilityType: text('facility_type').notNull(),
  seniorityRank: integer('seniority_rank').notNull().default(1),
  commitmentAmount: money('commitment_amount').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  baseRate: text('base_rate').notNull(),
  floor: rate('floor'),
  spread: rate('spread').notNull(),
  cashCoupon: rate('cash_coupon').notNull().default('0'),
  pikCoupon: rate('pik_coupon').notNull().default('0'),
  oid: rate('oid').notNull().default('0'),
  upfrontFee: rate('upfront_fee').notNull().default('0'),
  maturityDate: date('maturity_date').notNull(),
  paymentFrequency: text('payment_frequency').notNull().default('quarterly'),
  amortization: jsonb('amortization').notNull().default([]),
  callProtection: jsonb('call_protection').notNull().default([]),
  covenants: jsonb('covenants').notNull().default([]),
  effectiveDate: date('effective_date').notNull(),
  sourceDocumentId: uuid('source_document_id'),
  status: text('status').notNull().default('record_status.draft'),
  ...approvalColumns,
  ...standardColumns,
});

export const creditPerformance = mon.table('credit_performance', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id').notNull(),
  periodEnd: date('period_end').notNull(),
  parValue: money('par_value'),
  costBasis: money('cost_basis'),
  fairValue: money('fair_value'),
  accruedInterest: money('accrued_interest'),
  cashInterestLtm: money('cash_interest_ltm'),
  pikCapitalizedLtm: money('pik_capitalized_ltm'),
  principalRepaidLtm: money('principal_repaid_ltm'),
  fundedAmount: money('funded_amount'),
  ebitdaLtm: money('ebitda_ltm'),
  cashInterestExpenseLtm: money('cash_interest_expense_ltm'),
  netDebtThroughTranche: money('net_debt_through_tranche'),
  ev: money('ev'),
  dscrInputs: jsonb('dscr_inputs').notNull().default({}),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  covenantStatus: text('covenant_status'),
  paymentStatus: text('payment_status'),
  highlights: jsonb('highlights').notNull().default([]),
  commentary: text('commentary'),
  isEntrySnapshot: boolean('is_entry_snapshot').notNull().default(false),
  status: text('status').notNull().default('record_status.draft'),
  ...lineageColumns,
  ...approvalColumns,
  calcVersion: text('calc_version'),
  ...standardColumns,
});

export const valuation = mon.table('valuation', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id').notNull(),
  periodEnd: date('period_end').notNull(),
  version: integer('version').notNull(),
  method: text('method').notNull(),
  inputs: jsonb('inputs').notNull().default({}),
  fairValue: money('fair_value').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  state: valuationState('state').notNull().default('Draft'),
  lockHash: text('lock_hash'),
  preparedBy: uuid('prepared_by'),
  dealTeamApprovedBy: uuid('deal_team_approved_by'),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  reopenReason: text('reopen_reason'),
  calcVersion: text('calc_version'),
  ...standardColumns,
});

export const valuationApproval = mon.table('valuation_approval', {
  id: uuid('id').primaryKey().defaultRandom(),
  valuationId: uuid('valuation_id').notNull(),
  approverId: uuid('approver_id').notNull(),
  step: text('step').notNull(),
  decision: text('decision').notNull(),
  comment: text('comment'),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
});

export const capitalNotice = mon.table('capital_notice', {
  id: uuid('id').primaryKey().defaultRandom(),
  noticeType: text('notice_type').notNull(),
  vehicleId: uuid('vehicle_id').notNull(),
  investmentId: uuid('investment_id'),
  commitmentId: uuid('commitment_id'),
  issueDate: date('issue_date').notNull(),
  dueDate: date('due_date').notNull(),
  amount: money('amount').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  split: jsonb('split').notNull().default({}),
  ilpaFields: jsonb('ilpa_fields').notNull().default({}),
  preferredFundingDate: date('preferred_funding_date'),
  state: capitalNoticeState('state').notNull().default('Received'),
  sourceDocumentId: uuid('source_document_id'),
  scenarioTag: text('scenario_tag'),
  /** SEC-12.4: the notice text matched capitalActivity.urgencyPhrases. */
  urgencyFlag: boolean('urgency_flag').notNull().default(false),
  /** SEC-12.4: the instructions changed, or a new wire version was proposed for the counterparty. */
  wireChangeFlag: boolean('wire_change_flag').notNull().default(false),
  fundedAt: timestamp('funded_at', { withTimezone: true }),
  /**
   * Who confirmed the funding. With no `fundedAt`: who was the last to say whether a payment on
   * record is this notice's own (docs/18 section 3).
   */
  fundedBy: uuid('funded_by'),
  ...standardColumns,
});

/**
 * The wire instruction register (SEC-12.2, migration 0013): one row per version of a counterparty's
 * instructions (a sponsor fund or an investment, never both). bankDetailsEnc is the AES-256-GCM
 * ciphertext of the JSON bank details (packages/db/src/fieldCrypto.ts); nothing here is plaintext.
 */
export const wireInstruction = mon.table('wire_instruction', {
  id: uuid('id').primaryKey().defaultRandom(),
  sponsorFundId: uuid('sponsor_fund_id'),
  investmentId: uuid('investment_id'),
  counterpartyName: text('counterparty_name').notNull(),
  version: integer('version').notNull(),
  bankDetailsEnc: text('bank_details_enc').notNull(),
  /** "<bank> ****<last 4>", what every page shows. */
  bankDetailsMasked: text('bank_details_masked').notNull(),
  state: wireInstructionState('state').notNull().default('Proposed'),
  proposedBy: uuid('proposed_by').notNull(),
  proposedAt: timestamp('proposed_at', { withTimezone: true }).notNull().defaultNow(),
  /** How the instruction reached us, in plain words; never a document or an email body. */
  sourceNote: text('source_note'),
  /** The second person who made the callback (never the proposer). */
  callbackBy: uuid('callback_by'),
  callbackAt: timestamp('callback_at', { withTimezone: true }),
  /** prior_instruction, sponsor_website, known_contact or fund_administrator. */
  callbackNumberSource: text('callback_number_source'),
  /** confirmed or not_confirmed. */
  callbackResult: text('callback_result'),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  rejectionReason: text('rejection_reason'),
  /** The one version in use per counterparty; only a Verified version can be active. */
  active: boolean('active').notNull().default(false),
  ...standardColumns,
});

/**
 * Dual control on funding (SEC-12.3, migration 0013): one ticket per capital notice, prepared by one
 * person and approved by another against the Verified wire instruction version it names.
 */
export const tradeTicket = mon.table('trade_ticket', {
  id: uuid('id').primaryKey().defaultRandom(),
  capitalNoticeId: uuid('capital_notice_id').notNull().unique(),
  /** The version the ticket was approved against; null until approved. */
  wireInstructionId: uuid('wire_instruction_id'),
  amount: money('amount').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  fundingDate: date('funding_date').notNull(),
  preparedBy: uuid('prepared_by').notNull(),
  preparedAt: timestamp('prepared_at', { withTimezone: true }).notNull().defaultNow(),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  state: tradeTicketState('state').notNull().default('Drafted'),
  withdrawnReason: text('withdrawn_reason'),
  ...standardColumns,
});

/**
 * A change to a position the deal team reports and operations applies in a period (docs/04 M11,
 * docs/18 section 8, migration 0013). appliedPeriod is the quarter end the change was applied in.
 */
export const dealChangeRequest = mon.table('deal_change_request', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id').notNull(),
  /** A change_type.* code. */
  changeType: text('change_type').notNull(),
  effectiveDate: date('effective_date').notNull(),
  /** A small map of plain values. */
  details: jsonb('details').notNull().default({}),
  /** One line, plain words. */
  summary: text('summary').notNull(),
  ownerId: uuid('owner_id'),
  submittedBy: uuid('submitted_by').notNull(),
  state: changeRequestState('state').notNull().default('Submitted'),
  appliedPeriod: date('applied_period'),
  appliedBy: uuid('applied_by'),
  appliedAt: timestamp('applied_at', { withTimezone: true }),
  rejectionReason: text('rejection_reason'),
  ...standardColumns,
});

export const cashFlow = mon.table('cash_flow', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id'),
  commitmentId: uuid('commitment_id'),
  flowDate: date('flow_date').notNull(),
  flowType: text('flow_type').notNull(),
  amount: money('amount').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  sourceNoticeId: uuid('source_notice_id'),
  status: text('status').notNull().default('record_status.draft'),
  ...lineageColumns,
  ...approvalColumns,
  ...standardColumns,
});

/**
 * What a schedule or a capital account statement states about one position at a date, kept as
 * stated (migration 0055, decision 0041 D8, docs/08 section 18): exactly one of investmentId and
 * commitmentId. Paid in, distributions and the amounts of a period are positive; a gain, a value
 * and an unfunded amount are signed. One approved row per position, date and source; a
 * restatement supersedes the earlier row.
 */
export const positionStatement = mon.table('position_statement', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id'),
  commitmentId: uuid('commitment_id'),
  asOf: date('as_of').notNull(),
  periodStart: date('period_start'),
  /** 'schedule' or 'capital_account'. */
  sourceKind: text('source_kind').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  committed: money('committed'),
  cost: money('cost'),
  paidIn: money('paid_in'),
  distributions: money('distributions'),
  recallable: money('recallable'),
  unfunded: money('unfunded'),
  opening: money('opening'),
  contributionsInPeriod: money('contributions_in_period'),
  distributionsInPeriod: money('distributions_in_period'),
  feesInPeriod: money('fees_in_period'),
  gainInPeriod: money('gain_in_period'),
  value: money('value'),
  ownership: numeric('ownership', { precision: 12, scale: 8 }),
  statedMultiple: numeric('stated_multiple', { precision: 12, scale: 6 }),
  statedIrr: numeric('stated_irr', { precision: 12, scale: 8 }),
  /**
   * The share a part sold on this day was of what was held, what it had cost, and the payment and
   * the notice of its sale where they were recorded together (migration 0103, docs/08 section 27).
   */
  shareSold: numeric('share_sold', { precision: 12, scale: 8 }),
  costSold: money('cost_sold'),
  saleFlowId: uuid('sale_flow_id'),
  saleNoticeId: uuid('sale_notice_id'),
  note: text('note'),
  status: text('status').notNull().default('record_status.draft'),
  ...lineageColumns,
  ...approvalColumns,
  ...standardColumns,
});

/**
 * What a sponsor's fund states of one company it holds at a date: the whole fund's cost, value and
 * share, never ours (migration 0057, decision 0041 D22). A restatement supersedes the row.
 */
export const fundHoldingValue = mon.table('fund_holding_value', {
  id: uuid('id').primaryKey().defaultRandom(),
  sponsorFundId: uuid('sponsor_fund_id').notNull(),
  portfolioCompanyId: uuid('portfolio_company_id').notNull(),
  asOf: date('as_of').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  cost: money('cost'),
  value: money('value'),
  ownership: numeric('ownership', { precision: 12, scale: 8 }),
  status: text('status').notNull().default('record_status.draft'),
  ...lineageColumns,
  ...approvalColumns,
  ...standardColumns,
});

/**
 * What a vehicle plans to commit to funds of one vintage year (migration 0059, docs/08 section 14,
 * decision 0041 D22). A year planned at nothing is zero; a changed plan supersedes the row.
 */
export const pacingPlan = mon.table('pacing_plan', {
  id: uuid('id').primaryKey().defaultRandom(),
  vehicleId: uuid('vehicle_id').notNull(),
  year: integer('year').notNull(),
  targetCommitments: money('target_commitments').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  status: text('status').notNull().default('record_status.draft'),
  ...lineageColumns,
  ...approvalColumns,
  ...standardColumns,
});

/**
 * What a vehicle keeps back and does not invest, from a day on, with the reason (migration 0103,
 * docs/08 rule 27.4, decision 0041 D27). The last one dated on or before a day is in force on it; a
 * changed one supersedes the row, and one of zero says that nothing is kept back any more.
 */
export const vehicleReserve = mon.table('vehicle_reserve', {
  id: uuid('id').primaryKey().defaultRandom(),
  vehicleId: uuid('vehicle_id').notNull(),
  asOf: date('as_of').notNull(),
  amount: money('amount').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('record_status.draft'),
  ...lineageColumns,
  ...approvalColumns,
  ...standardColumns,
});

/**
 * At most a share of what was committed in one company, sponsor, sector, region or fund, for a
 * vehicle or a client, from a day on (migration 0103, docs/08 rule 27.5, decision 0041 D27), with
 * the document that says so. Kept as a reserve is; a share of 1 says that the limit no longer holds.
 */
export const exposureLimit = mon.table('exposure_limit', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Whose it is: exactly one of the two. */
  vehicleId: uuid('vehicle_id'),
  clientId: uuid('client_id'),
  measure: text('measure').notNull(),
  asOf: date('as_of').notNull(),
  share: numeric('share', { precision: 12, scale: 8 }).notNull(),
  document: text('document'),
  page: text('page'),
  note: text('note'),
  status: text('status').notNull().default('record_status.draft'),
  ...lineageColumns,
  ...approvalColumns,
  ...standardColumns,
});

export const realizationOutlook = mon.table('realization_outlook', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id').notNull().unique(),
  horizonMonths: integer('horizon_months').notNull().default(18),
  outlook: text('outlook').notNull(),
  note: text('note'),
  setBy: uuid('set_by'),
  setAt: timestamp('set_at', { withTimezone: true }).notNull().defaultNow(),
  ...standardColumns,
});

/**
 * The sponsor's underwritten base case of a position, one row per version (docs/04 M9, docs/08
 * section 11, docs/18 section 13, migration 0021, decision 0022). A case starts as a Draft, a second
 * person confirms it, and a Confirmed case never changes: a correction dated as it is supersedes
 * it, a later date is a re-underwriting and both stay.
 */
export const underwritingCase = mon.table('underwriting_case', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id').notNull(),
  version: integer('version').notNull(),
  /** equity (plan points and exit terms) or credit (the underwritten yield and loss rate). */
  form: text('form').notNull(),
  state: underwritingCaseState('state').notNull().default('Draft'),
  /** The date the case was underwritten as of. */
  caseDate: date('case_date').notNull(),
  /** The planned exit; for a loan, the expected repayment. */
  plannedExitDate: date('planned_exit_date').notNull(),
  /** EV / EBITDA at the planned exit: an equity case has one, a loan has none. */
  exitMultiple: multiple('exit_multiple'),
  /** Gross, from our entry to the planned exit. */
  grossMoic: multiple('gross_moic').notNull(),
  grossIrr: rate('gross_irr').notNull(),
  /** A loan only. */
  underwrittenYield: rate('underwritten_yield'),
  annualLossRate: rate('annual_loss_rate'),
  /** Covers the plan points too; US dollars only in the prototype. */
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  note: text('note'),
  /** Why this version replaces or follows the one before it; required from version 2. */
  revisionReason: text('revision_reason'),
  /** Set when, and only when, the case is Withdrawn. */
  withdrawnReason: text('withdrawn_reason'),
  /** Outside a Draft a case names a document of the position or a note on where the model is held. */
  sourceDocumentId: uuid('source_document_id'),
  sourcePage: integer('source_page'),
  /** Sheet and cell. */
  sourceLocator: text('source_locator'),
  sourceNote: text('source_note'),
  /** The last person to change the figures, and when; every edit resets both. */
  enteredBy: uuid('entered_by').notNull(),
  enteredAt: timestamp('entered_at', { withTimezone: true }).notNull().defaultNow(),
  /** Never the person who last changed the figures (SEC-5.6). */
  confirmedBy: uuid('confirmed_by'),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  ...standardColumns,
});

/**
 * The plan of an equity case at one date (migration 0021): revenue and EBITDA are the twelve months
 * ending on periodEnd and net debt is at that date, the basis quarterlyPerformance uses. A figure
 * the sponsor did not give is null. Written only while the case is a Draft.
 */
export const underwritingCasePoint = mon.table('underwriting_case_point', {
  id: uuid('id').primaryKey().defaultRandom(),
  caseId: uuid('case_id').notNull(),
  periodEnd: date('period_end').notNull(),
  revenueLtm: money('revenue_ltm'),
  ebitdaLtm: money('ebitda_ltm'),
  netDebt: money('net_debt'),
  ...standardColumns,
});

/**
 * A mark the platform worked out from an approved capital account statement or sponsor report,
 * for one position and one calendar quarter (docs/04 M10, docs/08 section 12, docs/18 section 14,
 * migration 0023, decision 0023). Written by the system actor only and never a mark itself: a
 * person in operations opens a draft valuation from it, puts it on a Draft already open or
 * dismisses it, and a later approval replaces it. It keeps its figures and its source for good.
 */
export const valuationSuggestion = mon.table('valuation_suggestion', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The position, and so the wall. */
  investmentId: uuid('investment_id').notNull(),
  /** A calendar quarter end. */
  periodEnd: date('period_end').notNull(),
  /** capital_account_balance, sponsor_equity_value or held_multiple: one source, never a blend. */
  basis: text('basis').notNull(),
  /** The valuation method a draft opened from the suggestion carries. */
  method: text('method').notNull(),
  /** Dollars to the cent, above zero; null when there is a reason instead. */
  suggestedValue: money('suggested_value'),
  /** Why there is no value (a reason of docs/08 section 12); null when there is one. */
  reasonCode: text('reason_code'),
  /** `{ inputs: [{ key, value, periodEnd, source: { kind, id, page }, edited }] }`. */
  workings: jsonb('workings').notNull().default({ inputs: [] }),
  /** The document of the approved run that produced the row. */
  sourceDocumentId: uuid('source_document_id').notNull(),
  extractionRunId: uuid('extraction_run_id').notNull(),
  /** Where the first input read from that document sits; null when none was read from it. */
  sourcePage: integer('source_page'),
  sourceLocator: text('source_locator'),
  /** The approver of each run an input came from, and whoever typed one. */
  sourceReviewerIds: uuid('source_reviewer_ids').array().notNull().default([]),
  promptVersion: text('prompt_version'),
  modelId: text('model_id'),
  calcVersion: text('calc_version').notNull(),
  state: valuationSuggestionState('state').notNull().default('Open'),
  /** Who moved the suggestion out of Open: a person in operations, or the system actor. */
  decidedBy: uuid('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  /** Set when, and only when, the suggestion is Dismissed. */
  decisionReason: text('decision_reason'),
  /** The draft valuation the suggestion was accepted onto; set when, and only when, Accepted. */
  valuationId: uuid('valuation_id'),
  /** better_source, figures_changed, mark_locked or position_closed; set when, and only when, Superseded. */
  supersededReason: text('superseded_reason'),
  /** The suggestion written in its place (the first two reasons only). */
  supersededById: uuid('superseded_by_id'),
  ...standardColumns,
});

/**
 * The identity of a class of security a company issued, entered through one position (migration
 * 0060, decision 0035). Never versioned and never deleted: its terms are versions, and only a name
 * or a type that was misread is corrected.
 */
export const securityClass = mon.table('security_class', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The co-investment or continuation vehicle position it was entered through: the wall (D21). */
  investmentId: uuid('investment_id').notNull(),
  /** That position's company. */
  portfolioCompanyId: uuid('portfolio_company_id').notNull(),
  /** Unique per position ignoring case, spaces and marks. */
  shortName: text('short_name').notNull(),
  /** A `security_type.*` code. */
  securityType: text('security_type').notNull(),
  /** The staged row its first version was promoted from. */
  intakeRowId: uuid('intake_row_id').notNull(),
  ...standardColumns,
});

/**
 * The life every versioned securities record shares (docs/18 section 24): its version, a state that
 * changes only by being superseded or withdrawn, the reasons, and the position it was entered
 * through with that position's company (the wall, D21). A class version's record is its class; the
 * other records keep `record_key`, the id of their first version.
 */
const securityRecordLife = {
  version: integer('version').notNull(),
  state: securityRecordState('state').notNull().default('Current'),
  /** Required from version 2. */
  revisionReason: text('revision_reason'),
  /** Set when, and only when, the version is Withdrawn. */
  withdrawnReason: text('withdrawn_reason'),
  investmentId: uuid('investment_id').notNull(),
  portfolioCompanyId: uuid('portfolio_company_id').notNull(),
};

/** Where a versioned securities record was read, and who promoted it (SEC-9.4, SEC-5.6). */
const securityRecordSource = {
  /** A document of the position, or a note on where it was read (SEC-9.4). */
  sourceDocumentId: uuid('source_document_id'),
  sourcePage: integer('source_page'),
  sourceLocator: text('source_locator'),
  sourceNote: text('source_note'),
  /** The staged row it was promoted from. */
  intakeRowId: uuid('intake_row_id').notNull(),
  /** All three or none: the reading of a term document only. */
  extractionRunId: uuid('extraction_run_id'),
  promptVersion: text('prompt_version'),
  modelId: text('model_id'),
  /** Who submitted the staged row, everyone who changed it in order, and who approved it (SEC-5.6). */
  enteredBy: uuid('entered_by').notNull(),
  changedBy: uuid('changed_by').array().notNull().default([]),
  approvedBy: uuid('approved_by').notNull(),
  approvedAt: timestamp('approved_at', { withTimezone: true }).notNull(),
};

/**
 * One version of a class's terms (migration 0060, docs/18 section 24). Promoted from a staged row
 * by the system actor and immutable but for being superseded or withdrawn. It holds the terms its
 * source stated and null for the rest: the terms in effect on a date are those of every Current
 * version up to it. Completeness is a staging finding, not a database check.
 */
export const securityClassVersion = mon.table('security_class_version', {
  id: uuid('id').primaryKey().defaultRandom(),
  classId: uuid('class_id').notNull(),
  ...securityRecordLife,
  // Identity and economics.
  effectiveFrom: date('effective_from').notNull(),
  nameInDocuments: text('name_in_documents').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  /** Zero is non-voting; null when votes follow the conversion ratio. */
  votesPerShare: shareCount('votes_per_share'),
  votesAsConverted: boolean('votes_as_converted'),
  parValue: perShare('par_value'),
  originalIssuePrice: perShare('original_issue_price'),
  /** The class received on conversion or exercise, or shared with by a profits interest. */
  underlyingClassId: uuid('underlying_class_id'),
  // Preference and rank.
  /** 1 is paid first; equal ranks are paid side by side. */
  seniorityRank: smallint('seniority_rank'),
  preferenceMultiple: multiple('preference_multiple'),
  preferenceBase: text('preference_base'),
  preferenceStatedAmount: perShare('preference_stated_amount'),
  participation: text('participation'),
  participationCapMultiple: multiple('participation_cap_multiple'),
  participationCapBasis: text('participation_cap_basis'),
  minimumMultiple: multiple('minimum_multiple'),
  minimumReturnRate: rate('minimum_return_rate'),
  // Dividends or interest.
  /** Annual. */
  dividendRate: rate('dividend_rate'),
  dividendCumulative: boolean('dividend_cumulative'),
  dividendForm: text('dividend_form'),
  dividendElectionDefault: text('dividend_election_default'),
  compounding: text('compounding'),
  dayCount: text('day_count'),
  accrualStartDate: date('accrual_start_date'),
  firstCompoundingDate: date('first_compounding_date'),
  accruedInPreference: boolean('accrued_in_preference'),
  pikIssuePrice: perShare('pik_issue_price'),
  fractionalShareRule: text('fractional_share_rule'),
  fractionalPlaces: smallint('fractional_places'),
  // Conversion and anti-dilution.
  convertible: boolean('convertible'),
  conversionPrice: perShare('conversion_price'),
  conversionRatioStated: perShare('conversion_ratio_stated'),
  conversionNumerator: text('conversion_numerator'),
  accruedOnConversion: text('accrued_on_conversion'),
  conversionPricePlaces: smallint('conversion_price_places'),
  antiDilution: text('anti_dilution'),
  antiDilutionCountsPreferred: boolean('anti_dilution_counts_preferred'),
  antiDilutionCountsOptions: boolean('anti_dilution_counts_options'),
  antiDilutionCountsPool: boolean('anti_dilution_counts_pool'),
  antiDilutionCountsWarrants: boolean('anti_dilution_counts_warrants'),
  // Options, warrants, profits interests, notes and SAFEs.
  exercisePrice: perShare('exercise_price'),
  expiryDate: date('expiry_date'),
  participationThreshold: perShare('participation_threshold'),
  maturityDate: date('maturity_date'),
  saleRepaymentMultiple: multiple('sale_repayment_multiple'),
  saleConversionPrice: perShare('sale_conversion_price'),
  /** Shown only. */
  valuationCap: money('valuation_cap'),
  /** Shown only. */
  discountRate: rate('discount_rate'),
  /** What the person who gave the terms wrote beside them. */
  note: text('note'),
  ...securityRecordSource,
  ...standardColumns,
});

/**
 * One right of a class (migration 0060), one row per version. It belongs to the class and not to
 * a version of its terms, so new terms leave it in force.
 */
export const securityRight = mon.table('security_right', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The id of the record's first version: a correction keeps it. */
  recordKey: uuid('record_key').notNull(),
  ...securityRecordLife,
  /** A class entered through the same position. */
  securityClassId: uuid('security_class_id').notNull(),
  /** A `right_type.*` code. */
  rightType: text('right_type').notNull(),
  /** The right in plain words. */
  summary: text('summary').notNull(),
  /** Whether the right changes who gets what in a sale of the company today; null while nobody has said. */
  affectsWaterfall: boolean('affects_waterfall'),
  /** What the person who gave the right wrote beside it. */
  note: text('note'),
  ...securityRecordSource,
  ...standardColumns,
});

/**
 * A company's share counts on a date as recorded through one position (migration 0061, docs/08 rule
 * 15.5), one row per version: of every class, or of the ones its source counts. Several of one
 * date are read as one table; the waterfall needs every class counted (rule 15.7).
 */
export const capitalTable = mon.table('capital_table', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The id of the record's first version: a correction keeps it. */
  recordKey: uuid('record_key').notNull(),
  ...securityRecordLife,
  asOfDate: date('as_of_date').notNull(),
  /** Whether its source lists every class the company has. */
  isComplete: boolean('is_complete').notNull(),
  /** The unissued option pool on the date. */
  reservedUnissuedOptions: shareCount('reserved_unissued_options'),
  ...securityRecordSource,
  ...standardColumns,
});

/**
 * One class's count in one table version (migration 0061), written with a Current version and
 * immutable with it. The holder groups are counts, never names (SEC-6.4); when all four are given
 * they sum to the count.
 */
export const capitalTableLine = mon.table('capital_table_line', {
  id: uuid('id').primaryKey().defaultRandom(),
  capitalTableId: uuid('capital_table_id').notNull(),
  investmentId: uuid('investment_id').notNull(),
  portfolioCompanyId: uuid('portfolio_company_id').notNull(),
  /** A class entered through the same position. */
  securityClassId: uuid('security_class_id').notNull(),
  outstanding: shareCount('outstanding').notNull(),
  heldBySponsor: shareCount('held_by_sponsor'),
  heldByManagement: shareCount('held_by_management'),
  heldByCoInvestors: shareCount('held_by_co_investors'),
  heldByOthers: shareCount('held_by_others'),
  ...standardColumns,
});

/**
 * A change of a count or a term on a date (migration 0061, docs/08 rules 15.1 to 15.5), one row per
 * version. Which fields each kind needs is a staging finding, not a database check.
 */
export const capitalEvent = mon.table('capital_event', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The id of the record's first version: a correction keeps it. */
  recordKey: uuid('record_key').notNull(),
  ...securityRecordLife,
  eventDate: date('event_date').notNull(),
  /** The order within a date, when the documents give one. */
  sequence: smallint('sequence'),
  /** A `capital_event_kind.*` code. */
  eventKind: text('event_kind').notNull(),
  /** The class the event changes; null only for a pool change. */
  securityClassId: uuid('security_class_id'),
  /** The class received in a conversion or an exercise. */
  counterClassId: uuid('counter_class_id'),
  /** The signed change to the class outstanding; for a transfer, the count moved. */
  shares: shareCount('shares'),
  /** The signed change to the counter class. */
  counterShares: shareCount('counter_shares'),
  /** The issue, exercise, redemption or repurchase price. */
  pricePerShare: perShare('price_per_share'),
  /** Both or neither: split_from shares become split_to. */
  splitFrom: shareCount('split_from'),
  splitTo: shareCount('split_to'),
  newConversionPrice: perShare('new_conversion_price'),
  /** The record key of the issue behind an adjustment, an event of the same position. */
  triggeringEventKey: uuid('triggering_event_key'),
  dividendPerShare: perShare('dividend_per_share'),
  /** The `dividend_form.*` a dividend election chose. */
  election: text('election'),
  /** The unissued option pool after an expiry, a forfeiture or a pool change. */
  poolAfter: shareCount('pool_after'),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  /** Required for an unexplained difference and a pool change. */
  reason: text('reason'),
  ...securityRecordSource,
  ...standardColumns,
});

/**
 * A change to what a position holds of one class (migration 0062, D4, docs/08 rules 15.5 and
 * 15.10), one row per version, with signed shares and signed cost whose signs follow its kind.
 * Held through a vehicle, it records the vehicle's shares and cost; our share of the vehicle is
 * `vehicleInterest`. The cost relieved on a disposal is entered from the fund accounting record.
 */
export const holdingMovement = mon.table('holding_movement', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The id of the record's first version: a correction keeps it. */
  recordKey: uuid('record_key').notNull(),
  ...securityRecordLife,
  /** A class entered through the same position. */
  securityClassId: uuid('security_class_id').notNull(),
  movementDate: date('movement_date').notNull(),
  /** A `movement_kind.*` code. */
  movementKind: text('movement_kind').notNull(),
  /** `held_via.direct` or `held_via.vehicle`. */
  heldVia: text('held_via').notNull(),
  /** The signed change to the shares held; never zero. */
  shares: shareCount('shares').notNull(),
  /** The signed change to the cost: added, relieved, or zero for PIK shares and a split; null when nobody said. */
  cost: money('cost'),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  /** The approved cash flow of the same position that a sale, a redemption or cash in lieu produced. */
  cashFlowId: uuid('cash_flow_id'),
  /** The record key of the capital event of the same position that the movement belongs to. */
  capitalEventKey: uuid('capital_event_key'),
  ...securityRecordSource,
  ...standardColumns,
});

/**
 * Our share of the vehicle a position holds its shares through, on a date (migration 0062, D5),
 * one row per version: above zero and at most one. Our look-through shares are the movements'
 * shares times the latest Current share on or before the date.
 */
export const vehicleInterest = mon.table('vehicle_interest', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The id of the record's first version: a correction keeps it. */
  recordKey: uuid('record_key').notNull(),
  ...securityRecordLife,
  asOfDate: date('as_of_date').notNull(),
  shareOfVehicle: rate('share_of_vehicle').notNull(),
  ...securityRecordSource,
  ...standardColumns,
});

/**
 * A person's word that the classes recorded through a position are all the company has, or that
 * they are not (migration 0062). Insert only: the latest of a position counts, and it is in force
 * while every class on record is one it names.
 */
export const classListStatement = mon.table('class_list_statement', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id').notNull(),
  portfolioCompanyId: uuid('portfolio_company_id').notNull(),
  isComplete: boolean('is_complete').notNull(),
  /** The classes on record when it was said. */
  classIds: uuid('class_ids').array().notNull(),
  statedBy: uuid('stated_by').notNull(),
  statedAt: timestamp('stated_at', { withTimezone: true }).notNull(),
  /** The order in which the statements of a position were made. */
  sequence: integer('sequence').notNull(),
  ...standardColumns,
});
