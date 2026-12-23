import { datesIn } from './dates.js';
import type { DayOrder } from './dates.js';

/*
 * A title says whose paper it is and what time it is of in one line: "Capital Account Statement for
 * Sample Beach Co-Invest I, L.P. as of September 30, 2026". This takes the times out of it.
 */

/** What parts a name from what stands beside it. */
export const BREAKS = ' ,;:|-\u2013\u2014';
/** A text without some marks at its end, and without them at its start. */
export function cutEnd(text: string, marks: string): string {
  let end = text.length;
  while (end > 0 && marks.includes(text[end - 1] ?? '')) end -= 1;
  return text.slice(0, end);
}
export function cutStart(text: string, marks: string): string {
  let from = 0;
  while (from < text.length && marks.includes(text[from] ?? '')) from += 1;
  return text.slice(from);
}

/** Words that lead from a name to the time behind it: "as of", "for the quarter ended". */
const LEADS = new Set(
  (
    'a and as at by dated date due end ended ending fiscal calendar for from half half-year month ' +
    'months of on payable period quarter the through to until year year-end'
  ).split(' '),
);
/** "Three" and "9" are of the time in front of "months" alone, and else the end of a name. */
const COUNT = /^(?:\d{1,2}|two|three|six|nine|twelve)$/;

/** What a title says beside its times: each is taken out, with the words that lead to it. */
export function besideTimes(text: string, order: DayOrder | null): string[] {
  let from = 0;
  const parts = datesIn(text, order).map((date) => {
    const part = beforeTime(text.slice(from, date.from));
    from = date.end;
    return part;
  });
  return [...parts, text.slice(from)].map((part, index) =>
    index === 0 ? part : cutStart(part, `${BREAKS})`),
  );
}

function beforeTime(text: string): string {
  let rest = cutEnd(text, `${BREAKS}(`);
  let behind = '';
  for (;;) {
    const word = rest.slice(Math.max(rest.lastIndexOf(' '), rest.lastIndexOf('(')) + 1);
    const said = word.toLowerCase();
    if (!LEADS.has(said) && !(behind.startsWith('month') && COUNT.test(said))) return rest;
    rest = cutEnd(rest.slice(0, rest.length - word.length), `${BREAKS}(`);
    behind = said;
  }
}
