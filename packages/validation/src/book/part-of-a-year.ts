/*
 * How long the revenue under a heading runs, where the heading says it beside the figure (decision
 * 0041, D51): "Revenue (month)", "EBITDA for the quarter", "Revenue, 12 months to Sep-26". The
 * record keeps the last twelve months. Read for what is left of its words, the revenue of a month
 * was offered as that of twelve.
 */

const TWELVE = /\b(?:twelve|12)[- ]?(?:months?|mths?|m)\b(?: (?:to|ended|ending)\b)?/i;
/** "Month end" is a day, "month on month" a change, and "this quarter" can be which one it is. */
const LESS: readonly RegExp[] = [
  /\b(?:for|in|of|during) the (?:month|quarter|qtr|period|half[- ]year)\b/i,
  /\b(?:this|current|last|latest|prior|previous) month\b/i,
  /\b(?:month|quarter)[- ]to[- ]date\b|\b[mq]td\b/i,
  /\b(?:[1-9]|1[01]|one|two|three|four|five|six|seven|eight|nine|ten|eleven)[- ]?(?:months?|mths?|m)\b/i,
  /\bhalf[- ]year\b|\b(?:h[12]|hy[12]|[12]h(?:\d\d){0,2})\b/i,
  /\bmonth\b(?! ?[-/]? ?(?:end|on|over)\b)/i,
];

/** A heading without what it says of how long its amounts run, or null where it says nothing. */
export function apartFromTime(text: string): { rest: string; covers: 'year' | 'less' } | null {
  if (TWELVE.test(text)) return { rest: text.replace(TWELVE, 'LTM'), covers: 'year' };
  const less = LESS.find((words) => words.test(text));
  return less === undefined ? null : { rest: text.replace(less, ' '), covers: 'less' };
}

/** Whether some words name a quarter, "Q3 2026", and not only a date that one can end on. */
export const namesAQuarter = (text: string): boolean =>
  /\b(?:q[1-4]|[1-4]q|quarter|qtr)/i.test(text);
