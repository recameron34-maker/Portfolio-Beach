import type { AuditChange, AuditEventRow, BookKind } from '@pb/contracts';
import { VOTE_WORDS } from '@pb/report-engine';
import { bookField } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { formatDate } from '../../lib/format.js';
import { pageOfRecord } from '../../lib/record-path.js';
import { isAmount, valueText } from '../book/book.js';
import { CONFLICT_RESULT } from '../pipeline/deal-words.js';

/*
 * The audit trail in words: what was done, to what, and what a figure was before. The trail keeps
 * an action as "cash_flow.update"; a reader is told "Cash flow changed" (docs/06, Admin pages).
 */

/** What an action is about, by the longest part of its name that is listed. */
const ABOUT: Record<string, string> = {
  analytics: 'Analytics',
  'analytics.value_creation': 'Value creation',
  app_user: 'Person on the team',
  background_check: 'Background check',
  capital_notice: 'Capital notice',
  capital_table: 'Shares outstanding',
  cash_flow: 'Cash flow',
  change_request: 'Change request',
  client: 'Client',
  client_answer: 'Answered question',
  client_date: 'Key date of a client',
  client_interest: 'Interest of a client',
  client_meeting: 'Meeting or call with a client',
  client_person: 'Person at a client',
  client_report: 'Reporting need of a client',
  client_request: 'Request of a client',
  client_term: 'Special term of a client',
  closing: 'Closing',
  closing_item: 'Closing item',
  comment: 'Comment',
  committee: 'Investment committee',
  conflict_check: 'Conflict check',
  commitment: 'Fund commitment',
  company: 'Company',
  contact: 'Contact',
  data_exception: 'Exception',
  diligence_task: 'Diligence task',
  disclosure: 'Disclosure',
  distribution: 'Sending of a report',
  document: 'Document',
  'document.file': 'Document file',
  'document.pages': 'Document pages',
  documents: 'Documents',
  expected_documents: 'List of expected documents',
  exchange_rate: 'Exchange rate',
  extraction_batch: 'Reading of documents',
  extraction_run: 'Reading of a document',
  extraction_value: 'Figure read from a document',
  feature_flag: 'Switch',
  fund: 'Sponsor fund',
  fund_holding: 'Fund holding',
  fund_holding_value: 'Figures of a fund holding',
  holding_movement: 'Shares held',
  ic_decision: 'Committee decision',
  'ic_decision.minute': 'Minute of a committee decision',
  ic_vote: 'Committee vote',
  intake: 'File',
  intake_file: 'File',
  investment: 'Investment',
  'investment.capital_structure': 'Capital structure of a company',
  'investment.performance': 'Performance of an investment',
  'investment.securities': 'Securities of an investment',
  'investment.underwriting': 'Base case of an investment',
  'investment.value_creation': 'Value creation of an investment',
  legal_term: 'Legal term',
  list: 'List',
  lp_commitment: 'Client commitment',
  'monitoring.board': 'Monitoring board',
  next_step: 'Next step',
  note: 'Note',
  opportunity: 'Deal',
  'opportunity.allocations': 'Allocation of a deal',
  'opportunity.dossier': 'What is known of a deal',
  'opportunity.fit': 'Fit of a deal',
  pacing_plan: 'Commitment plan',
  paper: 'Paper of a deal',
  paper_part: 'Part of the papers of a deal',
  pass_follow_up: 'What became of a deal we passed on',
  position_statement: 'Statement',
  quarterly_performance: 'Company quarter',
  realization_outlook: 'Realization outlook',
  relationships: 'Relationship activity',
  report_package: 'Client package',
  restricted_name: 'Restricted name',
  schedule_entry: 'Entry of the team schedule',
  security_class: 'Class of securities',
  security_right: 'Right of a class',
  security_terms: 'Terms of a class',
  sponsor: 'Sponsor',
  split: 'Split of a deal',
  statistic: 'Approved statistic',
  task: 'Task',
  trade_ticket: 'Trade ticket',
  underwriting_case: 'Base case',
  valuation: 'Valuation',
  valuation_suggestion: 'Valuation suggestion',
  vehicle: 'Vehicle',
  view: 'View of a list',
  watchlist: 'Watchlist',
  weekly_report: 'Weekly report',
  wire_instruction: 'Wire instruction',
};

