import { D } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { apartFrom, cellOf } from './across-parts.js';
import type { Apart, Row } from './across-parts.js';
import { columnWords } from './columns.js';
import { currencyNamed, isSameCurrency } from './currencies.js';
import { amountIn } from './ledger-form.js';
import type { BookCell } from './reading.js';
import { listed, say, spans, upper } from './say.js';
import { cellAt } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import type { AddedTogether, TotalSaid } from './totals.js';
import { isValue } from './unfold.js';
import { numberParts } from './values.js';

/*
 * A total beside what it adds up: "Total (USD)" next to a column for each vehicle (decision 0041,
 * D26). It says the same as a total under a list. Where it is the sum of its row, it says what
 * the amounts of that row are in, and that they are in one currency. Where it is not, a name can
 * be missing. That holds only among amounts in its own currency, and what each is in is known
 * once the rows are read: so it is gathered with the columns and held against them later.
 */

/** An amount that a total adds up, with the currency its cell or its heading names. */
interface Part {
  cell: string;
  isNil: boolean;
  named: string | null;
}

interface RowAdded extends TotalSaid {
  cells: readonly Part[];
  /** Its row of the sheet, zero-based. */
  row: number;
  stated: string;
  /** What the amounts it adds up come to. */
  added: string;
}

export interface TotalBeside {
  column: TableColumn;
  /** What one of the columns it adds up is of, and what they are called together. */
  of: { one: string; many: string };
  rows: readonly RowAdded[];
}

/** The currency beside the amount of a cell: typed there, or shown by its format. */
export function signOf(cell: BookCell | undefined): { typed: string | null; shown: string | null } {
  if (cell === undefined) return { typed: null, shown: null };
  return cell.kind === 'text'
    ? { typed: numberParts(cell.text)?.currency ?? null, shown: null }
    : { typed: null, shown: currencyNamed(cell.shown?.currency ?? '') };
}

/** What a column of totals says in each row, and in the one that adds the rows up. */
export function totalBeside(
  table: GridTable,
  rows: ReadonlyMap<number, Row>,
  {
    column,
    of,
    parts,
    others = [],
  }: Pick<TotalBeside, 'column' | 'of'> & {
    parts: readonly TableColumn[];
    /** Columns of nobody, which it may have in it too. */
    others?: readonly TableColumn[];
  },
): TotalBeside {
  const inWords = column.heading.currency;
  const isRow = (one: number, is: Row['is']): boolean => rows.get(one)?.is === is;
  const all = [...rows.keys()].sort((a, b) => a - b);
  const records = all.filter((row) => isRow(row, 'record'));
  const said = (row: number, over: readonly number[]): RowAdded[] => {
    const total = cellOf(table, row, column);
    const against = (columns: readonly TableColumn[]): Apart | null =>
      apartFrom(
        total,
        over.flatMap((one) => columns.map((part) => cellOf(table, one, part))),
      );
    const own = against(parts);
    if (own === null) return [];
    const whole = own.isApart ? (against([...parts, ...others]) ?? own) : own;
    const { typed, shown } = signOf(total);
    const isTorn = inWords !== null && typed !== null && !isSameCurrency(inWords, typed);
    return [
      {
        ...{ row, cell: cellAt(table, row, column.index), stated: own.stated, added: own.sum },
        cells: over.flatMap((one) => parts.flatMap((part) => partAt(table, one, part))),
        sum: whole.isApart ? null : D(whole.sum).eq(whole.stated) ? 'exact' : 'rounded',
        named: isTorn ? null : (inWords ?? typed ?? shown),
        isPlain: inWords === null && typed === null && shown === '$',
        isBeside: true,
      },
    ];
  };
  // At the foot it is over every row, and is one of them only where it adds them all up.
  const foot = all.findLast((row) => isRow(row, 'every') && isValue(cellOf(table, row, column)));
  const ofAll = foot === undefined ? [] : said(foot, records).filter(({ sum }) => sum !== null);
  return { column, of, rows: [...records.flatMap((row) => said(row, [row])), ...ofAll] };
}

/** An amount that is added up, or nothing where its cell holds none. */
function partAt(table: GridTable, row: number, column: TableColumn): Part[] {
  const cell = cellOf(table, row, column);
  const amount = amountIn(cell);
  if (amount === null) return [];
  const { typed, shown } = signOf(cell);
  return [
    {
      cell: cellAt(table, row, column.index),
      isNil: D(amount).isZero(),
      named: typed ?? column.heading.currency ?? shown,
    },
  ];
}

/** What is known of an amount that is read, by its cell. */
type Amounts = ReadonlyMap<string, { record: number; currency: string | null }>;

/** Holds each total against the amounts of its row, and says which of them it adds together. */
export function heldBeside(
  totals: readonly TotalBeside[],
  amounts: Amounts = new Map(),
): { findings: BookFinding[]; together: AddedTogether[] } {
  const findings: BookFinding[] = [];
  const together: AddedTogether[] = [];
  for (const { column, of, rows } of totals) {
    const apart: RowAdded[] = [];
    const others: RowAdded[] = [];
    const codes = new Set<string>();
    for (const one of rows) {
      const filled = one.cells.filter(({ isNil }) => !isNil);
      if (one.sum !== null) {
        const records = filled.flatMap(({ cell }) => amounts.get(cell)?.record ?? []);
        if (records.length > 1) together.push({ cell: one.cell, records });
        continue;
      }
      const reads = filled.map(({ cell }) => amounts.get(cell));
      // Until a person says what an amount is in, nothing is known of the sum it is a part of.
      if (reads.some((read) => read?.currency === null)) continue;
      const own = new Set(filled.flatMap(({ named }, i) => reads[i]?.currency ?? named ?? []));
      const isIn = (code: string): boolean => one.named === null || isSameCurrency(code, one.named);
      if (own.size < 2 && [...own].every(isIn)) {
        apart.push(one);
        continue;
      }
      others.push(one);
      for (const code of own) codes.add(code);
    }
    const inRows = (some: readonly RowAdded[]): string =>
      `row${some.length > 1 ? 's' : ''} ${spans(some.map(({ row }) => row + 1))}`;
    const words = upper(columnWords(column));
    const [first] = apart;
    if (first !== undefined) {
      const there = apart.length > 1 ? `in row ${first.row + 1}` : 'there';
      findings.push(
        say(
          'total_disagrees',
          'warning',
          `${words} is not the sum of ${of.many} in ${inRows(apart)}: it states ${first.stated} ${there}, and they add up to ${first.added}. Check that no ${of.one} is missing.`,
          null,
          first.cell,
        ),
      );
    }
    const [other] = others;
    if (other === undefined) continue;
    const isMixed = codes.size > 1;
    const why = isMixed
      ? ', and amounts in different currencies have no sum'
      : `, and it is in ${other.named ?? ''}`;
    findings.push(
      say(
        isMixed ? 'total_mixed' : 'total_converted',
        'note',
        `${words} is not held against ${of.many} in ${inRows(others)}: they are in ${listed([...codes].sort())}${why}.`,
        null,
        other.cell,
      ),
    );
  }
  return { findings, together };
}
