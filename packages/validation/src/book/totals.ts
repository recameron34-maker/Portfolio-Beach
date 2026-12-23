import { D } from '@pb/calc';
import type { BookFinding, BookSheet } from '@pb/contracts';
import { isMoney } from './columns.js';
import type { ReadColumn } from './columns.js';
import { HALF_A_CENT, roundingLeft } from './rounding.js';
import type { SortedRows } from './rows.js';
import { inSentence, listed, moneyWords, say } from './say.js';
import { cellAt, rowAt } from './table.js';
import type { GridTable } from './table.js';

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

const rowsSay = (rows: number, sum: string): string =>
  rows === 0
    ? 'no row that it covers has one'
    : rows === 1
      ? `the one row it covers says ${sum}`
      : `the ${rows} rows it covers add up to ${sum}`;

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
  for (const { index, label, covers, turned = false } of totals) {
    for (const column of columns) {
      const stated = isMoney(column.field) ? exactOf(index, column) : null;
      if (stated === null) continue;
      const figureOf = (place: number): string | null =>
        exactOf(records[place]?.index ?? -1, column);
      const counted = covers.filter((place) => {
        const lead = within.get(place);
        return lead === undefined || !covers.includes(lead) || figureOf(lead) === null;
      });
      const figures = counted.flatMap((place) => {
        const figure = figureOf(place);
        return figure === null ? [] : { figure, currency: currencyOf(place), place };
      });
      const sum = figures.reduce((so, { figure }) => so.plus(figure), D('0'));
      const added = turned ? sum.neg() : sum;
      const apart = added.minus(stated).abs();
      // What the figures of two currencies add up to is an amount in neither.
      const currencies = namedBy(figures);
      const isMixed = currencies.length > 1;
      const agrees = !isMixed && apart.lt(HALF_A_CENT);
      const total = { stated: D(stated).toFixed(2), added: added.toFixed(2) };
      compared.push({ row: rowAt(table, index), field: column.field.key, label, ...total, agrees });
      const cell = cellAt(table, index, column.index);
      const isRounded =
        !isMixed && !agrees && apart.lte(explainedOf(stated, figures, column.style.unit));
      const summed = figures.flatMap(({ figure, place }) => (D(figure).isZero() ? [] : place));
      if ((agrees || isRounded) && summed.length > 1) together.push({ cell, records: summed });
      if (agrees) continue;
      const what = `Cell ${cell} states ${moneyWords(total.stated)} for the ${inSentence(column.field.label)}, and ${rowsSay(counted.length, moneyWords(total.added))}.`;
      const key = column.field.key;
      if (isMixed) {
        const message = `${what} They are in ${listed(currencies)}, and amounts in different currencies have no sum.`;
        findings.push(say('total_mixed', 'note', message, key, cell));
      } else if (isRounded)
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
