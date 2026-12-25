import { disclosureCodeWords, statisticLabel } from '@pb/contracts';
import type { GivenTo, WorkKind, WorkLine, WorkStep } from '@pb/contracts';
import { SUGGESTIONS_PATH } from '../../app/nav.js';
import { formatDate, formatMoneyMIn, labelOf, plural } from '../../lib/format.js';
import { OTHER_AMOUNT, TO_CONFIRM } from '../../lib/notices.js';
import { recordPath } from '../../lib/record-path.js';
import { rolesLabel } from '../../lib/states.js';
import { askedOfPair } from '../book/doubles.js';
import { COMMENTS, commentsOn } from './anchors.js';

/*
 * The words of My work (decision 0041 D32) and where each line leads. What waits, for whom and by
 * when is the rule's (controls-work.ts, which the API runs); a page only says it. The Tasks tab of
 * a position says the same lines with the same words.
 */

/** Each kind, one and many. */
const KINDS: Readonly<Record<WorkKind, readonly [one: string, many: string]>> = {
  notice: ['Capital notice', 'Capital notices'],
  valuation: ['Valuation', 'Valuations'],
  value_to_propose: ['Value to add', 'Values to add'],
  suggestion: ['Suggested mark', 'Suggested marks'],
  file: ['File', 'Files'],
  correction: ['Correction', 'Corrections'],
  extraction: ['Extraction', 'Extractions'],
  document: ['Document to classify', 'Documents to classify'],
  late_documents: ['Late documents', 'Late documents'],
  change_request: ['Change request', 'Change requests'],
  deal: ['Deal', 'Deals'],
  closing: ['Closing', 'Closings'],
  diligence: ['Diligence task', 'Diligence tasks'],
  package: ['Client package', 'Client packages'],
  base_case: ['Base case', 'Base cases'],
  disclosure: ['Disclosure', 'Disclosures'],
  statistic: ['Statistic', 'Statistics'],
  wire: ['Wire instruction', 'Wire instructions'],
  exception: ['Data exception', 'Data exceptions'],
  question: ['Client question', 'Client questions'],
  task: ['Task', 'Tasks'],
  next_step: ['Next step', 'Next steps'],
  mention: ['Comment for you', 'Comments for you'],
};
export const kindWord = (kind: WorkKind): string => KINDS[kind][0];
export const kindWords = (kind: WorkKind): string => KINDS[kind][1];

/** The one thing a line asks for, as the button that starts it says it. */
const STEPS: Readonly<Record<WorkStep, string>> = {
  review_notice: 'Review',
  settle_notice: 'Confirm the payment',
  record_payment: 'Record the payment',
  draft_ticket: 'Draft the ticket',
  approve_ticket: 'Approve the ticket',
  confirm_funding: 'Confirm the funding',
  reconcile_notice: 'Reconcile',
  propose_value: 'Add the value',
  prepare_value: 'Prepare',
  approve_value: 'Approve',
  lock_value: 'Lock',
  decide_suggestion: 'Take it or set it aside',
  settle_rows: 'Settle the rows',
  approve_rows: 'Approve the rows',
  decide_correction: 'Decide',
  review_figures: 'Check the figures',
  classify_document: 'Say what it is',
  ask_manager: 'Write a reminder',
  route_request: 'Route',
  start_request: 'Start',
  apply_request: 'Apply',
  answer_deal: 'Answer it',
  look_again: 'Look at it again',
  close_deal: 'Take it further',
  take_next_step: 'Take the next step',
  look_for_conflict: 'Look for a conflict',
  record_check: 'Record the outcome',
  cast_vote: 'Vote',
  record_decision: 'Record the decision',
  move_deal: 'Move it on',
  approve_split: 'Approve',
  receive_paper: 'Record it',
  settle_allocations: 'Correct the allocations',
  confirm_closing: 'Confirm the closing',
  generate_package: 'Generate',
  correct_package: 'Correct it',
  submit_package: 'Submit',
  approve_package: 'Approve',
  release_package: 'Release',
  confirm_case: 'Confirm',
  name_source: 'Name the source',
  approve_wording: 'Approve',
  approve_statistic: 'Approve',
  withdraw_statistic: 'Withdraw',
  verify_wire: 'Verify by phone',
  settle_exception: 'Settle',
  finish_task: 'Mark as done',
  answer_client: 'Answer',
  finish_step: 'Mark as done',
  open_comment: 'Read',
  wait: 'Open',
};
export const stepWords = (step: WorkStep): string => STEPS[step];

const money = ({ amount, currency }: WorkLine['facts']): string =>
  formatMoneyMIn(amount, currency ?? 'USD');

