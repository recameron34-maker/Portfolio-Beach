import type { ColumnUse } from './recognize.js';

/*
 * What was approved beside how it stands (decision 0041, D51). A base case is what an investment
 * was made on, and lists of them set it against today: "Case approved | Where we are now", "Exit |
 * Exit now". The exit people look for today is not the one that was approved, however sure its
 * heading is.
 */

/** Words that the figures under them are of today. */
const TODAY =
  /\b(?:now|today|current|currently|latest|actuals?|to date|as it stands|where (?:we|it|they) (?:are|is|stand|stands))\b/i;
/** The case itself can have a word of today over it: "Current base case", "Latest plan". */
const OF_THE_CASE =
  /\b(?:case|plan|planned|budget|budgeted|underwriting|underwritten|model|scenario|approved|approval)\b/i;
const HOW_IT_STANDS = 'it is how things stand now, and a base case keeps what was approved';

/** The fields the columns of a list of base cases can be, without those that are of today. */
export function asApproved<T extends { at: number }>(
  uses: readonly ColumnUse[],
  claims: readonly T[],
): T[] {
  const isOfToday = ({ strength, column: { heading } }: ColumnUse): boolean =>
    strength !== 'given' &&
    !OF_THE_CASE.test(heading.text) &&
    (heading.period !== null || TODAY.test(heading.text));
  return claims.filter(({ at }) => {
    const use = uses[at];
    if (use === undefined || !isOfToday(use)) return true;
    use.reason = HOW_IT_STANDS;
    return false;
  });
}
