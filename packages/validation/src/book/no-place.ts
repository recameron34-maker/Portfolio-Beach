import type { BookKind } from '@pb/contracts';
import type { Heading } from './heading-text.js';
import { knownHeading } from './headings.js';
import { BOOK_KIND_SPECS } from './kinds.js';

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
  return knownHeading(heading) === 'certain' && !SAYS_LITTLE.has(heading.core)
    ? `${one} has no place for it`
    : `nothing this portal keeps of ${one}${BY_THAT_NAME}`;
}

/** What the person can do about it, as a sentence of its own; nothing where the reason settles it. */
export const orChoose = (reason: string | null): string =>
  reason?.endsWith(BY_THAT_NAME) === true ? ' Choose what it is if it belongs on record.' : '';
