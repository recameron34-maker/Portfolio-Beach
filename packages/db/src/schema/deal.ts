import {
  boolean,
  char,
  date,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { bytea, standardColumns, takenOut } from './columns.js';

export const deal = pgSchema('deal');

/** docs/18 section 4. */
export const dealStage = deal.enum('stage', [
  'Sourced',
  'Screening',
  'Prescreen',
  'Diligence',
  'IC',
  'Approved',
  'Closing',
  'Closed',
  'Passed',
]);
/** docs/18 section 12. */
export const closingState = deal.enum('closing_state', ['Open', 'OpsConfirmed']);

const money = (name: string) => numeric(name, { precision: 20, scale: 2 });
const share = (name: string) => numeric(name, { precision: 12, scale: 8 });

/** Where one term of a deal was read: the words given with it, the cell of a file, or by hand. */
export interface TermSource {
  /** What the person or the row said it was read in, such as a paper and its page. */
  from: string | null;
  fileName: string | null;
  sheet: string | null;
  row: number | null;
  /** The day it was put on record. */
  on: string;
}

/**
 * The pipeline record (docs/04 M5 skeleton, migration 0013). The company is a name until known as a
 * portfolio company; the investment is set on close. The wall is on the opportunity itself
 * (core.walled_record entity 'opportunity').
 */
export const opportunity = deal.table('opportunity', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  companyName: text('company_name').notNull(),
  portfolioCompanyId: uuid('portfolio_company_id'),
  sponsorId: uuid('sponsor_id').notNull(),
  sponsorFundId: uuid('sponsor_fund_id'),
  /** A core.taxonomy_term code of the deal_type domain. */
  dealType: text('deal_type').notNull(),
  sector: text('sector'),
  geography: text('geography'),
  stage: dealStage('stage').notNull().default('Sourced'),
  /** The deal lead. */
  ownerId: uuid('owner_id'),
  receivedDate: date('received_date').notNull(),
  targetCommitment: money('target_commitment'),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  source: text('source'),
  /** A pass_reason.* code; null on a Passed deal only when it was brought in without one. */
  passReasonCode: text('pass_reason_code'),
  passNote: text('pass_note'),
  /** Set on close; unique, so one opportunity becomes at most one position. */
  investmentId: uuid('investment_id').unique(),
  scenarioTag: text('scenario_tag'),
  /** The day our answer is due. */
  answerBy: date('answer_by'),
  /** The day somebody expects it to close; the close date itself is deal.closing's alone. */
  expectedClose: date('expected_close'),
  parkedUntil: date('parked_until'),
  nextStep: text('next_step'),
  /** A strategy.* code. */
  strategy: text('strategy'),
  roundSize: money('round_size'),
  offeredAmount: money('offered_amount'),
  offeredFee: share('offered_fee'),
  offeredCarry: share('offered_carry'),
  offeredCostShare: share('offered_cost_share'),
  termsFrom: text('terms_from'),
  /** By term (a key of the registry's deal kind), where it was read. */
  termSources: jsonb('term_sources').$type<Record<string, TermSource>>().notNull().default({}),
  /** On a deal that is a fund: the fund of the same manager before it. */
  previousFundId: uuid('previous_fund_id'),
  /** deal_outcome.taken or deal_outcome.passed: only on a deal brought in with its answer. */
  outcome: text('outcome'),
  decidedOn: date('decided_on'),
  askedAmount: money('asked_amount'),
  receivedAmount: money('received_amount'),
  ...takenOut,
  ...standardColumns,
});

/** One row per stage command; append-only (no update or delete is granted). */
export const opportunityStageHistory = deal.table('opportunity_stage_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').notNull(),
  fromStage: dealStage('from_stage'),
  toStage: dealStage('to_stage').notNull(),
  command: text('command').notNull(),
  reason: text('reason'),
  changedBy: uuid('changed_by').notNull(),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  ...takenOut,
});

/** The diligence gate: tasks from config/diligence_templates.json per deal type. */
export const diligenceTask = deal.table('diligence_task', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').notNull(),
  /** A diligence_workstream.* code. */
  workstream: text('workstream').notNull(),
  title: text('title').notNull(),
  ownerId: uuid('owner_id'),
  dueDate: date('due_date'),
  /** open, done or waived (waived needs a reason). */
  status: text('status').notNull().default('open'),
  requiredForIc: boolean('required_for_ic').notNull().default(false),
  evidenceDocumentId: uuid('evidence_document_id'),
  waivedReason: text('waived_reason'),
  /** Set on the task of a background check: it closes through that check alone. */
  backgroundCheckId: uuid('background_check_id'),
  ...takenOut,
  ...standardColumns,
});

