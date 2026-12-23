import { addDays, addMonths } from '@pb/calc';
import { calendarKind, calendarMonth } from '@pb/contracts';
import type { CalendarDay, CalendarEntry, CalendarKind, CalendarPage } from '@pb/contracts';
import { weekdayOf } from '@pb/workflows';
import { formatMonthYear, joinList } from '../../lib/format.js';

/* How the calendar shows its entries: its address, its months and weeks, and what it counts. Pure. */

export type CalendarView = 'month' | 'list';

/** What the page reads from its address; what is left out is the usual. */
export interface CalendarSearch {
  /** A month on a wide screen and a list on a phone when it is left out. */
  view?: CalendarView;
  /** The first month shown, as YYYY-MM; the month of today when it is left out. */
  month?: string;
  /** How many months the list takes in; one when it is left out. */
  months?: 3 | 12;
  /** The kinds shown, a comma between them; every kind when it is left out. */
  kinds?: string;
}

/** The kinds chosen, in the order of the kinds; none when every kind is shown. */
export const kindsOf = ({ kinds }: Pick<CalendarSearch, 'kinds'>): CalendarKind[] => {
  const named = (kinds ?? '').split(',');
  return calendarKind.options.filter((kind) => named.includes(kind));
};

/** A value the page does not know is dropped, never an error page. */
export function parseCalendarSearch(search: Record<string, unknown>): CalendarSearch {
  const { view } = search;
  const month = calendarMonth.safeParse(search.month);
  const months = Number(search.months);
  const kinds = typeof search.kinds === 'string' ? kindsOf({ kinds: search.kinds }).join(',') : '';
  return {
    ...(view === 'month' || view === 'list' ? { view } : {}),
    ...(month.success ? { month: month.data } : {}),
    ...(months === 3 || months === 12 ? { months } : {}),
    ...(kinds === '' ? {} : { kinds }),
  };
}

/** The month so many after another one, or before it. */
export const monthsFrom = (month: string, months: number): string =>
  addMonths(`${month}-01`, months).slice(0, 7);

/** Every week that has a day of the month, from Monday to Sunday. */
export function weeksOf(month: string): string[][] {
  const first = `${month}-01`;
  const next = `${monthsFrom(month, 1)}-01`;
  const weeks: string[][] = [];
  for (
    let monday = addDays(first, -((weekdayOf(first) + 6) % 7));
    monday < next;
    monday = addDays(monday, 7)
  )
    weeks.push(Array.from({ length: 7 }, (_, day) => addDays(monday, day)));
  return weeks;
}

/** "July 2025", or "November 2025 to January 2026". */
export function periodWords({ from, to }: Pick<CalendarPage, 'from' | 'to'>): string {
  const [first, last] = [formatMonthYear(from), formatMonthYear(to)];
  return first === last ? first : `${first} to ${last}`;
}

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
  if (entries.length === 0) return 'Nothing on record';
  const open = entries.filter(({ done }) => !done).length;
  return `${entriesWords(entries.length)}, ${open === 0 ? 'none' : String(open)} still open`;
}

/** Whose days a hidden day is one of. */
const HIDDEN: Partial<Record<CalendarDay, string>> = {
  answer_by: 'deals and their tasks',
  expected_close: 'deals and their tasks',
  close: 'deals and their tasks',
  diligence_due: 'deals and their tasks',
  client_reports_due: 'reports to clients',
};

/** What the reader's role does not open, in one sentence; null when it opens everything. */
export const hiddenWords = (hidden: readonly CalendarDay[]): string | null =>
  hidden.length === 0
    ? null
    : `Not shown, because your role does not open them: ${joinList([
        ...new Set(hidden.map((day) => HIDDEN[day] ?? day)),
      ])}.`;
