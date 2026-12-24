import { D, isQuarterEnd } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { lastPlaceOf } from './adds-up.js';
import { OVER_A_YEAR, isOfAYear, saysLtm, whyNotOnRecord } from './figures.js';
import type { Short } from './how-long.js';
import { amountIn } from './ledger-form.js';
import type { BookCell } from './reading.js';
import type { Recognition } from './recognize.js';
import { roundingLeft } from './rounding.js';
import { say } from './say.js';
import { DAY_OF } from './sections.js';
import { rowsUnder } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { singleQuarters } from './wide.js';

/*
 * Quarters beside the year they make up (decision 0041, D51). "Q4 2025 | Q1 2026 | Q2 2026 | Q3
 * 2026 | LTM Q3 2026" does not say in words whether the revenue of a quarter is of that quarter
 * alone, and the record keeps twelve months. The amounts say it: four quarters that add up to the
 * twelve months beside them are single quarters, and nobody has to be asked.
 */

const QUARTERS = 4;
/** What a workbook's own arithmetic can leave of a sum, as a part of it. */
const NOISE = '0.000001';

/** Figures of one time: of the twelve months to a day, or of less than that. */
interface Span {
  day: string;
  ofAYear: boolean;
  amounts: readonly (string | null)[];
}

/** Quarters counted from year nought, so that the one before is one less. */
const countOf = (day: string): number =>
  Number(day.slice(0, 4)) * QUARTERS + Number(day.slice(5, 7)) / (12 / QUARTERS);

/** Whether four amounts add up to a fifth; null where one is missing, or there is nothing to add. */
function addsUp(quarters: readonly Span[], year: Span, at: number): boolean | null {
  const amounts = [...quarters, year].flatMap(({ amounts: all }) => {
    const amount = all[at] ?? null;
    return amount === null ? [] : [D(amount)];
  });
  const whole = amounts.at(-1);
  if (whole === undefined || amounts.length <= QUARTERS || whole.isZero()) return null;
  const sum = amounts.slice(0, -1).reduce((all, amount) => all.plus(amount), D('0'));
  const off = sum.minus(whole).abs();
  const left = roundingLeft(amounts.length, lastPlaceOf(amounts));
  return off.lte(left) || off.lte(whole.abs().times(NOISE));
}

/** The spans of twelve months that stand with the four quarters to their end, and whether those add up to them. */
function yearsOf<S extends Span>(spans: readonly S[]): { year: S; agrees: boolean }[] {
  const known = spans.filter(({ day }) => isQuarterEnd(day));
  return known.flatMap((year) => {
    const quarters = known.filter(({ day, ofAYear }) => {
      const before = countOf(year.day) - countOf(day);
      return !ofAYear && before >= 0 && before < QUARTERS;
    });
    const isEach = new Set(quarters.map(({ day }) => day)).size === QUARTERS;
    if (!year.ofAYear || !isEach || quarters.length !== QUARTERS) return [];
    const found = year.amounts.flatMap((_, at) => addsUp(quarters, year, at) ?? []);
    return found.length === 0 ? [] : [{ year, agrees: !found.includes(false) }];
  });
}
/** The first twelve months that show it, for groups of spans; null where nothing does, or where one says otherwise. */
function shownBy<S extends Span>(groups: Iterable<readonly S[]>): S | null {
  const all = [...groups].flatMap(yearsOf);
  return all.every(({ agrees }) => agrees) ? (all[0]?.year ?? null) : null;
}

/** Words of a heading that say how long its figures run, and not what they are. */
const OF_TIME = new Set('ltm quarter year full fiscal calendar actual annual total'.split(' '));
const figureOf = ({ heading }: TableColumn): string =>
  heading.core
    .split(' ')
    .filter((word) => !OF_TIME.has(word))
    .join(' ');

/** Why columns across the top are of one quarter each, by the amounts of some lines; null where nothing shows it. */
export function quartersAcross(table: GridTable, lines: readonly number[]): Short | null {
  const byFigure = new Map<string, (Span & { letter: string })[]>();
  for (const column of table.columns) {
    const { heading, letter, index } = column;
    if (heading.period === null || whyNotOnRecord(heading) !== null) continue;
    const amounts = lines.map((row) => amountIn(table.grid.rows[row]?.[index]));
    const span = { day: heading.period, ofAYear: isOfAYear(heading.text), amounts, letter };
    byFigure.set(figureOf(column), [...(byFigure.get(figureOf(column)) ?? []), span]);
  }
  const year = shownBy(byFigure.values());
  if (year === null) return null;
  const others = `one quarter, as four of them add up to column ${year.letter}`;
  const reason = `it covers ${others}, and the record keeps the last twelve months`;
  return { reason, others, nothingLeft: singleQuarters };
}

/* ---- Down the side ---- */

/** "LTM Q3 2026": twelve months to the end that is named. */
const OF_TWELVE =
  /^(?:ltm|ttm|l12m|last (?:12|twelve) months)(?: (?:to|at|as of|as at|ended|ending))?[ :]+/i;
const withoutLtm = (cell: BookCell): BookCell => ({
  ...cell,
  text: cell.text.trim().replace(OF_TWELVE, ''),
});

/** Reads the end of twelve months where a row says "LTM Q3 2026", which is no date by itself. */
export function withEndsOfYears(found: Recognition, table: GridTable): Recognition {
  if (found.kind !== 'quarter' || found.plain === true) return found;
  const isSaid = ({ field, column }: Recognition['columns'][number]): boolean =>
    field === DAY_OF.quarter &&
    rowsUnder(table).some((row) =>
      OF_TWELVE.test(table.grid.rows[row]?.[column.index]?.text.trim() ?? ''),
    );
  const columns = found.columns.map((use) =>
    isSaid(use) && use.piece === undefined ? { ...use, piece: withoutLtm } : use,
  );
  return { ...found, columns };
}

/** A row of a list of company figures, with what its cell of the period says. */
export interface PeriodRow {
  /** As the spreadsheet counts rows. */
  row: number;
  period: string;
  who: string;
  values: ReadonlyMap<string, { value: string | null }>;
}

/** The rows of a list that are of one quarter each, and what is said of it; null where nothing shows it. */
export function quartersDown(
  rows: readonly PeriodRow[],
): { rows: ReadonlySet<number>; reason: string; finding: BookFinding } | null {
  const byWho = new Map<string, (Span & { row: number })[]>();
  for (const { row, period, who, values } of rows) {
    const day = values.get(DAY_OF.quarter ?? '')?.value ?? '';
    const amounts = [...OVER_A_YEAR].map((key) => values.get(key)?.value ?? null);
    const span = { day, ofAYear: saysLtm(period) || isOfAYear(period), amounts, row };
    byWho.set(who, [...(byWho.get(who) ?? []), span]);
  }
  const year = shownBy(byWho.values());
  if (year === null) return null;
  const why = `four quarters add up to the twelve months in row ${String(year.row)}`;
  return {
    rows: new Set(
      [...byWho.values()].flat().flatMap(({ ofAYear, row }) => (ofAYear ? [] : [row])),
    ),
    reason: `It covers one quarter, as ${why}, and the record keeps the last twelve months.`,
    finding: say(
      'one_quarter',
      'note',
      `Revenue and EBITDA are read where they cover twelve months only: ${why}, so the other rows cover one quarter each.`,
    ),
  };
}