/** The votes a decision stands on: the rule as it was that day, and each member's row in force. */
export interface IcTally {
  members: string[];
  quorum: number;
  votes: { id: string; memberId: string; vote: 'for' | 'against' | 'abstain' | 'aside' }[];
}

/** The committee's decision, recorded by an approver and never edited; a later row supersedes. */
export const icDecision = deal.table('ic_decision', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').notNull(),
  decisionDate: date('decision_date').notNull(),
  /** approved, declined or deferred. */
  decision: text('decision').notNull(),
  amount: money('amount'),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  /** Plain sentences. */
  conditions: jsonb('conditions').notNull().default([]),
  memoDocumentId: uuid('memo_document_id'),
  recordedBy: uuid('recorded_by').notNull(),
  /** The committee paper in force on the day, when one was sent. */
  paperId: uuid('paper_id'),
  /** The votes it stands on; null for a team without a committee. */
  tally: jsonb('tally').$type<IcTally>(),
  ...standardColumns,
});

/**
 * How a deal is allocated across vehicles and, inside a vehicle, clients (docs/04 M22). Anchored on
 * the opportunity before close and on the investment after; a null client is the vehicle line.
 */
export const allocation = deal.table('allocation', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id'),
  investmentId: uuid('investment_id'),
  vehicleId: uuid('vehicle_id').notNull(),
  clientId: uuid('client_id'),
  requested: money('requested').notNull(),
  received: money('received'),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  ...standardColumns,
});

/**
 * The closing record (docs/04 M8). closeDate is the single source of every close date. The
 * opportunity is null only for a position that predates the pipeline.
 */
export const closing = deal.table('closing', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').unique(),
  investmentId: uuid('investment_id').unique(),
  closeDate: date('close_date').notNull(),
  commitmentAmount: money('commitment_amount').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  state: closingState('state').notNull().default('Open'),
  opsConfirmedBy: uuid('ops_confirmed_by'),
  opsConfirmedAt: timestamp('ops_confirmed_at', { withTimezone: true }),
  reopenReason: text('reopen_reason'),
  ...standardColumns,
});

/** The required-document checklist from config/closing_checklist.json, one row per item. */
export const closingItem = deal.table('closing_item', {
  id: uuid('id').primaryKey().defaultRandom(),
  closingId: uuid('closing_id').notNull(),
  itemCode: text('item_code').notNull(),
  label: text('label').notNull(),
  required: boolean('required').notNull(),
  documentId: uuid('document_id'),
  /** open, received (needs a document) or waived (needs a reason). */
  status: text('status').notNull().default('open'),
  waivedReason: text('waived_reason'),
  /** Who signed the paper, and on which day, when somebody recorded it. */
  signedBy: text('signed_by'),
  signedOn: date('signed_on'),
  ...standardColumns,
});

/** A term captured at close (docs/04 M22), typed by the legal_term_type taxonomy. */
export const legalTerm = deal.table('legal_term', {
  id: uuid('id').primaryKey().defaultRandom(),
  closingId: uuid('closing_id').notNull(),
  /** Copied at close so the terms follow the position. */
  investmentId: uuid('investment_id'),
  termType: text('term_type').notNull(),
  value: jsonb('value').notNull(),
  sourceDocumentId: uuid('source_document_id'),
  /** draft or confirmed. */
  status: text('status').notNull().default('draft'),
  confirmedBy: uuid('confirmed_by'),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  ...standardColumns,
});

/** What became of a deal we passed on: a line, where it was read, the day it was known (docs/03). */
export const passFollowUp = deal.table('pass_follow_up', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').notNull(),
  knownOn: date('known_on').notNull(),
  what: text('what').notNull(),
  source: text('source').notNull(),
  recordedBy: uuid('recorded_by').notNull(),
  ...standardColumns,
});

/** What an approver other than the deal's lead said of a conflict (docs/18 section 4.1). */
export const conflictCheck = deal.table('conflict_check', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').notNull(),
  /** What was looked at: the company as the deal named it, or the fund it is into once on record. */
  companyName: text('company_name'),
  sponsorFundId: uuid('sponsor_fund_id'),
  /** none, cleared_with_conditions or not_cleared. */
  result: text('result').notNull(),
  conditions: text('conditions'),
  note: text('note'),
  checkedBy: uuid('checked_by').notNull(),
  ...standardColumns,
});

