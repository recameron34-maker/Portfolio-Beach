import { isMoney } from './columns.js';
import { dayIn } from './days-under.js';
import type { BookField } from './kinds.js';
import type { BookCell } from './reading.js';
import { isGap, numberParts } from './values.js';

/*
 * Cells that cannot be amounts, whatever their heading says (decision 0041, D51): "Called" over
 * 95.5% and "Invested on" over days. Read as amounts they would stop every row of the sheet, and
 * nothing is lost by leaving the column out and saying why.
 */

/** "Recallable" over Y and N, "Funded" over yes, no and "not yet". */
export const TICKS = 'its cells say yes or no, and not how much';
const TICK =
  /^(?:y|n|yes|no|x|true|false|ja|nein|oui|non|\u2713|\u2714|n\/a|(?:no, )?not yet|nothing yet|none yet|part(?:ly|ially)?|in part|(?:in )?full|fully|done|open|due|pending|outstanding|(?:un|not )?(?:paid|funded|called|drawn|closed|settled|received))$/i;
export const isTick = (text: string): boolean => TICK.test(text.trim());

const isShare = ({ percent, text }: BookCell): boolean => percent || text.trim().endsWith('%');
const isDay = ({ kind, text }: BookCell): boolean =>
  kind === 'date' || (kind === 'text' && numberParts(text) === null && dayIn(text) !== null);

/** What is said of a column whose figures are shares of something, or its growth. */
export const GIVES_SHARES = 'it gives percentages, and the record keeps amounts';

/** Why nothing under a heading can be an amount, to follow a colon; null where something can. */
export function whyNoAmount(field: BookField, cells: Iterable<BookCell>): string | null {
  if (!isMoney(field)) return null;
  const filled = [...cells].filter(({ kind, text }) => kind !== 'empty' && !isGap(text));
  if (filled.length === 0) return null;
  if (filled.every(({ kind, text }) => kind === 'flag' || isTick(text))) return TICKS;
  if (filled.every(isShare)) return GIVES_SHARES;
  return filled.every(isDay) ? 'it gives days, and the record keeps an amount here' : null;
}
