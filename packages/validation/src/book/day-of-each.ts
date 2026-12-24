import type { BookKind } from '@pb/contracts';
import { namedAt } from './columns.js';
import type { ColumnUse } from './recognize.js';
import { DAY_OF } from './sections.js';

/*
 * Two days on one line (decision 0041, D51). The accounts of a company come in after our value of
 * it, so a monitoring list can have both "Valuation date" and "Financials as of", a quarter apart.
 * Our position is of the one and the figures of the company are of the other, and each takes its
 * own, whichever column stands first.
 */

const OF_THE_FIGURES = /\b(?:financials?|figures|ltm|ttm|kpis?|accounts)\b/i;
const OF_THE_VALUE = /\b(?:valuation|valued|value|marks?|marked|nav|fmv)\b/i;

/** Reads the day that is the record's own, where the columns have another beside it. */
export function takeDayOfEach(kind: BookKind, uses: readonly ColumnUse[]): void {
  const day = DAY_OF[kind];
  if (day === undefined || (kind !== 'quarter' && kind !== 'holding' && kind !== 'mark')) return;
  const isQuarter = kind === 'quarter';
  const [own, others] = isQuarter ? [OF_THE_FIGURES, OF_THE_VALUE] : [OF_THE_VALUE, OF_THE_FIGURES];
  const taken = uses.find(
    ({ field, strength, column: { heading } }) =>
      field === day && strength !== 'given' && others.test(heading.text) && !own.test(heading.text),
  );
  const left = uses.find(
    ({ field, strength, second, column: { heading } }) =>
      field === null && strength !== 'given' && second?.field === day && own.test(heading.text),
  );
  const strength = left?.second?.strength;
  if (taken === undefined || left === undefined || strength === undefined) return;
  const what = isQuarter ? 'our value' : 'the figures of the company';
  const reason = `it is the day of ${what}, and ${namedAt(left.column)} gives the one these are of`;
  Object.assign(left, { field: day, strength, reason: null });
  delete left.second;
  Object.assign(taken, { field: null, strength: null, reason });
}
