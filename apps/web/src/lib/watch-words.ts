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

/** The sentence under it: every position held on the day was checked, and how many that is. */
export function cleanWords(list: Watchlist): string {
  const held = `held on ${formatDate(list.asOf)}`;
  const checked = checkedCount(list);
  if (checked === 0) return `No position was ${held}.`;
  if (checked === 1) return `The one position ${held} was checked and is not flagged.`;
  return `${checked === 2 ? 'Both' : `All ${checked}`} positions ${held} were checked and none is flagged.`;
}
