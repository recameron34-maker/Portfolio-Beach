/*
 * Whose account a column of a statement is (decision 0041, D51): ours, or the whole fund's and that
 * of others in it. "LP #5's Allocation of Total Fund" says it alone. "Investor", "LP" and "You" say
 * it only beside the whole fund, and "LP" beside "GP" is all the limited partners together.
 */

/** Our own account, as a statement calls it: "LP #5's Allocation of Total Fund", "Your share". */
const OURS =
  /\b(?:(?:lp|limited partner|investor)(?: ?#?\d{1,4})?(?:['\u2019]s)?|your|our) (?:share|allocation|portion|interest|account)\b/i;
/** The account of a whole fund, or of others in it: "Total Fund (incl. GP Allocation)". */
const NOT_OURS =
  /^(?:the )?(?:(?:total|whole|entire|all|combined) (?:fund|partnership|partners|limited partners|investors|lps)\b|(?:gp|general partner|limited partners|other partners)\b|fund level\b)/i;
/** The one it was drawn up for, by a word that is only ever us, and by one that can be all of them. */
const US = /^(?:you|yours|us|ours)$/i;
const ONE_PARTNER = /^(?:the |this )?(?:investor|limited partner|lp|partner)(?:['\u2019]s)?$/i;
/** Who runs the fund, and everybody else in it. */
const RUNS_IT = /^(?:the )?(?:gp|general partner)\b/i;
const THE_OTHERS =
  /^(?:the )?(?:(?:all |other |total )?(?:limited partners|lps)|other partners)\b/i;

/** Says of the words over a column whose account it is, by the words over all of them; null when nothing tells. */
export function whoseAccount(
  over: readonly string[],
): (words: string) => 'ours' | 'not ours' | null {
  const is = (form: RegExp): boolean => over.some((words) => form.test(words.trim()));
  const hasWhole = is(NOT_OURS);
  // "LP | GP | Total fund" has no column for us, and "LP | Other partners | GP | Total fund" has.
  const isOne = !is(RUNS_IT) || is(THE_OTHERS);
  return (words) => {
    const text = words.trim();
    if (OURS.test(text)) return 'ours';
    if (NOT_OURS.test(text)) return 'not ours';
    if (hasWhole && US.test(text)) return 'ours';
    if (hasWhole && ONE_PARTNER.test(text)) return isOne ? 'ours' : 'not ours';
    return null;
  };
}
