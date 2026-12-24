import type { HeadingMatch } from './headings.js';

/*
 * What moved after a day (decision 0041, D51). "Calls after 31 March" on the working of a sale is
 * what was called from then on, and not what was called in all: read as the total it would have
 * put the amount of one call in place of everything that was paid in. Since the start is another
 * thing: "since inception", "since closing" and "since entry" are totals.
 */

const AFTER =
  /\b(?:after|since|subsequent to|following|post)[\s-]+(?:the\s+)?(?:\d{1,4}\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|q[1-4]\b|[1-4]q\b|(?:last |previous |prior )?(?:quarter|year|period|month|half|statement|valuation|report)\b|(?:record|reference|valuation|effective|cut[- ]?off) date\b)/i;

/** The figures that are kept as totals up to a day. */
const TOTALS: ReadonlySet<string> = new Set([
  'paidIn',
  'distributions',
  'contributionsInPeriod',
  'distributionsInPeriod',
]);

export const AFTER_A_DAY = 'it gives what moved after a day, and no total up to one';

/** What a heading means, without the totals where it says that it begins after a day. */
export function withoutAfter(
  text: string,
  matches: readonly HeadingMatch[],
): readonly HeadingMatch[] {
  const isTotal = matches.some(({ field }) => field !== null && TOTALS.has(field));
  return isTotal && AFTER.test(text)
    ? [{ field: null, strength: 'strong', reason: AFTER_A_DAY }]
    : matches;
}
