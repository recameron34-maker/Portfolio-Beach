import type { Contents } from './contents.js';
import { coversOf } from './covers.js';
import { readHeading } from './headings.js';
import { isActual, isBaseCase, isOtherCase, isPlanned } from './plan-words.js';
import type { GridTable } from './table.js';

/*
 * Words that say which figures of one investment a column or a row gives, and name no investment
 * (decision 0041, D51): "Actual", "Budget", "Variance" and "Prior year" over the results of a
 * company, "Downside", "Base" and "Upside" over the returns of a deal, "QTD" and "Since inception"
 * over the fees of a fund, "Common" and "Series A Preferred" over the terms of its shares, "Our
 * books" and "Administrator" over one figure from two sides. A name is looked for in the same
 * places, and a word no list knows is taken for one there.
 */

/** Which figures some words say they are. */
export type Which =
  'actual' | 'case' | 'difference' | 'earlier' | 'now' | 'period' | 'class' | 'source';

const setOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));
/** One of these, and of the others none that is not listed: "Var. vs budget (%)". */
interface Words {
  some: ReadonlySet<string>;
  others: ReadonlySet<string>;
}
const DIFFERENCE: Words = {
  some: setOf(
    'variance variances var difference differences diff delta \u0394 change changes chg vs versus ' +
      'against yoy qoq growth',
  ),
  others: setOf(
    '% percent percentage pct amount abs absolute relative in v to from over on of the and fav ' +
      'unfav favorable unfavorable favourable unfavourable adverse better worse b w a f actual ' +
      'budget bud plan forecast fcst prior previous last year quarter period month py ly',
  ),
};
const OF_A_TIME =
  'year yr quarter qtr period month date day valuation mark value figure figures results result ' +
  'reported actual actuals end ended the as of at';
const EARLIER: Words = {
  some: setOf('prior previous last preceding py ly pq lq pp pytd lytd'),
  others: setOf(OF_A_TIME),
};
const NOW: Words = { some: setOf('current this latest'), others: setOf(OF_A_TIME) };
const CASE: Words = {
  some: setOf(
    'low base high mid medium median midpoint minimum min maximum max bear bull upside downside ' +
      'stress stressed best worst case scenario',
  ),
  others: setOf(
    'management sponsor lender bank expected our gp the of end range a b c d 1 2 3 4 one two three',
  ),
};
const CLASS: Words = {
  some: setOf(
    'common ordinary preferred preference pref series class warrant warrants option options ' +
      'convertible safe safes',
  ),
  others: setOf(
    'share shares stock unit units note notes loan seed senior junior participating a b c d e f g h ' +
      '1 2 3 4 5 i ii iii iv v new equity',
  ),
};
/** Where a figure is from, beside the same one from elsewhere. */
const SOURCE: Words = {
  some: setOf(
    'book books ledger gl administrator admin custodian statement statements pcap tracker workbook',
  ),
  others: setOf(
    'our own internal external per from the of to s gp manager sponsor fund general accounting ' +
      'system capital account nav value values figure figures balance latest signed',
  ),
};
const BY_WORDS: readonly (readonly [Which, Words])[] = [
  ['difference', DIFFERENCE],
  ['earlier', EARLIER],
  ['case', CASE],
  ['class', CLASS],
  ['source', SOURCE],
];
/** "Last", "Growth" and "A" say nothing by themselves: these need a word beside them. */
const NOT_ALONE = setOf('last this series class growth against a b c d');
/** No such words are longer than this, and most cells are. */
const LONGEST = 40;

const areOf = (words: readonly string[], { some, others }: Words): boolean =>
  !(words.length === 1 && NOT_ALONE.has(words[0] ?? '')) &&
  words.some((word) => some.has(word)) &&
  words.every((word) => some.has(word) || others.has(word));

/** Which figures of one investment some words say they are; null when they can be a name, or anything else. */
export function whichFigures(text: string): Which | null {
  const plain = text.trim();
  if (plain === '' || plain.length > LONGEST) return null;
  if (isActual(plain)) return 'actual';
  const words = plain.toLowerCase().match(/[a-z]+|\d+|[\u0394%]/g) ?? [];
  if (areOf(words, NOW)) return 'now';
  if (coversOf(readHeading(plain))?.name === '') return 'period';
  const found = BY_WORDS.find(([, list]) => areOf(words, list));
  if (found !== undefined) return found[0];
  return isPlanned(plain, true) || isBaseCaseAlone(plain) || isOtherCase(plain) ? 'case' : null;
}

/** "Base" and "Base case", and no company with the word in its name. */
const isBaseCaseAlone = (text: string): boolean =>
  isBaseCase(text) && /^(?:the )?base(?:[- ](?:case|scenario))?$/i.test(text);

/** Whether some words are all of that kind, so that none of them is the name of an investment. */
export const areWhich = (texts: Iterable<string>): boolean => {
  const all = [...texts];
  return all.length > 0 && all.every((text) => whichFigures(text) !== null);
};

/** Whether some words say that the figures beside them are the ones on record. */
export const isOnRecord = (text: string): boolean =>
  ['actual', 'now'].includes(whichFigures(text) ?? '');

/**
 * Whether the rows of a table are the figures of one investment and one of them is on record:
 * "Actual", "Budget", "Prior year", each once, before the figures of a company that a title names.
 */
export const isOfOneByCase = (
  { columns }: GridTable,
  contents: ReadonlyMap<number, Contents>,
): boolean =>
  columns.some(({ index }) => {
    const { filled = 0, texts = new Set<string>() } = contents.get(index) ?? {};
    const isOnce = texts.size > 0 && texts.size === filled;
    return isOnce && areWhich(texts) && [...texts].filter(isOnRecord).length === 1;
  });

/** Why the figures on a row with such a word beside them are not those of the day over the table; null when they can be. */
export function notOfTheDay(text: string): string | null {
  const which = whichFigures(text);
  if (which === 'earlier') return 'and nothing says which day its figures are of.';
  return which === 'difference' ? 'and a difference is worked out from other rows.' : null;
}
