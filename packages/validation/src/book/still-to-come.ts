import { containingQuarterEnd, dateWords } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { inSentence, say } from './say.js';
import { DAY_OF } from './sections.js';
import { dateParts, isUnplaced, letteredPeriod } from './values.js';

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

/** The words for a day, which a cell can give as a time that names none: "Q1 2027". */
interface When {
  day: string;
  said?: string | undefined;
}
const whenOf = ({ day, said }: When): string => (said === undefined ? dateWords(day) : `"${said}"`);

const notCome = (when: string): string => `${when}, which has not come yet`;
const ofFigures = (when: string): string => `Its figures are of ${notCome(when)}.`;
const ofPromise = (when: string): string =>
  `It is dated ${notCome(when)}, so nothing is committed.`;

/** The days that have to have come before a row is on record, and what is said of one that has not. */
const OWN_DAYS: Partial<Record<BookKind, Readonly<Record<string, (when: string) => string>>>> = {
  cash_flow: { date: (when) => `It is dated ${notCome(when)}, so nothing was paid.` },
  quarter: { periodEnd: (when) => `Its period ends on ${when}, and has not ended yet.` },
  mark: { asOf: ofFigures },
  statement: { asOf: ofFigures },
  fund_holding: { asOf: ofFigures },
  holding: {
    entryDate: (when) => `Its investment date is ${notCome(when)}, so it is not held.`,
    asOf: ofFigures,
  },
  commitment: { commitmentDate: ofPromise, asOf: ofFigures },
  client_commitment: { commitmentDate: ofPromise },
};

/** What of a row lies ahead, and what that makes of it. */
function whyOf(kind: BookKind, { field, called, ...when }: DayOfRow): string {
  const day = whenOf(when);
  if (called === undefined) return OWN_DAYS[kind]?.[field]?.(day) ?? ofFigures(day);
  const so = kind === 'holding' ? 'it is not held' : 'nothing is committed';
  return `Its ${inSentence(called)} is ${notCome(day)}, so ${so}.`;
}

/** The fields of a kind that hold such a day. */
export const ownDaysOf = (kind: BookKind): readonly string[] => Object.keys(OWN_DAYS[kind] ?? {});
/** The one that its figures are of. */
const mainDayOf = (kind: BookKind): string | undefined =>
  kind === 'cash_flow' ? 'date' : DAY_OF[kind];

/** Why a column is not read whose heading names a day or a period that lies ahead. */
export const whyAhead = (kind: BookKind | null, day: string): string =>
  kind === 'quarter'
    ? `it ends on ${dateWords(day)}, and has not ended yet`
    : `it is of ${notCome(dateWords(day))}`;

/** The question about the day of figures that are said to be of one that has not come. */
export const askDay = (from: string, day: string, what: string): string =>
  `${from} says ${notCome(dateWords(day))}. Which ${what} are the figures of? If it is that one, give it here again.`;

/* ---- A time that names no day ---- */

/** What stands beside a time and says no other: "expected", "early", "(tbc)". */
const BESIDE_A_TIME =
  /\b(?:expected|exp|estimated|est|anticipated|target(?:ed)?|planned|scheduled|likely|early|mid|late|end|start|beginning|by|in|on|of|the|around|about|approx|approximately|circa|ca|tbc|tbd|signing|closing|close)\b\.?|[~?()]/gi;
/** The months that a time has, by how it is written; a year has twelve. */
const MONTHS_OF: readonly (readonly [RegExp, number])[] = [
  [/\dq|\bq ?\d|\bquarter\b/i, 3],
  [/\b\d ?h(?![a-z])|\bh ?\d|\bhalf\b/i, 6],
  [/[a-z]{3}/i, 1],
];
/** The first day of a time, from its last: "Q1 2027" begins on January 1. */
function firstDayOf(end: string, months: number): string {
  const [year = 0, month = 0] = end.split('-').map(Number);
  const at = year * 12 + month - months;
  return `${String(Math.floor(at / 12))}-${String((at % 12) + 1).padStart(2, '0')}-01`;
}

/**
 * A time that a cell gives in place of a day and that has not begun: "Q1 2027", "expected January
 * 2027". The quarter that today is in has begun, so what is dated in it can have happened.
 */
