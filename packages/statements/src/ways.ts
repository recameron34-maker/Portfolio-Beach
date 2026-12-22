import type { Fact } from './facts.js';
import { plainWords } from './words.js';

/*
 * Which way the money of a notice goes, where a name says it: "Amount payable to you", and "Net
 * amount called / (distributed)" or "Net amount due from (to) you", where a figure in brackets is
 * what the words in brackets say, and any other is what the rest of the name says.
 */

/** Asked of us, or on its way to us. */
export type Way = 'called' | 'paid';

const US = ['you', 'investor', 'limited partner', 'partner', 'lp', 'member'];
const FUND = ['fund', 'partnership', 'general partner', 'gp'];
const each = (leads: readonly string[], ends: readonly string[]): string[] =>
  leads.flatMap((lead) => ends.map((end) => `${lead} ${end}`));
const TO = ['due to', 'payable to', 'paid to', 'owed to', 'refundable to'];
const FROM = ['due from', 'payable by', 'owed by', 'receivable from'];

/** Whom the money goes to, in so many words. */
const TOWARDS: ReadonlyMap<string, Way> = new Map([
  ...[...each(TO, US), ...each(FROM, FUND)].map((words) => [words, 'paid'] as const),
  ...[...each(FROM, US), ...each(TO, FUND)].map((words) => [words, 'called'] as const),
]);
/** What brackets may say of a figure in brackets. */
const IN_BRACKETS: ReadonlyMap<string, Way> = new Map([
  ...TOWARDS,
  ...[
    ...['distribution', 'distributed', 'paid', 'refund', 'refunded', 'return', 'returned'],
    ...['credit', 'to', 'due to', ...each(['to'], US)],
  ].map((words) => [words, 'paid'] as const),
  ...[
    ...['call', 'called', 'capital call', 'contribution', 'capital contribution', 'contributed'],
    ...['drawdown', 'drawn', 'drawndown', 'from', 'due from', ...each(['from'], US)],
  ].map((words) => [words, 'called'] as const),
]);

const BRACKETS = /\(([^()]*)\)/;
/** "Called / (distributed)", "(called) / distributed" and "from (to)". */
const EITHER = /\/ ?\(|\) ?\/|\b(?:from|to) ?\(/i;
/** "Net capital called (returned)", where "Capital contributions (returned)" are those returned. */
const NET = /\bnet\b/i;
const MOVES =
  /\b(?:calls?|called|contributions?|drawdowns?|drawn|due|distributions?|distributed|payable) ?\(/i;

/** A name that tells the two ways apart by its brackets: the name without them, and what they say. */
export function eitherWay(text: string): { rest: string; below: Way } | null {
  const [brackets, inside = ''] = BRACKETS.exec(text) ?? [];
  if (brackets === undefined) return null;
  const below = IN_BRACKETS.get(plainWords(inside).join(' '));
  if (below === undefined || !(EITHER.test(text) || (NET.test(text) && MOVES.test(text))))
    return null;
  return { rest: text.replace(brackets, ' '), below };
}

function towards(text: string): Way | null {
  const words = plainWords(text);
  for (let from = 0; from < words.length; from += 1)
    for (const size of [3, 4]) {
      const way = TOWARDS.get(words.slice(from, from + size).join(' '));
      if (way !== undefined) return way;
    }
  return null;
}

/** Which way an amount goes by its name and its sign, or null where the name does not say. */
export function wayOf({ label, heading, value }: Fact): Way | null {
  if (value === null) return null;
  const isBelow = value.startsWith('-');
  const below = (eitherWay(label.text) ?? eitherWay(heading.text))?.below;
  if (below === undefined) return isBelow ? null : towards(label.text);
  return isBelow ? below : below === 'paid' ? 'called' : 'paid';
}

/** "Amount payable to you" on a call: its name says that the money goes the other way than the notice's own. */
export const goesBack = (fact: Fact, payment: boolean): boolean =>
  wayOf(fact) === (payment ? 'called' : 'paid');
