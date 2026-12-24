import { D } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { moreDigits } from './columns.js';
import { UNIT_WORDS } from './measures.js';
import type { ReadFigure } from './odd-figures.js';
import { moneyWords, say } from './say.js';
import { numberParts } from './values.js';
import type { Unit } from './values.js';

/*
 * An amount typed in full in a column of thousands or millions (decision 0041, D51): "925,000"
 * beside "18.5" and "12.0" under "(USD m)". In millions it would be 925 billion, which nobody pays,
 * owns or commits, and as it is written it is one of the others. So it stays what it says, and its
 * row says so. One that could be either, a large company among small ones, is read like the rest.
 */

export const TYPED_IN_FULL = 'typed_in_full';

/** No payment, position or commitment of a book comes near this: ten billion dollars. */
const NONE_OF_OURS = '10000000000';
/** And no fund or company near this: a hundred billion. */
const NONE_AT_ALL = '100000000000';
/** What is said of a fund or a company as a whole, which can be far larger than our part of it. */
const OF_OTHERS: ReadonlySet<BookKind> = new Set([
  'fund',
  'company',
  'deal',
  'quarter',
  'base_case',
  'base_case_year',
  'security',
  'security_right',
]);
/** How many times the largest other amount one is that is written in another way. */
const FAR = '20';

/**
 * The amounts of a column that are read as they are written, by the cell, each with what is said of
 * it. All of them are in the currency, or in any whose unit is worth about as much as a dollar.
 */
export function typedInFull(
  figures: readonly ReadFigure[],
  {
    kind,
    field,
    unit,
    currency = '',
  }: { kind: BookKind; field: string; unit: Unit; currency?: string },
): Map<string, { value: string; finding: BookFinding }> {
  const read = new Map<string, { value: string; finding: BookFinding }>();
  if (unit === '1') return read;
  const most = D(OF_OTHERS.has(kind) ? NONE_AT_ALL : NONE_OF_OURS).times(
    D('10').pow(moreDigits(currency)),
  );
  let largest = D('0');
  for (const { value } of figures) {
    const size = D(value).abs();
    if (size.lt(most) && size.gt(largest)) largest = size;
  }
  // Where no amount fits the unit of the column, it is the unit that is asked about.
  if (largest.isZero()) return read;
  for (const { at, cell, value } of figures) {
    const size = D(value).abs();
    const written = D(value).div(unit);
    if (size.lt(most) || size.lt(largest.times(FAR)) || written.abs().gte(most)) continue;
    // A cell with a unit of its own has said what it is in.
    if (cell.kind === 'text' && numberParts(cell.text)?.unit !== null) continue;
    const amount = written.toFixed(2);
    const message = `"${cell.text.trim()}" is read as it is written, ${moneyWords(amount)}. In ${UNIT_WORDS[unit]}, as its column is, it would be ${moneyWords(value)}, and the largest amount beside it is ${moneyWords(largest.toFixed(2))}.`;
    read.set(at, { value: amount, finding: say(TYPED_IN_FULL, 'warning', message, field, at) });
  }
  return read;
}
