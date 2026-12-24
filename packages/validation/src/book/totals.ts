import { D } from '@pb/calc';
import type { BookFinding, BookSheet } from '@pb/contracts';
import { isMoney } from './columns.js';
import type { ReadColumn } from './columns.js';
import { bookCurrencyOf, currencyOfCell, isSameCurrency } from './currencies.js';
import { readHeading } from './headings.js';
import { HALF_A_CENT, roundingLeft } from './rounding.js';
import type { SortedRows, TotalRow } from './rows.js';
import { inSentence, listed, moneyWords, say } from './say.js';
import { cellAt, labelAt, rowAt } from './table.js';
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
function explainedOf(stated: string, figures: readonly Figure[], unit: string): Decimal {
  const most = Math.max(0, ...figures.map(({ figure }) => placesOf(figure, unit)));
  const ofTotal = placeAfter(placesOf(stated, unit), unit).div('2');
  return roundingLeft(figures.length, placeAfter(most, unit)).plus(ofTotal);
}

/** A figure of a row that a total covers. */
interface Figure {
  /** The row, by its place in the list. */
  place: number;
  figure: string;
}
/** The same with the currency the row is in. */
interface Added extends Figure {
  currency: string | null;
}
const isNil = ({ figure }: Figure): boolean => D(figure).isZero();
/** A total and the records whose figures it is, by their places: two of them at the least. */
export interface AddedTogether {
  cell: string;
  records: readonly number[];
}
/** The currencies that some figures are in, each once; nil is nothing in any. */
const namedBy = (figures: readonly Added[]): string[] =>
  [...new Set(figures.flatMap((one) => (isNil(one) ? [] : (one.currency ?? []))))].sort();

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

/** The figure of a cell as the file writes it, before it is rounded to the cent. */
type ExactOf = (row: number, column: ReadColumn) => string | null;

/** An amount that a total states in one of the columns, with the currency the total names. */
interface Stated {
  total: TotalRow;
  column: ReadColumn;
  cell: string;
  stated: string;
  named: string | null;
}
function amountsStated(
  table: GridTable,
  { totals }: SortedRows,
  columns: readonly ReadColumn[],
  exactOf: ExactOf,
): Stated[] {
  const money = columns.filter(({ field }) => isMoney(field));
  return totals.flatMap((total) => {
    const named = currencyOfTotal(table, total, columns);
    return money.flatMap((column) => {
      const stated = exactOf(total.index, column);
      const cell = cellAt(table, total.index, column.index);
      return stated === null ? [] : { total, column, cell, stated, named };
    });
  });
}

/** What some figures add up to, held against what a total states of them. */
function held(
  figures: readonly Figure[],
  { total, stated, column }: Stated,
): { added: Decimal; isExact: boolean; isRounded: boolean } {
  const sum = figures.reduce((so, { figure }) => so.plus(figure), D('0'));
  const added = total.turned === true ? sum.neg() : sum;
  const apart = added.minus(stated).abs();
  const isExact = apart.lt(HALF_A_CENT);
  const isRounded = !isExact && apart.lte(explainedOf(stated, figures, column.style.unit));
  return { added, isExact, isRounded };
}

/** What a total says of the rows it is over, before anything is known of what they are in. */
export interface TotalSaid {
  cell: string;
  /** The cells it is over, by whether there is anything in them. */
  cells: readonly { cell: string; isNil: boolean }[];
  /** Whether it is their sum: to the cent, or as near as rounding can explain. */
  sum: 'exact' | 'rounded' | null;
  /** The currency it names: in its words, in the column for it, or beside its amount. */
  named: string | null;
  /** Only a dollar sign of its format names it, which is how a cell looks until someone changes it. */
  isPlain: boolean;
  /** It stands beside what it adds up, in a table with a column for each name, and not under it. */
  isBeside?: true;
}