/** One record the approver had before them, readable only by whoever may read that record. */
export const conflictMatch = deal.table('conflict_match', {
  id: uuid('id').primaryKey().defaultRandom(),
  conflictCheckId: uuid('conflict_check_id').notNull(),
  /** investment, opportunity, fund_holding or restricted_name. */
  entity: text('entity').notNull(),
  entityId: uuid('entity_id').notNull(),
  ...standardColumns,
});

/** That a background check was made; never what was found, and never a file (decision 0040 D6). */
export const backgroundCheck = deal.table('background_check', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').notNull(),
  /** contact, sponsor or company. */
  subjectKind: text('subject_kind').notNull(),
  contactId: uuid('contact_id'),
  /** The company as the deal named it when the check was asked for. */
  companyName: text('company_name'),
  /** Open, Recorded or Cancelled. */
  state: text('state').notNull().default('Open'),
  madeBy: text('made_by'),
  madeOn: date('made_on'),
  /** clear, accepted_with_conditions or not_accepted. */
  outcome: text('outcome'),
  requestedBy: uuid('requested_by').notNull(),
  reviewedBy: uuid('reviewed_by'),
  ...standardColumns,
});

/** What a person writes in a deal's papers where the record cannot, one text for each part. */
export const paperPart = deal.table('paper_part', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').notNull(),
  part: text('part').notNull(),
  words: text('words').notNull(),
  ...standardColumns,
});

/** A record that a paper names beside its own deal. */
export interface PaperName {
  entity: 'sponsor' | 'investment' | 'opportunity';
  id: string;
}

/** A paper as it was sent: its content, its bytes and their SHA-256. Never changed. */
export const paper = deal.table('paper', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').notNull(),
  /** committee or first_look. */
  kind: text('kind').notNull(),
  version: integer('version').notNull(),
  fileName: text('file_name').notNull(),
  mediaType: text('media_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  sha256: text('sha256').notNull(),
  content: jsonb('content').notNull(),
  /** What else it names: whoever may not read one of them does not read the paper. */
  names: jsonb('names').$type<PaperName[]>().notNull(),
  bytes: bytea('bytes').notNull(),
  sentBy: uuid('sent_by').notNull(),
  ...standardColumns,
});

/** Who decides: the newest row is in force, and nobody in it means one recorded decision. */
export const committee = deal.table('committee', {
  id: uuid('id').primaryKey().defaultRandom(),
  members: uuid('members').array().notNull(),
  quorum: integer('quorum').notNull(),
  setBy: uuid('set_by').notNull(),
  ...standardColumns,
});

/** One vote of one member; a later one takes its place and the earlier one stays readable. */
export const icVote = deal.table('ic_vote', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').notNull(),
  memberId: uuid('member_id').notNull(),
  /** for, against, abstain or aside. */
  vote: text('vote').notNull(),
  comment: text('comment').notNull(),
  paperId: uuid('paper_id'),
  ...standardColumns,
});

/** One version of how a deal is shared between our vehicles (docs/18 section 4.3). */
export const split = deal.table('split', {
  id: uuid('id').primaryKey().defaultRandom(),
  opportunityId: uuid('opportunity_id').notNull(),
  version: integer('version').notNull(),
  amount: money('amount').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('USD'),
  /** capital_left or asked: what the policy shared by; null where it could give no shares. */
  basis: text('basis'),
  followsPolicy: boolean('follows_policy').notNull(),
  reason: text('reason'),
  /** Sent, Approved, Returned or Withdrawn. */
  state: text('state').notNull(),
  preparedBy: uuid('prepared_by').notNull(),
  decidedBy: uuid('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decisionNote: text('decision_note'),
  ...standardColumns,
});

/** One vehicle of a split: what it asked for, what the policy gives it, if anything, and what this gives it. */
export const splitLine = deal.table('split_line', {
  id: uuid('id').primaryKey().defaultRandom(),
  splitId: uuid('split_id').notNull(),
  vehicleId: uuid('vehicle_id').notNull(),
  asked: money('asked').notNull(),
  capitalLeft: money('capital_left'),
  proposed: money('proposed'),
  amount: money('amount').notNull(),
  ...standardColumns,
});

/** That a person looked at a closing in the list of its month and found date and amount right. */
export const closingConfirmation = deal.table('closing_confirmation', {
  id: uuid('id').primaryKey().defaultRandom(),
  closingId: uuid('closing_id').notNull(),
  closedOn: date('closed_on').notNull(),
  commitmentAmount: money('commitment_amount').notNull(),
  confirmedBy: uuid('confirmed_by').notNull(),
  ...standardColumns,
});
