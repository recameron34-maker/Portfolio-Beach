import { addDays, addMonths } from '@pb/calc';
import { calendarKind, calendarMonth, isoDate, uuid } from '@pb/contracts';
import type { CalendarDay, CalendarEntry, CalendarKind } from '@pb/contracts';
import { formatMonthYear, joinList } from '../../lib/format.js';
import { MONTHS_ASKED } from './entry.js';
import { DAYS_IN_WEEK, daysFrom, mondayOf, weekWords } from './week.js';

/* How the calendar shows its entries: its address, its months and weeks, and what it counts. Pure. */

export type CalendarView = 'week' | 'month' | 'list';

/** What the page reads from its address; what is left out is the usual. */
export interface CalendarSearch {
  /** The week when it is left out. */
  view?: CalendarView;
  /** The week shown, by its Monday; the week of today when it is left out. */
  week?: string;
  /** The first month shown, as YYYY-MM; the month of today when it is left out. */
  month?: string;
  /** How many months the list takes in; three when it is left out. */
  months?: 1 | 12;
  /** The kinds shown, a comma between them; every kind when it is left out. */
  kinds?: string;
  /** Whose days: one's own, one person's by id, or everybody's when it is left out. */
  who?: string;
}
export const MINE = 'mine';

/** Three months: at the end of one, a list of that month alone would hold what is over. */
export const monthsListed = ({ months }: Pick<CalendarSearch, 'months'>): 1 | 3 | 12 => months ?? 3;

/** The kinds chosen, in the order of the kinds; none when every kind is shown. */
export const kindsOf = ({ kinds }: Pick<CalendarSearch, 'kinds'>): CalendarKind[] => {
  const named = (kinds ?? '').split(',');
  return calendarKind.options.filter((kind) => named.includes(kind));
};

/** A value the page does not know is dropped, never an error page. */
export function parseCalendarSearch(search: Record<string, unknown>): CalendarSearch {
  const { view } = search;
  const month = calendarMonth.safeParse(search.month);
  const day = isoDate.safeParse(search.week);
  const week =
    day.success && calendarMonth.safeParse(day.data.slice(0, 7)).success
      ? mondayOf(day.data)
      : null;
  const months = Number(search.months);
  const kinds = typeof search.kinds === 'string' ? kindsOf({ kinds: search.kinds }).join(',') : '';
  const who = search.who === MINE ? MINE : uuid.safeParse(search.who).data;
  return {
    ...(view === 'week' || view === 'month' || view === 'list' ? { view } : {}),
    ...(week === null ? {} : { week }),
    ...(month.success ? { month: month.data } : {}),
    ...(months === 1 || months === 12 ? { months } : {}),
    ...(kinds === '' ? {} : { kinds }),
    ...(who === undefined ? {} : { who }),
  };
}

/** The month so many after another one, or before it. */
export const monthsFrom = (month: string, months: number): string =>
  addMonths(`${month}-01`, months).slice(0, 7);

/** Every week that has a day of the month, from Monday to Sunday. */
export function weeksOf(month: string): string[][] {
  const next = `${monthsFrom(month, 1)}-01`;
  const weeks: string[][] = [];
  for (let monday = mondayOf(`${month}-01`); monday < next; monday = addDays(monday, DAYS_IN_WEEK))
    weeks.push(daysFrom(monday));
  return weeks;
}

/* ---- What is shown ---- */

/** The first and the last day on screen, and the months the calendar is asked for to show them. */
export interface Period {
  from: string;
  to: string;
  month: string;
  months: number;
}

export function periodOf(search: CalendarSearch, view: CalendarView, today: string): Period {
  if (view === 'week') {
    const from = search.week ?? mondayOf(today);
    const to = addDays(from, DAYS_IN_WEEK - 1);
    const month = from.slice(0, 7);
    // A week that begins in one month and ends in the next has days of both.
    return { from, to, month, months: to.startsWith(month) ? 1 : 2 };
  }
  const month = search.month ?? today.slice(0, 7);
  const months = view === 'list' ? monthsListed(search) : 1;
  return {
    from: `${month}-01`,
    to: addDays(`${monthsFrom(month, months)}-01`, -1),
    month,
    months,
  };
}

/** One step on or back: a week, or as many months as are shown. */
export function stepped(
  search: CalendarSearch,
  view: CalendarView,
  today: string,
  way: 1 | -1,
): Pick<CalendarSearch, 'week' | 'month'> {
  const { from, month, months } = periodOf(search, view, today);
  return view === 'week'
    ? { week: addDays(from, way * DAYS_IN_WEEK) }
    : { month: monthsFrom(month, way * months) };
}

/** How far back something still open is looked for from days with nothing on them. */
const WEEKS_BACK = 12;
export const lookedBackTo = (from: string): string => addDays(from, -WEEKS_BACK * DAYS_IN_WEEK);

