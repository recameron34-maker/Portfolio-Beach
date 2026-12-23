import { D } from '@pb/calc';
import type { DealLimit } from '@pb/contracts';
import type { Tone } from '../../components/ui.js';
import { lowerFirst } from '../../lib/format.js';
import { inMillions } from '../portfolio/capital-left.js';
import {
  itsOwn,
  limitShare,
  limitWords,
  onOne,
  placeName,
  shareText,
  standingWords,
  whyOpen,
} from '../portfolio/exposure-limits.js';

/*
 * What a deal would do to the limits of whoever takes a part of it, a sentence each (docs/08 rule
 * 27.5; decision 0041, D27). Every figure is the API's. Pure.
 */

export interface DealLimitWords {
  tone: Tone;
  word: string;
  says: string;
}

/** "what its clients committed", "what it committed": what a share of a limit is of. */
const baseOf = ({ holder }: DealLimit): string =>
  holder.kind === 'vehicle'
    ? `what the clients of ${holder.name} committed`
    : `what ${holder.name} committed`;

function sentence(item: DealLimit): string {
  const { holder, measure, limit, place, takes, before, after, currency } = item;
  const most = limitShare(limit);
  if (place === null || after === null)
    return `The ${itsOwn(measure)} of this deal is not on record, so it is held against no line of a limit of ${holder.name}: ${lowerFirst(limitWords(item))}.`;
  const name = placeName(measure, place);
  const share = shareText(after, limit);
  if (share === undefined)
    return `Not all of ${baseOf(item)} is on record, so nothing says what its limit of ${most} in ${onOne(measure)} comes to. With this deal it has ${inMillions(after.known, currency)} in ${name}.`;
  if (takes === null)
    return `What ${holder.name} has of this deal is not on record, because its share of a vehicle is not. Without it ${holder.name} has ${share} in ${onOne(measure)}, ${name}; its limit is ${most}.`;
  // The first money in it goes from nowhere.
  const was = before !== null && !D(before.known).isZero() ? shareText(before, limit) : undefined;
  const from = was === undefined ? '' : ` from ${was}`;
  const { room, reason } = after;
  const why = whyOpen({ reason, holder, measure });
  const left =
    room === null
      ? ''
      : D(room).isZero()
        ? ': nothing would be left'
        : D(room).lt(0)
          ? `: ${inMillions(D(room).neg().toFixed(), currency)} too much`
          : `: ${inMillions(room, currency)} would be left`;
  return `This would take ${holder.name}${from} to ${share} in ${onOne(measure)}, ${name}; its limit is ${most}${left}.${why === null ? '' : ` ${why}`}`;
}

/** Where a limit would stand with the deal, as a word with its dot and a sentence with the figures. */
export function dealLimitWords(item: DealLimit): DealLimitWords {
  const { word, tone } = standingWords(item.after?.standing ?? null);
  return { word, tone, says: sentence(item) };
}
