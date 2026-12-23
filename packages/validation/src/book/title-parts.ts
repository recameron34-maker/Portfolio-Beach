import { isCompanyLike, isFundLike, isVehicleLike } from './contents.js';
import { measureOf } from './measures.js';

/*
 * A title with commas in it (decision 0041, D51): "Sample Water Testing, GBP m, last twelve
 * months" names a company, and then says what its figures are. A comma is also part of a name,
 * "Example Growth Partners III, L.P.", so only what is no name is taken away.
 */

/** What stands behind a comma and belongs to the name before it. */
const OF_THE_NAME =
  /^(?:l\.?p\.?|l\.?l\.?p\.?|l\.?l\.?c\.?|inc\.?|incorporated|ltd\.?|limited|plc|gmbh|ag|s\.?a\.?|scsp|s\.?c\.?a\.?|s\.? ?[a\u00e0] ?r\.? ?l\.?|b\.?v\.?|n\.?v\.?|co\.?|corp\.?|s\.?a\.?s\.?|ab|pte\.?|kg)$/i;
const HAS_CAPITAL = /\p{Lu}|\p{Lo}/u;
/** It begins with a small word or a number: "last twelve months", "financial years to 30 June". */
const NO_NAME = /^(?:\p{Ll}+|[\d\W]+)(?:\s|$)/u;
/** "Our capital account, held by Sample Beach Fund of Funds I" */
const LEADS_TO_NAME = /^(?:held by|owned by|on behalf of|for|of|by|in) (?=\p{Lu})/u;
/** Words of a sentence and not of a name: "IRR inputs", "Valuation summary". */
const DESCRIBES = /^\S+(?: (?!(?:and|of|the|de|du|der|for|in)\b)\p{Ll}\S*)+$/u;

const isParty = (name: string): boolean =>
  isVehicleLike(name) || isFundLike(name) || isCompanyLike(name);

/**
 * The names in a part of a title, without what the title says of the figures behind commas. "Trial
 * Cedar Holdings, held by Sample Beach Co-Invest I" has two of them.
 */
export function namesApart(part: string): string[] {
  if (!part.includes(', ') || !HAS_CAPITAL.test(part)) return [part];
  const names: { name: string; isLed: boolean }[] = [];
  let left = 0;
  for (const words of part.split(', ')) {
    const whole = words.trim();
    const led = whole.replace(LEADS_TO_NAME, '');
    const isLed = led !== whole && isParty(led);
    const last = names.at(-1);
    if (last !== undefined && OF_THE_NAME.test(whole)) last.name = `${last.name}, ${whole}`;
    else if (isLed) names.push({ name: led, isLed });
    else if (whole === '' || NO_NAME.test(whole) || measureOf(whole) !== null) left += 1;
    else names.push({ name: whole, isLed });
  }
  const own = names.filter(({ name }) => isParty(name) || !DESCRIBES.test(name));
  const isPartyKept = own.length < names.length && own.some(({ name }) => isParty(name));
  const isTold = left > 0 || names.some(({ isLed }) => isLed);
  if (names.length === 0 || !(isPartyKept || isTold)) return [part];
  const apart: string[] = [];
  for (const { name, isLed } of isPartyKept ? own : names) {
    const last = apart.at(-1);
    if (isLed || last === undefined) apart.push(name);
    else apart[apart.length - 1] = `${last}, ${name}`;
  }
  return apart;
}