/** Every amount that the totals of a sheet state, for what it says of the currency of its rows. */
export function totalsSaid(
  table: GridTable,
  sorted: SortedRows,
  columns: readonly ReadColumn[],
  exactOf: ExactOf,
  /** The sign typed beside the amount of a cell, or the one its format shows. */
  signOf: (row: number, column: ReadColumn) => { typed: string | null; shown: string | null },
): TotalSaid[] {
  return amountsStated(table, sorted, columns, exactOf).map((one): TotalSaid => {
    const { total, column, cell, named: inWords } = one;
    const under = total.covers.flatMap((place) => {
      const row = sorted.records[place]?.index ?? -1;
      const figure = exactOf(row, column);
      return figure === null ? [] : { place, figure, cell: cellAt(table, row, column.index) };
    });
    const { isExact, isRounded } = held(under, one);
    const { typed, shown } = signOf(total.index, column);
    // "Total EUR" over an amount in dollars names neither.
    const isTorn = inWords !== null && typed !== null && !isSameCurrency(inWords, typed);
    return {
      cell,
      cells: under.map((figure) => ({ cell: figure.cell, isNil: isNil(figure) })),
      sum: under.length === 0 ? null : isExact ? 'exact' : isRounded ? 'rounded' : null,
      named: isTorn ? null : (inWords ?? typed ?? shown),
      isPlain: inWords === null && typed === null && shown === '$',
    };
  });
}

export function totalsOf(
  table: GridTable,
  sorted: SortedRows,
  columns: readonly ReadColumn[],
  {
    exactOf,
    currencyOf,
    within,
    bookCurrency,
  }: {
    exactOf: ExactOf;
    /** The currency of each record, by its place; a sum of two currencies is no sum. */
    currencyOf: (record: number) => string | null;
    /** The record of the company over each of its securities, which has their amounts already. */
    within: ReadonlyMap<number, number>;
    bookCurrency: string;
  },
): { totals: BookSheet['totals']; findings: BookFinding[]; together: AddedTogether[] } {
  const compared: BookSheet['totals'] = [];
  const findings: BookFinding[] = [];
  const together: AddedTogether[] = [];
  for (const one of amountsStated(table, sorted, columns, exactOf)) {
    const {
      total: { index, label, covers },
      column,
      cell,
      stated,
      named,
    } = one;
    const figureOf = (place: number): string | null =>
      exactOf(sorted.records[place]?.index ?? -1, column);
    const all = covers.filter((place) => {
      const lead = within.get(place);
      return lead === undefined || !covers.includes(lead) || figureOf(lead) === null;
    });
    const figuresOf = (places: readonly number[]): Added[] =>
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
    const { added, ...near } = held(figures, one);
    // What the figures of two currencies add up to is an amount in neither.
    const isMixed = namedBy(figures).length > 1;
    const agrees = !isMixed && near.isExact;
    const isRounded = !isMixed && near.isRounded;
    // The same once more for whoever reads it in another currency, so that no row is missing.
    const [only, more] = currencies;
    const isOther =
      named !== null && !agrees && only !== undefined && more === undefined && !isIn(only);
    const inIts = isOther ? bookCurrencyOf(named, bookCurrency) : isOfOne ? own : undefined;
    const said = { stated: D(stated).toFixed(2), added: added.toFixed(2) };
    compared.push({
      ...{ row: rowAt(table, index), cell, field: column.field.key },
      ...{ label: labelAt(table, index, label), ...said, agrees },
      ...(inIts === undefined ? {} : { currency: inIts }),
    });
    const summed = figures.flatMap((figure) => (isNil(figure) ? [] : figure.place));
    if ((agrees || isRounded) && summed.length > 1) together.push({ cell, records: summed });
    if (agrees) continue;
    const tell = (code: string, severity: BookFinding['severity'], message: string): void => {
      findings.push(say(code, severity, message, column.field.key, cell));
    };
    const states = `Cell ${cell} states ${moneyWords(said.stated)} for the ${inSentence(column.field.label)}`;
    const what = `${states}, and ${rowsSay(counted.length, isOfOne ? ` in ${own}` : '', moneyWords(said.added))}.`;
    if (inIts !== undefined && isOther)
      tell(
        'total_converted',
        'note',
        `${states} in ${inIts}. The rows it covers are in ${only}, so there is no sum to hold it against.`,
      );
    else if (isMixed || (isOfOne && !isRounded)) {
      const others = isOfOne
        ? `The others are in ${listed(currencies.filter((other) => other !== own))}`
        : `They are in ${listed(currencies)}`;
      tell(
        'total_mixed',
        'note',
        `${what} ${others}, and amounts in different currencies have no sum.`,
      );
    } else if (isRounded) tell('total_rounded', 'note', `${what} Rounding can explain that much.`);
    else tell('total_disagrees', 'warning', `${what} Check that no row is missing.`);
  }
  return { totals: compared, findings, together };
}
