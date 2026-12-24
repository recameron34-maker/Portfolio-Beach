import type { BookKind } from '@pb/contracts';
import { coversOf } from './covers.js';
import type { Covers, Length } from './covers.js';
import { OVER_A_YEAR } from './figures.js';
import { ONE_QUARTER, PART_OF_A_YEAR } from './heading-words.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import type { TableColumn } from './table.js';

/*
 * The columns of one record that run for other times (decision 0041, D7). An account statement
 * has a column for the quarter, one for the year so far and one for all since the start, and a
 * company's accounts have three months beside twelve. What moved is taken from the column that
 * runs as long as the record keeps it, and a balance is the same in each.
 */

/** What a column of amounts is to the record, beside the ones that run longer or shorter. */
export interface Time {
  is: 'period' | 'to date' | 'year' | 'other';
  /** How long it runs; null where nothing says so. */
  length: Length | null;
  /** Why what moved in it is not read. */
  reason: string;
  /** It is one of several columns of one record. */
  isOfMany: boolean;
}

/** A column that holds amounts, with the investment its heading names, if it names one. */
export interface ValueColumn {
  column: TableColumn;
  name: string | null;
  /** What it is to a record that other columns belong to too, each for a time of its own. */
  time: Time | null;
  /** The column whose heading gives its date, which can be the one of a column beside it. */
  dated: TableColumn;
}

const KEPT_FOR_THE_PERIOD = 'the record keeps those figures for the period alone';
const KEPT_TO_DATE = 'the record keeps it since the start';
const COVERED: Readonly<Record<Exclude<Length, 'start'>, string>> = {
  month: 'it covers a month',
  quarter: 'it covers a quarter',
  part: 'it covers the year so far',
  year: 'it covers a year',
};
/** The time a statement is of, where it gives several. */
const AS_THE_PERIOD: readonly Length[] = ['quarter', 'month', 'part', 'year'];

/** The same of an account. The one of the quarter is its period. */
function ofAccount(lengths: readonly (Length | null)[], nameOf: (at: number) => string): Time[] {
  const isOfMany = lengths.length > 1;
  const named = AS_THE_PERIOD.find((length) => lengths.includes(length)) ?? null;
  const period = lengths.indexOf(named);
  return lengths.map((length, at): Time => {
    const own = { length, isOfMany };
    if (length === 'start') return { ...own, is: 'to date', reason: KEPT_FOR_THE_PERIOD };
    if (at === period) return { ...own, is: 'period', reason: KEPT_TO_DATE };
    const covers = length === null ? 'nothing says how long it runs' : COVERED[length];
    return { ...own, is: 'other', reason: `${covers}, and ${nameOf(period)} gives the period` };
  });
}

/** The same for a company, whose figures over time are kept for twelve months. */
function ofBusiness(lengths: readonly (Length | null)[], nameOf: (at: number) => string): Time[] {
  const isOfMany = lengths.length > 1;
  const year = lengths.indexOf('year');
  return lengths.map((length): Time => {
    if (length === 'year') return { is: 'year', length, reason: '', isOfMany };
    const reason =
      length === 'quarter'
        ? ONE_QUARTER
        : length !== null || year < 0
          ? PART_OF_A_YEAR
          : `${nameOf(year)} gives the last twelve months`;
    return { is: 'other', length, reason, isOfMany };
  });
}

/** What each of some columns, or blocks of rows, is to one record, by how long its amounts run. */
export const timesOf = (
  lengths: readonly (Length | null)[],
  ofCompany: boolean,
  nameOf: (at: number) => string,
): Time[] => (ofCompany ? ofBusiness(lengths, nameOf) : ofAccount(lengths, nameOf));

const THE_CURRENT = /\b(?:current|latest|this) (?:period|quarter|qtr)\b/i;
/**
 * Whether the only time some headings name is that of "Current quarter" beside "Prior quarter",
 * each with its day: which of the two it is, and not how long its amounts run.
 */
export function isWhichQuarter(timed: readonly Heading[], all: readonly Heading[]): boolean {
  const [only, another] = timed;
  return (
    another === undefined &&
    THE_CURRENT.test(only?.text ?? '') &&
    all.some(({ flags, period }) => flags.has('earlier') && period !== null)
  );
}

/**
 * The columns whose headings say how long their amounts run. "H1 2026" is less than the year of a
 * company's results, and beside the days of payments it is their sum.
 */
export function covering(
  columns: readonly TableColumn[],
  ofCompany = true,
): Map<TableColumn, Covers> {
  const all = new Map<TableColumn, Covers>();
  for (const column of columns) {
    const covers = coversOf(column.heading);
    if (covers !== null && (ofCompany || covers.isHalf !== true)) all.set(column, covers);
  }
  // "Quarter" can be the number of one, unless a column beside it runs for another time.
  const sure = new Set([...all.values()].flatMap(({ isSure, name }) => (isSure ? [name] : [])));
  for (const [column, { isSure, name }] of all) if (!isSure && !sure.has(name)) all.delete(column);
  const headingsOf = (some: Iterable<TableColumn>): Heading[] =>
    [...some].map(({ heading }) => heading);
  const isWhich = isWhichQuarter(headingsOf(all.keys()), headingsOf(columns));
  return isWhich ? new Map<TableColumn, Covers>() : all;
}

