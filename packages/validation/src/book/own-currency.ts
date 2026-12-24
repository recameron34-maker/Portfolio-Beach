import type { BookFinding } from '@pb/contracts';
import { bookCurrencyOf, isSameCurrency } from './currencies.js';
import type { RowSaid } from './row-currency.js';
import { say } from './say.js';

/*
 * The currency of the amounts investor relations keeps of a client: what one may commit, and how
 * much it may be (decision 0041, D40). No total counts them, so nobody is asked and nothing is
 * taken for granted: only what the row says itself is kept. A sign or a code typed with an amount
 * fills the column beside it, and two that cannot both be true hold the row, because an amount in
 * the wrong currency is a wrong amount.
 */

export interface OwnCurrency {
  code: string;
  /** Where the amounts say it and the column is blank. */
  cell: string | null;
}

export function ownCurrency(
  { amounts, column }: RowSaid,
  field: string,
  bookCurrency: string,
): OwnCurrency | BookFinding | null {
  const typed = amounts.flatMap(({ cell, typed: named }) =>
    named === null ? [] : [{ named, cell }],
  );
  const beside = column?.code ?? null;
  const said =
    beside === null || column === undefined
      ? typed
      : [{ named: beside, cell: column.cell }, ...typed];
  // The sign a number format shows is often only how the sheet was set up: it speaks where nothing else does.
  const shown = amounts.flatMap(({ cell, shown: named }) =>
    named === null ? [] : [{ named, cell }],
  );
  const [first, ...rest] = said.length > 0 ? said : shown.slice(0, 1);
  if (first === undefined) return null;
  const other = rest.find(({ named }) => !isSameCurrency(named, first.named));
  if (other !== undefined)
    return say(
      'currency_unsure',
      'error',
      `Cell ${other.cell} says ${other.named} and cell ${first.cell} says ${first.named}. Correct the one that is wrong.`,
      field,
      other.cell,
    );
  return {
    code: bookCurrencyOf(first.named, bookCurrency),
    cell: beside === null ? first.cell : null,
  };
}
