import { D, isQuarterEnd } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { A_TOTAL, cellOf, isTotal } from './across-parts.js';
import type { Named, Row, Sorted } from './across-parts.js';
import { figureAround } from './figures.js';
import type { Words } from './figures.js';
import { dayIn, oneDay } from './headings.js';
import { amountIn } from './ledger-form.js';
import { REASONS } from './rows.js';
import { say } from './say.js';
import { cellAt, placeAt } from './table.js';
import type { GridTable, TableColumn, WorthAt } from './table.js';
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
    // The vintage of each fund is no figure of a day.
    if (table.saidOfNames?.has(row) === true) continue;
    const isRow = named.some(({ column }) => amountIn(cellOf(table, row, column)) !== null);
    const isOfDay = isDay(cellOf(table, row, days)?.text ?? '');
    if (isRow && !isOfDay && found === 0) return null;
    if (isRow && isOfDay) found += 1;
  }
  return found > 1 ? days : null;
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

/** Payments of several names on the same days. */
export interface PaidByDay {
  /** The day of each, in the order they stand in; null where a cell names none for certain. */
  days: readonly (string | null)[];
  /** What each name paid or received on each of them. */
  series: readonly (readonly (string | null)[])[];
  /** What is written around them. */
  said: readonly Pick<Words, 'text' | 'from'>[];
  /** A return is worked out beside them. */
  hasReturn: boolean;
  /** What stands for each day: "line", or "day" where the days stand over columns. */
  each: 'line' | 'day';
}

/**
 * Whether the last of some payments by day is no payment but what each of them is worth: for
 * certain, with the end of the sentence that says so, or perhaps. Null when it is one like the others.
 */
export function worthAtTheEnd({
  days,
  series,
  said,
  hasReturn,
  each,
}: PaidByDay): { isSure: true; why: string; isGuess: boolean } | { isSure: false } | null {
  const day = days.at(-1) ?? null;
  if (days.length < 3 || (day !== null && days.slice(0, -1).some((one) => (one ?? '') >= day)))
    return null;
  const names = series.map((amounts) => ({ last: amounts.at(-1), before: amounts.slice(0, -1) }));
  const isAbove = (amount?: string | null): boolean =>
    typeof amount === 'string' && D(amount).gt(0);
  const isBelow = (amount?: string | null): boolean =>
    typeof amount === 'string' && D(amount).isNegative();
  if (names.some(({ last }) => isBelow(last))) return null;
  const from = said.find(({ text }) => LAST_IS_VALUE.test(text))?.from;
  if (from !== undefined)
    return { isSure: true, why: `is no money received, as ${from} says`, isGuess: false };
  const paid = names.filter(({ before }) => before.some(isBelow));
  const worth = paid.filter(({ last }) => isAbove(last));
  if (worth.length === 0 || day === null || !isQuarterEnd(day)) return null;
  const isOne = paid.length === 1;
  // What was sold in full is worth nothing today, and has its money back.
  const isKnown = paid.every(({ last, before }) => isAbove(last) || before.some(isAbove));
  if (hasReturn && isKnown) {
    const forAll =
      worth.length < paid.length ? ' for all that are still held' : isOne ? '' : ' for them all';
    return {
      isSure: true,
      why: `is no money received: it is the last ${each}, at the end of a quarter, above zero${forAll}, and a return is worked out from it`,
      isGuess: isOne,
    };
  }
  if (isOne || worth.length < paid.length) return null;
  // No day has every investment of a book pay at once, unless they do so again and again.
  const isAlone = !days.slice(0, -1).some((_, i) => paid.every(({ before }) => isAbove(before[i])));
  return worth.length > 2 && isAlone
    ? {
        isSure: true,
        why: `is no money received: it is the last ${each}, at the end of a quarter, and the only one with an amount above zero for all ${worth.length}`,
        isGuess: false,
      }
    : { isSure: false };
}

/** What to say of such amounts, which are left out. `what` is where they stand, and `of` what they are of. */
export const sayWorth = (
  what: string,
  of: string,
  but: string,
  { cell, isOne = false }: { cell: string; isOne?: boolean },
): BookFinding => {
  const [whom, values] = isOne
    ? [`the ${of}`, 'that value on a sheet of its own']
    : [`each ${of}`, 'those values on a sheet of their own'];
  return say(
    'value_at_end',
    'warning',
    `${what}, gives what ${whom} is worth and ${but}${but.includes(':') ? '. So it is not read' : ', so it is not read'}. Add ${values}, with the ${of}, the date and the value.`,
    null,
    cell,
  );
};
/** The same where they could be money received after all. */
export const askWorth = (
  what: string,
  of: string,
  { each, place, cell }: { each: PaidByDay['each']; place: 'row' | 'column'; cell: string },
): BookFinding =>
  say(
    'value_at_end',
    'warning',
    `${what}, is the last ${each}, at the end of a quarter, and has an amount above zero for every ${of}. If those are values and no money received, leave the ${place} out.`,
    null,
    cell,
  );

class DaySorter {
  private readonly rows = new Map<number, Row>();
  private readonly findings: BookFinding[] = [];
  private readonly worth: WorthAt[] = [];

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
    this.keepWorth(row);
    return { is: 'left', reason: REASONS.valueAtDate };
  }

  /** Keeps where a line gives what each name is worth, and the day in its words: "NAV 30 September 2026". */
  private keepWorth(row: number, isGuess = false): void {
    const { named, table, days } = this.input;
    const label = this.text(row);
    const on = isDay(label) ? undefined : (dayIn(label.split(/\s+/))?.period ?? undefined);
    for (const one of named)
      if (!D(this.amount(row, one) ?? '0').isZero())
        this.worth.push({
          amount: placeAt(table, row, one.column.index),
          day: placeAt(table, row, days.index),
          ...(on === undefined ? {} : { on }),
          ...(isGuess ? { isGuess } : {}),
        });
  }

  /** What is lost with a line of values under payments, and how to have it read. */
  private sayWorth(row: number, what: string, but: string): void {
    const { over, table, days } = this.input;
    this.findings.push(
      sayWorth(`Row ${row + 1}, ${what}`, over, but, { cell: cellAt(table, row, days.index) }),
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
    if (last === undefined) return;
    const worth = worthAtTheEnd({
      days: records.map((row) => dayOf(this.text(row))),
      series: named.map((one) => records.map((row) => this.amount(row, one))),
      said: [...words, ...this.notes()],
      hasReturn: this.worksOutReturn(),
      each: 'line',
    });
    if (worth === null) return;
    const day = dayOf(this.text(last)) ?? `"${this.text(last)}"`;
    if (worth.isSure) {
      this.sayWorth(last, day, worth.why);
      this.rows.set(last, { is: 'left', reason: REASONS.valueAtDate });
      this.keepWorth(last, worth.isGuess);
      return;
    }
    const cell = cellAt(table, last, days.index);
    this.findings.push(
      askWorth(`Row ${last + 1}, ${day}`, over, { each: 'line', place: 'row', cell }),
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
    return { rows: this.rows, findings: this.findings, worth: this.worth };
  }
}

/** What each row of a table with a day on each and names across is. */
export const sortDays = (input: ByDay): Sorted => new DaySorter(input).run();
