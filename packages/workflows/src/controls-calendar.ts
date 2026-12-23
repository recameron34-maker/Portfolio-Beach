import { addDays, addMonths, containingQuarterEnd, nextQuarterEnd } from '@pb/calc';
import { isSettled } from './controls-capital.js';
import { closesByClosing, isTakenUp } from './controls-deal.js';
import type { DealDates } from './controls-deal.js';
import { reportDaysFor } from './controls-expected.js';
import type { ReportDays } from './controls-expected.js';
import { hasOurAnswer, isLiveStage } from './controls-pipeline.js';
import { scheduleTimes } from './controls-schedule.js';
import type { ScheduleDays, ScheduleKind } from './controls-schedule.js';
import { closingMachine, nextStepMachine, taskMachine } from './machines.js';
import type {
  CapitalNoticeState,
  ClosingState,
  DealStage,
  NextStepState,
  TaskState,
} from './machines.js';

/*
 * The team schedule (docs/18 section 26, decision 0041 D32): the days the record names and what the
 * team wrote down, worked out when it is read. A day is what the record says it is: one that falls
 * on a weekend stays there, and a date nobody gave has no entry. An entry with nothing left to do
 * stays on its day and says so.
 *
 * The API (apps/api/src/work) reads the rule over the database and the preview over its session.
 * Plain data in, plain data out: no database, no clock, and no words, which are the page's.
 */

/** What the calendar is narrowed to, in the order a day lists them. */
export const CALENDAR_KINDS = [
  'notice',
  'deal',
  'documents',
  'quarter',
  'base_case',
  'commitment',
  'term',
  'task',
  /** What the team wrote on the schedule itself: a meeting, a trip, days away. */
  'team',
] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];

/** What the day is of a record. */
export const CALENDAR_DAYS = [
  'notice_due',
  'answer_by',
  'expected_close',
  'look_again',
  'close',
  'papers_due',
  'quarter_end',
  'values_due',
  'client_reports_due',
  'planned_exit',
  'committed',
  'investment_period_end',
  'term_end',
  'loan_matures',
  'task_due',
  'question_due',
  'diligence_due',
  'step_due',
  'meeting',
  'annual_meeting',
  'travel',
  'away',
  'other',
] as const;
export type CalendarDay = (typeof CALENDAR_DAYS)[number];

export interface CalendarAbout {
  id: string;
  name: string;
}

export interface CalendarEntry<A extends CalendarAbout> {
  /** What the day is and of which record: no two entries have the same. */
  key: string;
  kind: CalendarKind;
  what: CalendarDay;
  on: string;
  /** The last day of something longer than one day. */
  until: string | null;
  /** From when and until when (HH:MM), where somebody said. */
  startsAt: string | null;
  endsAt: string | null;
  place: string | null;
  /** Whom it is for, by id. None: the whole team, or nobody was named. */
  people: string[];
  wholeTeam: boolean;
  /** The record the day is of; null for the days of a quarter. */
  id: string | null;
  about: A | null;
  facts: {
    /** What a task says, in the words of whoever wrote it. */
    text: string | null;
    /** The type of a notice or of a paper. */
    code: string | null;
    periodEnd: string | null;
    amount: string | null;
    currency: string | null;
    /** How many there are of a quarter's papers, values or reports, and how many are still out. */
    open: number | null;
    all: number | null;
  };
  /** Nothing is left to do about it: it was paid, closed, received, finished, or has passed. */
  done: boolean;
}

/* ---- The months ---- */

export interface CalendarWindow {
  from: string;
  to: string;
}

/** Whole months from the one asked for (`YYYY-MM`), or from the month of the day it is read on. */
export function calendarWindow(
  month: string | undefined,
  months: number,
  today: string,
): CalendarWindow {
  const from = `${month ?? today.slice(0, 7)}-01`;
  return { from, to: addDays(addMonths(from, months), -1) };
}

/** The quarters that end in the months, or of which something is due in them within `longest` days. */
export function calendarQuarters({ from, to }: CalendarWindow, longest: number): string[] {
  const quarters: string[] = [];
  for (
    let quarter = containingQuarterEnd(addDays(from, -longest));
    quarter <= to;
    quarter = nextQuarterEnd(quarter)
  )
    quarters.push(quarter);
  return quarters;
}

/* ---- The days of each record ---- */

const NO_FACTS: CalendarEntry<CalendarAbout>['facts'] = {
  text: null,
  code: null,
  periodEnd: null,
  amount: null,
  currency: null,
  open: null,
  all: null,
};

function entryOf<A extends CalendarAbout>(
  kind: CalendarKind,
  what: CalendarDay,
  on: string,
  record: { id: string; about: A | null },
  { done, ...facts }: Partial<CalendarEntry<A>['facts']> & { done: boolean },
  person: { id: string } | null = null,
): CalendarEntry<A> {
  return {
    key: `${what}:${record.id}`,
    kind,
    what,
    on,
    until: null,
    startsAt: null,
    endsAt: null,
    place: null,
    people: person === null ? [] : [person.id],
    wholeTeam: false,
    id: record.id,
    about: record.about,
    facts: { ...NO_FACTS, ...facts },
    done,
  };
}

