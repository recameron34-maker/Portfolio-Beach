import { lastOf } from './words.js';

/*
 * The day money moves, in the words of a letter: "is due on or before", "will be wired on", "By
 * October 15, 2026, please remit". A letter names many other days, of a closing, of an agreement,
 * of the last payment, so a day that no form written here leads to is left alone.
 */

/** Verbs that speak of money alone, for what is still to come. */
const PAYS =
  /\b(?:due|payable|(?:be|being|is|are) (?:[a-z]+ ){0,2}(?:paid|funded|wired|remitted|transferred|credited|contributed|distributed|settled|called|drawn)|pay|wire|remit|transfer|contribute|distribute|settle|owe|calling|drawing|(?<=\b(?:to|will|must|please|shall|should|kindly|we|hereby|now) )(?:fund|call|draw))\b/g;
/** And those that may speak of a form or a report as well. */
const MOVES =
  /\b(?:(?:be|being|is|are) (?:[a-z]+ ){0,2}(?:received|sent|made|returned|effected)|be (?:in|on) (?:the|our|its|your) (?:[a-z]+ )?account|receive|send|make|arrive|reach(?:es)?|need(?:ed|s)?|require[sd]?|requests?|asks? (?:you )?for|expect)\b/g;
const MONEY =
  /\b(?:payments?|contributions?|distributions?|funds|funding|proceeds|money|capital)\b|[$\u20ac\u00a3] ?\d|\d,\d{3}/g;
const PAPERS =
  /\b(?:forms?|consents?|elections?|elect|notify|respond|responses?|objections?|votes?|questions?|reports?|statements?|certificates?|documents?|k-1s?)\b/g;
/** Words for another day: of what has been, "was paid on", or of a closing, an agreement, a period. */
const OTHER_DAY =
  /\b(?:was|were|had|did|last|previous(?:ly)?|prior(?! to)|earlier|sold|closed|signed|completed|acquired|bought|issued|realized|(?<!\b(?:be|being|is|are) (?:[a-z]+ ){0,2})(?:paid|received|made|sent|funded|wired|called|distributed|contributed|returned)|dated|agreement|as of|as at|ended|ending|clos(?:e|es|ing)|since|inception|record|effective|maturity)\b/g;
/** Words for another payment: the next call, the price of a deal, what a lender is owed, a warning. */
const OTHER_PAYMENT =
  /\b(?:if\b[^,;]*\b(?:not|unable|late)|unless|(?:do|does|did|should|shall) not|fails? to|failure to|next|further|future|subsequent|another|upcoming|rest|remainder|price|escrow (?:amount|release)|(?:from|out of|held in) escrow|holdback|earn-?out|loans?|facility|lenders?|sellers?|buyers?|purchasers?|(?:default|late|penalty) interest|interest (?:is|will|shall|accrues?|runs?|charges?))\b/;

/** A name for the payment right before its day: "the payment date is", "payment of $1,000,000 by". */
const FILL =
  '(?:of|for|from|to|by|you|your|us|is|be|will|should|must|in|full|the|a|amount|total|on|or|before|no|not|later|than|at|latest|about|around|[a-z]+day|noon|time)';
const NAMED = new RegExp(
  `\\b(?:(?:payment|contribution|distribution|funding|funds|drawdown|settlement|wire|transfer)(?: (?:date|day|deadline))?|value date|(?:for|with) value)(?:[ ,:]+${FILL})*[ ,:]*$`,
);
const SUM = /(?:\b[a-z]{3} ?|[$\u20ac\u00a3] ?)\d[\d.,]*(?: ?(?:million|billion|mn?|bn))?\b/g;

const LEADS_TO_DAY =
  /(?:\b(?:on|by|before|than|about|around|is|be|of|date|value)|[:,)]|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day,?|\b(?:time|noon|a\.?m\.?|p\.?m\.?),?) ?(?:on |the )?$/;
/** The day at the start of what is said of it: "On October 15, 2026 the Partnership will pay you". */
const STARTS =
  /(?:^|[,;:] ?|\b(?:and|but|that|is) )(?:on|by|before|on or (?:before|about)|(?:no|not) later than)(?: [a-z]+day,?)? $/;

/** What is said in one breath with a word: from the comma before it to the one behind. */
function breathOf(text: string, at: number): string {
  const end = text.slice(at).search(/[,;] /);
  return text.slice(lastOf(text.slice(0, at), /[,;] /g) + 1, end < 0 ? text.length : at + end);
}

/** Whether the words before a day say that money moves on it. */
export function leadsToDue(before: string): boolean {
  if (!LEADS_TO_DAY.test(before)) return false;
  const isMoney = lastOf(before, MONEY) > lastOf(before, PAPERS);
  const verb = Math.max(lastOf(before, PAYS), isMoney ? lastOf(before, MOVES) : -1);
  if (verb > lastOf(before, OTHER_DAY)) return !OTHER_PAYMENT.test(breathOf(before, verb));
  const noun = NAMED.exec(before.replace(SUM, (sum) => ' '.repeat(sum.length)))?.index;
  if (noun === undefined) return false;
  const breath = breathOf(before, noun);
  return lastOf(breath, OTHER_DAY) < 0 && !OTHER_PAYMENT.test(breath);
}

/** Where the words behind a day that opens its sentence say that money moves on it, or null. */
export function dueBehind(before: string, behind: string): number | null {
  if (!STARTS.test(before)) return null;
  const isMoney = lastOf(behind, MONEY) > lastOf(behind, PAPERS);
  const [verb] = [...behind.matchAll(PAYS), ...(isMoney ? behind.matchAll(MOVES) : [])];
  if (verb === undefined) return null;
  if (lastOf(behind.slice(0, verb.index), OTHER_DAY) >= 0) return null;
  return OTHER_PAYMENT.test(breathOf(behind, verb.index)) ? null : verb.index + verb[0].length;
}
