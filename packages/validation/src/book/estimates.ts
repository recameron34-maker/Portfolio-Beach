import { dateWords } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { isMoney, placeOf } from './columns.js';
import { bookField } from './kinds.js';
import type { ColumnUse } from './recognize.js';
import { isOfTimeAhead } from './still-to-come.js';

/*
 * An estimate of a day to come beside the figure of the last one (decision 0041, D51): "FMV
 * 30-Sep-26" and "FMV 31-Dec-26 (est.)". The later of two dates is the one that is read, and an
 * estimate never is in the place of a figure.
 */

const isEstimate = ({ column: { heading } }: ColumnUse): boolean => heading.flags.has('estimate');

/** Whether the later of two figures is only an estimate, and the earlier is none. */
export const isOnlyEstimated = (later: ColumnUse, earlier: ColumnUse): boolean =>
  isEstimate(later) && !isEstimate(earlier);

/** Says of an estimate that is left out why it is, and which figure is read. */
export function sayEstimates(uses: readonly ColumnUse[]): void {
  for (const use of uses) {
    const { core, period } = use.column.heading;
    if (use.field !== null || use.strength === 'given' || period === null || core === '') continue;
    const read = uses.find(
      (other) =>
        other.field !== null &&
        isOnlyEstimated(use, other) &&
        other.column.heading.core === core &&
        (other.column.heading.period ?? period) < period,
    );
    if (read === undefined) continue;
    const day = dateWords(read.column.heading.period ?? '');
    use.reason = `it is an estimate, and ${placeOf(read.column)} gives the figure of ${day}`;
    delete use.unknown;
  }
}

/** Kinds whose rows are on record without every figure beside them. */
const STAND_WITHOUT: ReadonlySet<BookKind> = new Set([
  'holding',
  'commitment',
  'client_commitment',
  'fund_holding',
]);
/**
 * Leaves out a figure of a time that has not begun, beside others: "NAV 2027", "To be called in
 * Q1 2027". Nobody has it yet, whatever day the sheet is of. Where it is the only one, the whole
 * list is of that time; and a day that is ahead can be that of a report sent early, so it is asked.
 */
export function leaveTimesAhead(
  kind: BookKind,
  uses: readonly ColumnUse[],
  today: string | undefined,
): void {
  if (!STAND_WITHOUT.has(kind)) return;
  const amounts = uses.filter(({ field: key }) => {
    const field = key === null ? undefined : bookField(kind, key);
    return field !== undefined && isMoney(field);
  });
  const ahead = amounts.filter(
    ({ strength, column }) => strength !== 'given' && isOfTimeAhead(column.heading.text, today),
  );
  if (ahead.length === amounts.length) return;
  for (const use of ahead)
    Object.assign(use, { field: null, strength: null, reason: 'its time has not come yet' });
}
