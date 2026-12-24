import { cellReference, columnLetters, parseCellReference } from '@pb/xlsx';
import { inLaw } from '../legal-form.js';
import { isCompanyLike, isFundLike, isVehicleLike } from './contents.js';
import { saidOfRows } from './corner.js';
import { isUnitAlone } from './corner-units.js';
import { coversOf } from './covers.js';
import { MADE_LABEL, UNIT_LABEL } from './heading-words.js';
import {
  describesRow,
  headingUnder,
  isOtherDay,
  isOverFigures,
  isOverParties,
  knownHeading,
  readHeading,
} from './headings.js';
import type { Heading } from './headings.js';
import { isActual, isPlanned } from './plan-words.js';
import type { BookCell, BookGrid } from './reading.js';
import type { TotalBeside } from './total-beside.js';
import { numberParts } from './values.js';

/*
 * The table in a sheet (decision 0041, D7): which row holds the headings, whether they are two
 * or three rows deep, which columns there are and where the rows end. Titles, a logo, facts and
 * blank rows may stand above; a second table lower down is a table of its own; headings repeated
 * on each page are not. What a column or a row means is decided elsewhere.
 */

export interface TableColumn {
  /** Zero-based, as the grid holds it. */
  index: number;
  letter: string;
  heading: Heading;
  /** The cell of the heading; the top of the column when it has none. */
  cell: string;
  /** What it is called in a sentence, when it stands on the sheet as something else: "row 5". */
  place?: string;
  /** How many cells of the sheet it stands for, when a cell of it stands for several. */
  holds?: number;
  /** The cell that names its currency, when that is another than the one of its heading. */
  currencyCell?: string;
  /** Its heading stands nowhere on the sheet, and is of no use to a person. */
  isMadeUp?: true;
}

export interface GridTable {
  /** The sheet's name; a table lower down adds the row it starts on ("Holdings, from row 40"). */
  name: string;
  grid: BookGrid;
  /** The first row of its part of the sheet, zero-based: titles and facts stand from here on. */
  top: number;
  /** The first and the last row of the headings, zero-based. */
  headerTop: number;
  header: number;
  /** A title that stands among the headings: over the one of the names, or in its place. */
  corner?: Place | undefined;
  /**
   * Rows of headings that begin with words about the rows under them, each block of the sheet with
   * its own: the row and the column of those words, zero-based. All but the first one repeat the
   * headings besides.
   */
  lines?: ReadonlyMap<number, number> | undefined;
  /** A unit or a currency on a line of its own right under the headings, said of every amount. */
  aside?: Place | undefined;
  columns: TableColumn[];
  /** One past the last row of its part of the sheet. */
  end: number;
  /** Rows that repeat the headings, zero-based. */
  repeats: ReadonlySet<number>;
  /**
   * Rows of words over or under its headings that say something of each name there, its currency
   * or its sponsor, with the column the word stands in by the one of the name.
   */
  saidOfNames?: ReadonlyMap<number, ReadonlyMap<number, number>>;
  /** One word by itself is all its headings, and can as well be a line over some rows: "Leverage". */
  isLonely?: true;
  /** It is a pivot table that is read as the list it is (`pivot.ts`). */
  isUnfolded?: true;
  /** Where its rows and cells stand on the sheet, for a table put together from one laid out another way. */
  origin?: Origin | undefined;
  /** Cells over the labels of a page. Two side by side are the headings of its blocks, each for itself. */
  headings?: ReadonlySet<string> | undefined;
  /** How many rows over the first table of the sheet are said of this one too, where that is another one. */
  titleRows?: number | undefined;
  /** What stands over it on the sheet, where it was put together from a table laid out another way. */
  titles?: readonly (readonly PlacedCell[])[];
  /** The columns of the sheet that add up its amounts, where those had a column for each name. */
  totals?: readonly TotalBeside[];
}

/** What the column of the days is called where they stand in the headings over the figures. */
export const IN_THE_HEADINGS = 'the headings';

/** A cell of a sheet, zero-based. */
export interface Place {
  row: number;
  column: number;
}
/** Where a sheet says what an investment is worth on a day, under or beside its payments. */
export interface WorthAt {
  amount: Place;
  day: Place;
  /** The day, where it is not all that its cell says. */
  on?: string;
  /** Nothing calls it a value: it is one by where it stands, and could be the money of a sale. */
  isGuess?: boolean;
}
/** What the nearest heading over a row that says it has the amounts in, in its own words too. */
export interface SaidOver<T> {
  /** Null where the words name none that is known, or more than one: "in local currency". */
  named: T | null;
  words: string;
  cell: string;
}
export interface Origin {
  row: (row: number) => number;
  cell: (row: number, column: number) => Place;
  /** What the heading over its figures says of their currency, as the headings of a sheet do. */
  currency: (row: number) => SaidOver<string> | null;
  /** The name its figures stand under, where the row of the sheet has those of several. */
  under?: (row: number) => string | null;
}

/** The place on the sheet of a cell of a table. */
export const placeAt = ({ origin }: GridTable, row: number, column: number): Place =>
  origin?.cell(row, column) ?? { row, column };
/** The reference on the sheet of a cell of a table: "F12". */
export const cellAt = ({ origin }: GridTable, row: number, column: number): string =>
  cellReference(origin?.cell(row, column) ?? { row, column });
/** The row of the sheet a row of a table stands on, as the spreadsheet counts. */
export const rowAt = ({ origin }: GridTable, row: number): number => (origin?.row(row) ?? row) + 1;
/** The label of a row, with the name its figures stand under where the row holds those of several. */
export function labelAt({ origin }: GridTable, row: number, label: string): string {
  const name = origin?.under?.(row) ?? null;
  return name === null ? label : `${label} (${name})`;
}

/** The rows of a table from its first one, with the headings of its first block where they begin with words about it. */
export function rowsUnder({ header, end, lines }: GridTable): number[] {
  const [first] = lines?.keys() ?? [];
  const rows = first !== undefined && first <= header ? [first] : [];
  for (let row = header + 1; row < end; row += 1) rows.push(row);
  return rows;
}

export interface PlacedCell {
  cell: BookCell;
  at: string;
}
/** The cells of a row with something in them, and where they stand. */
export const filledIn = ({ rows }: BookGrid, row: number): PlacedCell[] =>
  (rows[row] ?? []).flatMap((cell, column) =>
    isFilled(cell) ? [{ cell, at: cellReference({ row, column }) }] : [],
  );
function placedAt(grid: BookGrid, place: Place | undefined): PlacedCell | null {
  if (place === undefined) return null;
  const at = cellReference(place);
  return filledIn(grid, place.row).find((placed) => placed.at === at) ?? null;
}
/** The title in the corner of a table, over the heading of its names, or null. */
export const cornerOf = ({ grid, corner }: GridTable): PlacedCell | null => placedAt(grid, corner);
/** The titles over a table, row by row, with what stands among its headings and is said of it all. */
export function titlesOver(table: GridTable): PlacedCell[][] {
  if (table.titles !== undefined) return table.titles.map((cells) => [...cells]);
  const rows: PlacedCell[][] = [];
  for (let row = table.top; row < table.headerTop; row += 1)
    if (table.saidOfNames?.has(row) !== true) rows.push(filledIn(table.grid, row));
  const among = [cornerOf(table), placedAt(table.grid, table.aside)];
  return [...rows, ...among.flatMap((placed) => (placed === null ? [] : [[placed]]))];
}

