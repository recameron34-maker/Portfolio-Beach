import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { cellReference, parseCellReference } from '@pb/xlsx';
import { isSpentOn, OF_BOTH, PAID, THEIR_FIGURES } from './both-kinds.js';
import { wordsAround } from './figures.js';
import { amountIn } from './ledger-form.js';
import type { BookGrid, BookReadRow } from './reading.js';
import type { ColumnUse } from './recognize.js';
import { titlesOf } from './sheet-facts.js';
import type { GridTable, Place } from './table.js';
import { stakeOfFund, whoseFund } from './whose-fund.js';
import type { AroundTheList } from './whose-fund.js';

/*
 * Whose the figures are after all, once two readings of one table are there. "EBITDA" under "Value
 * bridge" is what its growth added to our value, and under "Our share" it is our part of it. "Cost"
 * beside a revenue can be what the company spends, and "Fair value" under the name of a sponsor's
 * fund is what that fund's whole stake is worth. None of them is what its heading says alone, so
 * no second entry is made of them (`second-kind.ts`).
 */

/** The cells some rows took their figures from: all of them, or those of a few fields. */
export const cellsOf = (rows: readonly BookReadRow[], fields?: ReadonlySet<string>): string[] =>
  rows.flatMap(({ cells }) =>
    Object.entries(cells).flatMap(([field, cell]) =>
      (fields === undefined ? OF_BOTH.has(field) : !fields.has(field)) ? [] : [cell],
    ),
  );

/** Both readings of a table: our position, and the figures of the company. */
export interface Both {
  ours: readonly BookReadRow[];
  theirs: readonly BookReadRow[];
}

/** Words over figures that make them our part of what the companies have. */
const OUR_PART =
  /\b(?:our (?:share|part|portion)|look[- ]?through|attributable|pro[- ]?rata|proportion(?:ate|al))\b/i;
/** Words over the working of a gain. "Bridge" alone can be a name. */
const OF_A_GAIN =
  /\b(?:value|equity|nav|gains?|returns?|moic|performance)\s(?:bridge|attribution|creation|drivers?)\b|\bbridge (?:from|to|of|in)\b|^\W*bridge\W*$/i;

/** The words the figures of the company stand under: over each of their columns, and around the table. */
function wordsOver(table: GridTable, cells: readonly string[], fileName: string): string[] {
  const { grid, top, header } = table;
  const columns = new Set(cells.map((cell) => parseCellReference(cell)?.column ?? 0));
  const over = grid.rows
    .slice(top, header + 1)
    .flatMap((row) =>
      [...columns].flatMap(
        (column) => row.slice(0, column + 1).findLast(({ kind }) => kind !== 'empty')?.text ?? [],
      ),
    );
  return [...over, ...wordsAround(table, fileName, true).map(({ text }) => text)];
}

/** The amounts of a line before one of its cells, the nearest first. */
function* amountsBefore(
  { rows }: BookGrid,
  at: Place,
  isAcross: boolean,
): Generator<[string, string]> {
  for (let back = (isAcross ? at.column : at.row) - 1; back >= 0; back -= 1) {
    const place = isAcross ? { ...at, column: back } : { ...at, row: back };
    const cell = rows[place.row]?.[place.column];
    const amount = cell?.percent === true ? null : amountIn(cell);
    if (amount !== null) yield [cellReference(place), amount];
  }
}

/**
 * Whether a value is what stands before it added up, from what it began with, with figures of the
 * company in between. An enterprise value less the net debt begins with a figure of the company.
 */
function isAddedUpWith(grid: BookGrid, value: string, theirs: ReadonlySet<string>): boolean {
  const at = parseCellReference(value);
  const end = at === null ? null : amountIn(grid.rows[at.row]?.[at.column]);
  if (at === null || end === null) return false;
  const placesOf = (amount: string): number => (amount.split('.')[1] ?? '').length;
  return [true, false].some((isAcross) => {
    let sum = D('0');
    let places = placesOf(end);
    let count = 1;
    let isWithTheirs = false;
    for (const [cell, amount] of amountsBefore(grid, at, isAcross)) {
      sum = sum.plus(amount);
      places = Math.max(places, placesOf(amount));
      count += 1;
      // Each of them is rounded to its last place.
      const slack = D('10').pow(-places).times(count).div(2);
      const isTheirs = theirs.has(cell);
      if (isWithTheirs && !isTheirs && sum.minus(end).abs().lte(slack)) return true;
      isWithTheirs ||= isTheirs;
    }
    return false;
  });
}

