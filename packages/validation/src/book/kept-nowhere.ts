import { figureOf } from './figures.js';
import { KEPT_NOWHERE, KEPT_NOWHERE_ALONE } from './heading-words.js';
import { datesAmong, headingKey, piecesOf, readHeading } from './headings.js';
import type { Heading } from './headings.js';

/*
 * Figures that no record keeps, known by their names (decision 0041, D51): "Employees at quarter
 * end", "ARR ($m)", "NAV per unit". Under a date alone every number looks like a value, and the
 * headcount of four companies was read as what they are worth, with the word that nothing names
 * the figure. The words around the table do name it, and so do the labels of a row.
 */

const byKey = (lists: typeof KEPT_NOWHERE): ReadonlyMap<string, string> =>
  new Map(
    lists.flatMap(([words, what]) =>
      words.split('|').map((word): [string, string] => [headingKey(word), what]),
    ),
  );
const ANYWHERE = byKey(KEPT_NOWHERE);
const ALONE = byKey(KEPT_NOWHERE_ALONE);

/** What a figure is that a heading or a label names and no record keeps; null for any other. */
export function keptNowhere({ core, key }: Heading): string | null {
  for (const word of [core, key]) {
    const what = ANYWHERE.get(word) ?? ALONE.get(word);
    if (what !== undefined) return what;
  }
  return null;
}

/** What a line of words says the figures of a table are. */
export type SaidFigure =
  /** One that no record keeps: its word, and what it is to end a sentence, "the number of employees". */
  | { is: 'nowhere'; word: string; what: string }
  /** One that is known; `isLoose` when its word can be said of any figure: "Values". */
  | { is: 'known'; isLoose: boolean }
  /** Several, and nothing says which of them stands under the dates. */
  | { is: 'several' };

/** A figure for one of something is no figure of the whole: "NAV per unit", "Revenue per employee". */
const FOR_ONE =
  /(?:\bper |\/ ?)(share|unit|employee|fte|head|capita|store|shop|site|clinic|practice|customer|user|subscriber|member|patient|student|pupil|bed|room|seat|foot|metre|meter|hour|tonne|ton|barrel|mwh|kwh|order|visit|transaction|hire|policy)\b/i;
/** What stands before the name of a figure and says how it is counted, or whose it is: "Manager scores". */
const COUNTS =
  /^(?:the |our )?(?:(?:total|average|current|active|net) )*(?:numbers?|counts?|no\.?|#) (?:of )?/i;
const WHOSE =
  /^(?:the |our )?(?:managers?|sponsors?|gps?|company|companies|funds?|portfolio(?: company)?|investments?|vehicles?|deals?) (?=\S)/i;
/** Behind these words stands what the figures are laid out by, or when and whose they are. */
const BEHIND = /(?:^|\s)(?:by|per|over|across|at|of|for|in|on|as|since|from|to|and|&|vs\.?)\s.*$/i;
const LONGEST_PHRASE = 5;
/** Words that say of any figure that it is one, and when: "Values", "Value by quarter". */
const OF_ANY = new Set(['value', 'day', 'week', 'month', 'quarter', 'year', 'date', 'end']);

/** The words of a line without the dates in it. */
function undated(text: string): string[] {
  const words = piecesOf(text).map(({ word }) => word);
  for (const { at, length } of datesAmong(words).reverse()) words.splice(at, length);
  return words;
}

/** The word of a figure that can end a name too, where it stands alone in a part of a line. */
function wordAlone(part: string): string | null {
  const head = undated(part).join(' ').replace(COUNTS, '').replace(BEHIND, '').replace(WHOSE, '');
  const { core, key } = readHeading(head);
  return [core, key].find((word) => ALONE.has(word)) ?? null;
}

/** The figures a line names: ones no record keeps, by their words, and ones that are known. */
function figuresIn(text: string): { nowhere: string[]; known: string[] } {
  const words = undated(text);
  const [nowhere, known]: [string[], string[]] = [[], []];
  for (let at = 0; at < words.length; at += 1) {
    for (let length = Math.min(LONGEST_PHRASE, words.length - at); length > 0; length -= 1) {
      const heading = readHeading(words.slice(at, at + length).join(' '));
      const word = [heading.core, heading.key].find((one) => ANYWHERE.has(one));
      if (word === undefined && figureOf(heading) === null) continue;
      if (word === undefined) known.push(heading.core);
      else nowhere.push(word);
      at += length - 1;
      break;
    }
  }
  return { nowhere, known };
}

/** A figure of those who are in a vehicle, all of them together: "Contributed by investors". */
const OF_INVESTORS =
  /\b(?:by|from|to) (?:our |the |all )*(?:investors|clients|lps|limited partners)\b/i;
export const isOfInvestors = (text: string): boolean => OF_INVESTORS.test(text);

/** What a line of words around a table says its figures are; null when it names none. */
export function figureSaidIn(text: string): SaidFigure | null {
  if (isOfInvestors(text))
    return { is: 'nowhere', word: text, what: 'what all its investors paid in or received' };
  const { nowhere, known } = figuresIn(text);
  const [, one] = FOR_ONE.exec(text) ?? [];
  if (one !== undefined && known.length > 0)
    return { is: 'nowhere', word: text, what: `an amount for each ${one.toLowerCase()}` };
  const isLoose = known.every((core) => core.split(' ').every((word) => OF_ANY.has(word)));
  const [word] = nowhere;
  if (word !== undefined)
    return isLoose ? { is: 'nowhere', word, what: ANYWHERE.get(word) ?? '' } : { is: 'several' };
  if (known.length > 0) return { is: 'known', isLoose };
  const alone = text.split(/ - |[:|,;()]/).flatMap((part) => wordAlone(part) ?? []);
  const [only] = alone;
  return only === undefined ? null : { is: 'nowhere', word: only, what: ALONE.get(only) ?? '' };
}
