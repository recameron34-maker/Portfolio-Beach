import { D } from '@pb/calc';
import type { BookFinding, BookSheet } from '@pb/contracts';
import { isMoney } from './columns.js';
import type { ReadColumn } from './columns.js';
import type { SortedRows } from './rows.js';
import { inSentence, moneyWords, say } from './say.js';
import { cellAt, rowAt } from './table.js';
import type { GridTable } from './table.js';

/*
 * A stated total against the rows it covers (decision 0041, D7): every amount column of it, as
 * the file writes the figures and before anything is rounded to the cent. One that does not
 * agree is said and changes nothing: the rows are what is recorded.
 */

type Decimal = ReturnType<typeof D>;

/** How much of a difference rounding explains: half of the last place shown, once for every figure. */
export function roundingOf(figures: readonly string[], unit: string): Decimal {
  const places = figures.map((figure) => {
    const shown = D(figure).div(unit).toFixed();
    const point = shown.indexOf('.');
    return point < 0 ? 0 : shown.length - point - 1;
  });
  const least = Math.min(...places);
  return D('0.5').div(D('10').pow(least)).times(unit).times(String(figures.length));
}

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
): { totals: BookSheet['totals']; findings: BookFinding[] } {
  const compared: BookSheet['totals'] = [];
  const findings: BookFinding[] = [];
  for (const { index, label, covers, turned = false } of totals) {
    const currencies = new Set(covers.map(currencyOf).filter((code) => code !== null));
    for (const column of columns) {
      const stated = isMoney(column.field) ? exactOf(index, column) : null;
      if (stated === null) continue;
      const figureOf = (place: number): string | null =>
        exactOf(records[place]?.index ?? -1, column);
      const counted = covers.filter((place) => {
        const lead = within.get(place);
        return lead === undefined || !covers.includes(lead) || figureOf(lead) === null;
      });
      const figures = counted.flatMap((place) => figureOf(place) ?? []);
      const sum = figures.reduce((so, figure) => so.plus(figure), D('0'));
      const added = turned ? sum.neg() : sum;
      const agrees = added.eq(stated);
      const total = { stated: D(stated).toFixed(2), added: added.toFixed(2) };
      compared.push({ row: rowAt(table, index), field: column.field.key, label, ...total, agrees });
      if (agrees) continue;
      const cell = cellAt(table, index, column.index);
      const what = `Cell ${cell} states ${moneyWords(total.stated)} for the ${inSentence(column.field.label)}, and ${rowsSay(counted.length, moneyWords(total.added))}.`;
      const key = column.field.key;
      if (currencies.size > 1)
        findings.push(
          say('total_mixed', 'note', `${what} They are in more than one currency.`, key, cell),
        );
      else if (
        added
          .minus(stated)
          .abs()
          .lte(roundingOf([stated, ...figures], column.style.unit))
      )
        findings.push(say('total_rounded', 'note', `${what} Rounding explains it.`, key, cell));
      else
        findings.push(
          say('total_disagrees', 'warning', `${what} Check that no row is missing.`, key, cell),
        );
    }
  }
  return { totals: compared, findings };
}
