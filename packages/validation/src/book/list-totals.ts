import { headingKey } from './headings.js';
import { isHowFar } from './title-words.js';

/*
 * Totals on a list of deals, people or funds (decision 0041, D51). There every line is a record, so
 * "Total Cedar Systems" is a company until something shows that it is none. "Subtotal diligence"
 * and "Total pipeline" show it by their words: no name begins with "Subtotal", and what a list is
 * of names nobody.
 */

const SUBTOTAL = /^(?:sub[\s-]{0,3}totals?|zwischensumme|sous[\s-]total)\b/i;
/** What a list is of, and what is said of how many or how much of it there is. */
const OF_A_LIST = new Set(
  (
    'pipeline deal opportunity transaction proposal live open closed won lost passed declined new ' +
    'sponsor manager gp client investor lp contact people person member team entry record item row ' +
    'line name account count number amount ask size allocation expected available requested approved stage ' +
    'status quarter year month week in of by for all and vehicle fund company investment'
  )
    .split(' ')
    .map(headingKey),
);

/**
 * Whether a line calls itself a total and names nobody. `rest` is what it is the total of, and
 * `isAlone` whether nothing else on the line describes a record.
 */
export function isTotalOfList(text: string, rest: string, isAlone: boolean): boolean {
  if (SUBTOTAL.test(text.trim())) return true;
  if (!isAlone) return false;
  const words = rest.split(/[\s,/&]+/).filter((word) => /[\p{L}\p{Nd}]/u.test(word));
  if (words.length === 0) return false;
  return isHowFar(rest) || words.every((word) => OF_A_LIST.has(headingKey(word)) || isHowFar(word));
}
