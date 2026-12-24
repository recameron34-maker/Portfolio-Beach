/*
 * The words for the two ways money goes between a vehicle and what it invests in: paid, and back.
 * They are asked for by the columns of a list (`two-ways.ts`), by its days (`own-days.ts`) and by
 * what a sheet says of its signs (`own-signs.ts`), and are kept here once for all of them.
 */

export type Way = 'paid' | 'back';

/** Whose or what money it is, before the word that says which way it went. */
const OF_WHAT = new Set(
  'we amount amounts equity capital money cash fund funds total gross net principal'.split(' '),
);
/** The words that say it by themselves. */
const SURE: readonly (readonly [Way, ReadonlySet<string>])[] = [
  [
    'paid',
    new Set(
      (
        'invested|paid|called|contributed|contribution|contributions|contr|contrib|contribs|funded|drawn|drawn down|' +
        'drawdown|drawdowns|draw|draws|call|calls|sent|wired|remitted|advanced|advance|advances|lent|bought|buy|buys|' +
        'purchase|purchases|purchased|payment|payments|outflow|outflows|investment|investments|cost'
      ).split('|'),
    ),
  ],
  [
    'back',
    new Set(
      (
        'returned|return|returns|received|receipt|receipts|repaid|repayment|repayments|realised|realized|realisation|' +
        'realization|realisations|realizations|distributed|distribution|distributions|dist|dists|distr|distrib|sold|' +
        'sale|sales|sell|sells|exit|exits|proceeds|proceeds received|inflow|inflows|redeemed|redemption|redemptions'
      ).split('|'),
    ),
  ],
];
/** The currency and the unit of a heading, which say nothing of the way. */
const UNITS = new Set('usd eur gbp chf cad us m mm mn k thousands millions'.split(' '));

/** A heading in plain words, without its unit: "Money in (USD m)" is "money in". */
export function wordsIn(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/\([^()]*\)/g, ' ')
    .split(/[^a-z]+/)
    .filter((word) => word !== '');
  while (UNITS.has(words.at(-1) ?? '')) words.pop();
  return words.join(' ');
}

/** Which way a heading says the money went, whoever wrote it. */
export function wayOf(text: string): Way | null {
  const words = wordsIn(text).split(' ');
  if (words.length > 1 && OF_WHAT.has(words[0] ?? '')) words.shift();
  const rest = words.join(' ');
  return SURE.find(([, known]) => known.has(rest))?.[0] ?? null;
}

/** Whether some words are only of a currency or a unit: "USD m", "$000". */
export const areUnits = (text: string): boolean =>
  text
    .toLowerCase()
    .split(/[^a-z]+/)
    .every((word) => word === '' || word === 'in' || UNITS.has(word));
