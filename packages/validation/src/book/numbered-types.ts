import { currencyNamed } from './currencies.js';

/*
 * A payment and which one of them it is (decision 0041, D7 and D51): "Capital call no. 11",
 * "Distribution 14", "3rd drawdown", "Call 2 of 4", "Distribution Q2 2026". The number and the
 * quarter say nothing of what moved, so the type is what is left without them. Nor does the
 * currency of the amount in "Capital call EUR", which the amount is read in (D26).
 */

/** A word that only counts or dates a payment. */
const COUNTS =
  /^(?:\d{1,4}(?:st|nd|rd|th|e|er|eme)?|[ivx]{1,5}|q[1-4]|[1-4]q|h[12]|no|nr|num|number|numero|n|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|final|last|interim|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/;
const ONE_OF_MANY = /\b\d{1,3} of \d{1,3}\b/g;

/** The words of a value without the ones that count it, date it or name a currency; null when it has none of them. */
export function withoutItsNumber(key: string): string | null {
  const words = key.replace(ONE_OF_MANY, ' ').split(' ');
  const rest = words.filter(
    (word) => word !== '' && !COUNTS.test(word) && currencyNamed(word) === null,
  );
  return rest.length === 0 || rest.join(' ') === key ? null : rest.join(' ');
}
