import { cellsUnder } from './columns.js';
import { ASKED_FOR, OF_THE_WHOLE_DEAL, ON_OFFER, OPEN_PART } from './heading-words.js';
import { headingKey } from './headings.js';
import type { BookCell } from './reading.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';
import { isGap, numberParts } from './values.js';

/*
 * Which amount of a deal is ours (decision 0041, D51). A pipeline has the size of the deal, its
 * equity, what the sponsor has on offer and what we would take, and only the last goes on record.
 * "Our ask" says so. "Co-invest" does not: alone it is read and is to be checked, and beside the
 * size of the deal it is as likely what all investors can have.
 */

const keysOf = (words: string): ReadonlySet<string> => new Set(words.split('|').map(headingKey));
const ASKED = keysOf(ASKED_FOR);
/** Words for an amount of the co-investment that do not say whose it is. */
const WHOSE = keysOf('coinvest|coinvest amount|equity amount');
/** What a company earns is on many lists, and is no size of the deal. */
const EARNED = keysOf('ebitda|revenue');
/** Amounts of a deal that are not ours alone and are kept under their own names. */
const OF_ITS_OWN: ReadonlySet<string> = new Set(['roundSize', 'offeredAmount']);

const NO_PLACE = 'a deal has no place for it';

/** "up to $25m" is an amount that cannot be read. "Send the Q3 model" and "5%" are none. */
const SAYS_MONEY = /(?:[$\u20ac\u00a3]|\b[A-Z]{3})\s?\d|\d\s?(?:m|mm|mn|k|bn|million|billion)\b/;
const isAmount = ({ kind, text, percent }: BookCell): boolean =>
  !percent &&
  (kind === 'number' ||
    (kind === 'text' &&
      !text.trim().endsWith('%') &&
      (numberParts(text) !== null || SAYS_MONEY.test(text))));

/**
 * The fields the columns of a list of deals can be, without those of an amount that is not ours or
 * may not be. What is said of the columns left out is put with them.
 */
export function oursAlone<T extends { at: number; match: { field: string } }>(
  table: GridTable,
  uses: readonly ColumnUse[],
  claims: readonly T[],
): T[] {
  const holdsAmounts = ({ column }: ColumnUse): boolean => {
    const filled = [...cellsUnder(table, column)].filter(({ text }) => !isGap(text));
    return filled.filter(isAmount).length * 2 >= filled.length;
  };
  // The size of the round and what we were offered are amounts of the deal too, and have a place.
  let isBesideWhole = claims.some(({ at, match }) => {
    const use = OF_ITS_OWN.has(match.field) ? uses[at] : undefined;
    return use !== undefined && holdsAmounts(use);
  });
  for (const use of uses) {
    if (use.strength === 'given') continue;
    // "Available" over "Yes" is no amount.
    if (use.reason === ON_OFFER && !holdsAmounts(use))
      Object.assign(use, { reason: NO_PLACE, unknown: true });
    if (use.reason === OPEN_PART) use.unknown = true;
    isBesideWhole ||=
      use.reason === ON_OFFER ||
      use.reason === OPEN_PART ||
      (use.reason === OF_THE_WHOLE_DEAL && !EARNED.has(use.column.heading.core));
  }
  return claims.filter(({ at, match }) => {
    const use = uses[at];
    if (use === undefined || match.field !== 'targetCommitment') return true;
    const { core } = use.column.heading;
    const isNone = ASKED.has(core) && !holdsAmounts(use);
    if (!isNone && !(isBesideWhole && WHOSE.has(core))) return true;
    Object.assign(use, { reason: isNone ? NO_PLACE : OPEN_PART, unknown: true });
    return false;
  });
}