/** What waits on a deal, where the step alone says it. */
const ON_DEALS: Partial<Record<WorkStep, string>> = {
  answer_deal: 'The sponsor waits for our answer',
  look_again: 'To look at again',
  close_deal: 'Expected to close',
  look_for_conflict: 'Is there a conflict?',
  cast_vote: 'A vote on the deal',
  record_decision: 'Decision of the committee',
  approve_split: 'Shares between our vehicles',
};
/** Why a deal is to be moved on by hand. */
const TO_MOVE: Readonly<Record<string, string>> = {
  approved: 'The committee approved it',
  declined: 'The committee declined it',
  no_closing: 'Approved, with no closing yet',
  closing_confirmed: 'Its closing is confirmed',
};
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What waits, in words: the record and which one. */
export function titleOf({ kind, step, facts }: Pick<WorkLine, 'kind' | 'step' | 'facts'>): string {
  const { text, code, periodEnd, version, count, pair } = facts;
  const words = text ?? kindWord(kind);
  switch (kind) {
    case 'notice':
      return `${labelOf(code)} of ${money(facts)}`;
    case 'valuation':
      return `Valuation for ${formatDate(periodEnd)}, version ${String(version)}`;
    case 'value_to_propose':
      return `No value for ${formatDate(periodEnd)} yet`;
    case 'suggestion':
      return `Suggested mark for ${formatDate(periodEnd)}`;
    case 'extraction':
      return `Figures read from ${words}`;
    case 'late_documents':
      return `${plural(count ?? 0, 'late document')} to ask for`;
    case 'change_request':
      return `${labelOf(code)}: ${words}`;
    case 'deal':
      return ON_DEALS[step] ?? TO_MOVE[code ?? ''] ?? words;
    case 'closing':
      return step === 'receive_paper'
        ? words
        : step === 'settle_allocations'
          ? 'Allocations that do not add up to the commitment'
          : 'Closing to confirm';
    case 'package':
      return `Package for ${formatDate(periodEnd)}, version ${String(version)}`;
    case 'base_case':
      return `Base case, version ${String(version)}`;
    case 'disclosure':
      return `${disclosureCodeWords(code ?? '')}, version ${String(version)}`;
    case 'statistic':
      return `${statisticLabel(words)} as of ${formatDate(periodEnd)}`;
    case 'wire':
      return `Wire instruction of ${words}`;
    case 'exception':
      return `Rule ${code ?? ''}`;
    case 'correction':
      return pair === null
        ? `Take back ${words}`
        : capital(askedOfPair(code === 'part' ? 'part' : 'join', pair));
    case 'file':
    case 'document':
    case 'diligence':
    case 'question':
    case 'task':
    case 'next_step':
    case 'mention':
      return words;
  }
}

/** What a kind says in one line, where there are many of it: its lines, and how many they are. */
export const allTogether = (lines: readonly Pick<WorkLine, 'facts'>[]): string =>
  `${plural(
    lines.reduce((sum, { facts }) => sum + (facts.count ?? 0), 0),
    'late document',
  )} to ask for, from ${plural(lines.length, 'manager')}`;

/** What is known of the payment of a notice that is still open, by its due date. */
const PAYMENT_NOTES = {
  to_confirm: TO_CONFIRM,
  other_amount: OTHER_AMOUNT,
  none: 'No payment on record',
} as const satisfies Record<NonNullable<WorkLine['facts']['payment']>, string>;

/** What a next step came out of, by what kind of note it was. */
const NOTES: Readonly<Record<string, string>> = {
  call: 'the call',
  meeting: 'the meeting',
  note: 'the note',
};

/** The small print of a line; null where its title says it all. */
export function noteOf({
  kind,
  step,
  facts,
}: Pick<WorkLine, 'kind' | 'step' | 'facts'>): string | null {
  const { text, code, periodEnd, amount, count, on, by, payment } = facts;
  switch (kind) {
    case 'notice':
      return payment === null ? null : PAYMENT_NOTES[payment];
    case 'valuation':
      return `Fair value ${money(facts)}`;
    case 'suggestion':
      return amount === null ? 'The figures on record give no value' : money(facts);
    case 'file':
      return `${plural(count ?? 0, 'row')} to ${step === 'approve_rows' ? 'approve' : 'settle'}`;
    case 'extraction':
      return periodEnd === null ? null : `For ${formatDate(periodEnd)}`;
    case 'document':
      return code === null ? 'No type yet' : `Read as ${labelOf(code)}, not sure`;
    case 'late_documents':
      return on === null ? 'Not asked for yet' : `Last asked on ${formatDate(on)}`;
    case 'deal':
      if (step === 'approve_split') return money(facts);
      return text === null || step === 'take_next_step' ? null : `Next step: ${text}`;
    case 'package':
      return count === null || count === 0 ? null : `${plural(count, 'check')} failed`;
    case 'base_case':
      return step === 'name_source' ? 'It names no source yet' : null;
    case 'exception':
      return text;
    case 'correction':
      return by === null ? null : `Asked by ${by}`;
    case 'question':
      return by === null ? null : `Asked by ${by} on ${formatDate(on)}`;
    case 'next_step':
      return `From ${NOTES[code ?? ''] ?? 'a note'} of ${formatDate(on)}`;
    case 'mention':
      return `${by ?? ''} on ${formatDate(on)}`;
    case 'value_to_propose':
    case 'change_request':
    case 'closing':
    case 'diligence':
    case 'disclosure':
    case 'statistic':
    case 'wire':
    case 'task':
      return null;
  }
}

