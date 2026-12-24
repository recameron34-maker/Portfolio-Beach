import type { BookKind } from '@pb/contracts';
import type { Fact } from './sheet-facts.js';

/*
 * The day of a base case where a title gives it and no column does (decision 0041, D51): "Base
 * case of 2 May 2024", "Approved by the investment committee on 2 May 2024". Any other day of a
 * title can be the exit, the end of the years or the day the page was printed, and stays asked.
 */

const A_DATE =
  '(?:\\d{4}-\\d|\\d{1,2}(?:st|nd|rd|th)?[ ./-](?:\\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z.]* \\d)';
/** The words for a case or its approval with a day right behind them, and small words between. */
const DAY_BEHIND = new RegExp(
  `\\b(?:case|case date|approv(?:ed|al)(?: (?:by|at|of))?(?: (?:the )?(?:ic|investment committee|committee))?|ic|investment committee)[\\s,:(]+(?:(?:of|on|dated?|approved)[\\s,:(]+){0,3}${A_DATE}`,
  'i',
);

const OF_A_CASE: ReadonlySet<BookKind> = new Set(['base_case', 'base_case_year']);

/** The day of the case that the words around a table give, or null when none or two of them do. */
export function dayOfCase(
  kind: BookKind,
  lines: readonly { text: string; from: string }[],
  days: readonly Fact[],
): Fact | null {
  if (!OF_A_CASE.has(kind)) return null;
  const said = new Set(lines.filter(({ text }) => DAY_BEHIND.test(text)).map(({ from }) => from));
  const [first, ...more] = days.filter(({ from }) => said.has(from));
  return first === undefined || more.some(({ value }) => value !== first.value) ? null : first;
}
