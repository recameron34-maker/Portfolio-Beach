import type { CalendarDay, CalendarEntry, CalendarKind, Person } from '@pb/contracts';
import { formatMoneyMIn, formatQuarter, joinList, labelOf } from '../../lib/format.js';
import { recordPath } from '../../lib/record-path.js';
import { NOTES_ON } from '../work/words.js';
import type { Place } from '../work/words.js';

/*
 * The words of the team schedule (decision 0041 D32), where each entry leads, and what it is called
 * in a calendar file. Which days there are is the rule's (controls-calendar.ts, which the API runs).
 */

/** Somebody who is named and has left the team since, so that no name can be read. */
export const GONE = 'Somebody no longer on the team';

const KINDS: Readonly<Record<CalendarKind, string>> = {
  notice: 'Capital notices',
  deal: 'Deals',
  documents: 'Documents expected',
  quarter: 'Quarters, values and reports',
  base_case: 'Planned exits',
  commitment: 'Commitments made',
  term: 'Terms and loans that end',
  task: 'Tasks and questions',
  team: 'Meetings, trips and days away',
};
export const kindWords = (kind: CalendarKind): string => KINDS[kind];

/** What a day is, while it is ahead and once it is behind. */
const DAYS: Readonly<Record<CalendarDay, readonly [ahead: string, behind: string]>> = {
  notice_due: ['Notice', 'Notice'],
  answer_by: ['Answer due', 'Answer was due'],
  expected_close: ['Expected to close', 'Was expected to close'],
  look_again: ['To look at again', 'Was to be looked at again'],
  close: ['Closes', 'Closed'],
  papers_due: ['Documents', 'Documents'],
  quarter_end: ['ends', 'ended'],
  values_due: ['Values', 'Values'],
  client_reports_due: ['Reports to clients', 'Reports to clients'],
  planned_exit: ['Planned exit', 'Planned exit'],
  committed: ['Commitment to be made', 'Commitment made'],
  investment_period_end: ['Investment period ends', 'Investment period ended'],
  term_end: ['Term ends', 'Term ended'],
  loan_matures: ['Loan matures', 'Loan matured'],
  task_due: ['Task', 'Task'],
  question_due: ['Question of a client', 'Question of a client'],
  diligence_due: ['Diligence task', 'Diligence task'],
  step_due: ['Next step', 'Next step'],
  meeting: ['Meeting', 'Meeting'],
  annual_meeting: ['Annual meeting', 'Annual meeting'],
  travel: ['Travel', 'Travel'],
  away: ['Away', 'Away'],
  other: ['On the schedule', 'On the schedule'],
};

type Said = Pick<CalendarEntry, 'what' | 'facts' | 'done'>;

/** What an entry is, in words; its record is named beside it. */
export function titleOf({ what, facts, done }: Said): string {
  const words = DAYS[what][done ? 1 : 0];
  const quarter = formatQuarter(facts.periodEnd);
  switch (what) {
    case 'notice_due':
      return `${labelOf(facts.code)} of ${formatMoneyMIn(facts.amount, facts.currency ?? 'USD')}`;
    case 'papers_due':
      return `${labelOf(facts.code)} for ${quarter} due`;
    case 'values_due':
    case 'client_reports_due':
      return `${words} for ${quarter} due`;
    case 'quarter_end':
      return `${quarter} ${words}`;
    case 'task_due':
    case 'question_due':
    case 'diligence_due':
    case 'step_due':
    case 'meeting':
    case 'annual_meeting':
    case 'travel':
    case 'away':
    case 'other':
      return facts.text ?? words;
    case 'answer_by':
    case 'expected_close':
    case 'look_again':
    case 'close':
    case 'planned_exit':
    case 'committed':
    case 'investment_period_end':
    case 'term_end':
    case 'loan_matures':
      return words;
  }
}

/** What each of a quarter's many still waits for, and what is said once none does. */
const COUNTED = {
  papers_due: { open: 'to come', one: 'It came', all: 'came' },
  values_due: { open: 'to be locked', one: 'It is locked', all: 'are locked' },
  client_reports_due: { open: 'to be released', one: 'It is released', all: 'are released' },
} as const;