/** The day a heading gives what stands under it. "YTD 2026" is not of the end of 2026. */
export const dayNamed = ({ period, isYear }: Heading, covers: Covers | null): string | null =>
  isYear && (covers?.length ?? 'year') !== 'year' ? null : period;

const NAMES_A_QUARTER = /\b(?:q[1-4]|[1-4]q)/i;

/**
 * Some columns with what each is to its record. Those of one investment at one date are of one
 * record when they run for other times. Without that nothing says how they differ, and the first
 * is read. `onTwin` is told of the others.
 */
export function inTheirTimes(
  values: readonly Pick<ValueColumn, 'column' | 'name'>[],
  covers: ReadonlyMap<TableColumn, Covers>,
  ofCompany: boolean,
  onTwin: (column: TableColumn, first: TableColumn) => void,
): ValueColumn[] {
  const lengthOf = (column: TableColumn): Length | null => {
    const { text, isYear } = column.heading;
    return (
      covers.get(column)?.length ??
      (isYear ? 'year' : NAMES_A_QUARTER.test(text) ? 'quarter' : null)
    );
  };
  const dayOf = (column: TableColumn): string =>
    dayNamed(column.heading, covers.get(column) ?? null) ?? '';
  /** "YTD 2025" of a company belongs to the quarters of its year, and not to those of the year after. */
  const yearOf = ({ heading: { isYear, period } }: TableColumn): string =>
    ofCompany && isYear ? (period ?? '').slice(0, 4) : '';
  const groups = new Map<string, ValueColumn[]>();
  for (const { column, name } of values) {
    const year = dayOf(column) === '' ? yearOf(column) : '';
    // All since the start, beside quarters, is up to the last of them.
    const latest = values
      .filter((other) => other.name === name && dayOf(other.column).startsWith(year))
      .reduce((last, other) => (dayOf(other.column) > dayOf(last) ? other.column : last), column);
    const dated = dayOf(column) === '' ? latest : column;
    const key = `${name ?? ''}\n${dayOf(dated) === '' ? year : dayOf(dated)}`;
    groups.set(key, [...(groups.get(key) ?? []), { column, name, time: null, dated }]);
  }
  return [...groups.values()].flatMap((group) => {
    const isTimed = group.some(({ column }) => covers.has(column));
    const own: ValueColumn[] = [];
    for (const value of group) {
      const length = lengthOf(value.column);
      const twin = own.find(({ column }) => !isTimed || lengthOf(column) === length);
      if (twin === undefined) own.push(value);
      else onTwin(value.column, twin.column);
    }
    if (!isTimed) return own;
    const lengths = own.map(({ column }) => lengthOf(column));
    const nameOf = (at: number): string => `column ${own[at]?.column.letter ?? ''}`;
    const times = timesOf(lengths, ofCompany, nameOf);
    return own.map((value, at) => ({ ...value, time: times[at] ?? null }));
  });
}

/* ---- What a figure is in some time ---- */

/** What a statement gives for as long as it runs, and what it gives for the period alone. */
const FLOWS = [
  ['Contributions', 'contributionsInPeriod', 'paidIn'],
  ['Distributions', 'distributionsInPeriod', 'distributions'],
];
const OF_THE_PERIOD = new Set(['opening', 'feesInPeriod', 'gainInPeriod']);

const fieldOf = (kind: BookKind, heading: Heading): string =>
  fieldsOfHeading(kind, heading)[0]?.field ?? '';
/** Whether a line gives a figure of a day, which every column of one record gives alike. */
export const isKnownBalance = (heading: Heading): boolean =>
  fieldOf('statement', heading) !== '' || fieldOf('quarter', heading) !== '';

/** Whether a figure is of some time, and not of the day it ends on. */
type Moved = 'period' | 'to date' | 'year' | { flow: string } | null;
function movedIn(heading: Heading): Moved {
  const field = fieldOf('statement', heading);
  // "Contributions since inception" are that in any column.
  const isToDate = /\b(?:todate|cumulative)\b/.test(heading.key);
  const flow = FLOWS.find((fields) => fields.includes(field))?.[0];
  if (flow !== undefined) return isToDate ? null : { flow };
  if (OF_THE_PERIOD.has(field)) return 'period';
  if (field === 'recallable') return 'to date';
  return OVER_A_YEAR.has(fieldOf('quarter', heading)) ? 'year' : null;
}

/** A figure with what the time over it says of it: "Contributions" since the start are those to date. */
export type InTime = { heading: Heading } | { reason: string } | null;

/** What a figure is in a column or a block that runs for some time; null when time is nothing to it. */
export function inTime(heading: Heading, { is, reason }: Time): InTime {
  const moved = movedIn(heading);
  if (moved === null) return null;
  if (is === 'other') return { reason };
  const reread = (text: string): InTime => {
    const { unit, currency } = heading;
    return { heading: { ...readHeading(text), text: heading.text, unit, currency } };
  };
  if (moved === 'year') return is === 'year' ? reread(`LTM ${heading.text}`) : { reason };
  if (typeof moved === 'object')
    return reread(`${moved.flow} ${is === 'to date' ? 'to date' : 'in the period'}`);
  return (moved === 'to date') === (is === 'to date') ? { heading } : { reason };
}