/** Whether a sheet works out a gain, or gives our part of what the companies have. */
export function isOfOurGain(table: GridTable, { ours, theirs }: Both, fileName: string): boolean {
  const figures = cellsOf(theirs, THEIR_FIGURES);
  const said = wordsOver(table, figures, fileName);
  if (said.some((text) => OUR_PART.test(text) || OF_A_GAIN.test(text))) return true;
  const among = new Set(figures);
  const values = cellsOf(ours, new Set(['value']));
  const adding = values.filter((value) => isAddedUpWith(table.grid, value, among)).length;
  return adding > 0 && adding * 2 >= values.length;
}

/** The company and the day of a line, for the two readings of it. */
const keyOf = ({ values }: BookReadRow): string =>
  JSON.stringify([
    values.company ?? null,
    values.investmentNumber ?? null,
    values.asOf ?? values.periodEnd ?? null,
  ]);

/**
 * Whether what is called our value is what all of a company is worth: on each line that has them,
 * the enterprise value less the net debt. Of a company we hold a part of, that is not our part.
 */
export function isOfTheWhole({ ours, theirs }: Both): boolean {
  const companies = new Map(theirs.map((row) => [keyOf(row), row.values]));
  const lines = ours.flatMap((row) => {
    const { ev = null, netDebt = null } = companies.get(keyOf(row)) ?? {};
    const { value = null } = row.values;
    if (value === null || ev === null || netDebt === null) return [];
    const whole = D(ev).minus(netDebt);
    return [whole.minus(value).abs().lte(whole.abs().times('0.01'))];
  });
  return lines.length > 0 && lines.every(Boolean);
}

/** The amount in the middle of some, whatever its sign. */
function middle(rows: readonly BookReadRow[], fields: ReadonlySet<string>): DecimalValue | null {
  const amounts = rows
    .flatMap(({ values }) => [...fields].flatMap((field) => values[field] ?? []))
    .map((amount) => D(amount).abs())
    .filter((amount) => !amount.isZero())
    .sort((a, b) => a.cmp(b));
  return amounts[Math.floor(amounts.length / 2)] ?? null;
}
const OUR_FIGURES: ReadonlySet<string> = new Set([...PAID, 'value', 'committed']);
/**
 * Whether the two kinds are so far apart that one answer cannot say how both are written: our cost
 * in millions beside a revenue in thousands. A company has a hundred times what we have in it, and
 * seldom a thousand times.
 */
export function areFarApart({ ours, theirs }: Both): boolean {
  const [one, another] = [middle(ours, OUR_FIGURES), middle(theirs, THEIR_FIGURES)];
  if (one === null || another === null) return false;
  return one.times('1000').lte(another) || another.times('1000').lte(one);
}

/** Whether what is called a cost is what the company spends: its revenue without its EBITDA. */
export function isSpent({ ours, theirs }: Both): boolean {
  const costs = new Map(
    ours.map((row) => [
      keyOf(row),
      [...PAID].map((key) => row.values[key] ?? null).find((paid) => paid !== null) ?? null,
    ]),
  );
  const lines = theirs.flatMap((row) => {
    const { revenueLtm: revenue = null, ebitdaLtm: ebitda = null } = row.values;
    const cost = costs.get(keyOf(row)) ?? null;
    if (cost === null || revenue === null || ebitda === null) return [];
    return [isSpentOn(D(cost), D(revenue), D(ebitda))];
  });
  return lines.length > 0 && lines.every(Boolean);
}

/** Whether values are, or could be, those of the whole stake a sponsor's fund has in each company. */
export function isOfAFund(
  whole: GridTable,
  { table, uses }: { table: GridTable; uses: readonly ColumnUse[] },
  around: Omit<AroundTheList, 'titles'>,
): boolean {
  const whose = whoseFund(table, uses, { ...around, titles: titlesOf(whole) });
  return (
    (whose !== null && whose.is !== 'ours') || stakeOfFund(whole, uses, around.fileName) !== null
  );
}