/** The small print of an entry; null where its title says it all. */
export function noteOf({ what, facts: { open, all }, done }: Said): string | null {
  switch (what) {
    case 'papers_due':
    case 'values_due':
    case 'client_reports_due': {
      const words = COUNTED[what];
      if (open === null || all === null) return null;
      if (open > 0) return `${String(open)} of ${String(all)} still ${words.open}`;
      return all === 1 ? words.one : `All ${String(all)} ${words.all}`;
    }
    case 'notice_due':
      return done ? 'Paid' : null;
    case 'question_due':
      return done ? 'Question of a client, answered' : 'Question of a client';
    case 'diligence_due':
      return done ? 'Diligence, done' : 'Diligence';
    case 'step_due':
      return done ? 'Next step of a note, done' : 'Next step of a note';
    case 'task_due':
      return done ? 'Done' : null;
    case 'answer_by':
    case 'expected_close':
    case 'look_again':
    case 'close':
    case 'quarter_end':
    case 'planned_exit':
    case 'committed':
    case 'investment_period_end':
    case 'term_end':
    case 'loan_matures':
    case 'meeting':
    case 'annual_meeting':
    case 'travel':
    case 'away':
    case 'other':
      return null;
  }
}

/** Where an entry is worked on; null for the end of a quarter, which has no page. */
export function placeOf({
  what,
  id,
  about,
}: Pick<CalendarEntry, 'what' | 'id' | 'about'>): Place | null {
  const record = about === null ? null : recordPath(about);
  const at = (to: string | null): Place | null => (to === null ? null : { to });
  switch (what) {
    case 'notice_due':
      return at(id === null ? null : `/capital-activity/${id}`);
    case 'close':
      return at(record === null ? null : `${record}/closing`);
    case 'papers_due':
      return at('/documents/expected');
    case 'values_due':
      return { to: '/work', search: { who: 'everyone', kind: 'value_to_propose' } };
    case 'client_reports_due':
      return at('/reporting/packages');
    case 'planned_exit':
    case 'loan_matures':
      return at(record === null ? null : `${record}/performance`);
    case 'task_due':
      return at(record) ?? { to: '/work', search: { who: 'everyone', kind: 'task' } };
    case 'question_due':
    case 'diligence_due':
    case 'answer_by':
    case 'expected_close':
    case 'look_again':
    case 'committed':
    case 'investment_period_end':
    case 'term_end':
    case 'meeting':
    case 'annual_meeting':
    case 'travel':
    case 'away':
    case 'other':
      return at(record);
    case 'step_due':
      return about === null || record === null
        ? null
        : at(`${record}${NOTES_ON[about.entity] ?? ''}`);
    case 'quarter_end':
      return null;
  }
}

/** One of ours, whose name a file does not say: it can be the name of a client. */
const UNNAMED: Partial<Record<CalendarDay, string>> = {
  investment_period_end: 'Investment period of one of our vehicles ends',
  term_end: 'Term of one of our vehicles ends',
};

/** Of these a calendar has to say who: the others say what happens. */
const SAYS_WHO: ReadonlySet<CalendarDay> = new Set(['travel', 'away']);

/** " (Example Person and Sample Person)", for the days that say who. */
function whoWords(
  { what, people, wholeTeam }: Pick<CalendarEntry, 'what' | 'people' | 'wholeTeam'>,
  team: readonly Person[],
): string {
  if (!SAYS_WHO.has(what)) return '';
  const names = wholeTeam
    ? ['the whole team']
    : people.flatMap((id) => team.find((person) => person.id === id)?.name ?? []);
  return names.length === 0 ? '' : ` (${joinList(names)})`;
}

/**
 * What an entry is called in a calendar file. The file leaves the portal and is read by whoever
 * shares the calendar, so it holds no amount, no client, no vehicle of ours and nothing that
 * somebody typed: only what the day is, and the company, the fund or the manager it concerns.
 * What the team put on its schedule itself was written for a calendar and is there by its title;
 * its form says so and asks to name no client.
 */
export function fileWords(
  {
    what,
    facts,
    done,
    outside,
    ...whom
  }: Said & Pick<CalendarEntry, 'outside' | 'people' | 'wholeTeam'>,
  team: readonly Person[],
): string {
  const words = ((): string => {
    switch (what) {
      case 'notice_due':
        return `${labelOf(facts.code)} due`;
      case 'task_due':
        return 'Task due';
      case 'question_due':
        return 'Answer to a client due';
      case 'diligence_due':
        return 'Diligence task due';
      case 'step_due':
        return 'Next step due';
      case 'meeting':
      case 'annual_meeting':
      case 'travel':
      case 'away':
      case 'other':
      case 'papers_due':
      case 'values_due':
      case 'client_reports_due':
      case 'quarter_end':
      case 'answer_by':
      case 'expected_close':
      case 'look_again':
      case 'close':
      case 'planned_exit':
      case 'committed':
      case 'loan_matures':
        return titleOf({ what, facts, done });
      case 'investment_period_end':
      case 'term_end':
        return outside === null
          ? (UNNAMED[what] ?? titleOf({ what, facts, done }))
          : titleOf({ what, facts, done });
    }
  })();
  const named = outside === null || what === 'question_due' ? words : `${words}: ${outside}`;
  return `${named}${whoWords({ what, ...whom }, team)}`;
}