export function timeAhead(text: string, today: string | undefined): Required<When> | null {
  const plain = text
    .replace(BESIDE_A_TIME, ' ')
    .split(/\s+/)
    .filter((word) => /[^:-]/.test(word))
    .join(' ');
  const parts = dateParts(plain) ?? letteredPeriod(plain)?.parts ?? null;
  if (parts === null) return null;
  const { period, dayFirst, monthFirst } = parts;
  const months = MONTHS_OF.find(([written]) => written.test(plain))?.[1] ?? 12;
  const days = period === null ? [dayFirst, monthFirst] : [firstDayOf(period, months)];
  const [day] = days.flatMap((one) => one ?? []).sort();
  return day !== undefined && isAhead(day, today) ? { day, said: text.trim() } : null;
}

/** What a title has beside the time of its list. */
const OF_A_LIST =
  /\b(?:new|our|fund(?= commit)|(?:fund |client )?commitments?|(?:co-?)?investments?|funds|clients|investors|closings|signings|re-?ups|tickets|allocations|list|schedule|for|of|in|the|year|calendar)\b|[,:()]/gi;
/** The unit of the amounts: "Commitment 2027 ($m)". */
const IN_BRACKETS = /\([^()\d]*\)/g;
/** The year of a firm can begin before the year it is called by. */
const OF_THE_FIRM = /\bfy|\bfiscal|\bfinancial/i;
/** "31 December 2026" has two numbers beside each other, and the figures of a day are asked for. */
const isDay = (time: string): boolean =>
  (time.replace(/[qh] ?\d|\d ?[qh]/gi, ' ').match(/\d+/g) ?? []).length > 1;
/** Whether a tab or a title gives the time of its list, and that has not begun: "2027", "Commitments Q1 2027". */
export function isListAhead(text: string, today: string | undefined): boolean {
  const time = text.replace(IN_BRACKETS, ' ').replace(OF_A_LIST, ' ').trim();
  return !OF_THE_FIRM.test(text) && !isDay(time) && timeAhead(time, today) !== null;
}

/** The time in a heading: "2027", "Q1 2027", "March 2027". */
const A_TIME =
  /(?:\b(?:q[1-4]|[1-4]q|h[12]|[12]h|jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*[\s'-]*)?\b20\d{2}\b/i;
/** Whether a heading says that its figures are of a time that has not begun: "NAV 2027". */
export function isOfTimeAhead(text: string, today: string | undefined): boolean {
  const [time = ''] = A_TIME.exec(text) ?? [];
  return !OF_THE_FIRM.test(text) && !isDay(text) && timeAhead(time, today) !== null;
}

/** One of the days of a row that have to have come. */
export interface DayOfRow extends When {
  /** The row of the table, zero-based. */
  row: number;
  /** The row of the sheet it stands on, which gives several where names stand across. */
  line: number;
  field: string;
  /** What the row is of, for telling a slip on one of them from figures that run on for all. */
  of: string;
  /** The heading of a column that says when the row should be made: "Expected closing". */
  called?: string | undefined;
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
export function allAhead(days: readonly (When & Pick<DayOfRow, 'called'>)[]): BookFinding {
  const [first = { day: '' }] = [...days].sort((a, b) => (a.day < b.day ? -1 : 1));
  const when = `${first.said === undefined ? 'on' : 'in'} ${whenOf(first)}`;
  const { called } = first;
  if (called !== undefined && days.every((one) => one.called === called))
    return say(
      ALL_AHEAD,
      'warning',
      `By its "${called}", every row on it is still to close, the first ${when}, so nothing is read. If one has closed already, write that day in the file and add the file again.`,
    );
  return say(
    ALL_AHEAD,
    'warning',
    `All there is to read on it is dated after today, the first ${when}, so none of it has happened yet and nothing is read. If a date is wrong, correct it in the file and add the file again.`,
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
  const ahead = days.filter(({ day }) => isAhead(day, today));
  if (today === undefined || ahead.length === 0) return NOTHING;
  const rows = new Map<number, string>();
  for (const one of ahead) if (!rows.has(one.row)) rows.set(one.row, whyOf(kind, one));
  const isPaid = kind === 'cash_flow';
  const main = days.filter(({ field }) => field === mainDayOf(kind));
  if (rows.size === count) {
    const [day, another] = new Set(main.map((one) => one.day));
    const isOne = day !== undefined && another === undefined && main.length === count;
    return isOne && !isPaid && isAhead(day, today)
      ? { is: 'one day', day }
      : { is: 'sheet', finding: allAhead(ahead) };
  }
  const late = main.filter(({ day }) => isAhead(day, today));
  const isOpen = late.some(({ isAcross }) => isAcross) || (!isPaid && runsOn(main, today));
  if (isOpen && !isTold()) return { is: 'sheet', finding: runsAhead(late.map(({ day }) => day)) };
  return { is: 'rows', rows };
}
