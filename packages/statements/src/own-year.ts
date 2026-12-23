import { addDays, addMonths, parseIso } from '@pb/calc';
import type { IsoDate } from '@pb/calc';
import { datesIn, isMonthEnd, monthIn, startOf } from './dates.js';
import type { ReadLine } from './lines.js';
import type { Table } from './tables.js';

/*
 * A company may close its books in June: its "FY26" is over before the paper's December, and its
 * "Q2 FY27" is the quarter the paper is for. The paper says the month, or its columns show it.
 * Where it does neither, a year is taken for a calendar year.
 */

/** "Fiscal year ends June 30", "Fiscal year end: 30 June", "FYE 6/30". */
const CLOSES = /\b(?:(?:fiscal|financial) year[^.;]{0,24}?[ -]end(?:s|ed|ing)?|fye)\b[^.;]{0,16}/i;
const OWN = /\bfy|\b(?:fiscal|financial)\b/i;

/** The month a company's year ends in, as its paper says or shows it, or null when it does neither. */
export function lastMonthOf(
  lines: readonly ReadLine[],
  tables: readonly Table[],
  end: IsoDate | null,
): number | null {
  for (const { line } of lines) {
    const said = monthIn(CLOSES.exec(line.text)?.[0] ?? '');
    if (said !== null) return said;
  }
  if (end === null || !isMonthEnd(end)) return null;
  // A quarter that calendar years would end after the paper's own day is the paper's own.
  const quarters = tables.flatMap(({ headings }) =>
    headings.flatMap(({ text, asOf, start, basis }) =>
      asOf !== null && basis === null && OWN.test(text) && start === startOf(asOf, 3) ? [asOf] : [],
    ),
  );
  const months = monthOf(quarters.toSorted().at(-1) ?? end) - monthOf(end);
  return months > 0 && months < 12 ? 12 - months : null;
}

/** The months since the calendar began, so that two of them can be taken from each other. */
function monthOf(day: IsoDate): number {
  const { year, month } = parseIso(day);
  return year * 12 + month;
}

/** Words with the time they name: a heading, or a label. */
interface Timed {
  text: string;
  when: string | null;
  asOf: IsoDate | null;
  start: IsoDate | null;
  /** A year alone. */
  year?: number | null;
}

/** The name of a year or a quarter of the company's own, and the time it is. */
export interface OwnYear {
  name: string;
  start: IsoDate;
  end: IsoDate;
}

/** The time some words name, by the month the company closes its year in; null when they name no year of its own. */
export function ownYearOf(
  { text, when, asOf, start, year = null }: Timed,
  lastMonth: number | null,
): OwnYear | null {
  if (lastMonth === null || lastMonth === 12) return null;
  const earlier = (day: IsoDate): IsoDate => addMonths(day, lastMonth - 12);
  if (asOf === null && when === null && year !== null) {
    const start = earlier(`${String(year)}-01-01`);
    return { name: String(year), start, end: addDays(addMonths(start, 12), -1) };
  }
  if (asOf === null || start === null || !OWN.test(text)) return null;
  const date = datesIn(text, null).find(({ iso, exact }) => iso === asOf && !exact);
  if (date === undefined) return null;
  return {
    name: text.slice(date.from, date.end),
    start: earlier(start),
    end: addDays(earlier(addDays(asOf, 1)), -1),
  };
}
