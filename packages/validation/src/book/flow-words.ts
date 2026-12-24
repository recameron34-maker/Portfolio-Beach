import { D } from '@pb/calc';
import { wayOfTitle } from './way-of-title.js';

/*
 * What a payment is called when no list has its name whole (decision 0041, D51): "Initial
 * funding", "Partial exit", "Legal costs at closing", "DIST_ROC". Each such name is put together
 * from a few words, and most of them say which way the money went. It is known when those that say
 * so all say the same and every other word says nothing of it. One word that is not known leaves
 * the name to be asked, because "Reversal of call 5" is no call.
 */

type Way = 'recallable' | 'fee' | 'expense' | 'contribution' | 'distribution';

/** The words of a name that say what it is, the longer ones before those inside them. */
const SAYS: readonly (readonly [Way, RegExp])[] = [
  [
    'recallable',
    /\b(?:return of (?:unused|excess|uncalled|undeployed|unspent|surplus|overcalled)(?: (?:capital|equity|funds?|cash|commitments?|money|contributions?))?|recallable|recyclable|recycled)\b/g,
  ],
  [
    'distribution',
    /\b(?:returns? of (?:capital|cost|equity|invested capital)|(?:release of )?escrow(?: funds?)? releases?|releases? (?:of|from) (?:the )?escrow|(?:release of )?holdback(?: release)?|earn ?outs?|distributions?|distr?|dists|proceeds|sale|sales|sold|exit|exits|reali[sz]ations?|reali[sz]ed profits?|gains?|dividends?|roc|redemptions?|income|received|returned|(?:money|cash|paid|sent|came) back)\b/g,
  ],
  ['expense', /\b(?:due diligence (?:costs?|expenses?|fees?)|expenses?|exp|costs?)\b/g],
  ['fee', /\bfees?\b/g],
  [
    'contribution',
    /\b(?:capital calls?|calls?|called|contributions?|contribs?|draw ?downs?|draws?|drawn|fundings?|funded|investments?|invested|inv|follow ons?|add ons?|purchases?|acquisitions?|subscriptions?|top ups?|capital injections?|equity injections?)\b/g,
  ],
];
/** Words beside them that say nothing of the way. */
const BESIDE: ReadonlySet<string> = new Set(
  (
    'a an the of for to at on in by and our share pro rata part partial partially full first ' +
    'second third final interim initial additional further new net gross capital equity cash ' +
    'payment payments paid closing close deal deals company fund funds co invest legal advisory ' +
    'transaction broken professional audit admin administration organizational organisational ' +
    'setup set up tax secondary strip mgmt management realised realized made'
  ).split(' '),
);
/** Beside another way these say what the call was for: "Contribution - fees" pays fees. */
const FOR: ReadonlySet<Way> = new Set(['fee', 'expense']);
/** "Capital call including fees" is a call. */
const TOGETHER = /\b(?:incl|including|inside|plus|excl|excluding|before|after|less|offset)\b/;
const LONGEST_NAME = 7;
/** Names that say the way and nothing else. */
const OUT =
  /^(?:(?:money|cash|wire|funds) )?(?:out|outflows?|outgoing)$|^(?:equity|capital|investment) in$|^(?:payments?|wires?|paid|transfers?) to (?:the )?(?:fund|gp|manager|company|deal|sponsor)$/;
const IN =
  /^(?:(?:money|cash|wire|funds) )?(?:in|inflows?|incoming)$|^(?:equity|capital|investment) out$|^(?:payments?|wires?|receipts?|received|transfers?) from (?:the )?(?:fund|gp|manager|company|deal|sponsor)$/;

/** The value of the list of types for the words of a payment, in the form `termKey` gives them; null where they leave it open. */
export function typeByWords(key: string): string | null {
  if (TOGETHER.test(key) || key.split(' ').length > LONGEST_NAME) return null;
  if (OUT.test(key)) return 'flow_type.contribution';
  if (IN.test(key)) return 'flow_type.distribution';
  const way = wayOfTitle(key);
  if (way !== null) return way;
  const ways = new Set<Way>();
  let rest = key;
  for (const [way, words] of SAYS) {
    const without = rest.replace(words, ' ');
    if (without !== rest) ways.add(way);
    rest = without;
  }
  if (rest.split(' ').some((word) => word !== '' && !BESIDE.has(word))) return null;
  if (ways.has('recallable') && !ways.has('contribution')) return 'flow_type.recallable';
  const [first, second, more] = [...ways];
  if (first === undefined || more !== undefined) return null;
  if (second === undefined) return `flow_type.${first}`;
  return FOR.has(first) && second === 'contribution' ? `flow_type.${first}` : null;
}

/** Whether a name has a word of a payment in it, though the rest of it is not known: "Distribution in kind". */
export const namesPayment = (key: string): boolean =>
  SAYS.some(([, words]) => key.search(words) >= 0);

/** What helps to answer for a word that does not say which way the money went, or that no money did. */
const HINTS: readonly (readonly [RegExp, string])[] = [
  [
    /\b(?:equali[sz]ations?|true ups?|trueups?|rebalanc\w+)\b/,
    'It is a contribution where you paid it, and a distribution where you received it.',
  ],
  [
    /\brefunds?\b/,
    'Money that came back is a distribution, or a recallable one where it can be called again.',
  ],
  [
    /\b(?:reversals?|reversed|corrections?|corrected|cancel\w*)\b/,
    'Where it only takes back another row, leave both rows out.',
  ],
  [
    /\bclos(?:e|ing)\b/,
    'Money paid at a closing is a contribution. Where only a fund closed or a paper was signed, leave the row out.',
  ],
  [
    /\b(?:escrow|holdback)\b/,
    'Money put aside at a purchase is a contribution, and money released from it a distribution.',
  ],
];
/** A sentence for the question about such a word, in the form `termKey` gives it; empty for any other. */
export const hintOf = (key: string): string => HINTS.find(([words]) => words.test(key))?.[1] ?? '';

type Amount = ReturnType<typeof D>;
const ZERO: Amount = D('0');
/** A payment over a line: the way it went, where its type says so, and its amount. */
export interface Over {
  type: string | null;
  amount: string;
}
/**
 * Whether "Net distributions" at the foot of a list with a day beside it adds up the payments over
 * it: all of them, those of its own type, or what came back less what was paid in.
 */
export function addsUpThoseOver(type: string, amount: string, over: readonly Over[]): boolean {
  if (over.length < 2) return false;
  const sumOf = (some: readonly Over[]): Amount =>
    some.reduce((sum, one) => sum.plus(one.amount), ZERO).abs();
  const own = over.filter((one) => one.type === type);
  const others = over.filter((one) => one.type !== type);
  const sums = [sumOf(over), sumOf(own), sumOf(own).minus(sumOf(others)).abs()];
  return sums.some((sum) => sum.eq(D(amount).abs()));
}
