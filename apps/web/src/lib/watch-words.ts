import type { Watchlist } from '@pb/contracts';
import { formatDate } from './format.js';

/*
 * What Home, the watchlist and the assistant say of a watchlist as a whole: how many positions it
 * looked at, and that nothing in them needs attention. A list with nothing on it says as much as
 * a full one, so it is never shown as an empty table. The counts are the API's.
 */

/** How many positions were looked at: those with a flag and those with none. */
export const checkedCount = ({ items, counts }: Pick<Watchlist, 'items' | 'counts'>): number =>
  items.length + counts.clear;

/** Over a list with no flag on it: a clean book, or no position to check. */
export const cleanTitle = (list: Watchlist): string =>
  checkedCount(list) === 0 ? 'No positions to check' : 'Nothing needs attention';

/**
 * The sentence under it: every position held on the day was checked, and how many that is. A page
 * with the limits under the sentence (WatchLimits) says that they are what was checked against.
 */
export function cleanWords(list: Watchlist, limitsBelow = false): string {
  const held = `held on ${formatDate(list.asOf)}`;
  const by = limitsBelow ? 'checked against the limits below' : 'checked';
  const n = checkedCount(list);
  if (n === 0) return `No position was ${held}.`;
  if (n === 1) return `The one position ${held} was ${by} and is not flagged.`;
  return `${n === 2 ? 'Both' : `All ${n}`} positions ${held} were ${by} and none is flagged.`;
}