/** What was done to it, by the last part of the action's name. */
const DONE: Record<string, string> = {
  accept: 'accepted',
  acceptClean: 'accepted where nothing was in doubt',
  add: 'added',
  advance: 'moved to its next stage',
  apply: 'applied',
  applyToDraft: 'used for the draft',
  approve: 'approved',
  assign: 'given an owner and a due date',
  cancel: 'dropped',
  cast: 'cast',
  change: 'changed',
  changeCloseDate: 'given another close date',
  classify: 'given its type',
  complete: 'done',
  confirm: 'confirmed',
  correct: 'corrected',
  create: 'added',
  create_from_template: 'added from the template',
  create_from_weekly: 'drafted from the weekly value',
  dealTeamApprove: 'approved by the deal team',
  dismiss: 'dismissed',
  done: 'done',
  draft_download: 'downloaded as a draft',
  draftTicket: 'given a trade ticket',
  edit: 'changed',
  export: 'downloaded',
  extract: 'read',
  fail: 'failed',
  file_download: 'downloaded',
  generate: 'made',
  index: 'indexed',
  issue: 'issued',
  keep: 'kept',
  link_position: 'linked to its investment',
  lock: 'locked',
  memo_download: 'written up as a memo',
  minute_download: 'downloaded',
  month_confirm: 'confirmed for its month',
  open: 'opened for work',
  overrideQa: 'passed over a failed check',
  pass: 'passed on',
  prepare: 'sent for approval',
  promote: 'added',
  propose: 'proposed',
  quarter_end_check: 'checked at the quarter end',
  queue: 'queued',
  read: 'opened',
  receive: 'received',
  record: 'recorded',
  regenerate: 'made again',
  reject: 'turned down',
  release: 'released',
  remove: 'taken back',
  rename: 'given another name',
  reopen: 'reopened',
  request: 'asked for',
  replace: 'replaced',
  retire: 'retired',
  retry: 'tried again',
  return: 'sent back',
  review: 'reviewed',
  review_copy: 'copied for review',
  route: 'sent on',
  scheduleRetry: 'set to be tried again',
  send: 'sent',
  sendBack: 'sent back',
  send_back: 'sent back',
  set: 'changed',
  set_ticket: 'given a ticket number',
  settle: 'settled by its payment',
  sign: 'given its signature',
  start: 'started',
  submit: 'sent for review',
  succeed: 'finished',
  supersede: 'replaced by a newer one',
  update: 'changed',
  use: 'proposed by the policy and used',
  verify: 'verified',
  waive: 'waived',
  withdraw: 'withdrawn',
  write: 'written',
};

