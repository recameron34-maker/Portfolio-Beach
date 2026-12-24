import type { BookFinding, BookKind } from '@pb/contracts';
import { D } from '@pb/calc';
import { placeOf } from './columns.js';
import { currencyNamed, isSameCurrency } from './currencies.js';
import { bookField } from './kinds.js';
import { amountIn } from './ledger-form.js';
import type { Filled } from './positions.js';
import type { BookCell } from './reading.js';
import type { ColumnUse } from './recognize.js';
import { say, spans } from './say.js';
import { rowAt } from './table.js';
import type { GridTable } from './table.js';
import { numberParts } from './values.js';

/*
 * The part of a distribution that can be called again (decision 0041, D51). A ledger writes
 * "Distribution, 1,900,000, of which recallable 600,000": the commitment has 600,000 more to be
 * called, and the record keeps the two apart. The amount alone would have lost the part, and the
 * part beside the amount would have counted it twice, so each is taken from the other.
 */

export const CAN_BE_CALLED_AGAIN =
  'it is the part of the amount that can be called again, and is read as that';

const RECALLABLE = /\b(?:recallable|recyclable|callable|recall)\b/i;
const IS_PART = /\b(?:of which|thereof|o\/w|included in|incl\.? in|part of)\b|\bincluded\b/i;

/**
 * Whether a column gives how much of the amount on its line can be called again. Its heading says
 * that it is a part, or the amount is made up of other columns, so that nothing can come on top.
 */
export function isRecallablePart(
  { column: { heading }, strength }: ColumnUse,
  amount: ColumnUse | undefined,
  uses: readonly ColumnUse[],
): boolean {
  if (amount === undefined || strength === 'given' || !RECALLABLE.test(heading.text)) return false;
  const counted = `it is counted in ${placeOf(amount.column)} (`;
  return IS_PART.test(heading.text) || uses.some(({ reason }) => reason?.startsWith(counted));
}

interface Row {
  index: number;
  values: Map<string, Filled>;
}

const DISTRIBUTION = 'flow_type.distribution';
const RECALLED = 'flow_type.recallable';

/**
 * The column a part that can be called again is taken from: the distributions, where they have a
 * column of their own, and otherwise the amount, of the lines whose type says distribution.
 */
export const paidOutIn = (uses: readonly ColumnUse[]): ColumnUse | undefined =>
  uses.find(({ field }) => field === 'distribution') ??
  uses.find(({ field }) => field === 'amount');

/** The currency a cell names itself, beside its number or in the way it is shown. */
const namedIn = (cell: BookCell | undefined): string | null =>
  cell?.kind === 'text'
    ? (numberParts(cell.text)?.currency ?? null)
    : currencyNamed(cell?.shown?.currency ?? '');

const inRows = (rows: readonly number[]): string =>
  `In ${rows.length === 1 ? 'row' : 'rows'} ${spans(rows)}`;

/**
 * Takes the part that can be called again out of each distribution, and says of which. One in
 * another currency than the amount is no number that can be taken from it (docs/08 section 19).
 */
export function splitRecallable(
  kind: BookKind,
  table: GridTable,
  uses: readonly ColumnUse[],
  rows: readonly Row[],
): BookFinding[] {
  const part = uses.find(({ reason }) => reason === CAN_BE_CALLED_AGAIN)?.column;
  const from = paidOutIn(uses);
  const [recallable, distribution] = ['recallable', 'distribution'].map((key) =>
    bookField(kind, key),
  );
  if (part === undefined || from === undefined) return [];
  if (recallable === undefined || distribution === undefined) return [];
  const isTyped = from.field === 'amount';
  const split: number[] = [];
  const apart: number[] = [];
  for (const { index, values } of rows) {
    const paid = values.get(isTyped ? 'amount' : 'distribution');
    const type = values.get('flowType');
    const cells = table.grid.rows[index] ?? [];
    const [written, again] = [from.column, part].map((column) => amountIn(cells[column.index]));
    if (typeof paid?.value !== 'string' || (isTyped && type?.value !== DISTRIBUTION)) continue;
    if (typeof written !== 'string' || typeof again !== 'string') continue;
    if (D(written).isZero() || D(again).isZero()) continue;
    const [currency, its] = [
      values.get('currency')?.value,
      namedIn(cells[part.index]) ?? part.heading.currency,
    ];
    if (typeof currency === 'string' && its !== null && !isSameCurrency(its, currency)) {
      apart.push(rowAt(table, index));
      continue;
    }
    // Both stand in the unit of the sheet and have its sign, as the amount was read.
    const whole = D(paid.value);
    const own = D(again).abs().times(whole).dividedBy(D(written).abs());
    if (own.abs().greaterThan(whole.abs())) continue;
    const rest = whole.minus(own);
    if (!rest.isZero())
      values.set('distribution', { ...paid, field: distribution, value: rest.toFixed(2) });
    else if (isTyped && type !== undefined) values.set('flowType', { ...type, value: RECALLED });
    else values.delete('distribution');
    values.set('recallable', { ...paid, field: recallable, value: own.toFixed(2) });
    split.push(rowAt(table, index));
  }
  const found: BookFinding[] = [];
  const add = (severity: 'note' | 'warning', code: string, message: string): void => {
    found.push(say(code, severity, message, 'recallable', part.cell));
  };
  if (split.length > 0)
    add(
      'note',
      'recallable_part',
      `${inRows(split)} a part of the amount can be called again, as ${placeOf(part)} says: that part is read as a recallable distribution, and the rest as a distribution.`,
    );
  if (apart.length > 0)
    add(
      'warning',
      'recallable_currency',
      `${inRows(apart)} the part of the amount that can be called again, in ${placeOf(part)}, is in another currency than the amount. Nothing is converted on the way in, so all of the amount is read as a distribution and that part is left out. Give it in the currency of the amount to have it read.`,
    );
  return found;
}
