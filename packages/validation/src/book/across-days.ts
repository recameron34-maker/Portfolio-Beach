import { D, isQuarterEnd } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { A_TOTAL, cellOf, isTotal } from './across-parts.js';
import type { Named, Row, Sorted } from './across-parts.js';
import { figureAround } from './figures.js';
import type { Words } from './figures.js';
import { oneDay } from './headings.js';
import { amountIn } from './ledger-form.js';
import { REASONS } from './rows.js';
import { say } from './say.js';
import { cellAt } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { isValue } from './unfold.js';
import { dateParts } from './values.js';
import type { Party } from './whose.js';

/*
 * The rows of a table with a day on each and names across (decision 0041, D7 and D51). Such a
 * table is mostly the back of something: of a chart of values, or of an IRR. At its foot stand
 * the cost, the multiple and the IRR of each name, which are of no day. And the working of an IRR
 * ends with what each investment is worth today, as if it were sold for that. Recorded as money
 * received it would close the investment, and count its value twice.
 */

const NO_DAY = 'It gives no date, and every line of this table is of one.';
const NO_FIGURE = 'It has no figure under any name.';

/** A return: what a list of payments with today's value at its end is there for. */
const RETURN = /\b(?:x?irr|moic|tvpi|money multiple|multiple of (?:cost|money))\b/i;
export const namesReturn = (text: string): boolean => RETURN.test(text);

const THE_LAST = 'last (?:line|row|date|day|amount|entry|flow|payment|figure)s?';
const A_VALUE = '(?:value|valuation|nav|fmv|mark)s?';
/** "Last line = fair value at 30 September 2026", "NAV as the last flow". */
const LAST_IS_VALUE = new RegExp(
  `\\b${THE_LAST}\\b[^.;]*\\b${A_VALUE}\\b|\\b${A_VALUE}\\b[^.;]*\\b${THE_LAST}\\b`,
  'i',
);

/** Whether a cell gives a day or a period, even where it could be one of two. */
const isDay = (text: string): boolean => dateParts(text) !== null;
function dayOf(text: string): string | null {
  const parts = dateParts(text);
  return parts === null ? null : oneDay(parts);
}

/** The one column that says what the rows are of, where each of them is of a day; null where there is none. */
export function daysDown(
  table: GridTable,
  own: readonly TableColumn[],
  named: readonly Named[],
): TableColumn | null {
  const holds = (column: TableColumn): boolean => {
    for (let row = table.header + 1; row < table.end; row += 1)
      if (isValue(cellOf(table, row, column))) return true;
    return false;
  };
  const [days, another] = own.filter(holds);
  if (days === undefined || another !== undefined) return null;
  let found = 0;
  for (let row = table.header + 1; row < table.end; row += 1) {
    const isRow = named.some(({ column }) => amountIn(cellOf(table, row, column)) !== null);
    const isOfDay = isDay(cellOf(table, row, days)?.text ?? '');
    if (isRow && !isOfDay && found === 0) return null;
    if (isRow && isOfDay) found += 1;
  }
  return found > 1 ? days : null;
}

/** Whether some amounts under the names are above nought and some below. */
export function goBothWays(table: GridTable, named: readonly Named[]): boolean {
  const signs = new Set<boolean>();
  for (let row = table.header + 1; row < table.end; row += 1)
    for (const { column } of named) {
      const amount = amountIn(cellOf(table, row, column));
      if (amount !== null && !D(amount).isZero()) signs.add(D(amount).isNegative());
    }
  return signs.size > 1;
}

export interface ByDay {
  table: GridTable;
  days: TableColumn;
  named: readonly Named[];
  /** Whose the names are. */
  over: Party;
  /** The figures are payments. */
  areFlows: boolean;
  /** The lines around the table. */
  words: readonly Words[];
  /** The rows that are left out before anything is asked of them, with why. */
  settled: ReadonlyMap<number, Row>;
  end: number;
  isNothing: (cell: ReturnType<typeof cellOf>) => boolean;
}

class DaySorter {
  private readonly rows = new Map<number, Row>();
  private readonly findings: BookFinding[] = [];

  constructor(private readonly input: ByDay) {}

  private text(row: number): string {
    return cellOf(this.input.table, row, this.input.days)?.text.trim() ?? '';
  }

  private amount(row: number, { column }: Named): string | null {
    return amountIn(cellOf(this.input.table, row, column));
  }

  /** What a row is by the words where its day would be. */
  private withoutDay(row: number): Row {
    const { named, table, areFlows } = this.input;
    const label = this.text(row);
    const isBlank = named.every(({ column }) => !isValue(cellOf(table, row, column)));
    if (label === '') return isBlank ? { is: 'every' } : { is: 'left', reason: NO_DAY };
    if (isBlank) return { is: 'left', reason: REASONS.note };
    if (A_TOTAL.test(label)) return areFlows ? { is: 'every' } : { is: 'left', reason: NO_DAY };
    if (isTotal(label) || namesReturn(label)) return { is: 'left', reason: REASONS.workedOut };
    const figure = figureAround([{ text: label, from: '', loose: false }])?.named;
    const isWorth = figure?.is === 'figure' && figure.label === 'value';
    if (!areFlows || !isWorth) return { is: 'left', reason: NO_DAY };
    this.sayWorth(row, `"${label}"`, 'is no payment');
    return { is: 'left', reason: REASONS.valueAtDate };
  }

