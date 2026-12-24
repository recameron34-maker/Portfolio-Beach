import { createContext, use } from 'react';
import { BOOK_CURRENCY } from './currency-words.js';
import { formatMoneyMIn, inItsCurrency, moneyLabel } from './format.js';

/**
 * The currency the amounts of a page are in (docs/08 rule 19.2): the book's, unless the page is of
 * one vehicle or one position that is kept in another. The page names it once, around what it
 * shows; every table, tile, chart and line inside writes its amounts with useAmounts.
 */
export const AmountsCurrency = createContext<string>(BOOK_CURRENCY);

export interface Amounts {
  currency: string;
  /** What the label of a field says an amount is typed in: "dollars", or "EUR". */
  unit: string;
  /** What stands before the box an amount is typed in: "$", or "EUR". */
  sign: string;
  /** An amount in millions: "$2.5M", and on a page in euros "EUR 2.5M". */
  money: (value: string | null | undefined) => string;
  /** The same for a number a chart hands back. */
  label: (value: number) => string;
  /** What was written with the dollar sign, a whole sentence too, in the currency of the page. */
  words: (text: string) => string;
  /** The same for a cell of a table: its text, the line under it and why it is open. */
  cell: <T extends { text: string; sub?: string; why?: string }>(cell: T) => T;
  /** The figures under the gridlines of a chart, short: only dollars carry their sign. */
  axis: (ticks: readonly string[]) => string[];
  /** What the line under a chart's title ends with, those figures being bare: ", in EUR". */
  named: string;
}

/** The same for amounts whose own record names the currency, wherever they are shown. */
export const amountsIn = (currency: string): Amounts => {
  const words = (text: string): string => inItsCurrency(text, currency);
  return {
    currency,
    unit: currency === 'USD' ? 'dollars' : currency,
    sign: currency === 'USD' ? '$' : currency,
    money: (value) => formatMoneyMIn(value, currency),
    label: (value) => words(moneyLabel(value)),
    words,
    cell: (cell) => ({
      ...cell,
      text: words(cell.text),
      ...(cell.sub === undefined ? {} : { sub: words(cell.sub) }),
      ...(cell.why === undefined ? {} : { why: words(cell.why) }),
    }),
    axis: (ticks) => ticks.map((tick) => (currency === 'USD' ? tick : tick.replace('$', ''))),
    named: currency === 'USD' ? '' : `, in ${currency}`,
  };
};

export const useAmounts = (): Amounts => amountsIn(use(AmountsCurrency));
