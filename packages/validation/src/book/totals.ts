import { D } from '@pb/calc';
import type { BookFinding, BookSheet } from '@pb/contracts';
import { isMoney } from './columns.js';
import type { ReadColumn } from './columns.js';
import { currencyOfCell, isSameCurrency } from './currencies.js';
import { readHeading } from './headings.js';
import { HALF_A_CENT, roundingLeft } from './rounding.js';
import type { SortedRows, TotalRow } from './rows.js';
import { inSentence, listed, moneyWords, say } from './say.js';
import { cellAt, rowAt } from './table.js';
import type { GridTable } from './table.js';
import { currencyAsName } from './total-names.js';

/*
 * A stated total against the rows it covers (decision 0041, D7): every amount column of it, as
 * the file writes the figures and before anything is rounded to the cent. One that does not
 * agree is said and changes nothing: the rows are what is recorded.
 */

type Decimal = ReturnType<typeof D>;

/** How many places a figure shows behind its point, in the unit of its column. */
function placesOf(figure: string, unit: string): number {
  const shown = D(figure).div(unit).toFixed();
  const point = shown.indexOf('.');
  return point < 0 ? 0 : shown.length - point - 1;
}
const placeAfter = (places: number, unit: string): Decimal =>
  D('1').div(D('10').pow(places)).times(unit);

/** How much of a difference rounding could explain at the most: half of the last place shown, once for every figure. */
export function roundingOf(figures: readonly string[], unit: string): Decimal {
  const least = Math.min(...figures.map((figure) => placesOf(figure, unit)));
  return placeAfter(least, unit).div('2').times(String(figures.length));
}

/**
 * How much of a difference rounding explains between a stated total and the figures under it. A
 * round figure among others shows fewer places than it is written with, so the most that any of
 * them shows are the places of all; the total has its own.
 */
function explainedOf(stated: string, figures: readonly Added[], unit: string): Decimal {
  const most = Math.max(0, ...figures.map(({ figure }) => placesOf(figure, unit)));
  const ofTotal = placeAfter(placesOf(stated, unit), unit).div('2');
  return roundingLeft(figures.length, placeAfter(most, unit)).plus(ofTotal);
}

/** A figure of a row that a total covers, with the currency the row is in. */
interface Added {
  figure: string;
  currency: string | null;
}
/** A total and the records whose figures it is, by their places: two of them at the least. */
export interface AddedTogether {
  cell: string;
  records: readonly number[];
}
/** The currencies that some figures are in, each once; nil is nothing in any. */
const namedBy = (figures: readonly Added[]): string[] =>
  [
    ...new Set(
      figures.flatMap(({ figure, currency }) => (D(figure).isZero() ? [] : (currency ?? []))),
    ),
  ].sort();

/** `of` says which of the rows are meant: " in EUR". */
const rowsSay = (rows: number, of: string, sum: string): string =>
  rows === 0
    ? 'no row that it covers has one'
    : rows === 1
      ? `the one row it covers${of} says ${sum}`
      : `the ${rows} rows it covers${of} add up to ${sum}`;

/** The currency a total names, in its words or in the column for it: "Total EUR". */
function currencyOfTotal(
  table: GridTable,
  { index, label }: TotalRow,
  columns: readonly ReadColumn[],
): string | null {
  const column = columns.find(({ field }) => field.type === 'currency');
  const cell = column === undefined ? undefined : table.grid.rows[index]?.[column.index];
  return readHeading(label).currency ?? currencyAsName(label) ?? currencyOfCell(cell?.text ?? '');
}

export function totalsOf(
  table: GridTable,
  { records, totals }: SortedRows,
  columns: readonly ReadColumn[],
  exactOf: (row: number, column: ReadColumn) => string | null,
  /** The currency of each record, by its place; a sum of two currencies is no sum. */
  currencyOf: (record: number) => string | null,
  /** The record of the company over each of its securities, which has their amounts already. */
  within: ReadonlyMap<number, number> = new Map(),
): { totals: BookSheet['totals']; findings: BookFinding[]; together: AddedTogether[] } {
  const compared: BookSheet['totals'] = [];
  const findings: BookFinding[] = [];
  const together: AddedTogether[] = [];
  for (const total of totals) {
    const { index, label, covers, turned = false } = total;
    const named = currencyOfTotal(table, total, columns);
    for (const column of columns) {
      const stated = isMoney(column.field) ? exactOf(index, column) : null;
      if (stated === null) continue;
      const figureOf = (place: number): string | null =>
        exactOf(records[place]?.index ?? -1, column);
      const all = covers.filter((place) => {
        const lead = within.get(place);
        return lead === undefined || !covers.includes(lead) || figureOf(lead) === null;
      });
      const figuresOf = (places: readonly number[]): (Added & { place: number })[] =>
        places.flatMap((place) => {
          const figure = figureOf(place);
          return figure === null ? [] : { figure, currency: currencyOf(place), place };
        });
      const currencies = namedBy(figuresOf(all));
      // Euros and dollars have no sum: "Total EUR" under a list in both is over the rows in euros.
      const isIn = (currency: string | null): boolean =>
        named !== null && isSameCurrency(currency ?? '', named);
      const [own, second] = currencies.length > 1 ? currencies.filter(isIn) : [];
      const isOfOne = own !== undefined && second === undefined;
      const counted = isOfOne ? all.filter((place) => isIn(currencyOf(place))) : all;
      const figures = figuresOf(counted);
      const sum = figures.reduce((so, { figure }) => so.plus(figure), D('0'));
      const added = turned ? sum.neg() : sum;
      const apart = added.minus(stated).abs();
      // What the figures of two currencies add up to is an amount in neither.
      const isMixed = namedBy(figures).length > 1;
      const agrees = !isMixed && apart.lt(HALF_A_CENT);
      const said = { stated: D(stated).toFixed(2), added: added.toFixed(2) };
      compared.push({
        ...{ row: rowAt(table, index), field: column.field.key, label, ...said, agrees },
        ...(isOfOne ? { currency: own } : {}),
      });
      const cell = cellAt(table, index, column.index);
      const isRounded =
        !isMixed && !agrees && apart.lte(explainedOf(stated, figures, column.style.unit));
      const summed = figures.flatMap(({ figure, place }) => (D(figure).isZero() ? [] : place));
      if ((agrees || isRounded) && summed.length > 1) together.push({ cell, records: summed });
      if (agrees) continue;
      const of = isOfOne ? ` in ${own}` : '';
      const what = `Cell ${cell} states ${moneyWords(said.stated)} for the ${inSentence(column.field.label)}, and ${rowsSay(counted.length, of, moneyWords(said.added))}.`;
      const key = column.field.key;
      const others = isOfOne
        ? `The others are in ${listed(currencies.filter((one) => one !== own))}`
        : `They are in ${listed(currencies)}`;
      const mixed = `${what} ${others}, and amounts in different currencies have no sum.`;
      if (isMixed || (isOfOne && !isRounded))
        findings.push(say('total_mixed', 'note', mixed, key, cell));
      else if (isRounded)
        findings.push(
          say('total_rounded', 'note', `${what} Rounding can explain that much.`, key, cell),
        );
      else
        findings.push(
          say('total_disagrees', 'warning', `${what} Check that no row is missing.`, key, cell),
        );
    }
  }
  return { totals: compared, findings, together };
}
