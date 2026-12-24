import { placeOf } from './columns.js';
import type { ColumnUse } from './recognize.js';

/*
 * The next fund beside the present one (decision 0041, D51): "Fund | Final size | Next fund |
 * Target | Hard cap". What stands to the right of the next fund is of that fund, and the row is
 * read as the present one, so its size must not go on the wrong fund.
 */

const NEXT_FUND =
  /^(?:next|successor|follow[- ]?on|new|upcoming|coming|future) (?:fund|vehicle|fund name)$|^(?:fund (?:in market|being raised|now raising)|successor|next vintage)$/i;
/** What a fund still being raised is said to have. */
const OF_A_RAISE: ReadonlySet<string> = new Set([
  'sizeTarget',
  'sizeHardCap',
  'sizeFinal',
  'minimumCommitment',
  'firstClose',
  'finalClose',
  'vintage',
]);

/** Leaves out what a list of funds says of the fund that comes after each. */
export function leaveNextFund(uses: readonly ColumnUse[]): void {
  const at = uses.findIndex(({ column }) => NEXT_FUND.test(column.heading.text.trim()));
  const own = uses.findIndex(({ field }) => field === 'fund');
  const next = uses[at];
  const fund = uses[own];
  if (next === undefined || fund === undefined || own > at) return;
  for (const use of uses.slice(at + 1)) {
    if (use.strength === 'given' || !OF_A_RAISE.has(use.field ?? '')) continue;
    // "Next fund | Target" and then "This fund: size" says whose it is.
    if (/\b(?:this|current|present) fund\b/i.test(use.column.heading.text)) continue;
    use.field = null;
    use.strength = null;
    use.reason = `it is of the fund in ${placeOf(next.column)} ("${next.column.heading.text}"), and the rows are read as the funds in ${placeOf(fund.column)}`;
  }
}
