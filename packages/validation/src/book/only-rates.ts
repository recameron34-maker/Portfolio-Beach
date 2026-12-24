import { isMoney } from './columns.js';
import { bookField } from './kinds.js';
import { GIVES_SHARES } from './no-amounts.js';
import type { Recognition, SheetContext } from './recognize.js';
import { listed, say } from './say.js';
import { IDENTITY } from './sections.js';
import { rowsUnder } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { isGap } from './values.js';
import { notRead } from './wide.js';

/*
 * Growth without the amounts (decision 0041, D51). "Revenue" and "EBITDA" over percentages say how
 * fast some companies grew. Growth is worked out from the amounts, which the record keeps, so the
 * remarks beside it are all that is left to read, and nobody means to load a quarter for those.
 * Where each company has a remark, the remarks are what the list is for, and it is read for them.
 */

export function onlyRates(
  table: GridTable,
  recognition: Recognition | null,
  context: SheetContext,
): Recognition | null {
  if (recognition?.use !== true || recognition.kind !== 'quarter') return null;
  if (context.kind !== undefined) return null;
  const { columns } = recognition;
  const isAmount = (field: string | null): boolean => {
    const spec = field === null ? undefined : bookField('quarter', field);
    return spec !== undefined && isMoney(spec);
  };
  if (columns.some(({ field, strength }) => strength === 'given' || isAmount(field))) return null;
  const rates = columns.filter(({ reason }) => reason === GIVES_SHARES);
  const [first] = rates;
  if (first === undefined) return null;

  const says = (row: number, column: TableColumn | undefined): boolean =>
    column !== undefined && !isGap(table.grid.rows[row]?.[column.index]?.text ?? '');
  const of = (fields: readonly string[]): TableColumn | undefined =>
    columns.find(({ field }) => field !== null && fields.includes(field))?.column;
  const [names, remarks] = [of(IDENTITY.quarter), of(['commentary'])];
  const named = rowsUnder(table).filter((row) => says(row, names));
  if (named.length > 0 && named.every((row) => says(row, remarks))) return null;
  const headings = listed(rates.map(({ column }) => `"${column.heading.text}"`));
  return notRead(
    table,
    null,
    say(
      'only_rates',
      'note',
      `Its ${rates.length === 1 ? `column ${headings} gives` : `columns ${headings} give`} percentages, as growth or a share does. The record keeps the amounts those are worked out from, so nothing on it is read.`,
      null,
      first.column.cell,
    ),
  );
}
