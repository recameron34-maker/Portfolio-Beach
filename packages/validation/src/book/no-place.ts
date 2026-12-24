import type { BookKind } from '@pb/contracts';
import type { Heading } from './heading-text.js';
import { PART_OF_A_YEAR } from './heading-words.js';
import { fieldsOfHeading, knownHeading } from './headings.js';
import { BOOK_KIND_SPECS } from './kinds.js';
import type { ColumnUse } from './recognize.js';

/*
 * Why a column, a row or a label is not read when no field of the record goes by its name (decision
 * 0041, D51). That a record has no place for it is true only of what another kind of record keeps.
 * Of "Why" and "Amount" the reader does not know what they are, and the person who wrote them does:
 * it says so, and that they can choose.
 */

/** "a capital account statement". */
export const withArticle = (kind: BookKind): string =>
  `a ${BOOK_KIND_SPECS[kind].label.toLowerCase()}`;

/** Words that say what sort of thing stands under them, and not which one of the record it is. */
const SAYS_LITTLE: ReadonlySet<string> = new Set(
  'amount|size|figure|total|number|date|day|when|time|type|kind|name'.split('|'),
);

const BY_THAT_NAME = ' goes by that name';

export function whyNoPlace(kind: BookKind, heading: Heading): string {
  const one = withArticle(kind);
  // "Revenue MTD" beside companies would have a place, if it covered twelve months.
  const isPart = fieldsOfHeading('quarter', heading)[0]?.reason === PART_OF_A_YEAR;
  if (kind === 'company' && isPart) return PART_OF_A_YEAR;
  return knownHeading(heading) === 'certain' && !SAYS_LITTLE.has(heading.core)
    ? `${one} has no place for it`
    : `nothing this portal keeps of ${one}${BY_THAT_NAME}`;
}

/** What the person can do about it, as a sentence of its own; nothing where the reason settles it. */
export const orChoose = (reason: string | null): string =>
  reason?.endsWith(BY_THAT_NAME) === true ? ' Choose what it is if it belongs on record.' : '';

/**
 * A roll-forward of investments often ends with what each of them cost. That is kept with the
 * holding, and the same rows read as holdings give it.
 */
export function sayWhereCostGoes(uses: readonly ColumnUse[]): void {
  if (!uses.some(({ field }) => field === 'company')) return;
  for (const use of uses) {
    const isCost = fieldsOfHeading('holding', use.column.heading).some(
      ({ field, strength }) => field === 'cost' && strength === 'strong',
    );
    if (isCost && use.field === null && use.unknown === true)
      use.reason = `${withArticle('statement')} keeps no cost: load the file once more with these rows read as holdings to have it`;
  }
}