/** A notice on its due date, as the notice gives it. */
export const noticeDay = <A extends CalendarAbout>(notice: {
  id: string;
  about: A | null;
  state: CapitalNoticeState;
  noticeType: string;
  dueDate: string;
  amount: string;
  currency: string;
}): CalendarEntry<A> =>
  entryOf('notice', 'notice_due', notice.dueDate, notice, {
    code: notice.noticeType,
    amount: notice.amount,
    currency: notice.currency,
    done: isSettled(notice.state),
  });

/** A deal on the day its closing says. One that does not close by it (closesByClosing) closes on no day of it. */
export const closeDay = <A extends CalendarAbout>(closing: {
  id: string;
  about: A | null;
  state: ClosingState;
  /** Null for a closing of no deal. */
  dealStage: DealStage | null;
  closeDate: string;
}): CalendarEntry<A> | null =>
  closing.dealStage !== null && !closesByClosing(closing.dealStage)
    ? null
    : entryOf('deal', 'close', closing.closeDate, closing, {
        done: closing.state !== closingMachine.initial,
      });

/**
 * When a deal has to be answered, when somebody expects it to close and when it is looked at again
 * after it was set aside, where that is on record. Once it has a closing, the date there is the one
 * that counts.
 */
export function dealDays<A extends CalendarAbout>(
  deal: DealDates & { id: string; about: A | null },
  today: string,
): CalendarEntry<A>[] {
  const { stage, answerBy, expectedClose, closeDate, parkedUntil } = deal;
  if (stage === 'Passed') return [];
  const hasClosing = closeDate !== null && closesByClosing(stage);
  const days: [what: CalendarDay, on: string | null, done: boolean][] = [
    ['answer_by', answerBy, hasOurAnswer(stage)],
    ['expected_close', hasClosing ? null : expectedClose, stage === 'Closed'],
    ['look_again', parkedUntil, !isLiveStage(stage) || isTakenUp(deal, today)],
  ];
  return days.flatMap(([what, on, done]) =>
    on === null ? [] : [entryOf('deal', what, on, deal, { done })],
  );
}

/**
 * The papers a quarter waits for, one entry for each day and kind of paper: a quarter has one for
 * every position and every commitment, all due the same day.
 */
export function paperDays<A extends CalendarAbout>(
  papers: readonly { dueDate: string; docType: string; periodEnd: string; status: string }[],
): CalendarEntry<A>[] {
  const days = new Map<string, CalendarEntry<A>>();
  for (const { dueDate, docType, periodEnd, status } of papers) {
    const id = `${docType}:${periodEnd}:${dueDate}`;
    const { facts } =
      days.get(id) ??
      entryOf<A>('documents', 'papers_due', dueDate, { id, about: null }, { done: false });
    const open = (facts.open ?? 0) + (status === 'received' ? 0 : 1);
    const all = (facts.all ?? 0) + 1;
    days.set(id, {
      ...entryOf<A>(
        'documents',
        'papers_due',
        dueDate,
        { id, about: null },
        { code: docType, periodEnd, open, all, done: open === 0 },
      ),
      id: null,
    });
  }
  return [...days.values()];
}

/** The day the reports to clients on a quarter are due. */
export const reportDueDay = (quarterEnd: string, days: ReportDays): string =>
  addDays(quarterEnd, reportDaysFor(quarterEnd, days));

/** How many a quarter waits for, and how many of them are still out. */
export interface OpenOf {
  open: number;
  all: number;
}

/**
 * The end of a quarter, the day its values are due and the day the reports to clients are. `reports`
 * is null for a reader whose role opens no report.
 */
export function quarterDays<A extends CalendarAbout>(
  quarterEnd: string,
  of: { values: OpenOf; reports: OpenOf | null },
  days: { valueDays: number; reportDays: ReportDays },
  today: string,
): CalendarEntry<A>[] {
  const day = (
    what: CalendarDay,
    on: string,
    facts: Partial<OpenOf> & { done: boolean },
  ): CalendarEntry<A> => ({
    ...entryOf<A>(
      'quarter',
      what,
      on,
      { id: quarterEnd, about: null },
      { periodEnd: quarterEnd, ...facts },
    ),
    id: null,
  });
  const due = (what: CalendarDay, on: string, counts: OpenOf | null): CalendarEntry<A>[] =>
    counts === null || counts.all === 0
      ? []
      : [day(what, on, { ...counts, done: counts.open === 0 })];
  return [
    day('quarter_end', quarterEnd, { done: quarterEnd < today }),
    ...due('values_due', addDays(quarterEnd, days.valueDays), of.values),
    ...due('client_reports_due', reportDueDay(quarterEnd, days.reportDays), of.reports),
  ];
}

/** The exit the base case in force plans for a position we hold. */
export const plannedExitDay = <A extends CalendarAbout>(position: {
  id: string;
  about: A;
  plannedExitDate: string;
}): CalendarEntry<A> =>
  entryOf('base_case', 'planned_exit', position.plannedExitDate, position, { done: false });

