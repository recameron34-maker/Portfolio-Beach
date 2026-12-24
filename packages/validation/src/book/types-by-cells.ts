import { D } from '@pb/calc';
import type { Contents } from './contents.js';
import { headingKey } from './heading-key.js';
import { oneDay } from './headings.js';
import { closesMonth } from './history.js';
import { isValueNow, ledgerLineOf } from './ledger-lines.js';
import { amountIn } from './ledger-form.js';
import { isBroughtForward, isClosing, isSigned } from './no-payment.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable, TableColumn } from './table.js';
import { termOf, valueNamed } from './terms.js';
import type { TermWords } from './terms.js';
import { meansAll } from './total-names.js';
import { dateParts, isGap } from './values.js';

/*
 * The column that says what each line of a list of payments is (decision 0041, D7 and D51). Most
 * are called "Type". Many are called "What", "Comment" or "Detail", or have no heading, and then
 * their cells tell: every line says Contribution, Distribution, Fair value. Read as a remark such
 * a column is lost, and the value of today, put in to work out a return, becomes money received.
 */

/** How far a payment has got, which is no type of it: "Status: Funded". */
const HOW_FAR: ReadonlySet<string> = new Set(
  'status|state|payment status|wire status|stage|approval|approved|checked|done|booked|settled|reconciled'
    .split('|')
    .map(headingKey),
);

/** The plain words for what moved: "Distribution received" is a type, whatever stands beside it. */
const MOVES = /\b(?:contributions?|distributions?|capital calls?|drawdowns?|dividends?)\b/i;

/** What one cell says of its line: a type of payment, something else a ledger has, or neither. */
function saidOf(text: string, types: TermWords): 'type' | 'line' | null {
  if (termOf(text, types) !== null) return 'type';
  if (meansAll(text)) return 'line';
  if (isValueNow(text) || isBroughtForward(text) || isSigned(text) || isClosing(text))
    return 'line';
  if (valueNamed(text, types) !== null) return MOVES.test(text) ? 'type' : 'line';
  const line = ledgerLineOf(text, types);
  return line === null || (line.is === 'total' && line.rest !== '') ? null : 'line';
}

/** Whether each line with an amount says in this column what it is, and one of them at least by its type. */
function saysWhat(
  table: GridTable,
  at: number,
  amounts: readonly number[],
  types: TermWords,
  others?: ReadonlyMap<number, string>,
): boolean {
  const { grid, header, end, repeats } = table;
  let named = 0;
  let closings = 0;
  const ways = new Set<string>();
  const signs = new Set<boolean>();
  for (let row = header + 1; row < end; row += 1) {
    const cells = grid.rows[row] ?? [];
    const text = cells[at]?.text ?? '';
    // What is paid to an auditor is no payment of the list, and says so in words of its own.
    if (others?.has(row) === true) continue;
    const given = amounts.flatMap((amount) => amountIn(cells[amount]) ?? []);
    if (repeats.has(row) || given.length === 0) continue;
    for (const amount of given) if (!D(amount).isZero()) signs.add(D(amount).isNegative());
    const isLine = cells.some(
      ({ kind, text: day }) => kind === 'date' || (kind === 'text' && dateParts(day) !== null),
    );
    // A total under the list has no day, and says nothing here.
    if (isGap(text) && !isLine) continue;
    const said = saidOf(text, types);
    if (said === null) return false;
    if (said === 'type') named += 1;
    ways.add(valueNamed(text, types)?.code ?? '');
    if (isClosing(text)) closings += 1;
  }
  // Where amounts go both ways, the sign says what was paid at a closing, and its word does not.
  // "Equity in" and "Proceeds" are types where every line has one or the other.
  const areWays = ways.has('flow_type.contribution') && ways.has('flow_type.distribution');
  return (named > 0 || areWays) && (closings === 0 || signs.size < 2);
}

/**
 * The one of some columns that says of each line with an amount which payment it is, or null: what
 * stands under several names on one line is the same payment of each.
 */
export const typeOfLines = (
  table: GridTable,
  among: readonly TableColumn[],
  amounts: readonly number[],
  types: TermWords,
): TableColumn | null =>
  among.find(
    ({ index, heading }) => !HOW_FAR.has(heading.key) && saysWhat(table, index, amounts, types),
  ) ?? null;

/**
 * The column that says what each line is where no heading names one, or null. The remarks are as
 * good a place as any other, and a column a person has settled is none.
 */
export function typeByCells(
  table: GridTable,
  uses: readonly ColumnUse[],
  contentsOf: (use: ColumnUse) => Contents,
  types: TermWords,
): ColumnUse | null {
  const amount = uses.find(({ field }) => field === 'amount');
  if (amount === undefined) return null;
  const named = uses.find(({ field }) => field === 'flowType');
  if (named?.strength === 'given') return null;
  const others = uses.find((use) => use.others !== undefined)?.others;
  const isOne = (use: ColumnUse): boolean => {
    const { numbers, dates, filled } = contentsOf(use);
    if (filled === 0 || numbers > 0 || dates > 0) return false;
    return saysWhat(table, use.column.index, [amount.column.index], types, others);
  };
  // "Type" over instruments, beside a remark that says what moved.
  if (named !== undefined && isOne(named)) return null;
  return (
    uses.find(
      (use) =>
        (use.field === null || use.field === 'note') &&
        use.strength !== 'given' &&
        !HOW_FAR.has(use.column.heading.key) &&
        isOne(use),
    ) ?? null
  );
}

/**
 * Whether a table that could have a line for each figure has one for each payment: "Call 1",
 * "Dist 2" and "NAV" under each other, some of them on days on which no account is drawn up.
 */
export function hasLineForEachPayment(
  { grid, header, end, repeats }: GridTable,
  { label, day }: { label: TableColumn; day: TableColumn | undefined },
  types: TermWords,
): boolean {
  if (day === undefined) return false;
  const days = new Set<string>();
  let named = 0;
  for (let row = header + 1; row < end; row += 1) {
    const cells = grid.rows[row] ?? [];
    const parts = dateParts(cells[day.index]?.text ?? '');
    if (repeats.has(row) || parts === null) continue;
    const said = saidOf(cells[label.index]?.text ?? '', types);
    if (said === null) return false;
    if (said !== 'type') continue;
    named += 1;
    days.add(oneDay(parts) ?? cells[day.index]?.text ?? '');
  }
  // Money moves on the last day of a quarter too, and an account is seldom drawn up on another.
  const ordinary = [...days].filter((one) => !closesMonth(one));
  return named > 1 && ordinary.length * 4 >= days.size;
}
