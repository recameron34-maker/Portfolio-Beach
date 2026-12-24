import { dateWords } from '@pb/calc';
import { placeOf } from './columns.js';
import type { ColumnUse } from './recognize.js';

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
