import { isCompanyLike, isFundLike, isVehicleLike } from './contents.js';
import { kindOfSheetName } from './headings.js';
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
/** "Our capital account, held by Sample Beach Fund of Funds I", "calls paid by Sample Beach ..." */
const LEADS_TO_NAME = /^(?:\p{Ll}+ ){0,3}(?:for|of|by|in) (?=\p{Lu})/u;
/** Words of a sentence and not of a name: "IRR inputs", "Valuation summary". */
const DESCRIBES = /^\S+(?: (?!(?:and|of|the|de|du|der|for|in)\b)\p{Ll}\S*)+$/u;

const OF_ONE_ASSET =
  /^,? (?:cv|spv|continuation (?:vehicle|fund))(?: (?:[ivx]{1,5}|\d{1,2}))?(?:,? l\.?p\.?)?$/i;
/** "Sample Water Testing" is the company of "Sample Water Testing CV", and no shorter name of it. */
export const isAssetOf = (name: string, vehicle: string): boolean =>
  vehicle.toLowerCase().startsWith(name.toLowerCase()) &&
  OF_ONE_ASSET.test(vehicle.slice(name.length));

/** "Fund programme monitor" is what somebody called a file, whatever the first word is like. */
export const isOfAFile = (name: string): boolean =>
  DESCRIBES.test(name) &&
  /\b(?:monitor|tracker|report|summary|overview|register|schedule|update|review|workbook|model|template|memo|dashboard|analysis|pack|log|list)s?$/i.test(
    name,
  );

/** "Fund columns are 100% of the fund" says something, and names nobody. */
const IS_SENTENCE = /\d ?%|\p{Ll} (?:is|are|was|were|has been|have been) \p{Ll}/u;

const isParty = (name: string): boolean =>
  isVehicleLike(name) || isFundLike(name) || isCompanyLike(name);

/**
 * The names in a part of a title, without what the title says of the figures behind commas. "Trial
 * Cedar Holdings, held by Sample Beach Co-Invest I" has two of them.
 */
export function namesApart(part: string): string[] {
  if (IS_SENTENCE.test(part)) return [];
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
  // "Commitment plan, Sample Beach Primaries III" says what the sheet holds, and whose it is.
  const saysKind = names.some((one) => !own.includes(one) && kindOfSheetName(one.name) !== null);
  const isPartyKept =
    own.length < names.length && (saysKind || own.some(({ name }) => isParty(name)));
  const isTold = left > 0 || names.some(({ isLed }) => isLed);
  // "Millions, in the fund's currency" has no name in it at all.
  if (names.length === 0) return [];
  if (!(isPartyKept || isTold)) return [part];
  const apart: string[] = [];
  for (const { name, isLed } of isPartyKept ? own : names) {
    const last = apart.at(-1);
    if (isLed || last === undefined) apart.push(name);
    else apart[apart.length - 1] = `${last}, ${name}`;
  }
  return apart;
}
