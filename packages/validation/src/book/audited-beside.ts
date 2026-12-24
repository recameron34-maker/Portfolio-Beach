import type { BookKind } from '@pb/contracts';
import { isMoney, placeOf } from './columns.js';
import { bookField } from './kinds.js';
import type { ColumnUse } from './recognize.js';
import { DAY_OF } from './sections.js';

/*
 * The audited value beside the unaudited one (decision 0041, D51). Once a year a list has both,
 * "Unaudited NAV | Audited NAV", in the order they came. The first column of a field is the one
 * that is read, and here it is the one that was put right.
 */

const NOT_FINAL =
  /\b(?:un-?audited|preliminary|prelim|provisional|draft|flash|estimated?|est|indicative|proposed)\b/i;
const FINAL = /\b(?:audited|final|finali[sz]ed|approved|confirmed|agreed)\b/i;

const isNotFinal = ({ column: { heading } }: ColumnUse): boolean => NOT_FINAL.test(heading.text);
const isFinal = (use: ColumnUse): boolean =>
  FINAL.test(use.column.heading.text) && !isNotFinal(use);

/** Reads the final amount where the one beside it was only an estimate of it. */
export function takeFinal(kind: BookKind, uses: readonly ColumnUse[]): void {
  if (DAY_OF[kind] === undefined) return;
  for (const use of uses) {
    const key = use.field ?? use.second?.field ?? null;
    const known = key === null ? undefined : bookField(kind, key);
    if (known === undefined || !isMoney(known) || use.strength === 'given') continue;
    if (use.also !== undefined || !isNotFinal(use)) continue;
    const { period } = use.column.heading;
    const final = uses.find(
      (other) =>
        (use.field === null ? other.field : other.second?.field) === key &&
        isFinal(other) &&
        other.column.heading.period === period,
    );
    if (final === undefined) continue;
    if (use.field !== null) {
      Object.assign(final, { field: use.field, strength: use.strength, reason: null });
      delete final.second;
      delete final.unknown;
    }
    delete final.differs;
    delete use.second;
    delete use.differs;
    const words = /\bun-?audited\b/i.test(use.column.heading.text) ? 'audited' : 'final';
    use.field = null;
    use.strength = null;
    use.reason = `${placeOf(final.column)} ("${final.column.heading.text}") gives the ${words} figure`;
  }
}
