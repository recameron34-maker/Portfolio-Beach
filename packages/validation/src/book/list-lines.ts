/*
 * The lines a source prints over or under a list and that say how long the whole of it is
 * (decision 0041, D23): "Showing 1 to 25 of 60", "Page 1 of 3", "60 positions".
 */

/** Which part of a list, or which of its pages, a line says it stands on. */
export interface PartOfList {
  what: 'lines' | 'pages';
  from: number;
  to: number;
  of: number;
}

/** "12 investments", under a list. */
const COUNT =
  /^(\d{1,5}|\d{1,3},\d{3}) (?:rows?|records?|items?|entries|names|investments?|companies|company|funds?|managers?|sponsors?|gps?|positions?|holdings?|vehicles?|clients?|deals?|projects?|contacts?|people|persons|transactions?|cash flows?)$/i;
const PAGE = /\bpage (\d{1,4}) ?(?:of|\/) ?(\d{1,4})\b/i;
/** What stands beside the numbers of such a line: what it does, and what the list is of. */
const SHOWS = 'showing displaying viewing now first only out total in';
const LISTED =
  'rows records results items entries lines positions holdings investments transactions';
const BESIDE = new Set(`${SHOWS} ${LISTED} row record result item line`.split(' '));
const OF_MANY = new Set(`${SHOWS} ${LISTED}`.split(' '));
const TO = new Set(['-', '\u2013', '\u2014', 'to', 'through']);
/** Longer than any such line. */
const LONGEST = 80;

/** How many a line counts, when it does nothing else. */
export function countOfList(text: string): number | null {
  const [, count] = COUNT.exec(text) ?? [];
  return count === undefined ? null : Number(count.replace(',', ''));
}

const wholeNumber = (word: string): number | null => (/^\d{1,7}$/.test(word) ? Number(word) : null);

/** What a text says of the pages or the lines of a list; null when it says anything else. */
export function partOfList(text: string): PartOfList | null {
  if (text.length > LONGEST) return null;
  const [, page, pages] = PAGE.exec(text) ?? [];
  if (page !== undefined && pages !== undefined)
    return { what: 'pages', from: Number(page), to: Number(page), of: Number(pages) };
  const words = text
    .toLowerCase()
    .replace(/[-\u2013\u2014]/g, ' $& ')
    .replace(/[,.:+]/g, '')
    .split(/\s+/)
    .filter((word) => word !== '');
  const [first = '', by = '', second = '', of = '', third = '', ...more] = words.filter(
    (word) => !BESIDE.has(word),
  );
  const [from, to, all] = [wholeNumber(first), wholeNumber(second), wholeNumber(third)];
  if (from === null || to === null || more.length > 0) return null;
  if (TO.has(by) && of === 'of' && all !== null) return { what: 'lines', from, to, of: all };
  // "2 of 3" counts anything: only with a word for a list beside it is it the first two of one.
  return by === 'of' && of === '' && words.some((word) => OF_MANY.has(word))
    ? { what: 'lines', from: 1, to: from, of: to }
    : null;
}

/** What is said of a sheet whose list goes on, after what shows it. */
export const goesOn = (row: number, says: string): string =>
  `Row ${row} says ${says}, so the list may go on where this file stops. Save all of it and add that file instead. The totals can agree all the same: they are added up from the rows that are here.`;