/** The day a commitment was made, where somebody gave it. */
export const committedDay = <A extends CalendarAbout>(
  commitment: { id: string; about: A; committedOn: string },
  today: string,
): CalendarEntry<A> =>
  entryOf('commitment', 'committed', commitment.committedOn, commitment, {
    done: commitment.committedOn <= today,
  });

/** The last day a vehicle or a fund makes new investments and the day it ends, where on record. */
export function termDays<A extends CalendarAbout>(
  record: { id: string; about: A; investmentPeriodEnd: string | null; termEnd: string | null },
  today: string,
): CalendarEntry<A>[] {
  const day = (what: CalendarDay, on: string | null): CalendarEntry<A>[] =>
    on === null ? [] : [entryOf('term', what, on, record, { done: on < today })];
  return [
    ...day('investment_period_end', record.investmentPeriodEnd),
    ...day('term_end', record.termEnd),
  ];
}

/** The day a loan we hold matures. While we hold it after that day it has not been repaid. */
export const loanDay = <A extends CalendarAbout>(loan: {
  id: string;
  about: A;
  on: string;
}): CalendarEntry<A> => entryOf('term', 'loan_matures', loan.on, loan, { done: false });

/** A task, or a question of a client, on the day it is due. */
export const taskDay = <A extends CalendarAbout>(task: {
  id: string;
  about: A | null;
  title: string;
  state: TaskState;
  owner: { id: string } | null;
  dueDate: string | null;
  question: object | null;
}): CalendarEntry<A> | null =>
  task.dueDate === null
    ? null
    : entryOf(
        'task',
        task.question === null ? 'task_due' : 'question_due',
        task.dueDate,
        task,
        { text: task.title, done: task.state !== taskMachine.initial },
        task.owner,
      );

/**
 * What the team wrote on its schedule, on each of its days in the window. It is done once its last
 * day is behind: nobody says of a meeting that it took place.
 */
export const teamDays = <A extends CalendarAbout>(
  entry: ScheduleDays & {
    id: string;
    about: A | null;
    kind: ScheduleKind;
    title: string | null;
    startsAt: string | null;
    endsAt: string | null;
    place: string | null;
    people: readonly string[];
  },
  window: CalendarWindow,
  today: string,
): CalendarEntry<A>[] =>
  scheduleTimes(entry, window).map(({ on, until }) => ({
    ...entryOf('team', entry.kind, on, entry, { text: entry.title, done: until < today }),
    // One that repeats has many days, each an entry of its own.
    key: `team:${entry.id}:${on}`,
    until: until === on ? null : until,
    startsAt: entry.startsAt,
    endsAt: entry.endsAt,
    place: entry.place,
    people: [...entry.people],
    wholeTeam: entry.people.length === 0,
  }));

/** The next step of a note on the day it is due. One that was dropped asks for nothing more. */
export const stepDay = <A extends CalendarAbout>(step: {
  id: string;
  about: A | null;
  title: string;
  state: NextStepState;
  owner: { id: string } | null;
  dueDate: string | null;
}): CalendarEntry<A> | null =>
  step.dueDate === null || step.state === 'cancelled'
    ? null
    : entryOf(
        'task',
        'step_due',
        step.dueDate,
        step,
        { text: step.title, done: step.state !== nextStepMachine.initial },
        step.owner,
      );

/** A diligence task on the day it is due. A deal that was passed asks for nothing more. */
export const diligenceDay = <A extends CalendarAbout>(task: {
  id: string;
  about: A | null;
  title: string;
  owner: { id: string } | null;
  dueDate: string | null;
  dealStage: string;
  /** Neither done nor waived. */
  open: boolean;
}): CalendarEntry<A> | null =>
  task.dueDate === null || task.dealStage === 'Passed'
    ? null
    : entryOf(
        'task',
        'diligence_due',
        task.dueDate,
        task,
        { text: task.title, done: !task.open },
        task.owner,
      );

/* ---- The list ---- */

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The entries that have a day in the months, by their first day, and within a day by kind, by the
 * hour they start, by record and by what they say.
 */
export function calendarList<A extends CalendarAbout>(
  entries: readonly (CalendarEntry<A> | null)[],
  { from, to }: CalendarWindow,
): CalendarEntry<A>[] {
  const keys = new Set<string>();
  const list = entries.flatMap((entry) => {
    if (entry === null || entry.on > to || (entry.until ?? entry.on) < from) return [];
    if (keys.has(entry.key)) throw new Error(`The calendar holds ${entry.key} twice`);
    keys.add(entry.key);
    return [entry];
  });
  return list.sort(
    (a, b) =>
      byText(a.on, b.on) ||
      CALENDAR_KINDS.indexOf(a.kind) - CALENDAR_KINDS.indexOf(b.kind) ||
      byText(a.startsAt ?? '', b.startsAt ?? '') ||
      byText(a.about?.name ?? '', b.about?.name ?? '') ||
      byText(a.facts.text ?? '', b.facts.text ?? '') ||
      byText(a.key, b.key),
  );
}
