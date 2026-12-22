import type { ReadLine } from './lines.js';

/*
 * Where the money goes. A call for capital carries the account to pay into, and none of it is
 * ours to repeat: not the bank, not the number, not the name on the account. The lines are found
 * here so that no name is ever taken from one of them.
 */

const BANK =
  /\b(?:aba|swift|iban|bic|routing|sort code|wir(?:e|ing) (?:instructions?|details|transfer)|(?:payment|bank(?:ing)?|remittance) (?:instructions?|details|information|account)|bank name|name of bank|bank address|bank contact|beneficiary|correspondent bank|intermediary bank|receiving bank|account (?:number|no\b|#)|acct\b|a\/c|sub[- ]?a(?:ccount|\/c)|(?:further )?credit to|ffc)/i;

/** How far apart two such lines may stand and still hold lines of the same block between them. */
const REACH = 4;

/** The places of the lines that say where to pay, with whatever stands between them. */
export function bankLines(lines: readonly ReadLine[]): ReadonlySet<number> {
  const found = new Set<number>();
  let last: ReadLine | null = null;
  for (const line of lines) {
    if (!BANK.test(line.line.text)) continue;
    const near = last?.line.page === line.line.page && line.at - last.at <= REACH;
    for (let at = near && last !== null ? last.at : line.at; at <= line.at; at += 1) found.add(at);
    // The name on the account stands right above or below the first of them.
    found.add(line.at + 1);
    last = line;
  }
  return found;
}
