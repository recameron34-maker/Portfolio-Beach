import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { isTotal } from './across-parts.js';
import { areDaysOfPayments } from './days-of-payments.js';
import type { DayOver } from './days-of-payments.js';
import { isSomebody } from './figure-rows.js';
import { closesMonth } from './history.js';
import { amountIn } from './ledger-form.js';
import { isValueNow, ledgerLineOf } from './ledger-lines.js';
import type { FileNames } from './names.js';
import type { BookCell } from './reading.js';
import { namesInTitle } from './sheet-facts.js';
import { rowsUnder } from './table.js';
import type { GridTable } from './table.js';
import { valueNamed } from './terms.js';
import type { TermWords } from './terms.js';
import { roundingOf } from './totals.js';

/*
 * The working of a return with its days across (decision 0041, D51): "Equity in", "Proceeds",
 * "Fair value" and "Net" under each other, the exact day over each column, and the IRR below. The
 * lines are figures of one investment, so it was read as an account with a value on each day, and
 * the money in it as the sums of some periods. But each amount of the first two is a payment of
 * the day over it. The value stands under the last day alone, and the net adds them up.
 */

const PAID = 'flow_type.contribution';
const BACK = 'flow_type.distribution';

/** What a line under some days gives on each of them, by the column of the day. */
type Amounts = ReadonlyMap<number, DecimalValue>;
interface Line {
  row: number;
  is: 'paid' | 'back' | 'value';
  amounts: Amounts;
}

/** Whether a line adds up the ones over it on every day: what was paid in counts against the rest. */
function addsUp(sum: Amounts, lines: readonly Line[], days: readonly DayOver[]): boolean {
  return days.every(({ index }) => {
    const parts = lines.flatMap(({ is, amounts }) => {
      const amount = amounts.get(index);
      if (amount === undefined) return [];
      return [is === 'paid' ? amount.abs().negated() : amount];
    });
    const stated = sum.get(index);
    if (stated === undefined) return parts.length === 0;
    const added = parts.reduce((all, part) => all.plus(part), D('0'));
    const shown = [...parts, stated].map((figure) => figure.toFixed());
    return added.minus(stated).abs().lte(roundingOf(shown, '1'));
  });
}

/**
 * Whether a value stands where one under payments does: on the last day alone, or at the ends of
 * months with nothing on the days between them on which money moved. An account has it on each day.
 */
function isBetweenPayments(value: Amounts, days: readonly DayOver[]): boolean {
  const last = days.at(-1);
  if (last === undefined || !value.has(last.index)) return false;
  const others = days.filter(({ day }) => !closesMonth(day));
  return value.size === 1 || (others.length > 0 && !others.some(({ index }) => value.has(index)));
}

/**
 * Whether the lines under some days are what was paid in, what came back, the value now and their
 * sum. The words are not enough: "Money in" is money paid in to one team and received to another.
 * So the first payment has to be money paid in, as nothing comes back before, and nothing that
 * came back is below zero.
 */
export function areLinesOfAReturn(
  table: GridTable,
  { label, days }: { label: number; days: readonly DayOver[] },
  types: TermWords,
): boolean {
  const inOrder = [...days].sort((a, b) => (a.day < b.day ? -1 : 1));
  const lines: Line[] = [];
  for (const row of rowsUnder(table)) {
    const cells = table.grid.rows[row] ?? [];
    const amounts = new Map(
      inOrder.flatMap(({ index }): [number, DecimalValue][] => {
        const amount = D(amountIn(cells[index]) ?? '0');
        return amount.isZero() ? [] : [[index, amount]];
      }),
    );
    if (amounts.size === 0) continue;
    const text = cells[label]?.text ?? '';
    const type = valueNamed(text, types)?.code;
    if (isValueNow(text)) {
      if (!isBetweenPayments(amounts, inOrder)) return false;
      lines.push({ row, is: 'value', amounts });
    } else if (type === PAID) lines.push({ row, is: 'paid', amounts });
    else if (type === BACK) {
      if ([...amounts.values()].some((amount) => amount.isNegative())) return false;
      lines.push({ row, is: 'back', amounts });
    } else if (!isTotal(text) && ledgerLineOf(text, types)?.is !== 'net') return false;
    else if (!addsUp(amounts, lines, inOrder)) return false;
  }
  const payments = lines.filter(({ is }) => is !== 'value');
  const first = inOrder.find(({ index }) => payments.some(({ amounts }) => amounts.has(index)));
  const startsPaid = payments.some(
    ({ is, amounts }) => is === 'paid' && first !== undefined && amounts.has(first.index),
  );
  const rows = new Set(payments.map(({ row }) => row));
  const cameBack = payments.some(({ is }) => is === 'back');
  return startsPaid && cameBack && areDaysOfPayments(table, days, rows);
}

/**
 * The row that says what the investment is worth now, which is no payment; null where there is
 * none, or nothing on it, as where the investment is sold.
 */
export function rowOfItsValue(table: GridTable, label: number): number | null {
  const isAmount = (cell: BookCell): boolean => !D(amountIn(cell) ?? '0').isZero();
  const isIt = (row: number): boolean => {
    const cells = table.grid.rows[row] ?? [];
    return isValueNow(cells[label]?.text ?? '') && cells.some(isAmount);
  };
  return rowsUnder(table).find(isIt) ?? null;
}

/** Words over the lines of a model that say which one it is, and name no investment. */
const OF_THE_MODEL = /\b(?:case|scenario|model|workings?|money|cash|description)\b/i;

/** Whether the words over the lines are the investment they are of, as the name of a block is. */
export function namesInvestment(words: string, file: FileNames): boolean {
  if (isSomebody(words, file)) return true;
  if (OF_THE_MODEL.test(words) || !/\S\s+\S/.test(words)) return false;
  return namesInTitle(words).join() === words;
}