/**
 * The months around days with nothing on them, which are asked for once more and no further: the
 * weeks before them and the rest of a year. A year on screen leaves no room for both, and what
 * comes after it is asked for.
 */
export const aroundOf = ({
  from,
  to,
  months,
}: Pick<Period, 'from' | 'to' | 'months'>): Pick<Period, 'month' | 'months'> => ({
  month: (months < MONTHS_ASKED ? lookedBackTo(from) : addDays(to, 1)).slice(0, 7),
  months: MONTHS_ASKED,
});

/** The day most of a week's days are around: which month it belongs to. */
const MIDWEEK = 3;

/**
 * The same time looked at another way: today's week or month while today is on screen, and else
 * the first week of the month, or the month the week is in.
 */
export function turned(
  search: CalendarSearch,
  view: CalendarView,
  to: CalendarView,
  today: string,
): Record<'view' | 'week' | 'month', string | undefined> {
  const { from, to: last, month } = periodOf(search, view, today);
  if (from <= today && today <= last) return { view: to, week: undefined, month: undefined };
  return {
    view: to,
    week: to === 'week' ? (view === 'week' ? from : mondayOf(from)) : undefined,
    month: to === 'week' ? undefined : view === 'week' ? addDays(from, MIDWEEK).slice(0, 7) : month,
  };
}

/** Of the months that were asked for, what has a day on screen. */
export const entriesIn = (
  entries: readonly CalendarEntry[],
  { from, to }: Pick<Period, 'from' | 'to'>,
): CalendarEntry[] => entries.filter(({ on, until }) => on <= to && (until ?? on) >= from);

/** Whether the days are whole months: a week can begin with one, and never ends with it too. */
export const areMonths = ({ from, to }: Pick<Period, 'from' | 'to'>): boolean =>
  from.endsWith('-01') && addDays(to, 1).endsWith('-01');

/** "July 2025", "November 2025 to January 2026", or "Jun 30 to Jul 6, 2025" for a week. */
export function periodWords({ from, to }: Pick<Period, 'from' | 'to'>): string {
  if (!areMonths({ from, to })) return weekWords(from);
  const [first, last] = [formatMonthYear(from), formatMonthYear(to)];
  return first === last ? first : `${first} to ${last}`;
}

/** The same in the middle of a sentence: "in July 2025", "from Jun 30 to Jul 6, 2025". */
export const duringWords = (period: Pick<Period, 'from' | 'to'>): string =>
  `${areMonths(period) && period.from.slice(0, 7) === period.to.slice(0, 7) ? 'in' : 'from'} ${periodWords(period)}`;

export interface Day {
  on: string;
  entries: CalendarEntry[];
}

/** The days there is something on; they come in order and keep it. */
export function daysOf(entries: readonly CalendarEntry[]): Day[] {
  const days = new Map<string, CalendarEntry[]>();
  for (const entry of entries) {
    const day = days.get(entry.on);
    if (day === undefined) days.set(entry.on, [entry]);
    else day.push(entry);
  }
  return [...days].map(([on, of]) => ({ on, entries: of }));
}

/** The kinds there is something of, and the chosen ones: they have to be there to be let go again. */
export const kindsIn = (
  entries: readonly CalendarEntry[],
  chosen: readonly CalendarKind[],
): { kind: CalendarKind; count: number }[] =>
  calendarKind.options
    .map((kind) => ({ kind, count: entries.filter((entry) => entry.kind === kind).length }))
    .filter(({ kind, count }) => count > 0 || chosen.includes(kind));

/** "1 entry", "3 entries". */
export const entriesWords = (count: number): string =>
  count === 1 ? '1 entry' : `${String(count)} entries`;

/** "23 entries, 9 still open": what the page says under its name. */
export function summaryOf(entries: readonly CalendarEntry[]): string {
  if (entries.length === 0) return 'Nothing on these days';
  const open = entries.filter(({ done }) => !done).length;
  return `${entriesWords(entries.length)}, ${open === 0 ? 'none' : String(open)} still open`;
}

/** Whose days a hidden day is one of. */
const HIDDEN: Partial<Record<CalendarDay, string>> = {
  answer_by: 'deals and their tasks',
  expected_close: 'deals and their tasks',
  look_again: 'deals and their tasks',
  close: 'deals and their tasks',
  diligence_due: 'deals and their tasks',
  client_reports_due: 'reports to clients',
  step_due: 'the next steps of notes',
};

/** What the reader's role does not open, in one sentence; null when it opens everything. */
export const hiddenWords = (hidden: readonly CalendarDay[]): string | null =>
  hidden.length === 0
    ? null
    : `Not shown, because your role does not open them: ${joinList([
        ...new Set(hidden.map((day) => HIDDEN[day] ?? day)),
      ])}.`;
