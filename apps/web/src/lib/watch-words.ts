import type { Watchlist } from '@pb/contracts';
import { formatDate } from './format.js';

/*
 * What Home, the watchlist and the assistant say of a watchlist as a whole: how many positions it
 * looked at, that nothing in them needs attention, and which part of them it could not look at. A
 * list with nothing on it says as much as a full one, so it is never shown as an empty table. The
 * counts are the API's.
 */

/** A figure that is not on record is not tested: said wherever a list is called clean. */
export const WHERE_ON_RECORD = 'A limit is tested where the figures for it are on record.';

/** How many positions were looked at: each one held on the day is in one of the counts. */
export const checkedCount = ({ counts }: Pick<Watchlist, 'counts'>): number =>
  counts.bad + counts.watch + counts.clear + counts.unknown;

/** Over a list with no flag on it: a clean book, one that is not known to be, or nothing to check. */
export function cleanTitle(list: Watchlist): string {
  if (checkedCount(list) === 0) return 'No positions to check';
  return list.counts.unknown === 0 ? 'Nothing needs attention' : 'No position is flagged';
}

/**
 * After a sentence about `of` positions without a flag: how many of them have no quarter of their
 * company or loan to look at. Nothing when each has one.
 */
export function unknownWords(of: number, unknown: number): string {
  if (unknown === 0) return '';
  const who =
    of === 1
      ? 'It has no'
      : unknown === 1
        ? 'One of them has no'
        : unknown === of
          ? 'None of them has'
          : `${unknown} of them have no`;
  const reports = unknown === 1 ? 'its company reports' : 'their companies report';
  return ` ${who} quarterly figures since entry, so what ${reports} could not be checked.`;
}

/**
 * The sentence under the title: every position the reader can see that was held on the day was
 * checked, and how many that is. A page with the limits under the sentence (WatchLimits) says that
 * they are what was checked against, and WHERE_ON_RECORD beside them; without them it ends here.
 */
export function cleanWords(list: Watchlist, limitsBelow = false): string {
  const held = `held on ${formatDate(list.asOf)}`;
  const by = limitsBelow ? 'checked against the limits below' : 'checked';
  const n = checkedCount(list);
  if (n === 0) return `No position you can see was ${held}.`;
  const checked =
    n === 1
      ? `The one position you can see that was ${held} was ${by} and is not flagged.`
      : `${n === 2 ? 'Both' : `All ${n}`} positions you can see that were ${held} were ${by} and none is flagged.`;
  const words = `${checked}${unknownWords(n, list.counts.unknown)}`;
  return limitsBelow ? words : `${words} ${WHERE_ON_RECORD}`;
}
