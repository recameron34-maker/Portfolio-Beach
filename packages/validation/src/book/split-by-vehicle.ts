import type { BookKind } from '@pb/contracts';
import { isClientLike } from './client-names.js';
import { isCompanyLike, isFundLike, isOurs } from './contents.js';
import { arePayments } from './payments.js';
import type { ColumnUse, SheetContext } from './recognize.js';
import { factsAround } from './sheet-facts.js';
import type { GridTable } from './table.js';

/*
 * What each of our vehicles has in one investment (decision 0041, D51). The allocation of a deal has
 * a line for each vehicle and what it commits, and no column for the investment, because the title
 * names it. A vehicle and a commitment on each row are what a client promises as well, so the
 * company was offered for the client. What the title names tells the two apart. With a day beside
 * each amount, and words such as "capital calls" over them, they are what each vehicle paid.
 */

/** What is said of one investment that several of our vehicles share. */
const OF_A_DEAL =
  /\b(?:allocations?|co-?\s?investments?|deals?|transactions?|investments? in|splits?|syndications?)\b/i;
/**
 * "Example Granite Foods: closing on 4 December 2026": the closing of a deal. A second closing is
 * one of a vehicle, where more clients come in, and a closing balance is none at all.
 */
const OF_A_CLOSING =
  /(?<!\b(?:first|second|third|fourth|fifth|initial|interim|final|last|next|\d(?:st|nd|rd|th)) )\b(?:closing|closed|completion)\b(?! (?:balances?|values?|nav|prices?|cash|positions?|rates?)\b)/i;
/** Words that call an amount what was promised, and not what was paid. */
const PROMISED = /\b(?:commit(?:ments?|ted|s)?|allocat(?:ions?|ed)|splits?|syndications?)\b/i;

/**
 * What the rows are of when they look like the promises of a client nobody names: the holdings in
 * the company of the title, the commitments to its fund, or what was paid to either of them. Null
 * when they can be those of a client.
 */
export function splitOf(
  table: GridTable,
  columns: readonly ColumnUse[],
  { fileName, titles }: SheetContext,
): BookKind | null {
  const of = (key: string): ColumnUse | undefined => columns.find(({ field }) => field === key);
  const committed = of('committed');
  if (of('client') !== undefined || of('vehicle') === undefined || committed === undefined)
    return null;
  const [name] = factsAround(table, 'holding', fileName).names;
  if (name === undefined || isOurs(name.value) || isClientLike(name.value)) return null;
  const isFund = isFundLike(name.value);
  const said = [...titles, table.grid.name, fileName];
  const isOfClosing =
    !said.some(isPromise) &&
    titles.some((title) => title.includes(name.value) && OF_A_CLOSING.test(title));
  const isOfDeal = isCompanyLike(name.value) || isOfClosing;
  if (!isFund && !isOfDeal && !OF_A_DEAL.test(name.whole ?? '')) return null;

  if (arePayments(columns, said)) return 'cash_flow';
  // "Amount" beside "Date" is what was paid, unless the words around it call it a promise.
  const isAmount = committed.strength === 'weak';
  const isPaid = isAmount && of('commitmentDate')?.strength === 'weak' && !said.some(isPromise);
  if (isPaid) return 'cash_flow';
  if (isFund) return 'commitment';
  // "Example Granite Foods: closing" over "Vehicle, Amount, %" says of what the amounts are. Under
  // the name of a deal alone they can still be what a client promised.
  return isAmount && !isOfDeal ? null : 'holding';
}
const isPromise = (text: string): boolean => PROMISED.test(text);
