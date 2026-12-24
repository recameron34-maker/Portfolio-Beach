import type { BookFinding } from '@pb/contracts';
import { dayIn } from './days-under.js';
import { OVER_A_YEAR, isOfAYear, saysLtm, wordsAround } from './figures.js';
import type { Words } from './figures.js';
import type { Recognition, SheetContext } from './recognize.js';
import { say } from './say.js';
import { DAY_OF } from './sections.js';
import { rowsUnder } from './table.js';
import type { GridTable } from './table.js';
import { notRead, unread } from './wide.js';

/*
 * How long the revenue and the EBITDA of a list run (decision 0041, D51). The record keeps twelve
 * months. A title can say that they cover three or nine, and rows a month apart that they cover
 * one each: such figures are left out with that reason, and the debt of the day is still read.
 */

const COUNTED = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven'.split('|');
const MONTHS = /\b([a-z]+|\d{1,2})[ -]months?\b/gi;
/** "Tested every three months", "due within six months": no time that figures cover. */
const OTHERWISE = /\b(?:next|within|every|each|coming|another|than|after) $/i;
const TO_DATE: readonly (readonly [RegExp, string])[] = [
  [/\byear[- ]to[- ]date\b|\bf?ytd\b/i, 'the year to date'],
  [/\bquarter[- ]to[- ]date\b|\bqtd\b/i, 'the quarter to date'],
  [/\bmonth[- ]to[- ]date\b|\bmtd\b/i, 'the month to date'],
  [/\bhalf[- ]year (?:to|ended|ending|results|figures)\b/i, 'half a year'],
  [
    /\b(?:for|in|of) the quarter\b|\bquarterly (?:revenues?|sales|turnover|ebitda)\b/i,
    'one quarter',
  ],
];
/** "9M 2026" */
const SHORT = /(?:^|[\s(])(\d{1,2})m (?:fy|cy)? ?'?\d{2,4}\b/i;

/** How long some words say that figures run, where it is less than a year; null when they do not. */
export function partIn(text: string): string | null {
  for (const [form, words] of TO_DATE) if (form.test(text)) return words;
  const counts = [...text.matchAll(MONTHS)].flatMap(({ 1: count = '', index }) =>
    OTHERWISE.test(text.slice(0, index)) ? [] : [count],
  );
  for (const count of [...counts, SHORT.exec(text)?.[1] ?? '']) {
    const months = COUNTED.indexOf(count.toLowerCase()) + 1 || Number(count);
    const word = COUNTED[months - 1];
    if (word !== undefined) return `${word} month${months === 1 ? '' : 's'}`;
  }
  return null;
}

const monthOf = (day: string): number => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));

/** Whether the days of each of some companies follow each other month by month. */
export function areMonthly(all: Iterable<readonly string[]>): boolean {
  let [steps, single] = [0, 0];
  for (const days of all) {
    const months = [...new Set(days.map(monthOf))].sort((a, b) => a - b);
    for (const [i, month] of months.slice(1).entries()) {
      steps += 1;
      if (month - (months[i] ?? 0) === 1) single += 1;
    }
  }
  return single > 1 && single * 2 > steps;
}

/** The days each company has a row for. */
function daysOfEach(table: GridTable, { columns }: Recognition): Iterable<string[]> {
  const at = (key: string): number | undefined =>
    columns.find(({ field }) => field === key)?.column.index;
  const [name, day] = [at('company'), at(DAY_OF.quarter ?? '')];
  const days = new Map<string, string[]>();
  let last = '';
  for (const row of day === undefined ? [] : rowsUnder(table)) {
    const cells = table.grid.rows[row] ?? [];
    const own = name === undefined ? '' : (cells[name]?.text ?? '');
    if (own !== '') last = own;
    const said = dayIn(cells[day ?? 0]?.text ?? '');
    if (said !== null) days.set(last, [...(days.get(last) ?? []), said]);
  }
  return days.values();
}

/** Figures of less than twelve months: why each is left out, and what is said when nothing else is given. */
export interface Short {
  reason: string;
  /** What the figures left out cover, where some of them are read; "less" where nothing says more. */
  others?: string;
  nothingLeft: (fields: readonly string[]) => BookFinding;
}

const ADD_TWELVE = 'so nothing is read. Add the figures for the last twelve months.';
const MONTHLY: Short = {
  reason: 'it is given month by month, and the record keeps the last twelve months',
  nothingLeft: () =>
    say(
      'single_months',
      'warning',
      `It gives each month by itself, and the record keeps the last twelve months, ${ADD_TWELVE}`,
    ),
};

/**
 * Whether the words around a table, or days that follow month by month, say that its figures cover
 * less than twelve months. Null when they do not, or when some words say twelve.
 */
export function shortOfAYear(
  around: readonly Words[],
  days: () => Iterable<readonly string[]>,
): Short | null {
  if (around.some(({ text }) => saysLtm(text))) return null;
  for (const { text, from } of around) {
    const length = partIn(text);
    if (length === null) continue;
    return {
      reason: `it covers ${length}, as ${from} says, and the record keeps the last twelve`,
      nothingLeft: (fields) => {
        const [has, more] = [fields.includes('revenueLtm'), fields.includes('ebitdaLtm')];
        const what =
          has && more ? 'revenue and EBITDA cover' : `${has ? 'revenue' : 'EBITDA'} covers`;
        const message = `Its ${what} ${length}, as ${from} says, and the record keeps the last twelve months, ${ADD_TWELVE}`;
        return say('part_of_a_year', 'warning', message);
      },
    };
  }
  return areMonthly(days()) ? MONTHLY : null;
}

/** Leaves out the revenue and the EBITDA of a list that cover less than twelve months. */
export function ofTwelveMonths(
  found: Recognition,
  table: GridTable,
  context: SheetContext,
): Recognition {
  if (found.kind !== 'quarter' || !found.use) return found;
  const open = found.columns.filter(
    ({ field, strength, column: { heading } }) =>
      OVER_A_YEAR.has(field ?? '') &&
      strength !== 'given' &&
      heading.period === null &&
      !isOfAYear(heading.text),
  );
  if (open.length === 0) return found;
  const short = shortOfAYear(wordsAround(table, context.fileName, context.only), () =>
    daysOfEach(table, found),
  );
  if (short === null) return found;
  const columns = found.columns.map((use) =>
    open.includes(use) ? unread(use.column, short.reason) : use,
  );
  const apart = new Set(['company', DAY_OF.quarter, 'currency']);
  if (columns.some(({ field }) => field !== null && !apart.has(field)))
    return { ...found, columns, loose: found.loose.filter((key) => !OVER_A_YEAR.has(key)) };
  return notRead(table, 'quarter', short.nothingLeft(open.flatMap(({ field }) => field ?? [])));
}