/** Where the two halves would not say it. */
const WHOLE: Record<string, string> = {
  'app_user.access_changed': 'Access of a person on the team changed',
  'capital_notice.wire_change_flag': 'Capital notice marked for changed bank details',
  'closing.reuse': 'Closing opened again for the deal',
  'document.keep_both': 'Two documents about the same said to count both',
  'document.link': 'Document linked to what it is about',
  'document.replace': 'Document marked as replaced by a later one',
  'documents.index': 'Documents looked for in the store',
  'expected_documents.generate': 'Older quarter opened for its documents',
  'expected_documents.remind': 'Manager asked for documents that are late',
  'schedule_entry.add': 'Added to the team schedule',
  'schedule_entry.cancel': 'Taken off the team schedule',
  'schedule_entry.change': 'Changed on the team schedule',
  'schedule_entry.leave_out': 'One day left out on the team schedule',
  'schedule_entry.put_back': 'One day put back on the team schedule',
  // Its form was emptied of every figure: nothing newer stands in its place.
  'fund_holding_value.supersede': 'Figures of a fund holding taken out',
  'intake.approve': 'File added to the book',
  'intake.enter': 'Form sent in',
  'intake.import': 'File received',
  'intake.reconcile': 'File compared with the book',
  'intake.revalidate': 'File checked again',
  // A form is a file of one row, so what is said of one is said of both.
  'intake.set_aside': 'File set aside for a newer reading of it',
  'intake.take_back': 'What a file or a form wrote taken back',
  'intake.take_back_ask': 'Taking back what a file or a form wrote asked for',
  'intake.take_back_refuse': 'Taking back what a file or a form wrote refused',
  'intake.take_back_withdraw': 'Request to take something back withdrawn',
  'intake.totals': 'Totals of a file given, to hold it against',
  'record.apart': 'Two records said to be two',
  'record.join_ask': 'Joining two records asked for',
  'record.join_refuse': 'Joining two records refused',
  'record.join_withdraw': 'Request to join two records withdrawn',
  'record.part_ask': 'Undoing the joining of two records asked for',
  'record.part_refuse': 'Undoing the joining of two records refused',
  'record.part_withdraw': 'Request to undo the joining of two records withdrawn',
  'position_statement.supersede': 'Statement taken out',
  'relationships.capture': 'Relationship activity taken in',
  'relationships.opt_in': 'Capture of relationship activity switched on',
  'relationships.opt_out': 'Capture of relationship activity switched off',
  'relationships.remove_interaction': 'Relationship activity removed',
  'security_class_list.record': 'Said whether all the classes of a company are on record',
  'view.remove': 'View of a list removed',
};

/** "keep_name", "setAside": the words in a name nobody has put in words. */
const spelled = (name: string): string =>
  name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll(/[._]/g, ' ')
    .toLowerCase();
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What was done to a record of any table: the record says what it is, not the action. */
const TO_ANY: Record<string, string> = {
  'record.close': 'closed, and another one stands for it',
  'record.join': 'joined with its double',
  'record.move': 'moved from one record to another',
  'record.part': 'made two records again',
  'record.put_back': 'given back what it said before',
  'record.reopen': 'opened again',
  'record.take_out': 'taken out of the book',
};

/** What a record is called whose table has another name than its actions. */
const RECORD: Record<string, string> = {
  allocation: 'Share of a deal',
  capital_event: 'Change to the securities',
  capital_table_line: 'Class in a list of what is outstanding',
  class_list_statement: 'Word on the list of classes',
  client_record: 'Entry about a client',
  company_alias: 'Other name of a company',
  expected_document: 'Expected document',
  expected_reminder: 'Reminder of a document',
  fund_alias: 'Other name of a fund',
  interaction: 'Call, meeting or note',
  interaction_attendee: 'Somebody on a call',
  opportunity_stage_history: 'Stage of a deal',
  paper_pair: 'Note on two papers',
  portfolio_company: 'Company',
  record_alias: 'Other name',
  security_class_version: 'Terms of a class',
  sponsor_fund: 'Sponsor fund',
  task: 'Task',
  underwriting_case_point: 'Year of a base case',
  valuation_approval: 'Approval of a valuation',
  vehicle_interest: 'Share of a vehicle',
};

/** `entity` names the table of the record, for the actions that say no more than what was done to it. */
export function whatWasDone(action: string, entity = ''): string {
  const toAny = TO_ANY[action];
  if (toAny !== undefined) {
    const table = entity.slice(entity.indexOf('.') + 1);
    return `${RECORD[table] ?? ABOUT[table] ?? 'Record'} ${toAny}`;
  }
  const whole = WHOLE[action];
  if (whole !== undefined) return whole;
  const cut = action.lastIndexOf('.');
  if (cut < 0) return sentence(spelled(action));
  const [about, done] = [action.slice(0, cut), action.slice(cut + 1)];
  const what = ABOUT[about] ?? ABOUT[about.split('.')[0] ?? ''] ?? sentence(spelled(about));
  if (done === 'keep_name') return `${what}: another name for it kept`;
  const words = DONE[done];
  return words === undefined ? `${what}: ${spelled(done)}` : `${what} ${words}`;
}

