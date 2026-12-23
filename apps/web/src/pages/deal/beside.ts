import { createElement } from 'react';
import type { ReactNode } from 'react';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import { formatMoneyMIn, MISSING } from '../../lib/format.js';

/*
 * The figure in the book's currency beside the own one of a position that is kept in another
 * (docs/08 rule 19.2). InBookCurrency.tsx says at which exchange rates.
 */

const beside = (text: string): ReactNode =>
  createElement('span', { className: 'pb-deal-beside' }, text);

/** An amount in the book's currency, beside the position's own; nothing where it is not calculable. */
export const amountBeside = (value: string | null | undefined): ReactNode =>
  value === null || value === undefined ? undefined : beside(formatMoneyMIn(value, BOOK_CURRENCY));

/** The same for a multiple or a return, which has no sign to tell the two currencies apart by. */
export const ratioBeside = (text: string | undefined): ReactNode =>
  text === undefined || text === MISSING || text === 'NM'
    ? undefined
    : beside(`${text} in ${BOOK_CURRENCY}`);
