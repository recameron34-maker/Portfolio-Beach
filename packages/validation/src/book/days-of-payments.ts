import { D } from '@pb/calc';
import { figureAround, isPaid } from './figures.js';
import type { Words } from './figures.js';
import { closesMonth } from './history.js';
import { amountIn } from './ledger-form.js';
import { signsIn } from './sign-words.js';
import type { GridTable } from './table.js';

/*
 * The days over a table on which money moved (decision 0041, D51). A column for each day is what
 * stood in an account on each of them, or what was paid. An account is drawn up at the ends of
 * months, and has a figure at every one of them from the first on. Money moves on any day, and
 * most lines have nothing on most of the days. So payments are told from totals to date and from
 * values though half of their days are ends of months, as those of payments often are.
 */

export interface DayOver {
  /** The day over a column. */
  day: string;
  index: number;
}

/**
 * Whether what stands under some days is what was paid on them, and no account at each of them.
 * Where only some rows are said to be of payments, those alone are looked at.
 */
export function areDaysOfPayments(
  { grid, header, end, repeats }: GridTable,
  days: readonly DayOver[],
  paid?: ReadonlySet<number>,
): boolean {
  const inOrder = [...days].sort((a, b) => (a.day < b.day ? -1 : 1));
  // Totals to date can run to a day of today, so the last one says nothing.
  if (!inOrder.slice(0, -1).some(({ day }) => !closesMonth(day))) return false;
  let [rows, withGaps] = [0, 0];
  for (let row = header + 1; row < end; row += 1) {
    if (repeats.has(row) || paid?.has(row) === false) continue;
    const moved = inOrder.map(({ index }) => {
      const amount = amountIn(grid.rows[row]?.[index]);
      return amount !== null && !D(amount).isZero();
    });
    const first = moved.indexOf(true);
    if (first < 0) continue;
    rows += 1;
    if (moved.slice(first).includes(false)) withGaps += 1;
  }
  // What came back in two parts has no gap after the first, and what was paid in before it has.
  return withGaps * 2 > rows || (paid !== undefined && withGaps > 0);
}

/** Words for payments that are the name of no figure. */
const OF_PAYMENTS =
  /\b(?:cash|money|capital|bank) (?:movements?|transactions?|activity)\b|\bpayments?\b|\btransactions\b|\bpaid (?:in )?(?:and|or|&|\/) (?:paid out|received|distributed)\b|\b(?:money|cash) (?:in|out)\b|\bcalls? (?:and|&|\/) dist\w*\b/i;

/**
 * The line that says that amounts under some days are payments, where the figure the words name
 * first is another one: "Cash Q3" is the tab of the cash movements, and "by value date" says when.
 */
export function paymentsSaid(words: readonly Words[]): Words | undefined {
  const named = figureAround(words)?.named;
  if (named?.is === 'moved' || (named?.is === 'figure' && isPaid(named.heading))) return undefined;
  return words.find(({ text }) => OF_PAYMENTS.test(text) || signsIn(text) !== null);
}