/** The form whose labels and types the facts of a record have. */
const FORM: Record<string, BookKind> = {
  'core.vehicle': 'vehicle',
  'core.client': 'client',
  'rel.client_person': 'client_person',
  'rel.client_answer': 'client_answer',
  'core.sponsor': 'sponsor',
  'core.sponsor_fund': 'fund',
  'core.portfolio_company': 'company',
  'core.lp_commitment': 'client_commitment',
  'core.commitment': 'commitment',
  'core.investment': 'holding',
  'core.exchange_rate': 'exchange_rate',
  'core.fund_holding': 'fund_holding',
  'mon.fund_holding_value': 'fund_holding',
  'mon.cash_flow': 'cash_flow',
  'mon.valuation': 'mark',
  'mon.position_statement': 'statement',
  'mon.quarterly_performance': 'quarter',
  'mon.capital_notice': 'notice',
  'mon.underwriting_case': 'base_case',
  'mon.underwriting_case_point': 'base_case_year',
  'mon.pacing_plan': 'commitment_plan',
  'mon.security_class': 'security',
  'mon.security_class_version': 'security',
  'mon.holding_movement': 'security',
  'mon.capital_table': 'security',
  'mon.security_right': 'security_right',
  'rel.contact': 'contact',
  'deal.opportunity': 'deal',
  'core.restricted_name': 'restricted_name',
  'doc.extraction_run': 'quarter',
};

/** The form of a line of a record that holds figures for several dates. */
const LINE_FORM: Record<string, BookKind> = { 'mon.underwriting_case': 'base_case_year' };

/** Under these names an event keeps the record's own facts together. */
const ITS_OWN = /^(?:terms|plan|figures)\./;

/** What a form calls a fact that its record keeps under another name, which it is looked for under first. */
const ON_FORM: Record<string, string> = {
  amount: 'committed',
  originalIssuePrice: 'issuePrice',
  preferenceStatedAmount: 'statedAmount',
  fairValue: 'value',
  committedAmount: 'committed',
  plannedExitDate: 'plannedExit',
  grossMoic: 'moic',
  grossIrr: 'irr',
  targetCommitments: 'planned',
};

/** Facts no form asks for, in words. */
const NO_FORM: Record<string, string> = { points: 'Dates of the plan' };

const IS_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

type Worded = Pick<BookField, 'type' | 'counts'> & { label: string | null };
/**
 * Facts no form asks for by themselves: a form says how many shares are held, and the record keeps
 * what was added to them; what only a list of holdings states, a cost and a share, and a statement
 * then keeps; and those of a record that has no form, such as a closing.
 */
const NOT_ASKED: Readonly<Record<string, Worded>> = {
  cost: { label: 'Cost', type: 'amount' },
  ownership: { label: 'Ownership', type: 'percent' },
  movementDate: { label: 'Date', type: 'date' },
  movementKind: { label: 'What happened', type: 'term' },
  sharesAdded: { label: 'Shares added', type: 'quantity' },
  costAdded: { label: 'Cost added', type: 'amount' },
  status: { label: 'State', type: 'term' },
  // What a record names, which the trail gives by its name.
  clientId: { label: 'Client', type: 'name' },
  contactId: { label: 'Contact', type: 'name' },
  entityId: { label: 'About', type: 'name' },
  investmentId: { label: 'Investment', type: 'name' },
  opportunityId: { label: 'Deal', type: 'name' },
  portfolioCompanyId: { label: 'Company', type: 'name' },
  regardingId: { label: 'About', type: 'name' },
  replacedBy: { label: 'Replaced by', type: 'name' },
  sponsorFundId: { label: 'Fund', type: 'name' },
  sponsorId: { label: 'Sponsor', type: 'name' },
  isEntrySnapshot: { label: 'The quarter at entry', type: 'flag' },
  amount: { label: 'Amount', type: 'amount' },
  parValue: { label: 'Par value', type: 'quantity', counts: 'price' },
  pikIssuePrice: { label: 'Issue price of a dividend in kind', type: 'quantity', counts: 'price' },
  suggestedValue: { label: 'Suggested value', type: 'amount' },
  requested: { label: 'Requested', type: 'amount' },
  received: { label: 'Received', type: 'amount' },
  commitmentAmount: { label: 'Commitment amount', type: 'amount' },
  'ticket.amount': { label: 'Ticket amount', type: 'amount' },
  docType: { label: 'Type of document', type: 'term' },
  passReasonCode: { label: 'Pass reason', type: 'term' },
  result: { label: 'Answer', type: 'term' },
};

