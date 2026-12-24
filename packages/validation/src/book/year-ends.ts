import { dateWords, daysInMonth, formatIso } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { datesAmong, piecesOf } from './headings.js';
import type { Heading } from './headings.js';
import { say, upper } from './say.js';
import { tabAndFile } from './sheet-facts.js';
import { filledIn, titlesOver } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { dayOfNoYear } from './values.js';

/*
 * The financial year of a company where the sheet states it (decision 0041, D51): "financial year
 * ends 30 June". Its FY26 then ends on June 30, 2026 and its Q1 FY27 on September 30, 2026. A
 * quarter that names no financial year, "Q1 2026", is still one of the calendar, and is said so.
 */

export interface YearEnd {
  /** The month the year ends in, from 1 to 12. */
  month: number;
  from: string;
}

/** What says it, and the words behind it up to the day: "FYE 6/30", "Financial years to 30 June". */
const SAYS =
  /\b(?:(?:financial|fiscal|accounting) years?(?: ends?| ended| ending| end)?|fye|year[- ]ends?|years? (?:ended|ending))(?: date)?(?: (?:is|to|in|on|at))?[\s:,-]{1,3}(.{3,18})/gi;
/** The other way round: "June year-end", "30 June FYE". */
const SAID =
  /(.{3,14})[\s-](?:(?:financial |fiscal )?year[- ]ends?|fye|(?:financial|fiscal) years?)\b/gi;

/** The month some words start or end with a day of: "30 June 2026, $m" is of June. */
function monthIn(text: string, fromEnd: boolean): number | null {
  const words = text
    .split(/[\s,;|()]+/)
    .map((word) => word.replace(/([a-z])\.$/i, '$1'))
    .filter((word) => word !== '');
  for (const length of [3, 2, 1]) {
    const own = fromEnd ? words.slice(-length) : words.slice(0, length);
    if (own.length < length) continue;
    const day = dayOfNoYear(own.join(' ')) ?? datesAmong(own)[0]?.parts.dayFirst?.slice(5);
    const month = Number(day?.slice(0, 2));
    if (day !== undefined && month >= 1) return month;
  }
  return null;
}

/** The month a line says that the financial year ends in; null when it says none. */
export function yearEndIn(line: string): number | null {
  for (const [, behind = ''] of line.matchAll(SAYS)) {
    const month = monthIn(behind, false);
    if (month !== null) return month;
  }
  for (const [, before = ''] of line.matchAll(SAID)) {
    const month = monthIn(before, true);
    if (month !== null) return month;
  }
  return null;
}

/** The financial year that the lines around a table state, where it does not end with the calendar's. */
export function yearEndAround(table: GridTable, fileName: string): YearEnd | null {
  const lines = titlesOver(table).map((cells) => ({
    text: cells.map(({ cell: { text } }) => text).join(' '),
    from: `the title in ${cells[0]?.at ?? ''}`,
  }));
  // A note stands alone on its row, under the figures.
  for (let row = table.header + 1; row < table.grid.rows.length; row += 1) {
    const [note, more] = filledIn(table.grid, row);
    if (note !== undefined && more === undefined && note.cell.kind === 'text')
      lines.push({ text: note.cell.text, from: `the note in ${note.at}` });
  }
  for (const { text, from } of [...lines, ...tabAndFile(table, fileName)]) {
    const month = yearEndIn(text);
    if (month !== null) return month === 12 ? null : { month, from };
  }
  return null;
}

/** A year, or a part of one, of the financial year: "FY26", "Q1 FY26", "FY26 H1", "FY2026A", "2026". */
const OF_YEAR =
  /^(?:([qh])([1-4])|([1-4])([qh]))?(fy|fye|ye|fiscal|fiscalyear|financialyear)?(\d{4}|\d{2})(?:([qh])([1-4])|([1-4])([qh]))?a?$/;

/** The day that a period ends on in a financial year; null for one of the calendar, and for a day. */
export function dayOfFinancialYear(text: string, month: number): string | null {
  const words = text.toLowerCase().replace(/[^a-z\d]/g, '');
  const [, a, b, c, d, says, digits = '', e, f, g, h] = OF_YEAR.exec(words) ?? [];
  const part = a ?? d ?? e ?? h;
  const number = Number(b ?? c ?? f ?? g ?? 0);
  // "2026" alone is a year of the company, and "Q1 2026" one of the calendar.
  if (digits === '' || (says === undefined && (part !== undefined || digits.length < 4)))
    return null;
  if (part === 'h' && number > 2) return null;
  const before = part === undefined ? 0 : part === 'h' ? 6 * (2 - number) : 3 * (4 - number);
  const all = (digits.length === 4 ? Number(digits) : 2000 + Number(digits)) * 12 + month - 1;
  const [year, own] = [Math.floor((all - before) / 12), ((all - before) % 12) + 1];
  return formatIso({ year, month: own, day: daysInMonth(year, own) });
}

/** A heading with its day by the financial year, or the same one where it names no such year. */
function ofItsYear(heading: Heading, month: number): Heading {
  if (heading.period === null) return heading;
  const words = piecesOf(heading.text).map(({ word }) => word);
  const [date, another] = datesAmong(words);
  if (date === undefined || another !== undefined) return heading;
  const period = dayOfFinancialYear(date.text, month);
  return period === null ? heading : { ...heading, period };
}

/** A quarter or a half that names no financial year. */
const OF_CALENDAR = /(?:^|[\s(])(?:[qh][1-4]|[1-4][qh])[\s'-]{0,2}(?:\d{4}|\d{2})\b/i;

/** The table with the days of its headings by the financial year that is stated, and what is said of it. */
export function byItsYear(
  table: GridTable,
  fileName: string,
): { table: GridTable; findings: BookFinding[] } {
  const stated = yearEndAround(table, fileName);
  if (stated === null) return { table, findings: [] };
  const { month, from } = stated;
  const columns = table.columns.map((column): TableColumn => {
    const heading = ofItsYear(column.heading, month);
    return heading === column.heading ? column : { ...column, heading };
  });
  const moved = columns.filter((column, i) => column !== table.columns[i]);
  const calendar = columns.filter(({ heading }) => OF_CALENDAR.test(heading.text));
  const findings: BookFinding[] = [];
  const [first] = moved;
  if (first !== undefined)
    findings.push(
      say(
        'financial_year',
        'note',
        `Its years are financial years, as ${from} says: "${first.heading.text}" ends on ${dateWords(first.heading.period ?? '')}.`,
        null,
        first.cell,
      ),
    );
  const [other] = calendar;
  if (other !== undefined)
    findings.push(
      say(
        'calendar_quarter',
        'warning',
        `${upper(from)} states a financial year of its own, and "${other.heading.text}" is read as a quarter of the calendar year, to ${dateWords(other.heading.period ?? '')}. Check that this is right.`,
        null,
        other.cell,
      ),
    );
  return { table: { ...table, columns }, findings };
}
