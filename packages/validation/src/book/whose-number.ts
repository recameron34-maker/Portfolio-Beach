import type { BookKind } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { headingKey } from './heading-key.js';
import type { FileNames } from './names.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';
import { isGap } from './values.js';

/*
 * Whose number it is (decision 0041, D51). "Ref", "No." and "ID" stand over the number of an
 * investment on a schedule, and over that of the wire, the call or the notice on a list of
 * payments. Taken for the investment's, one investment had as many numbers as it had payments. An
 * investment has one number and keeps it, so the names beside the numbers tell: on a list of
 * payments the number has to come back with its name, and nowhere may one name have two.
 */

/** Headings that say it is a number and not of what. */
const OF_ANYTHING: ReadonlySet<string> = new Set(
  'id|ref|reference|code|number|identifier|unique id|no|nr|ref no|reference number'
    .split('|')
    .map(headingKey),
);
/** Each line of these is one payment, which has a number of its own. */
const OF_PAYMENTS: ReadonlySet<BookKind> = new Set(['cash_flow', 'notice']);
export const NUMBERS_LINES = {
  payments: 'it numbers the payments, and is no number of an investment',
  lines: 'it is another number on each line of one investment, and an investment has one',
} as const;

/** Why some numbers are not those of the investments beside them, or null when they can be. */
function whyOfLines(
  kind: BookKind,
  { grid, header, end, repeats }: GridTable,
  at: number,
  names: readonly number[],
): string | null {
  const numbers = new Map<string, Set<string>>();
  let comesBack = false;
  for (let row = header + 1; row < end; row += 1) {
    const textIn = (column: number): string => grid.rows[row]?.[column]?.text.trim() ?? '';
    const number = textIn(at);
    const name = names.map((column) => normalizeName(textIn(column))).join('|');
    if (repeats.has(row) || isGap(number) || name.replaceAll('|', '') === '') continue;
    const own = numbers.get(name) ?? new Set<string>();
    if (own.has(number)) comesBack = true;
    numbers.set(name, own.add(number));
  }
  if ([...numbers.values()].some((own) => own.size > 1))
    return OF_PAYMENTS.has(kind) ? NUMBERS_LINES.payments : NUMBERS_LINES.lines;
  return OF_PAYMENTS.has(kind) && numbers.size > 0 && !comesBack ? NUMBERS_LINES.payments : null;
}

/** Leaves a column of numbers that are of the lines of a list and not of its investments. */
export function leaveOtherNumbers(
  kind: BookKind,
  table: GridTable,
  uses: readonly ColumnUse[],
  known: FileNames | undefined,
): void {
  const number = uses.find(({ field }) => field === 'investmentNumber');
  if (number === undefined || number.strength === 'given') return;
  if (!OF_ANYTHING.has(number.column.heading.key)) return;
  const columnsOf = (...fields: string[]): number[] =>
    uses.flatMap(({ field, column }) => (fields.includes(field ?? '') ? [column.index] : []));
  const whose = columnsOf('company', 'fund');
  if (whose.length === 0) return;
  // Another sheet lists what each number stands for.
  const isListed = table.grid.rows.slice(table.header + 1, table.end).some((row) => {
    const text = row[number.column.index]?.text ?? '';
    return (['company', 'fund'] as const).some(
      (party) => (known?.nameOf(party, text) ?? null) !== null,
    );
  });
  if (isListed) return;
  const why = whyOfLines(kind, table, number.column.index, [...whose, ...columnsOf('vehicle')]);
  if (why !== null) Object.assign(number, { field: null, reason: why });
}
