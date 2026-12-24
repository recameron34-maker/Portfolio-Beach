import { D, isQuarterEnd } from '@pb/calc';
import { foldAccents } from '../linking.js';
import { oneDay } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { BookCell } from './reading.js';
import type { GridTable } from './table.js';
import { dateParts } from './values.js';

/*
 * Lines of a ledger that are no payment (decision 0041, D7 and D51). A list of cash flows is often
 * the working of an IRR: under what was paid and what came back stands what the investment is
 * worth today, as if it were sold for that. Recorded as money received it would close the
 * investment, and count its value twice. Others are what was brought forward from the year
 * before, and calls that are on the list and not paid yet.
 */

export const NO_PAYMENT = {
  before: 'It is what was brought forward from before the list begins, and no payment of that day.',
  notYet: 'It gives neither a day nor an amount, so nothing has been paid on it.',
  gain: 'It gives a gain or a loss, which is no payment. If money was paid out, write "Distribution" beside it in the file.',
  signed:
    'It says that something was signed or a fund was closed, and no money moved by that. If some was paid, write "Contribution" beside it in the file.',
  atTheEnd:
    'It is the last amount of a list with a return worked out under it, on the last day of a quarter, so it is what the investment is worth and no money received. If it was received, write "Distribution" beside it in the file.',
} as const;

const BROUGHT_FORWARD =
  /^(?:(?:opening|previous|prior|starting) )?(?:(?:balances?|amounts?|totals?|figures?) )?(?:brought|carried) forward\b|^[bc]\/?f$|^balances? [bc]\/f\b|^(?:opening|starting|beginning) (?:balance|position)\b/i;
const A_YEAR = /\b(?:19|20)\d\d\b/g;
/** Whether the words of a line say that it stands for all that moved before the list begins. */
export const isBroughtForward = (text: string): boolean =>
  BROUGHT_FORWARD.test(foldAccents(text).replace(A_YEAR, ' ').trim());

const CLOSED = /^(?:(?:first|second|third|final|last|initial|interim|subsequent) )?clos(?:e|ing)$/i;
const SIGNED =
  /\b(?:signed|signing|executed|countersigned)\b|^(?:first|second|third|final|last|initial|interim) clos(?:e|ing) of (?:the |our )?(?:fund|vehicle)$|^(?:commitment|commitment letter|side letter|term sheet|loi)(?: (?:sent|made|approved|agreed))?$/i;
/** Whether the words of a line say that something was signed or a fund was closed, and nothing else. */
export const isSigned = (text: string): boolean => SIGNED.test(foldAccents(text).trim());

/**
 * Whether a line only says that something closed. What is paid at the first closing of a deal is
 * the first money in it, and at the closing of a fund nothing has to be paid, so the word alone
 * settles neither.
 */
export const isClosing = (text: string): boolean => CLOSED.test(foldAccents(text).trim());

/** What a return is called where one is worked out under or over a list. */
const RETURN_WORDS = /\b(?:x?irr|moic|tvpi|money multiple)\b/i;

/** Where a list of payments of one investment has its days, its amounts and what is said of them. */
export interface PaymentColumns {
  date: number;
  amount: number;
  /** Every column that could say what a line is. */
  words: readonly number[];
  /** All its columns, where other lists stand beside it. */
  within?: readonly number[];
}

/** Whether a return is worked out beside the lines of a table, or its sheet is called after one. */
function worksOutReturn(
  { grid, header, end, top }: GridTable,
  within: PaymentColumns['within'],
): boolean {
  const says = (cells: readonly BookCell[]): boolean =>
    cells.some(({ kind, text }) => kind === 'text' && RETURN_WORDS.test(text));
  return (
    RETURN_WORDS.test(grid.name) ||
    grid.rows.some((cells, row) => {
      if (row < top) return false;
      if (row <= header || row >= end) return says(cells);
      const own = cells.filter(
        ({ kind }, column) => kind !== 'empty' && within?.includes(column) !== false,
      );
      return own.length <= 2 && says(own);
    })
  );
}

/**
 * The last line of a list of payments where it can only be the value of today: money in, on the
 * last day of a quarter and after everything else, with nothing on it that says what it is and a
 * return worked out beside the list. Null when there is none. `rows` are the lines that are read.
 */
export function valueAtTheEnd(
  table: GridTable,
  { date, amount, words, within }: PaymentColumns,
  rows: readonly number[],
): number | null {
  const last = rows.at(-1);
  if (last === undefined || rows.length < 3 || !worksOutReturn(table, within)) return null;
  const cellsOf = (row: number): readonly { text: string }[] => table.grid.rows[row] ?? [];
  const dayOf = (row: number): string | null => {
    const parts = dateParts(cellsOf(row)[date]?.text ?? '');
    return parts === null ? null : oneDay(parts);
  };
  const isBelowNought = (row: number): boolean => {
    const paid = amountIn(table.grid.rows[row]?.[amount]);
    return paid !== null && D(paid).isNegative();
  };
  const day = dayOf(last);
  const money = amountIn(table.grid.rows[last]?.[amount]);
  if (day === null || money === null || !isQuarterEnd(day)) return null;
  if (D(money).isNegative() || D(money).isZero()) return null;
  const before = rows.slice(0, -1);
  const isLatest = before.every((row) => (dayOf(row) ?? day) < day);
  const isSilent = words.every((index) => (cellsOf(last)[index]?.text ?? '').trim() === '');
  return isLatest && isSilent && before.some(isBelowNought) ? last : null;
}