/** The merged ranges of a sheet by row: the text of a group stands in the first cell of one. */
interface Range {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** The merged ranges of a grid as numbers, zero-based and inclusive. */
export function mergedRanges(grid: BookGrid): Range[] {
  return (grid.merged ?? []).flatMap((range) => {
    const [from = '', to = ''] = range.split(':');
    const [start, end] = [parseCellReference(from), parseCellReference(to)];
    if (start === null || end === null) return [];
    return [{ top: start.row, bottom: end.row, left: start.column, right: end.column }];
  });
}

const isFilled = (cell: BookCell | undefined): cell is BookCell =>
  cell !== undefined && cell.kind !== 'empty';
const NO_HEADING = readHeading('');

/** A year standing by itself, which a heading can be and a figure is not taken for here. */
const isYear = (text: string): boolean => /^(?:19|20)\d{2}$/.test(text.trim());

/** Whether a cell holds a figure rather than a word, a date or a year. */
function isFigure(cell: BookCell): boolean {
  if (cell.kind === 'number') return !isYear(cell.text);
  if (cell.kind !== 'text' || !/\d/.test(cell.text) || isYear(cell.text)) return false;
  return numberParts(cell.text) !== null;
}

/** A date or a period in a row. */
interface Dated {
  column: number;
  /** The year and the month it ends in, counted in months. Null where it names no year: "Q3". */
  month: number | null;
  year: number | null;
  /** It is a year and nothing more, and an amount of two thousand reads the same. */
  bare: boolean;
  /** Nothing else is in the cell, as something is in "Next review, Q3 2026". */
  alone: boolean;
}

/** How many years two headings beside each other can lie apart, in a row of three or more. */
const LONGEST_STEP = 5;
/** Whether the years of a row run on, as those of headings do: one after another, or in equal steps. */
function runOn(dated: readonly Dated[]): boolean {
  const years = [...new Set(dated.flatMap(({ year }) => year ?? []))].sort((a, b) => a - b);
  const steps = years.slice(1).map((year, i) => year - (years[i] ?? 0));
  if (steps.length === 0) return dated.some(({ bare }) => !bare);
  const isEven = steps.length > 1 && new Set(steps).size === 1;
  return (steps.includes(1) || isEven) && steps.every((step) => step <= LONGEST_STEP);
}
/** Whether each date of a row is within a year of the one before it, as those of headings are. */
function areClose(dated: readonly Dated[]): boolean {
  const months = dated.flatMap(({ month }) => month ?? []);
  return months.every((month, i) => Math.abs(month - (months[i - 1] ?? month)) <= 12);
}

interface HeadingCell {
  column: number;
  heading: Heading;
  known: 'certain' | 'loose' | null;
}
/** Whether a cell says how long the amounts under it run, and nothing else: "Year to date". */
const saysHowLong = ({ heading }: HeadingCell): boolean => {
  const covers = coversOf(heading);
  return covers !== null && covers.name === '';
};

/** What one row looks like when it is taken for a row of headings. */
interface RowLook {
  cells: HeadingCell[];
  score: number;
  /** The quarters or dates it names, each once. */
  periods: number;
  /** The cells that name one. "Q1" to "Q4" come again under each year. */
  dated: number;
  /** Cells that are a known word, a period or a unit. */
  understood: number;
}

const LONGEST_HEADING = 120;
/** How far under a row of dates its first figure can stand: under a title and a blank row or two. */
const ROWS_UNDER_DATES = 20;
/** Beyond these rows a new table is only looked for where one could start, so a large sheet stays quick. */
const ROWS_LOOKED_AT_WHOLE = 200;

class Sheet {
  private readonly headings = new Map<string, { heading: Heading; known: HeadingCell['known'] }>();
  readonly ranges: readonly Range[];

  constructor(readonly grid: BookGrid) {
    this.ranges = mergedRanges(grid);
  }

  row(index: number): readonly BookCell[] {
    return this.grid.rows[index] ?? [];
  }

  filled(index: number): number[] {
    return this.row(index).flatMap((cell, column) => (isFilled(cell) ? [column] : []));
  }

  read(text: string): { heading: Heading; known: HeadingCell['known'] } {
    let found = this.headings.get(text);
    if (found === undefined) {
      const heading = readHeading(text);
      found = { heading, known: knownHeading(heading) };
      this.headings.set(text, found);
    }
    return found;
  }

  /** The row as headings, or null when it holds a figure or a whole sentence. */
  look(index: number): RowLook | null {
    const cells: HeadingCell[] = [];
    const row = this.row(index);
    for (let column = 0; column < row.length; column += 1) {
      const cell = row[column];
      if (!isFilled(cell)) continue;
      if (cell.kind === 'flag' || cell.kind === 'error' || cell.text.length > LONGEST_HEADING)
        return null;
      if (isFigure(cell)) return null;
      cells.push({ column, ...this.read(cell.text) });
    }
    if (cells.length === 0) return null;
    const look = lookOf(cells);
    const [first, ...others] = cells;
    // "Close date | March 15, 2021 | June 1, 2022" says when each was bought, and heads no figures.
    // With nothing beside it "At entry" stands over the columns under it, as the day after it does.
    const isSide = first?.heading.core === '' && !isFilled(row[first.column + 1]);
    const isOfOther = first !== undefined && look.dated > 0 && !isSide && isOtherDay(first.heading);
    if (isOfOther && others.every(({ known }) => known === null)) return null;
    if (look.periods < 2) return look;
    const all = this.dates(index, cells);
    const dated = runOn(all) ? all : all.filter(({ bare }) => !bare);
    // Dates that head no figures are values like any other, and say nothing for a row of headings.
    const heads = new Set(this.headsFigures(index, dated) ? dated.map(({ column }) => column) : []);
    return lookOf(
      cells.map((cell) =>
        heads.has(cell.column)
          ? cell
          : { ...cell, heading: { ...cell.heading, period: null, yearless: null } },
      ),
    );
  }

  /** The dates and periods in some cells of a row. */
  private dates(index: number, columns: readonly { column: number }[]): Dated[] {
    return columns.flatMap(({ column }): Dated[] => {
      const cell = this.row(index)[column];
      if (!isFilled(cell) || isFigure(cell)) return [];
      const { period, yearless, core } = this.read(cell.text).heading;
      const bare = isYear(cell.text);
      const alone = bare || core === '';
      if (yearless !== null) return [{ column, year: null, month: null, bare, alone }];
      const day = period ?? (cell.kind === 'date' ? cell.text : null);
      if (day === null && !bare) return [];
      const [year = 0, month = 12] = (day ?? cell.text).split('-').map(Number);
      return [{ column, year, month: year * 12 + month, bare, alone }];
    });
  }

