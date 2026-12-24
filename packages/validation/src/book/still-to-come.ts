import { containingQuarterEnd, dateWords } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { say } from './say.js';
import { DAY_OF } from './sections.js';
import { isUnplaced } from './values.js';

/*
 * What has not happened yet (decision 0041, D51). A payment of next month, a value at a day that
 * has not come and the figures of a year that has not ended stand in the same columns as the ones
 * on record, and only their day tells them apart. So every row is held against today: one of a
 * later day is left out, with that day for the reason. A plan, a due date, a maturity and an
 * expected closing lie ahead by their nature, and are no part of this.
 */

/** Whether a day is after today. One without its year is not, and nothing is where no today is given. */
export const isAhead = (day: string | null | undefined, today: string | undefined): boolean =>
  today !== undefined && day !== null && day !== undefined && !isUnplaced(day) && day > today;

const notCome = (day: string): string => `${dateWords(day)}, which has not come yet`;
const ofFigures = (day: string): string => `Its figures are of ${notCome(day)}.`;
const ofPromise = (day: string): string => `It is dated ${notCome(day)}, so nothing is committed.`;

/** The days that have to have come before a row is on record, and what is said of one that has not. */
const OWN_DAYS: Partial<Record<BookKind, Readonly<Record<string, (day: string) => string>>>> = {
  cash_flow: { date: (day) => `It is dated ${notCome(day)}, so nothing was paid.` },
  quarter: {
    periodEnd: (day) => `Its period ends on ${dateWords(day)}, and has not ended yet.`,
  },
  mark: { asOf: ofFigures },
  statement: { asOf: ofFigures },
  fund_holding: { asOf: ofFigures },
  holding: {
    entryDate: (day) => `Its investment date is ${notCome(day)}, so it is not held.`,
    asOf: ofFigures,
  },
  commitment: { commitmentDate: ofPromise, asOf: ofFigures },
  client_commitment: { commitmentDate: ofPromise },
};

/** The fields of a kind that hold such a day. */
export const ownDaysOf = (kind: BookKind): readonly string[] => Object.keys(OWN_DAYS[kind] ?? {});
/** The one that its figures are of. */
const mainDayOf = (kind: BookKind): string | undefined =>
  kind === 'cash_flow' ? 'date' : DAY_OF[kind];

/** Why a column is not read whose heading names a day or a period that lies ahead. */
export const whyAhead = (kind: BookKind | null, day: string): string =>
  kind === 'quarter'
    ? `it ends on ${dateWords(day)}, and has not ended yet`
    : `it is of ${notCome(day)}`;

/** The question about the day of figures that are said to be of one that has not come. */
export const askDay = (from: string, day: string, what: string): string =>
  `${from} says ${notCome(day)}. Which ${what} are the figures of? If it is that one, give it here again.`;

/** One of the days of a row that have to have come. */
export interface DayOfRow {
  /** The row of the table, zero-based. */
  row: number;
  /** The row of the sheet it stands on, which gives several where names stand across. */
  line: number;
  field: string;
  day: string;
  /** What the row is of, for telling a slip on one of them from figures that run on for all. */
  of: string;
  /** Whether it stands in the headings over the figures, and not on the row or on a line over it. */
  isAcross: boolean;
}

export type StillToCome =
  | { is: 'nothing' }
  /** Nothing on the sheet has happened, or nothing on it says where what happened ends. */
  | { is: 'sheet'; finding: BookFinding }
  /** All its figures are of one day, and that lies ahead: a person is asked for it. */
  | { is: 'one day'; day: string }
  | { is: 'rows'; rows: ReadonlyMap<number, string> };

const NOTHING: StillToCome = { is: 'nothing' };

/** Nothing on a sheet has happened yet. */
export const ALL_AHEAD = 'to_come';
/** Some of the figures of a sheet lie ahead, and nothing says where what happened ends. */
export const RUNS_AHEAD = 'runs_ahead';

/** What is said of a sheet on which nothing has happened yet. */
export function allAhead(days: readonly string[]): BookFinding {
  const [first = ''] = [...days].sort();
  return say(
    ALL_AHEAD,
    'warning',
    `All there is to read on it is dated after today, the first on ${dateWords(first)}, so none of it has happened yet and nothing is read. If a date is wrong, correct it in the file and add the file again.`,
  );
}

/**
 * What is said of a sheet whose figures run on past today where nothing tells the ones that came
 * true from the ones that are planned. A plan made two years ago has two years behind it, so its
 * past years say nothing of what happened.
 */
export function runsAhead(days: readonly string[]): BookFinding {
  const last = [...days].sort().at(-1) ?? '';
  return say(
    RUNS_AHEAD,
    'warning',
    `Its figures run past today, to ${dateWords(last)}, and nothing says which of them are actual and which are planned, so none is read. If the ones up to today are actual, say what its rows are and those are read.`,
  );
}

/** One line that lies far ahead is a slip in its date. */
const NO_SLIP = 2;
/**
 * Whether the figures of a list run on past the quarter that today is in, for half of what it is
 * of at least. One of the end of this quarter was only written early.
 */
function runsOn(days: readonly DayOfRow[], today: string): boolean {
  const beyond = days.filter(({ day }) => day > containingQuarterEnd(today));
  const countOf = (some: readonly DayOfRow[]): number => new Set(some.map(({ of }) => of)).size;
  const lines = new Set(beyond.map(({ line }) => line)).size;
  return lines >= NO_SLIP && countOf(beyond) * 2 >= countOf(days);
}

/** What of a table lies ahead of today, and what becomes of it. */
export function stillToCome(
  kind: BookKind,
  days: readonly DayOfRow[],
  {
    today,
    count,
    isTold,
  }: {
    today: string | undefined;
    /** How many rows the table has. */
    count: number;
    /** Whether the headings, the rows or a person say which of its figures came true. */
    isTold: () => boolean;
  },
): StillToCome {
  const says = OWN_DAYS[kind];
  const ahead = days.filter(({ day }) => isAhead(day, today));
  if (says === undefined || today === undefined || ahead.length === 0) return NOTHING;
  const rows = new Map<number, string>();
  for (const { row, field, day } of ahead)
    if (!rows.has(row)) rows.set(row, says[field]?.(day) ?? ofFigures(day));
  const isPaid = kind === 'cash_flow';
  const main = days.filter(({ field }) => field === mainDayOf(kind));
  if (rows.size === count) {
    const [day, another] = new Set(main.map((one) => one.day));
    const isOne = day !== undefined && another === undefined && main.length === count;
    return isOne && !isPaid && isAhead(day, today)
      ? { is: 'one day', day }
      : { is: 'sheet', finding: allAhead(ahead.map((one) => one.day)) };
  }
  const late = main.filter(({ day }) => isAhead(day, today));
  const isOpen = late.some(({ isAcross }) => isAcross) || (!isPaid && runsOn(main, today));
  if (isOpen && !isTold()) return { is: 'sheet', finding: runsAhead(late.map(({ day }) => day)) };
  return { is: 'rows', rows };
}
