import { D } from '@pb/calc';
import { isClientLike } from './client-names.js';
import { columnWords } from './columns.js';
import { contentsOf, isOurs } from './contents.js';
import type { Contents } from './contents.js';
import { isHowMany } from './cuts.js';
import { amountIn } from './ledger-form.js';
import type { FileNames } from './names.js';
import type { ColumnUse, Recognition, SheetContext } from './recognize.js';
import { listed, say, upper } from './say.js';
import { factsAround, trustOf } from './sheet-facts.js';
import { rowsUnder } from './table.js';
import type { GridTable } from './table.js';
import { notRead } from './wide.js';

/*
 * What each of our vehicles has in all (decision 0041, D51). The front page of a book has a line
 * for each vehicle with what it committed, what that cost and what it is worth, and a grid of
 * allocations adds up what each was given. A vehicle beside a commitment is what a client promises
 * as well, so the page asked which client it is and offered the name of the tab. Where no client
 * is named and the figures beside the commitment are those of investments, there is none to name.
 */

/** The code of what is said of such a list. */
export const IN_TOTAL = 'vehicle_totals';

/** Headings over figures of the investments of a vehicle, and not of what one client has in it. */
const OF_INVESTMENTS =
  /\b(?:costs?|moic|multiples?|irr|tvpi|dpi|rvpi|gains?|dry powder|invested|undrawn|uncalled|unfunded|uncommitted|available|headroom|fair value|market value|valuation|nav|(?:un)?reali[sz]ed|proceeds|called|drawn|distribut(?:ed|ions?)|paid in|deployed|reserves?|reserved)\b/i;
/** So many headings are named. The rest is to be seen on the sheet. */
const SHOWN = 3;

/** The columns beside an amount that it adds up on every row with one, at least two of them. */
function partsOf(
  table: GridTable,
  whole: ColumnUse,
  columns: readonly ColumnUse[],
  contents: ReadonlyMap<number, Contents>,
): ColumnUse[] {
  const beside = columns.filter(({ field, column }) => {
    const { filled = 0, numbers = 0 } = contents.get(column.index) ?? {};
    return field === null && filled > 0 && numbers * 2 > filled;
  });
  const before = beside.filter(({ column }) => column.index < whole.column.index);
  const after = beside.filter(({ column }) => column.index > whole.column.index);
  const runs = [
    ...before.map((_, from) => before.slice(from)),
    ...after.map((_, to) => after.slice(0, to + 1)),
  ].filter((run) => run.length > 1);
  const isSum = (parts: readonly ColumnUse[]): boolean => {
    const used = new Set<number>();
    for (const row of rowsUnder(table)) {
      const cells = table.grid.rows[row] ?? [];
      const stated = amountIn(cells[whole.column.index]);
      if (row <= table.header || table.repeats.has(row) || stated === null) continue;
      let sum = D('0');
      for (const { column } of parts) {
        const amount = amountIn(cells[column.index]);
        if (amount === null || D(amount).isZero()) continue;
        sum = sum.plus(amount);
        used.add(column.index);
      }
      if (!sum.minus(stated).abs().lte('0.1')) return false;
    }
    return used.size > 1;
  };
  return runs.find(isSum) ?? [];
}

/** Whether the sheet says which client it is about, or could: a name in a title nobody else has. */
function namesClient(table: GridTable, context: SheetContext, file: FileNames): boolean {
  const { labelled, names } = factsAround(table, 'client_commitment', context.fileName);
  if (labelled.has('client')) return true;
  return names.some((name) => {
    if (isClientLike(name.value) || file.has('client', name.value)) return true;
    const isOther =
      isOurs(name.value) ||
      (['vehicle', 'company', 'fund', 'sponsor'] as const).some((of) => file.has(of, name.value));
    // A name on the tab or in the name of the file is any word: "Front".
    return trustOf(name) === 0 && !isOther;
  });
}

const END =
  'so nothing on it is read. If they are the commitments of one client, say what the rows are and name the client.';

/** The entry of a list of what each of our vehicles has in all; null for every other one. */
export function vehicleTotals(
  table: GridTable,
  recognition: Recognition | null,
  context: SheetContext,
  file: FileNames,
): Recognition | null {
  if (recognition === null || context.kind !== undefined || recognition.plain === true) return null;
  const { kind, columns, use, or } = recognition;
  if (kind !== 'client_commitment' && or !== 'client_commitment') return null;
  if (!use && or === undefined) return null;
  const of = (field: string): ColumnUse | undefined => columns.find((one) => one.field === field);
  const committed = of('committed');
  if (committed === undefined || of('vehicle') === undefined) return null;
  if (['client', 'fund', 'company', 'investmentNumber'].some((field) => of(field) !== undefined))
    return null;
  // A day on each line is that of a promise, and somebody made it.
  if (of('commitmentDate') !== undefined || columns.some(({ strength }) => strength === 'given'))
    return null;
  if (namesClient(table, context, file)) return null;

  const contents = contentsOf(table);
  const parts = partsOf(table, committed, columns, contents);
  if (parts.length > 0) {
    const beside = listed(parts.slice(0, 2).map(({ column: { heading } }) => `"${heading.text}"`));
    const message = `${upper(columnWords(committed.column))} adds up the columns beside it, such as ${beside}. It is what each of our vehicles has in all, and no client is named, ${END}`;
    return notRead(
      table,
      'client_commitment',
      say(IN_TOTAL, 'warning', message, null, committed.column.cell),
    );
  }
  const ofBook = columns.flatMap(({ field, column: { heading, index } }) =>
    field === null &&
    (contents.get(index)?.numbers ?? 0) > 0 &&
    (OF_INVESTMENTS.test(heading.text) || isHowMany(heading, contents.get(index)))
      ? [`"${heading.text}"`]
      : [],
  );
  if (ofBook.length === 0) return null;
  const message = `It has a row for each of our vehicles and names no client, and gives ${listed(ofBook.slice(0, SHOWN))} beside the commitment. These are what each vehicle has in all, ${END}`;
  return notRead(table, 'client_commitment', say(IN_TOTAL, 'warning', message));
}
