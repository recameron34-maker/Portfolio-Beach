import type { Heading } from './heading-text.js';
import { readHeading } from './heading-text.js';
import { wordSet } from './plan-words.js';

/*
 * The closings of a vehicle by their names (decision 0041, D51): "First close", "Closing no. 2",
 * "Final closing (expected)". They stand over columns, and down the side of a table as well.
 */

/** Which closing one is, by its number; the last of them goes by how many there are. */
const WHICH: ReadonlyMap<string, number | null> = new Map<string, number | null>([
  ...['first|1st|1|i|initial', 'second|2nd|2|ii', 'third|3rd|3|iii', 'fourth|4th|4|iv'].flatMap(
    (words, i) => words.split('|').map((word): [string, number] => [word, i + 1]),
  ),
  ...['fifth|5th|5|v', 'sixth|6th|6|vi', 'seventh|7th|7|vii', 'eighth|8th|8|viii'].flatMap(
    (words, i) => words.split('|').map((word): [string, number] => [word, i + 5]),
  ),
  ...['final', 'last', 'interim', 'subsequent'].map((word): [string, null] => [word, null]),
]);
const [CLOSING = ''] = wordSet('closing');
/** What stands beside it over an amount: "Commitments at first closing", "Closing no. 2". */
const BESIDE = wordSet('number commitment committed amount signed new at in of the and');
const TO_COME = wordSet(
  'expected exp anticipated planned target projected estimated est proposed future next upcoming ' +
    'forecast tbc tbd open',
);

export interface WhichClosing {
  number: number | null;
  /** It has not been held yet. */
  isAhead: boolean;
}

/** Which closing a heading is over; null where it is over something else. */
export function closingOver({ core }: Heading): WhichClosing | null {
  const words = core.split(' ').filter((word) => word !== '');
  if (!words.includes(CLOSING)) return null;
  const which = words.filter((word) => WHICH.has(word));
  const rest = words.filter((word) => word !== CLOSING && !WHICH.has(word));
  const ahead = rest.filter((word) => TO_COME.has(word));
  if (which.length === 0 || rest.some((word) => !BESIDE.has(word) && !TO_COME.has(word)))
    return null;
  const numbers = which.flatMap((word) => WHICH.get(word) ?? []);
  // "Second and final closing" is the second.
  if (numbers.length > 1) return null;
  return { number: numbers[0] ?? null, isAhead: ahead.length > 0 };
}

/** Whether what stands under a word are closings, so that "Closing" is the heading over them. */
export function areClosings(texts: readonly string[]): boolean {
  const found = texts.filter((text) => closingOver(readHeading(text)) !== null).length;
  return found > 1 && found * 2 >= texts.length;
}