  /** Whether the dates of a row stand over figures. Over other dates, or over nothing, they are a row's own values. */
  private headsFigures(index: number, dated: readonly Dated[]): boolean {
    const until = Math.min(this.grid.rows.length, index + ROWS_UNDER_DATES);
    let [years, running] = [0, 0];
    for (let row = index + 1; row < until; row += 1) {
      const filled = dated.filter(({ column }) => isFilled(this.row(row)[column]));
      if (filled.length === 0) continue;
      const under = this.dates(row, filled);
      const days = new Set(under.flatMap(({ column, bare }) => (bare ? [] : column)));
      if (under.length === filled.length && days.size === 0) {
        // Years and nothing else can be amounts as well: a row further down may tell.
        years += 1;
        if (runOn(under)) running += 1;
        continue;
      }
      // One date under another is enough, for the amounts beside it can read like years.
      const isOver = filled.some(({ column, alone }) => alone && days.has(column));
      return !isOver && days.size * 2 <= filled.length;
    }
    return running * 2 < years && areClose(dated);
  }
}

const saysOnlyHow = ({ heading, known }: HeadingCell): boolean =>
  known === null &&
  heading.core === '' &&
  (heading.unit !== null ||
    heading.currency !== null ||
    heading.percent ||
    heading.multiple ||
    heading.flags.size > 0);

/** The day or the period a heading names, with its year or without. */
const dayOf = ({ period, yearless }: Heading): string | null => period ?? yearless;

function lookOf(cells: HeadingCell[]): RowLook {
  const days = cells.flatMap(({ heading }) => dayOf(heading) ?? []);
  const periods = new Set(days).size;
  let score = periods > 1 ? periods / 2 : 0;
  let understood = 0;
  for (const cell of cells) {
    if (cell.known === 'certain') score += 1;
    else if (cell.known === 'loose') score += 0.6;
    if (cell.known !== null || dayOf(cell.heading) !== null || saysOnlyHow(cell)) understood += 1;
  }
  return { cells, score, periods, dated: days.length, understood };
}

const knownIn = ({ cells }: RowLook): number => cells.filter(({ known }) => known !== null).length;

/** Whether a row looks like headings: known words side by side, or one beside a run of periods. */
function isHeadings(look: RowLook): boolean {
  const known = knownIn(look);
  const certain = look.cells.filter((cell) => cell.known === 'certain').length;
  // Two words known for certain are headings, however many beside them are the team's own.
  if (certain >= 2) return true;
  const lengths = look.cells.filter(saysHowLong);
  if (lengths.length >= 2 && look.cells.length - lengths.length <= 1) return true;
  const enough =
    (known >= 2 && certain >= 1) ||
    (known >= 1 && look.periods >= 2) ||
    (look.periods >= 2 && look.cells.length - look.dated <= 2);
  return enough && look.understood >= look.cells.length * 0.4;
}

/** Whether a row pairs labels with their values: "Fund | Sample Beach I | Currency | USD". */
function isFacts(look: RowLook, row: readonly BookCell[]): boolean {
  const { cells } = look;
  if (cells.length < 2 || look.periods > 1) return false;
  if (cells.some(({ column }) => row[column]?.text.trim().endsWith(':'))) return true;
  const [first, second, ...more] = cells;
  // "Units" and "Prepared by" are over no column of any kind.
  const label = row[first?.column ?? 0]?.text.trim() ?? '';
  if (
    more.length === 0 &&
    second?.known === null &&
    (UNIT_LABEL.test(label) || MADE_LABEL.test(label))
  )
    return true;
  // "At entry" says when, of the columns under it, and labels nothing.
  if (cells.some(({ heading }) => heading.core === '' && heading.flags.size > 0)) return false;
  // Every cell is a word that is known, or the value right after one.
  return (
    cells.length <= 6 &&
    cells.every(({ known }, i) => {
      const [before, after] = [cells[i - 1], cells[i + 1]];
      if (known === null) return before !== undefined && before.known !== null;
      return after?.known === null;
    })
  );
}

interface Header {
  top: number;
  bottom: number;
  columns: { column: number; heading: Heading; row: number }[];
  score: number;
  facts: boolean;
  corner?: Place | undefined;
  /** Its first heading, where that can be words about the rows and nothing shows it but other blocks. */
  open?: Place | undefined;
  aside?: Place | undefined;
}
/** The headings under a row, by column: those of one row, or of two that are put together. */
type Under = ReadonlyMap<number, Heading>;
const underOf = ({ columns }: Header): Under =>
  new Map(columns.map(({ column, heading }) => [column, heading]));

/** Words that want another after them: "Date of", "% of", "Gain /", and a percent sign alone. */
const HANGING =
  /(?:(?<![\w-])(?:of|of the|in|to|at|for|per|by|on|from|and|with|vs\.?)|[&/,-])\s*$|^\s*%\s*$/i;
/**
 * Whether a row is the first line of headings written on several: a word over a column is left
 * hanging, and the day beside it is not what it waits for, as it is in "As of | Sep 30, 2026".
 */
const isFirstLine = (sheet: Sheet, upper: number, under: Under): boolean =>
  sheet.filled(upper).some((column) => {
    const [text = '', beside = ''] = [column, column + 1].map((at) => sheet.row(upper)[at]?.text);
    const isLabel = sheet.read(text).known !== null && dayOf(sheet.read(beside).heading) !== null;
    return under.has(column) && HANGING.test(text) && !isLabel;
  });

/** A text of the upper row and the columns it can stand for. */
interface Over {
  text: string;
  column: number;
  until: number;
  isMerged: boolean;
  /** It stands over a group for certain, and not over its own column alone. */
  isGroup: boolean;
  /** It is a day or a side, "At entry", and so over figures only. */
  isTime: boolean;
}

/**
 * The text of the upper row over each column it stands for: its merged range, or up to the next
 * text. Without a merge the row can also be the first line of headings written on two lines, and
 * then a word stands for its own column only: one of them is left hanging, or over most columns
 * there is one and the column after it says enough by itself. Two dates in a row are each over
 * their group, and so are two words over the same headings; and where some headings stand in the
 * upper row, over nothing, one in the lower row would stand there too if it were in no group.
 */
function spread(sheet: Sheet, upper: number, under: Under, last: number): string[] {
  const above = sheet.row(upper);
  const tops = sheet.filled(upper);
  const after = [...under.keys()].filter(
    (column) => column > (tops[0] ?? last) && !isFilled(above[column]),
  ).length;
  const areGroups = startsAgain(sheet, upper, under);
  const firstLine = !areGroups && isFirstLine(sheet, upper, under);
  const isTime = (column: number): boolean => {
    const { heading } = sheet.read(above[column]?.text ?? '');
    return dayOf(heading) !== null || heading.flags.size > 0;
  };
  const times = tops.filter(isTime);
  const hasSingles = tops.some((column) => !under.has(column));
  const lead = times.some((column) => rangeOver(sheet, upper, column) !== undefined)
    ? 0
    : leadOf(above, under, times);
  const starts = new Map(
    tops.map((column): [number, Over] => {
      const range = rangeOver(sheet, upper, column);
      const [isMerged, isOfTime] = [range !== undefined, times.includes(column)];
      const isGroup =
        (isOfTime && (firstLine || times.length > 1)) || (hasSingles && under.has(column));
      const until = range?.right ?? (firstLine && !isOfTime ? column : last);
      const text = above[column]?.text ?? '';
      return [
        isOfTime ? column - lead : column,
        { text, column, until, isMerged, isGroup, isTime: isOfTime },
      ];
    }),
  );
  const units = tops.filter((column) => {
    const { core, unit, currency } = sheet.read(above[column]?.text ?? '').heading;
    return core === '' && (unit ?? currency) !== null && under.has(column);
  });
  const unitsOverTheirOwn = units.length > 1 && units.some((column) => units.includes(column + 1));
  const over: (Over | undefined)[] = [];
  for (let column = 0; column <= last; column += 1) {
    const found = starts.get(column) ?? over[column - 1];
    over.push(found);
  }
  const texts = over.map((found, column) => {
    if (found === undefined || column > found.until) return '';
    if (column === found.column || found.isMerged) return found.text;
    // "USDm | USDm | USDm": each stands over the amounts under it, and the dates after them have none.
    if (unitsOverTheirOwn && sheet.read(found.text).heading.core === '') return '';
    const heading = under.get(column);
    if (heading === undefined) return found.text;
    if (found.isTime && describesRow(heading) && !endsAccount(under, found.column, column))
      return '';
    const isSure =
      !(found.isGroup || areGroups) && after < tops.length && knownHeading(heading) === 'certain';
    return isSure ? '' : found.text;
  });
  // A year stands over the quarters after it only while they run on: "2025" over "Q4 | Q1" does not.
  if (yearsRunOn(sheet, under, over, texts)) return texts;
  return texts.map((text, column) => {
    const found = over[column];
    const isOwn = found === undefined || found.isMerged || found.column === column;
    return isOwn || !sheet.read(text).heading.isYear ? text : '';
  });
}

/** "Closing" after "Opening" under one quarter is what an account comes to, and no day of a deal. */
const endsAccount = (under: Under, from: number, column: number): boolean =>
  under.get(column)?.core === 'closing' &&
  [...under].some(([at, { core }]) => at >= from && at < column && /^(?:open|begin)/.test(core));

const rangeOver = (sheet: Sheet, row: number, column: number): Range | undefined =>
  sheet.ranges.find(({ top, bottom, left }) => top <= row && row <= bottom && left === column);

/**
 * How many columns before a date its group begins: a date typed over the middle or the end of its
 * group leaves headings before it that come back before the next date.
 */
function leadOf(above: readonly BookCell[], under: Under, times: readonly number[]): number {
  const [first, second] = times;
  if (first === undefined || second === undefined) return 0;
  const between = new Set<string>();
  for (let column = first + 1; column < second; column += 1)
    between.add(under.get(column)?.key ?? '');
  let lead = 0;
  for (let column = first - 1; column >= 0; column -= 1) {
    const heading = under.get(column);
    if (isFilled(above[column]) || heading === undefined || !between.has(heading.key)) break;
    lead += 1;
  }
  return lead;
}

/**
 * Whether the quarters of a row run on in one order in the years given over them. They start
 * again where the year of the first is written again, as it is under "Cost" and "Fair value",
 * and where another group begins between the two, as "Budget" does after "Actual".
 */
function yearsRunOn(
  sheet: Sheet,
  under: Under,
  over: readonly (Over | undefined)[],
  texts: readonly string[],
): boolean {
  const days = texts.flatMap((text, column) => {
    const { isYear: ofAYear, period } = sheet.read(text).heading;
    const { yearless = null, groups = [] } = under.get(column) ?? {};
    if (!ofAYear || period === null || yearless === null) return [];
    const isWritten = over[column]?.column === column;
    return [{ day: `${period.slice(0, 4)}-${yearless}`, isWritten, group: groups.join() }];
  });
  const goes = (isNext: (day: string, before: string) => boolean): boolean =>
    days.every(({ day, isWritten, group }, i) => {
      const before = days[i - 1];
      const isAgain = day === days[0]?.day && (isWritten || group !== before?.group);
      return isAgain || isNext(day, before?.day ?? day);
    });
  return goes((day, before) => day >= before) || goes((day, before) => day <= before);
}

/** Whether a heading can be the one of the names before the amounts: no day, no time and no figure. */
const isBeforeAmounts = (heading: Heading): boolean =>
  dayOf(heading) === null &&
  coversOf(heading) === null &&
  (knownHeading(heading) !== 'certain' || describesRow(heading) || isOverFigures(heading));

/**
 * Whether a text over the heading of the names is a title of the sheet and no word of the heading:
 * a name, or the figure that stands under the dates beside it. Over amounts it is their group's.
 */
function isTitle(sheet: Sheet, text: string, under: Heading): boolean {
  const { heading, known } = sheet.read(text);
  if (!isBeforeAmounts(under)) return false;
  if (known === 'certain') return isOverParties(under) && !describesRow(heading);
  if (known !== null || sheet.read(`${text} ${under.text}`).known !== null) return false;
  return [isVehicleLike, isCompanyLike, isFundLike].some((isLike) => isLike(text));
}

/** Whether a text over the heading of the names is the unit of the amounts beside them. */
const isUnitOver = (sheet: Sheet, text: string, under: Heading): boolean =>
  isUnitAlone(sheet.read(text).heading) && under.core !== '' && isBeforeAmounts(under);

/** A row put over the headings under it, each of its words over the columns it stands for. */
function joined(sheet: Sheet, upper: number, lower: Header): Header {
  const above = sheet.row(upper);
  const own = new Map(lower.columns.map((one) => [one.column, one]));
  const last = Math.max(sheet.filled(upper).at(-1) ?? 0, lower.columns.at(-1)?.column ?? 0);
  const groups = spread(sheet, upper, underOf(lower), last);
  const columns: Header['columns'] = [];
  let { corner, aside } = lower;
  for (let column = 0; column <= last; column += 1) {
    const below = own.get(column);
    // A group runs on over a column only where that column has a heading of its own.
    const isOver = below !== undefined || isFilled(above[column]);
    const group = isOver ? (groups[column] ?? '') : '';
    if (below === undefined) {
      if (group !== '') columns.push({ column, heading: sheet.read(group).heading, row: upper });
    } else if (columns.length === 0 && isTitle(sheet, group, below.heading)) {
      corner = { row: upper, column };
      columns.push(below);
    } else if (columns.length === 0 && isUnitOver(sheet, group, below.heading)) {
      aside = { row: upper, column };
      columns.push(below);
    } else columns.push({ ...below, heading: headingUnder(group, below.heading) });
  }
  const cells = columns.map(({ column, heading }) => {
    const known = knownHeading(heading);
    return { column, heading, known };
  });
  const { bottom } = lower;
  return { top: upper, bottom, columns, score: lookOf(cells).score, facts: false, corner, aside };
}

/** The two rows as one row of headings, the upper one spread over the columns it stands for. */
const paired = (sheet: Sheet, upper: number, lower: number): Header =>
  joined(sheet, upper, plainHeader(sheet, lower));

/**
 * Whether the row over headings two rows deep groups their columns once more: years over the
 * quarters, "Budget" over the years, or a word for each of several groups that have the same
 * headings or nothing but dates under it. A title with a remark beside it does none of these.
 */
function groupsAgain(sheet: Sheet, upper: number, header: Header): boolean {
  const look = sheet.look(upper);
  if (look === null || isFacts(look, sheet.row(upper))) return false;
  const under = underOf(header);
  if (isFirstLine(sheet, upper, under)) return true;
  const [first] = header.columns;
  const isOverNames = ({ column }: HeadingCell): boolean =>
    column === first?.column && first.heading.core !== '';
  const groups = look.cells.filter((cell) => under.has(cell.column) && !isOverNames(cell));
  if (groups.length < (look.cells.some(isOverNames) ? 2 : 1)) return false;
  const headings = groups.map(({ column }) => sheet.read(sheet.row(upper)[column]?.text ?? ''));
  const isAlone = groups.length < 2;
  const own = header.columns.map(({ heading }) => heading);
  if (
    headings.some(({ heading }) => heading.isYear) &&
    own.some(({ yearless }) => yearless !== null)
  )
    return true;
  if (headings.some(({ heading: { flags, core } }) => flags.size > 0 && (!isAlone || core === '')))
    return true;
  if (isAlone) return false;
  if (new Set(own.map(({ key }) => key)).size < own.length) return true;
  // "Cost" and "Fair value" over dates say what the figures under the dates are.
  const from = groups[0]?.column ?? 0;
  return (
    headings.every(({ known }) => known !== null) &&
    header.columns.every(({ column, heading }) => column < from || knownHeading(heading) === null)
  );
}

/** Headings two rows deep, with the row over them where that groups their columns. */
const withRowAbove = (sheet: Sheet, header: Header): Header =>
  header.top > 0 && header.top < header.bottom && groupsAgain(sheet, header.top - 1, header)
    ? joined(sheet, header.top - 1, header)
    : header;

/** Whether two rows give a date between them: years over quarters, or days over their years. */
function areOneDate({ cells: upper }: RowLook, { cells: lower }: RowLook): boolean {
  const says = (cells: readonly HeadingCell[], what: (heading: Heading) => boolean): boolean =>
    cells.some(({ heading }) => what(heading));
  const isYearless = ({ yearless }: Heading): boolean => yearless !== null;
  return (
    (says(upper, ({ period }) => period !== null) && says(lower, isYearless)) ||
    (says(upper, isYearless) && says(lower, ({ isYear: ofAYear }) => ofAYear))
  );
}

/**
 * Whether two words of a row stand over the same heading, each with nothing beside it: "Equity"
 * and "Debt" over "Cost | FMV" twice. They look like a label with its value and are groups.
 */
function startsAgain(sheet: Sheet, upper: number, under: Under): boolean {
  const row = sheet.row(upper);
  const keys = sheet.filled(upper).flatMap((column) => {
    const [own, next] = [under.get(column), under.get(column + 1)];
    return own === undefined || next === undefined || isFilled(row[column + 1]) ? [] : own.key;
  });
  return new Set(keys).size < keys.length;
}

/** Whether the row above a row of headings groups its columns, and is not a title or a fact. */
function groupsColumns(sheet: Sheet, upper: number, own: RowLook, single: Header): boolean {
  const look = sheet.look(upper);
  if (look === null) return false;
  if (startsAgain(sheet, upper, underOf(single))) return true;
  if (isFacts(look, sheet.row(upper))) return false;
  const first = own.cells[0]?.column ?? 0;
  const width = (own.cells.at(-1)?.column ?? 0) - first + 1;
  const merged = sheet.ranges.filter(
    ({ top, bottom, left, right }) =>
      top <= upper && upper <= bottom && right > left && right - left + 1 < width,
  );
  if (merged.length > 0) return true;
  const [only] = look.cells;
  if (look.cells.length === 1) {
    if (only === undefined || only.column < first) return false;
    // One cell over the first column is a title, unless it is the year of the quarter under it;
    // further in, it says something of what is under it.
    if (only.column === first)
      return only.heading.isYear && own.cells[0]?.heading.yearless !== null;
    return only.known !== null || dayOf(only.heading) !== null || only.heading.flags.size > 0;
  }
  if (isFirstLine(sheet, upper, underOf(single))) return true;
  // A title with its date beside it names one period and groups nothing, unless it is the year of
  // the quarters and the word beside it heads the column of the names.
  const isOverNames = look.cells.every(
    ({ column, heading }) => dayOf(heading) !== null || !isFilled(sheet.row(upper + 1)[column]),
  );
  if (look.periods === 1 && !isOverNames) return false;
  if (areOneDate(look, own)) return true;
  if (look.periods === 1) return false;
  const texts = own.cells.map(({ heading }) => heading.key);
  const needsIt =
    new Set(texts).size < texts.length ||
    own.cells.some(saysOnlyHow) ||
    look.cells.some(({ heading }) => heading.flags.size > 0);
  if (needsIt) return true;
  const { score } = paired(sheet, upper, upper + 1);
  // "Fair" over "Value" and "% of" over "NAV" say nothing by themselves and take nothing away.
  const below = new Set(own.cells.map(({ column }) => column));
  const fragments = look.cells.every(
    ({ column, heading, known }) =>
      known !== 'certain' &&
      heading.unit === null &&
      heading.currency === null &&
      below.has(column),
  );
  return score > single.score || (fragments && score === single.score);
}

/**
 * Whether the years of a row are amounts, by the headings right over it: each has a word or a
 * quarter of its own over it, as "2019 | 2020" has under "Cost | Fair value". Over years that are
 * headings stands one word for several of them, or nothing.
 */
function yearsAreAmounts(look: RowLook, over: Pick<Header, 'columns'>): boolean {
  const years = look.cells.filter(({ heading }) => isYear(heading.text));
  // "2026" right under "September 30," is its year, unless the row has a name before it.
  const isBare = years.length === look.cells.length;
  const own = years.flatMap(({ column }) => {
    const heading = over.columns.find((other) => other.column === column)?.heading;
    if (heading === undefined || isYear(heading.text)) return [];
    if (heading.yearless !== null) return isBare ? [] : heading.text;
    return heading.core === '' && heading.period === null ? [] : heading.text;
  });
  return years.length > 0 && own.length === years.length && new Set(own).size === own.length;
}

/** Whether the first cell of a row is no word of a heading, no date and no unit. */
function beginsWithName({ cells: [first] }: RowLook): boolean {
  return first?.known === null && dayOf(first.heading) === null && !saysOnlyHow(first);
}

/**
 * Whether a row right under others of a table is one of them though it has words of headings: it
 * begins with a name in its legal form where the names stand, "Sample Beach GP, LLC | GP | General
 * partner | Delaware". Where a heading of the table comes again behind the name, or a heading
 * stands in every cell there, a new block begins.
 */
function isRecordOf({ cells: [first, ...behind] }: RowLook, { columns }: Header): boolean {
  if (first === undefined || first.column !== columns[0]?.column) return false;
  if (inLaw(first.heading.text).form === null) return false;
  const over = new Map(columns.map(({ column, heading }) => [column, heading.text]));
  if (behind.some(({ column, heading }) => over.get(column) === heading.text)) return false;
  return behind.some(
    (cell) =>
      cell.known === null &&
      dayOf(cell.heading) === null &&
      !saysOnlyHow(cell) &&
      !saysHowLong(cell),
  );
}

/**
 * Whether the row under a row of dates is headings too: a word stands under every date, and before
 * them the heading of the names or nothing. "Trial Cedar | Strong | Stable" is a row of the table.
 */
function goesOnUnderDates({ cells: upper }: RowLook, { cells: lower }: RowLook): boolean {
  const dates = upper.filter(({ heading }) => dayOf(heading) !== null);
  const from = dates[0]?.column ?? 0;
  const before = lower.filter(({ column }) => column < from);
  const words = new Set(
    lower.flatMap(({ column, heading }) => (dayOf(heading) === null ? column : [])),
  );
  return (
    dates.length > 1 &&
    dates.every(({ column }) => words.has(column)) &&
    before.every(({ heading }) => isOverParties(heading) || isOverFigures(heading))
  );
}

/** Whether the row under "Quarter ended | Year to date | Inception to date" has their days, and nothing else. */
const hasDaysOf = ({ cells: upper }: RowLook, { cells: lower }: RowLook): boolean => {
  const lengths = new Set(upper.filter(saysHowLong).map(({ column }) => column));
  return (
    lengths.size > 1 &&
    lower.every(({ column, heading }) => lengths.has(column) && dayOf(heading) !== null)
  );
};

/**
 * Whether the one word on the row under some headings is of the rows behind it: "Budget" or "At
 * entry" where the names begin. A unit there is of every amount.
 */
function isOverRows({ columns }: Header, { cells: [only, another] }: RowLook): boolean {
  if (only === undefined || another !== undefined) return false;
  const { text, flags, unit, currency } = only.heading;
  const isFirst = only.column <= (columns[0]?.column ?? 0);
  const saysWhich = flags.size > 0 || isPlanned(text) || isActual(text);
  return isFirst && saysWhich && (unit ?? currency) === null;
}

/**
 * Whether the row under some headings has the same words again under each of several names, and
 * nothing under the headings beside those: "Allocation | %" under two clients, blank under "Deal".
 */
function isUnderNames(sheet: Sheet, upper: number, { cells }: RowLook): boolean {
  const row = sheet.row(upper);
  const under = new Map(cells.map(({ column, heading }) => [column, heading]));
  if (!startsAgain(sheet, upper, under)) return false;
  const first = sheet.filled(upper).filter((column) => !isFilled(row[column + 1]));
  const words = new Set(first.flatMap((column) => under.get(column)?.key ?? []));
  // "Total" can have one column alone, with the word that the first of each name has.
  return cells.every(({ column, heading }) => !isFilled(row[column]) || words.has(heading.key));
}

/** The headings that stand on or around one row, at their fullest. */
function headerAt(sheet: Sheet, row: number, look: RowLook): Header {
  const single: Header = {
    top: row,
    bottom: row,
    columns: look.cells.map(({ column, heading }) => ({ column, heading, row })),
    score: look.score,
    facts: isFacts(look, sheet.row(row)),
  };
  if (single.facts) return single;
  let two = single;
  if (row > 0 && groupsColumns(sheet, row - 1, look, single)) two = paired(sheet, row - 1, row);
  const header = withRowAbove(sheet, two);
  const below = sheet.look(row + 1);
  if (below === null || isFacts(below, sheet.row(row + 1)) || yearsAreAmounts(below, single))
    return header;
  if (
    areOneDate(look, below) ||
    goesOnUnderDates(look, below) ||
    hasDaysOf(look, below) ||
    isUnderNames(sheet, row, below)
  )
    return withRowAbove(sheet, paired(sheet, row, row + 1));
  if (isOverRows(header, below)) return header;
  if (below.cells.every(saysOnlyHow))
    return isGroupHeading(sheet, row + 1) ? header : withRowBelow(sheet, header, row + 1);
  const stacked = paired(sheet, row, row + 1);
  // Two rows of words are one heading only when together they say more than either does alone.
  const better = stacked.score > two.score && stacked.score > below.score;
  return better && isHeadings(below) ? withRowAbove(sheet, stacked) : header;
}

/** How many cells under the first heading of a table are looked at for what they hold. */
const CELLS_UNDER_A_CORNER = 20;
/** Whether the cells under a heading are words, or can be days as well as those of a ledger are. */
function isOverWords(
  sheet: Sheet,
  column: number,
  from: number,
  until: number,
  canBeDays: boolean,
): boolean {
  let [words, others] = [0, 0];
  for (let row = from; row < until && words + others < CELLS_UNDER_A_CORNER; row += 1) {
    const cell = sheet.row(row)[column];
    if (!isFilled(cell) || sheet.filled(row).length < 2) continue;
    const isDate = cell.kind === 'date' || dayOf(sheet.read(cell.text).heading) !== null;
    if (isDate ? canBeDays : cell.kind === 'text' && !isFigure(cell)) words += 1;
    else others += 1;
  }
  return words > others;
}

/** Whether a column says what the figures beside it are called, and has no names. */
function namesFigures(sheet: Sheet, column: number, from: number, until: number): boolean {
  let [figures, names] = [0, 0];
  for (let row = from; row < until && figures + names < CELLS_UNDER_A_CORNER; row += 1) {
    const cell = sheet.row(row)[column];
    if (cell?.kind !== 'text' || sheet.filled(row).length < 2) continue;
    if (sheet.read(cell.text).known === null) names += 1;
    else figures += 1;
  }
  return figures > 0 && figures >= names;
}

/** The rows looked at for the closings of a vehicle, of which there are few, however long a sheet is. */
const ROWS_OF_CLOSINGS = 40;

/**
 * A header whose first heading is none, but a name or a day said of the rows under it: "Sample
 * Beach Co-Invest I | Cost | FMV". That is a title, and the names under it have no heading.
 */
function withCorner(sheet: Sheet, header: Header, until: number): Header {
  const [first, ...others] = header.columns;
  if (header.facts || header.corner !== undefined || first === undefined || others.length === 0)
    return header;
  const { row, column } = first;
  const text = sheet.row(row)[column]?.text ?? '';
  // The words of two rows put together are a heading, whatever each of them is.
  if (first.heading.text !== sheet.read(text).heading.text) return header;
  const isUnit =
    header.aside === undefined &&
    isUnitAlone(first.heading) &&
    !namesFigures(sheet, column, header.bottom + 1, until);
  const under = sheet.grid.rows
    .slice(header.bottom + 1, Math.min(until, header.bottom + 1 + ROWS_OF_CLOSINGS))
    .map((cells) => cells[column]?.text.trim() ?? '')
    .filter((one) => one !== '');
  const said = isUnit ? 'surely' : saidOfRows(text, under);
  const canBeDays = dayOf(first.heading) === null;
  if (said === null || !isOverWords(sheet, column, header.bottom + 1, until, canBeDays))
    return header;
  if (said === 'perhaps') return { ...header, open: { row, column } };
  return {
    ...header,
    ...(isUnit ? { aside: { row, column } } : { corner: { row, column } }),
    columns: [{ ...first, heading: NO_HEADING }, ...others],
  };
}

/** Whether a line of units is of the first rows alone, as another like it stands over later ones. */
function isGroupHeading(sheet: Sheet, row: number): boolean {
  const [only, another] = sheet.filled(row);
  if (only === undefined || another !== undefined) return false;
  for (let below = row + 1; below < sheet.grid.rows.length; below += 1) {
    const cell = sheet.row(below)[only];
    if (cell?.kind !== 'text' || sheet.filled(below).length > 1) continue;
    if (saysOnlyHow({ column: only, ...sheet.read(cell.text) })) return true;
  }
  return false;
}

/**
 * The column of the cell on a line of units that is said of every amount: the one under the
 * names, or the only one where no other heading has a unit of its own; or null.
 */
function asideIn({ columns }: Header, cells: readonly HeadingCell[]): number | null {
  const first = columns[0]?.column ?? 0;
  const isUnit = ({ unit, currency }: Heading): boolean => (unit ?? currency) !== null;
  const isLone = cells.length === 1 && !columns.some(({ heading }) => isUnit(heading));
  const found = cells.find(
    ({ column, heading }) =>
      column <= first || (isLone && isUnit(heading) && !heading.percent && !heading.multiple),
  );
  return found?.column ?? null;
}

/** A header with a row of units under it: "($000s)" on a line of its own. */
function withRowBelow(sheet: Sheet, header: Header, row: number): Header {
  const aside = asideIn(header, sheet.look(row)?.cells ?? []);
  const columns = header.columns.map(({ column, heading, row: at }) => {
    const cell = sheet.row(row)[column];
    if (!isFilled(cell) || column === aside) return { column, heading, row: at };
    const under = sheet.read(cell.text).heading;
    const both: Heading = {
      ...heading,
      text: `${heading.text} ${under.text}`,
      unit: under.unit ?? heading.unit,
      currency: under.currency ?? heading.currency,
      percent: under.percent || heading.percent,
      multiple: under.multiple || heading.multiple,
      flags: new Set([...heading.flags, ...under.flags]),
    };
    return { column, heading: both, row: at };
  });
  return {
    ...header,
    bottom: row,
    columns,
    aside: aside === null ? undefined : { row, column: aside },
  };
}

/** A row under a table's headings that belongs to it: more than one cell, or the one of a list. */
const isData = (sheet: Sheet, row: number, single: boolean): boolean =>
  sheet.filled(row).length >= (single ? 1 : 2);

/** Every row of headings on a sheet that has rows of its own under it, top to bottom. */
function headersOf(sheet: Sheet): Header[] {
  const count = sheet.grid.rows.length;
  const found: Header[] = [];
  let looked = 0;
  let apart = true;
  for (let row = 0; row < count; row += 1) {
    const filled = sheet.filled(row).length;
    if (filled < 2) {
      // A blank row or a lone title: what follows may be another table.
      apart = true;
      continue;
    }
    looked += 1;
    const last = found.at(-1);
    const isApart = apart;
    const could = looked <= ROWS_LOOKED_AT_WHOLE || apart || repeatsFirst(sheet, row, last);
    apart = false;
    if (!could) continue;
    const look = sheet.look(row);
    if (look === null || !isHeadings(look)) continue;
    // Past a blank row or a title another table can begin with its years; a name before them is a row.
    const goesOn = last !== undefined && (!isApart || beginsWithName(look));
    if (goesOn && yearsAreAmounts(look, last)) continue;
    if (last !== undefined && !isApart && isRecordOf(look, last)) continue;
    const header = headerAt(sheet, row, look);
    if (last !== undefined && header.top <= last.bottom) {
      // The same rows seen again from the row below: the fuller reading stays.
      const isDeeper = header.top <= last.top && header.bottom - header.top > 1;
      if (isDeeper || header.score > last.score) found[found.length - 1] = header;
    } else found.push(header);
    row = Math.max(row, header.bottom);
  }
  const headers = withRows(sheet, found);
  return headers.map((header, i) => withCorner(sheet, header, headers[i + 1]?.top ?? count));
}

/** The headings that have rows under them. A row that only looks like headings gives way to the real ones. */
function withRows(sheet: Sheet, found: readonly Header[]): Header[] {
  const kept: Header[] = [];
  for (const header of [...found].reverse()) {
    const next = kept[0];
    const until = next?.top ?? sheet.grid.rows.length;
    const enough = header.facts ? 2 : 1;
    let rows = 0;
    for (let row = header.bottom + 1; row < until && rows < enough; row += 1)
      if (isData(sheet, row, header.columns.length === 1)) rows += 1;
    if (rows >= enough) kept.unshift(header);
    // Right above other headings: the two are one table, and the row that says more heads it.
    else if (next !== undefined && header.score >= next.score) kept[0] = header;
  }
  return kept;
}

/** Whether a row starts as the last headings do, as it does where a printed page repeats them. */
function repeatsFirst(sheet: Sheet, row: number, header: Header | undefined): boolean {
  const first = header?.columns[0];
  if (header === undefined || first === undefined) return false;
  return sheet.row(row)[first.column]?.text === sheet.row(header.bottom)[first.column]?.text;
}

/** The rows looked through for a list whose one heading is all there is to go by. */
const ROWS_OF_A_LIST_HEAD = 30;
/** How many lines can stand between the title of such a list and its heading: a day, a count. */
const LINES_UNDER_A_TITLE = 3;

/** Whether a row is a title over a row of names with figures under them: "NAV at 9/30/2026" over two vehicles. */
function isOverNames(sheet: Sheet, row: number): boolean {
  const next = (after: number): number => {
    let at = after + 1;
    while (at < sheet.grid.rows.length && sheet.filled(at).length === 0) at += 1;
    return at;
  };
  const names = next(row);
  const over = sheet.filled(names);
  if (sheet.filled(row).length > 1 || over.length < 2) return false;
  const [cells, figures] = [sheet.row(names), sheet.row(next(names))];
  return (
    over.every((column) => cells[column]?.kind === 'text') &&
    over.some((column) => {
      const cell = figures[column];
      return cell !== undefined && isFigure(cell);
    })
  );
}

/** The heading of a list of one known column ("Client name"), past the list's own title. */
function lonelyHeader(sheet: Sheet): Header | null {
  let header: Header | null = null;
  let under = 0;
  const count = Math.min(sheet.grid.rows.length, ROWS_OF_A_LIST_HEAD);
  for (let row = 0; row < count && under <= LINES_UNDER_A_TITLE; row += 1) {
    if (sheet.filled(row).length === 0) continue;
    const look = sheet.look(row);
    const known = look?.cells.some((cell) => cell.known === 'certain') === true;
    const next: Header | null =
      look !== null && known && !isFacts(look, sheet.row(row)) && !isOverNames(sheet, row)
        ? withCorner(sheet, headerAt(sheet, row, look), sheet.grid.rows.length)
        : null;
    // The same words again head the next block, and are not the list's own under its title.
    if (next !== null && (header === null || !sameHeadings(sheet, header, next))) {
      header = next;
      under = 0;
    } else if (header !== null) under += 1;
  }
  return under > 0 ? header : null;
}

/** Whether the one word of such a heading stands over a label that has a figure beside it. */
function isOverLabels(sheet: Sheet, { bottom, columns: [only, another] }: Header): boolean {
  if (only === undefined || another !== undefined) return false;
  let row = bottom + 1;
  while (row < sheet.grid.rows.length && sheet.filled(row).length === 0) row += 1;
  const cells = sheet.row(row);
  return cells[only.column]?.kind === 'text' && cells.some(isFigure);
}

const textAt = (sheet: Sheet, place: Place | undefined): string =>
  place === undefined ? '' : (sheet.row(place.row)[place.column]?.text.trim() ?? '');
/** The words about its rows that a header begins with, surely or perhaps. */
const ownWords = ({ corner, open }: Header): Place | undefined => corner ?? open;

/**
 * Whether two rows of headings are the same, with what is said of all under them. The words that
 * each block has about its own rows can differ, in the place of the first heading too.
 */
function sameHeadings(sheet: Sheet, a: Header, b: Header): boolean {
  const isOwn = ({ open, corner }: Header): boolean => (open ?? corner) !== undefined;
  // "Company" and then a name are the same column; "Company" and then an unknown word may not be.
  const canDiffer = isOwn(a) ? isOwn(b) : b.corner?.row === b.bottom && a.open === undefined;
  return (
    textAt(sheet, a.aside) === textAt(sheet, b.aside) &&
    a.columns.length === b.columns.length &&
    a.columns.every(({ column, heading }, i) => {
      const other = b.columns[i];
      return (
        other?.column === column && (other.heading.text === heading.text || (i === 0 && canDiffer))
      );
    })
  );
}

/** Where a table's part of the sheet starts: with the title and facts right above its headings. */
function startOf(sheet: Sheet, header: Header, floor: number): number {
  let start = header.top;
  let row = header.top - 1;
  if (row > floor && sheet.filled(row).length === 0) row -= 1;
  while (row > floor) {
    const filled = sheet.filled(row).length;
    const look = filled === 0 ? null : sheet.look(row);
    if (look === null || (filled > 1 && !isFacts(look, sheet.row(row)))) break;
    start = row;
    row -= 1;
  }
  return start;
}

/** One past the last row with anything in it. */
function endOf(sheet: Sheet, from: number, to: number): number {
  let end = to;
  while (end > from && sheet.filled(end - 1).length === 0) end -= 1;
  return end;
}

/** The columns of a table: every one with a heading, and every one with cells and none. */
function columnsOf(sheet: Sheet, header: Header, end: number): TableColumn[] {
  const named = new Map(header.columns.map((column) => [column.column, column]));
  let width = 0;
  const used = new Set<number>();
  for (let row = header.bottom + 1; row < end; row += 1) {
    const cells = sheet.row(row);
    for (let column = 0; column < cells.length; column += 1)
      if (isFilled(cells[column])) used.add(column);
    width = Math.max(width, cells.length);
  }
  const columns: TableColumn[] = [];
  for (
    let index = 0;
    index < Math.max(width, (header.columns.at(-1)?.column ?? 0) + 1);
    index += 1
  ) {
    const own = named.get(index);
    if (own === undefined && !used.has(index)) continue;
    columns.push({
      index,
      letter: columnLetters(index),
      heading: own?.heading ?? readHeading(''),
      cell: cellReference({ row: own?.row ?? header.bottom, column: index }),
    });
  }
  return columns;
}

/** The rows that say the headings of a table again, and the lines that such rows begin with. */
interface Again {
  repeats: Set<number>;
  lines: Map<number, number>;
}

function tableOf(sheet: Sheet, header: Header, top: number, to: number, again: Again): GridTable {
  const end = endOf(sheet, header.bottom + 1, to);
  const { repeats, lines } = again;
  const own = ownWords(header);
  // Where later blocks begin with words of their own, the first one's are said of its rows alone.
  const isFirstOfMany = own !== undefined && [...lines].some(([, column]) => column === own.column);
  const columns = columnsOf(sheet, header, end);
  return {
    name: sheet.grid.name,
    grid: sheet.grid,
    top,
    headerTop: header.top,
    header: header.bottom,
    corner: isFirstOfMany ? undefined : header.corner,
    lines:
      lines.size === 0
        ? undefined
        : new Map([...(isFirstOfMany ? [[own.row, own.column] as const] : []), ...lines]),
    aside: header.aside,
    columns:
      isFirstOfMany && header.open !== undefined
        ? columns.map((one) => (one.index === own.column ? { ...one, heading: NO_HEADING } : one))
        : columns,
    end,
    repeats,
  };
}

/** Adds the headings of a later block to the table of the first one. */
function addAgain(sheet: Sheet, first: Header, next: Header, { repeats, lines }: Again): void {
  const before = [...lines].at(-1);
  const last = before === undefined ? ownWords(first) : { row: before[0], column: before[1] };
  for (let row = next.top; row <= next.bottom; row += 1) repeats.add(row);
  const own = ownWords(next);
  if (own !== undefined && textAt(sheet, own) !== textAt(sheet, last))
    lines.set(own.row, own.column);
  // A row over the first headings that comes again too, "June 30, 2026 | Our share", with a day of its own.
  for (let up = 1; up <= first.top; up += 1) {
    const [above, row] = [first.top - up, next.top - up];
    const [own = [], here = []] = [sheet.filled(above), sheet.filled(row)];
    const [begins, ...others] = here;
    if (begins === undefined || others.length === 0 || own.join() !== here.join()) return;
    const isSame = (column: number): boolean =>
      textAt(sheet, { row, column }) === textAt(sheet, { row: above, column });
    if (!others.every(isSame)) return;
    repeats.add(row);
    if (!isSame(begins)) lines.set(row, begins);
  }
}

/** The tables of a sheet, top to bottom; none when no row of headings is found on it. */
export function tablesOf(grid: BookGrid): GridTable[] {
  const sheet = new Sheet(grid);
  const headers = headersOf(sheet);
  if (headers.length === 0) {
    const lonely = lonelyHeader(sheet);
    if (lonely === null) return [];
    const table = tableOf(sheet, lonely, 0, grid.rows.length, blocksUnder(sheet, lonely));
    return [isOverLabels(sheet, lonely) ? { ...table, isLonely: true } : table];
  }
  const tables: { header: Header; top: number; again: Again }[] = [];
  for (const header of headers) {
    const last = tables.at(-1);
    if (last !== undefined && sameHeadings(sheet, last.header, header)) {
      addAgain(sheet, last.header, header, last.again);
      continue;
    }
    const top = last === undefined ? 0 : startOf(sheet, header, last.header.bottom);
    tables.push({ header, top, again: { repeats: new Set(), lines: new Map() } });
  }
  return tables.map(({ header, top, again }, i) => {
    const table = tableOf(sheet, header, top, tables[i + 1]?.top ?? grid.rows.length, again);
    return i === 0 ? table : { ...table, name: `${grid.name}, from row ${top + 1}` };
  });
}

/** One row as headings, whatever its cells look like. */
function plainHeader(sheet: Sheet, row: number): Header {
  const columns = sheet.filled(row).map((column) => ({
    column,
    heading: sheet.read(sheet.row(row)[column]?.text ?? '').heading,
    row,
  }));
  return { top: row, bottom: row, columns, score: 0, facts: false };
}

/** The rows under headings that only say them again, as each printed page does. */
function headingsAgain(sheet: Sheet, { top, bottom }: Header): Set<number> {
  const wordsOf = (row: number): string[] =>
    sheet.row(row).map(({ text }) => text.trim().replace(/\s+/g, ' ').toLowerCase());
  const headings: string[][] = [];
  for (let row = top; row <= bottom; row += 1) headings.push(wordsOf(row));
  const again = new Set<number>();
  for (let row = bottom + 1; row < sheet.grid.rows.length; row += 1) {
    const filled = sheet.filled(row);
    // One word alone is a name as well as a heading, unless it is all the headings there are.
    if (filled.length < Math.min(2, sheet.filled(bottom).length) || filled.length === 0) continue;
    const words = wordsOf(row);
    if (headings.some((own) => filled.every((column) => own[column] === words[column])))
      again.add(row);
  }
  return again;
}

/** The rows under headings that say them again, also with other words about the rows before them. */
function blocksUnder(sheet: Sheet, header: Header): Again {
  const again: Again = { repeats: headingsAgain(sheet, header), lines: new Map() };
  const at = ownWords(header) ?? header.columns[0];
  if (at === undefined) return again;
  const own = sheet.filled(at.row);
  const count = sheet.grid.rows.length;
  let last = textAt(sheet, at);
  for (let row = header.bottom + 1; row < count; row += 1) {
    if (again.repeats.has(row) || sheet.filled(row).join() !== own.join()) continue;
    const isSame = (column: number): boolean =>
      textAt(sheet, { row, column }) === textAt(sheet, { row: at.row, column });
    if (own.length < 2 || !own.every((column) => column === at.column || isSame(column))) continue;
    const text = textAt(sheet, { row, column: at.column });
    const said = saidOfRows(text);
    if (said === null || (said === 'perhaps' && ownWords(header) === undefined)) continue;
    again.repeats.add(row);
    if (text !== last) again.lines.set(row, at.column);
    last = text;
  }
  return again;
}

/** The table with its headings on one row for certain (zero-based), and all that is under it. */
export function plainTable(grid: BookGrid, row: number): GridTable {
  const sheet = new Sheet(grid);
  const header = plainHeader(sheet, row);
  const again = { repeats: headingsAgain(sheet, header), lines: new Map<number, number>() };
  return tableOf(sheet, header, 0, grid.rows.length, again);
}

/**
 * The table of a sheet whose rows begin on one (zero-based) and have one column of amounts. Words
 * right over the amounts and nothing beside them are their heading; else no row is a heading. Only
 * how long the amounts run can stand higher, with the name of whose they are under it.
 */
export function tableFrom(grid: BookGrid, first: number, amounts: number): GridTable {
  const sheet = new Sheet(grid);
  const isOver = (row: number): boolean => {
    const [only, another] = sheet.filled(row);
    return only === amounts && another === undefined;
  };
  let row = first - 1;
  if (row > 0 && sheet.filled(row).length === 0) row -= 1;
  let header: Header = { top: first, bottom: first - 1, columns: [], score: 0, facts: false };
  if (isOver(row)) {
    header = { ...plainHeader(sheet, row), bottom: first - 1 };
    if (row > 0 && isOver(row - 1)) header = joined(sheet, row - 1, header);
  } else
    for (let over = row - 1; over >= 0 && header.columns.length === 0; over -= 1) {
      const { columns } = plainHeader(sheet, over);
      if (isOver(over) && columns.every(({ heading }) => coversOf(heading)?.isSure === true))
        header = { ...header, columns };
    }
  return tableOf(sheet, header, 0, grid.rows.length, { repeats: new Set(), lines: new Map() });
}

/**
 * The table whose headings stand on the row a person named (zero-based), in the part of the
 * sheet from `top` to `end`. Its headings are two rows deep only where they plainly are.
 */
export function tableUnder(grid: BookGrid, row: number, top: number, end: number): GridTable {
  const sheet = new Sheet(grid);
  const look = sheet.look(row);
  const plain = plainHeader(sheet, row);
  const found = look === null ? plain : headerAt(sheet, row, look);
  // Whatever is found around it, the row the person named is one of the headings.
  const header = withCorner(
    sheet,
    found.top <= row && row <= found.bottom ? found : plain,
    Math.max(end, row + 1),
  );
  return tableOf(
    sheet,
    header,
    Math.min(top, header.top),
    Math.max(end, header.bottom + 1),
    blocksUnder(sheet, header),
  );
}