/** Whoever has something, by name, and that they can do nothing about it where that is so. */
export const givenToWords = ({ name, gone }: GivenTo): string =>
  gone === true ? `${name}, who cannot open it any more` : name;

/** Whom a line waits for. */
export function withWords({
  with: { person, roles },
  step,
  mine,
  barred,
}: Pick<WorkLine, 'with' | 'step' | 'mine' | 'barred'>): string {
  if (barred) return 'A second person, because you worked on it';
  if (person !== null) return mine === 'owner' ? `${person.name} (you)` : givenToWords(person);
  if (step === 'wait') return 'The system';
  if (roles.length === 0) return 'Nobody yet';
  return `${capital(rolesLabel(roles))}${mine === 'role' ? ' (your role)' : ''}`;
}

/** The page a file is decided on, by where it came from. */
const FILE_PAGES: Readonly<Record<string, string>> = {
  book: '/data/files/',
  entry: '/data/files/',
  weekly: '/data/weekly/',
  accounting: '/data/intake/',
  ops_drop: '/data/intake/',
};

export interface Place {
  to: string;
  search?: Record<string, string>;
  /** The part of the page to come out at. */
  hash?: string;
}

/** The part of a record's page its notes are on, where that is not the first. */
export const NOTES_ON: Partial<Record<string, string>> = { 'core.investment': '/activity' };

/** The part of a deal's page a step of it is taken on, where that is not the first. */
const PART_OF_DEAL: Partial<Record<WorkStep, string>> = {
  look_for_conflict: 'deal-conflict',
  record_check: 'deal-background',
  cast_vote: 'deal-decision',
  record_decision: 'deal-decision',
  approve_split: 'deal-split',
};

/** The place as a link takes it. */
export const linkTo = ({ to, search, hash }: Place) => ({
  to,
  search: (search ?? {}) as never,
  ...(hash === undefined ? {} : { hash }),
});

/** Where a line's step is taken; null for a task about nothing in particular, which is done here. */
export function placeOf({
  kind,
  step,
  id,
  about,
  facts,
}: Pick<WorkLine, 'kind' | 'step' | 'id' | 'about' | 'facts'>): Place | null {
  const record = about === null ? null : recordPath(about);
  const at = (to: string | null): Place | null => (to === null ? null : { to });
  switch (kind) {
    case 'notice':
      return at(`/capital-activity/${id}`);
    case 'valuation':
      return at(`/valuations/${id}`);
    case 'value_to_propose':
      return at(`/portfolio/${id}/valuations`);
    case 'suggestion':
      return { to: SUGGESTIONS_PATH, search: { id } };
    case 'file':
      return at(`${FILE_PAGES[facts.code ?? ''] ?? '/data/intake/'}${id}`);
    case 'correction': {
      const { pair } = facts;
      return at(
        pair === null
          ? `/data/files/${id}`
          : `/data/doubles/${pair.kind}/${pair.stays.id}/${pair.leaves.id}`,
      );
    }
    case 'extraction':
      return at(`/documents/extraction/${id}`);
    case 'document':
      return at(`/documents/${id}`);
    case 'late_documents':
      return about === null ? null : { to: '/documents/expected', search: { manager: about.id } };
    case 'change_request':
      return at('/valuations/changes');
    case 'closing':
      return at(record === null ? null : `${record}/closing`);
    case 'package':
      return at(`/reporting/packages/${id}`);
    case 'base_case':
      return at(record === null ? null : `${record}/performance`);
    case 'disclosure':
    case 'statistic':
      return at('/reporting/disclosures');
    case 'wire':
      return at(`/capital-activity/wires/${id}`);
    case 'exception':
      return at(`/data/exceptions/${id}`);
    case 'mention':
      return about === null || record === null
        ? null
        : {
            to: record,
            hash: about.entity === 'deal.diligence_task' ? commentsOn(about) : COMMENTS,
          };
    case 'next_step':
      return about === null || record === null
        ? null
        : { to: `${record}${NOTES_ON[about.entity] ?? ''}` };
    case 'deal':
    case 'diligence': {
      const part = PART_OF_DEAL[step];
      return record === null || part === undefined ? at(record) : { to: record, hash: part };
    }
    case 'question':
    case 'task':
      return at(record);
  }
}
