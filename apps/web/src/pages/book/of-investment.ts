import type { BookKind } from '@pb/contracts';
import { bookFieldsOf } from '@pb/validation';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import type { Facts, Typed } from './record-entry.js';

/**
 * What a page about one investment has settled for a figure of it: its number names it alone, so
 * the form asks for no company, fund, vehicle or client.
 */
export const ofInvestment = (kind: BookKind, investmentNumber: string): Facts => ({
  ...Object.fromEntries(
    bookFieldsOf(kind)
      .filter((field) => field.party !== undefined)
      .map((field) => [field.key, null]),
  ),
  investmentNumber,
});

/**
 * What the form of an amount begins with where the page is of something kept in another currency
 * than the book's: that currency by its name, so nobody types US dollars there.
 */
export const inCurrency = (currency: string): Typed =>
  currency === BOOK_CURRENCY ? {} : { currency };