  /** What is lost with a line of values under payments, and how to have it read. */
  private sayWorth(row: number, what: string, but: string): void {
    const { over, table, days } = this.input;
    const start = `Row ${row + 1}, ${what}, gives what each ${over} is worth and ${but}`;
    const so = but.includes(':') ? '. So it is not read' : ', so it is not read';
    this.findings.push(
      say(
        'value_at_end',
        'warning',
        `${start}${so}. Add those values on a sheet of their own, with the ${over}, the date and the value.`,
        null,
        cellAt(table, row, days.index),
      ),
    );
  }

  /** What is written on the lines that have nothing under a name. */
  private notes(): Pick<Words, 'text' | 'from'>[] {
    const { table, days } = this.input;
    return [...this.rows].flatMap(([row, one]) =>
      one.is === 'left' && one.reason === REASONS.note
        ? [{ text: this.text(row), from: `the note in ${cellAt(table, row, days.index)}` }]
        : [],
    );
  }

  /** Whether the title, the tab or a line at the foot names a return. */
  private worksOutReturn(): boolean {
    const { words, table, end } = this.input;
    if (words.some(({ text }) => namesReturn(text))) return true;
    for (let row = table.header + 1; row < end; row += 1)
      if (namesReturn(this.text(row))) return true;
    return false;
  }

  /** The last day of a list of payments, where it gives what each of them is worth. */
  private settleLast(): void {
    const { named, over, words, table, days } = this.input;
    const records = [...this.rows].flatMap(([row, { is }]) => (is === 'record' ? [row] : []));
    const last = records.at(-1);
    if (last === undefined || records.length < 3) return;
    const before = records.slice(0, -1);
    const day = dayOf(this.text(last));
    if (day !== null && before.some((row) => (dayOf(this.text(row)) ?? '') >= day)) return;
    const isAbove = (row: number, one: Named): boolean => {
      const amount = this.amount(row, one);
      return amount !== null && D(amount).gt(0);
    };
    const isBelow = (row: number, one: Named): boolean => {
      const amount = this.amount(row, one);
      return amount !== null && D(amount).isNegative();
    };
    if (named.some((one) => isBelow(last, one))) return;
    const paid = named.filter((one) => before.some((row) => isBelow(row, one)));
    const worth = paid.filter((one) => isAbove(last, one));
    const isLeft = (reason: string): void => {
      this.sayWorth(last, day ?? `"${this.text(last)}"`, reason);
      this.rows.set(last, { is: 'left', reason: REASONS.valueAtDate });
    };
    const said = [...words, ...this.notes()].find(({ text }) => LAST_IS_VALUE.test(text));
    if (said !== undefined) {
      isLeft(`is no money received, as ${said.from} says`);
      return;
    }
    if (worth.length < 2 || day === null || !isQuarterEnd(day)) return;
    // What was sold in full is worth nothing today, and has its money back.
    const isDone = (one: Named): boolean => before.some((row) => isAbove(row, one));
    if (this.worksOutReturn() && paid.every((one) => worth.includes(one) || isDone(one))) {
      const forAll = worth.length === paid.length ? 'them all' : 'all that are still held';
      isLeft(
        `is no money received: it is the last line, at the end of a quarter, above zero for ${forAll}, and a return is worked out from it`,
      );
      return;
    }
    if (worth.length === paid.length)
      this.findings.push(
        say(
          'value_at_end',
          'warning',
          `Row ${last + 1}, ${day}, is the last line, at the end of a quarter, and has an amount above zero for every ${over}. If those are values and no money received, leave the row out.`,
          null,
          cellAt(table, last, days.index),
        ),
      );
  }

  run(): Sorted {
    const { table, named, areFlows, settled, end, isNothing } = this.input;
    for (let row = table.header + 1; row < end; row += 1) {
      const known = settled.get(row);
      if (known !== undefined) this.rows.set(row, known);
      else if (!isDay(this.text(row))) this.rows.set(row, this.withoutDay(row));
      else {
        const isRead = named.some(({ column }) => !isNothing(cellOf(table, row, column)));
        this.rows.set(row, isRead ? { is: 'record' } : { is: 'left', reason: NO_FIGURE });
      }
    }
    if (areFlows) this.settleLast();
    return { rows: this.rows, findings: this.findings };
  }
}

/** What each row of a table with a day on each and names across is. */
export const sortDays = (input: ByDay): Sorted => new DaySorter(input).run();