/** What the pages call a value that is no code of the taxonomy, by the fact it is kept under. */
const CALLED: Readonly<Record<string, ReadonlyMap<string, string>>> = {
  result: new Map(Object.entries(CONFLICT_RESULT).map(([code, { text }]) => [code, text])),
  vote: new Map(Object.entries(VOTE_WORDS)),
};

/** What a value nobody has worded is, where it can be nothing else. */
const typeOf = (value: string | null): Worded['type'] | null =>
  value === 'true' || value === 'false'
    ? 'flag'
    : value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? 'date'
      : null;

type Event = Pick<AuditEventRow, 'entity' | 'changes'> & Partial<Pick<AuditEventRow, 'record'>>;

const nameOf = ({ field }: AuditChange): string => field.replace(ITS_OWN, '');

/** The words and the type a fact has on the form of its record. */
function fieldOf(entity: string, change: AuditChange): Worded | undefined {
  const key = nameOf(change);
  const kind = (change.on === undefined ? FORM : LINE_FORM)[entity];
  const type = typeOf(change.before);
  return (
    (kind === undefined
      ? undefined
      : (bookField(kind, key) ?? bookField(kind, ON_FORM[key] ?? key))) ??
    NOT_ASKED[key] ??
    (type === null ? undefined : { type, label: null })
  );
}

/**
 * The currency of what an event says stood there before, and of what stands there after it: the one
 * the record is kept in, unless the event gave it another.
 */
function currenciesOf({ changes, record }: Event): { before: string; after: string } {
  const kept = record?.currency ?? 'USD';
  const other = changes.find((change) => nameOf(change) === 'currency');
  return { before: other?.before ?? kept, after: other?.after ?? kept };
}

/** Which currency the amounts of a fact are in: "EUR", or "EUR, then GBP". Null for what is no amount. */
export function currencyOfFact(event: Event, change: AuditChange): string | null {
  const field = fieldOf(event.entity, change);
  if (!isAmount(field) && field?.counts !== 'price') return null;
  const { before, after } = currenciesOf(event);
  return change.before === null || before === after ? after : `${before}, then ${after}`;
}

/**
 * One line for each fact that was written over; what a new record says for the first time is on
 * the record, and an id says nothing to a reader. The ledger keeps money paid out below zero, and
 * the type of a flow says which way it went: its amount is shown as its form shows it, without the
 * sign.
 */
export function changeLines(event: Event): string[] {
  const { entity, changes } = event;
  const currency = currenciesOf(event);
  return changes
    .filter(
      ({ before, after }) => before !== null && !IS_ID.test(before) && !IS_ID.test(after ?? ''),
    )
    .map((change) => {
      const { on, before, after } = change;
      const key = nameOf(change);
      const field = fieldOf(entity, change);
      const label = field?.label ?? NO_FORM[key] ?? sentence(spelled(key));
      const unsigned = entity === 'mon.cash_flow' && key === 'amount';
      const shown = (value: string | null, kept: string): string =>
        value === null
          ? 'none'
          : (CALLED[key]?.get(value) ??
            valueText(field, unsigned ? value.replace(/^-/, '') : value, kept));
      return `${label}${on === undefined ? '' : `, on ${formatDate(on)}`}: ${shown(after, currency.after)}, was ${shown(before, currency.before)}`;
    });
}

/** The page of the record itself, when it has one. */
export function recordAddress({
  entity,
  entityId,
}: Pick<AuditEventRow, 'entity' | 'entityId'>): string | null {
  return entityId === null ? null : pageOfRecord(entity, entityId);
}
