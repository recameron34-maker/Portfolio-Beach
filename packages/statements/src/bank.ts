import type { ReadLine } from './lines.js';

/*
 * Where the money goes. A call for capital carries the account to pay into, and none of it is
 * ours to repeat: not the bank, not the number, not the name on the account. The lines are found
 * here so that no name is ever taken from one of them.
 */

const BANK =
  /\b(?:aba|swift|iban|bic|routing|sort code|wir(?:e|ing) (?:instructions?|details|transfer)|(?:payment|bank(?:ing)?|remittance) (?:instructions?|details|information|account)|bank name|name of bank|bank address|bank contact|beneficiary|correspondent bank|intermediary bank|receiving bank|account (?:number|no\b|#)|(?:in)?to (?:[a-z]+ ){0,2}account (?:(?:ending (?:in )?)?[\dx*]{4,}|(?:of|with|at|held)\b[^.;]{0,60}\bbank\b)|acct\b|a\/c|sub[- ]?a(?:ccount|\/c)|(?:further )?credit to|ffc)/i;

/** A bank by its name, a number that is no amount, or one that is hidden already. */
const TOLD = /\bbank\b|(?<![\d.,$\u20ac\u00a3])\d{5,}(?![\d,.]\d)|\[redacted:/i;
/** Whether words say where to pay. */
export const saysWhere = (text: string): boolean => BANK.test(text) || TOLD.test(text);
/** Whether words ask for an account or a bank, so that a plain number behind them is no amount. */
export const asksWhere = (text: string): boolean => BANK.test(text);

/**
 * Where the words of a figure may start, so that none of them says where to pay: at the last
 * comma of "wire to First Example Bank, account 12345, by July 7, 2026", or at the figure itself.
 */
export function pastBank(text: string, figure: number): number {
  const before = text.slice(0, figure);
  if (!saysWhere(before)) return 0;
  const comma = Math.max(before.lastIndexOf(','), before.lastIndexOf(';')) + 1;
  return saysWhere(before.slice(comma)) ? figure : comma;
}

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
