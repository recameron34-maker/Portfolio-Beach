import { cellReference, parseCellReference } from '@pb/xlsx';
import type { FigureRows, Group, Line } from './figure-rows.js';
import { isOfAYear } from './figures.js';
import { readHeading } from './headings.js';
import type { Heading } from './headings.js';
import type { BookCell } from './reading.js';
import { spans } from './say.js';
import { IN_THE_HEADINGS } from './table.js';
import type { GridTable, Place, SaidOver, TableColumn } from './table.js';
import { inTime, isKnownBalance } from './times.js';
import type { ValueColumn } from './times.js';
import { isGap, isUnplaced } from './values.js';

/*
 * Figures that have a row each, put side by side (decision 0041, D7): one row for each
 * investment and date, one column for each figure. From there on the sheet is read like any
 * other, and every row and cell of it is still called what it is on the sheet.
 */

/** The figures of one investment at one date. */
export interface Unit {
  /** Where each cell stands on the sheet, by its column in the table that is put together. */
  places: ReadonlyMap<number, Place>;
  /** The date as it is read and as the sheet says it, and whether that is a year or twelve months. */
  day: { cell: BookCell; says: string; ofAYear: boolean } | null;
  /** The name over its rows, or in the heading over its figures. */
  name: string | null;
  /** What the name over its rows is said to be of: "Vehicle". */
  label: string | null;
  /** Nothing says whether that name is one of an investment or of a part of it. */
  isOpen: boolean;
  /** What that name, or a line under it, says of the currency. */
  currency: SaidOver<string> | null;
  /** The column of the sheet its figures stand in. */
  value: TableColumn;
}

/** The columns of the table that is put together. */
export interface Unfolding {
  /** Names that stand over groups of rows, or in the headings over the figures. */
  names: TableColumn | null;
  /** Columns of the sheet that say something of a whole record, by the column they are there. */
  kept: ReadonlyMap<TableColumn, TableColumn>;
  day: TableColumn | null;
  figures: readonly TableColumn[];
}

/** What is read of a column that runs for a time of its own, by row, zero-based. */
export interface InTimes {
  read: Set<number>;
  /** What moved in it and is not kept for that time, with the reason. */
  left: Map<number, string>;
}

/** A balance that two columns of one record give, each in its own way. */
export interface Unlike {
  row: number;
  text: string;
  read: Place;
  other: Place;
}

export interface Unfolded extends Unfolding {
  /** The rows of the sheet each figure is on, zero-based, by its column in the table. */
  rowsOf: ReadonlyMap<number, readonly number[]>;
  times: ReadonlyMap<TableColumn, InTimes>;
  unlike: readonly Unlike[];
  /** Columns of the sheet that say something else of each figure of one record. */
  varying: ReadonlySet<TableColumn>;
  units: readonly Unit[];
  /** The table of some columns and some units; a unit without a figure in them has no row. */
  tableOf: (columns: readonly TableColumn[], units: readonly Unit[]) => GridTable;
}

const EMPTY: BookCell = { text: '', kind: 'empty', percent: false };
/** Where the names over groups stand in the table. */
const NAMES_AT = 0;

/** Some rows, zero-based, as a sentence calls them: "row 5", "rows 5 to 7". */
const rowsOf = (rows: readonly number[]): string =>
  `${rows.length === 1 ? 'row' : 'rows'} ${spans(rows.map((row) => row + 1))}`;

/** Whether a cell holds a figure, or something in its place: not empty, not a dash. */
export const isValue = (cell: BookCell | undefined): boolean =>
  cell !== undefined && cell.kind !== 'empty' && !(cell.kind === 'text' && isGap(cell.text));

interface Building {
  group: Group;
  value: ValueColumn;
  day: { cell: BookCell; says: string; at: Place; ofAYear: boolean; ofLine?: true } | null;
  figures: Map<number, Place>;
  /** What the columns beside its figures say of it, by their index on the sheet. */
  says: Map<number, Place>;
  currency: SaidOver<string> | null;
}

interface Own {
  unit: Building;
  at: Place;
  value: ValueColumn;
  /** The name of its figure, with what the time of its column says of it. */
  heading: Heading;
}

/** A column of the table that is put together, for one figure. */
interface Figure {
  heading: Heading;
  /** The heading over its amounts, where that names their currency and its own name does not. */
  currencyCell: string | undefined;
  index: number;
  rows: Set<number>;
}

/** The name of a figure with what the heading over its amounts adds: "Q3 2026 ($mm)". */
function measured(
  figure: Heading,
  { unit, currency }: Pick<Heading, 'unit' | 'currency'>,
): Heading {
  if (unit === null && currency === null) return figure;
  return { ...figure, unit: figure.unit ?? unit, currency: figure.currency ?? currency };
}

class Unfolder {
  private readonly units = new Map<string, Building>();
  private readonly figures = new Map<string, Figure>();
  private readonly varying = new Set<TableColumn>();
  private readonly times = new Map<TableColumn, InTimes>();
  private readonly unlike: Unlike[] = [];
  /** The names, the columns kept and the date come before the figures. */
  private readonly firstFigure: number;

  constructor(
    private readonly table: GridTable,
    private readonly rows: FigureRows,
  ) {
    this.firstFigure = rows.who.length + rows.others.length + 2;
    this.gather();
  }

  private cellOf({ row, column }: Place): BookCell | undefined {
    const cell = this.table.grid.rows[row]?.[column];
    return cell?.kind === 'empty' ? undefined : cell;
  }
  private placeOfHeading({ cell, index }: TableColumn): Place {
    return parseCellReference(cell) ?? { row: this.table.header, column: index };
  }

  /** The date of a figure: in the heading over it, in the date column on its row, or on a line over it. */
  private dayOf(
    { dated: column }: ValueColumn,
    onRow: Place | null,
    { day }: Line,
  ): Building['day'] {
    const { period, text } = column.heading;
    if (period !== null) {
      // One whose year is asked for is what the heading says, and no day yet.
      const cell: BookCell = isUnplaced(period)
        ? { text, kind: 'text', percent: false }
        : { text: period, kind: 'date', percent: false };
      return { cell, says: text, at: this.placeOfHeading(column), ofAYear: isOfAYear(text) };
    }
    const cell = onRow === null ? undefined : this.cellOf(onRow);
    if (onRow !== null && cell !== undefined)
      return { cell, says: cell.text, at: onRow, ofAYear: isOfAYear(cell.text) };
    if (day === null) return null;
    const own: BookCell =
      day.day === null
        ? { text: day.text, kind: 'text', percent: false }
        : { text: day.day, kind: 'date', percent: false };
    return { cell: own, says: day.text, at: day.at, ofAYear: day.ofAYear, ofLine: true };
  }

  /** Puts every figure with its investment and its date, and in the column of its name. */
  private gather(): void {
    const { values, day: dayColumn, lines } = this.rows;
    let onRow: Place | null = null;
    let last: Group | null = null;
    for (const line of lines) {
      const { row, group } = line;
      // A date given once stands for the rows under it, up to the next investment.
      const at = dayColumn === undefined ? null : { row, column: dayColumn.index };
      if (at !== null && this.cellOf(at) !== undefined) onRow = at;
      else if (group.key !== last?.key) onRow = null;
      last = group;
      const own: Own[] = [];
      for (const value of values) {
        const place = { row, column: value.column.index };
        if (this.cellOf(place) === undefined) continue;
        const unit = this.unitOf(group, value, this.dayOf(value, onRow, line), row);
        own.push({ unit, at: place, value, heading: line.heading });
      }
      this.file(line, this.inTimes(line, own));
    }
  }

  /**
   * The cells of a line that are read. Of columns that run for other times, what moved is of the
   * one the record keeps it for, and a balance of the first that has it.
   */
  private inTimes({ row, heading }: Line, own: readonly Own[]): Own[] {
    const first = new Map<Building, Own>();
    const order = { period: 0, year: 0, 'to date': 1, other: 2 };
    const rank = ({ value: { time } }: Own): number => (time === null ? 0 : order[time.is]);
    return [...own]
      .sort((a, b) => rank(a) - rank(b))
      .flatMap((one) => {
        const { time, column } = one.value;
        if (time === null) return [one];
        const said = this.times.get(column) ?? { read: new Set(), left: new Map() };
        this.times.set(column, said);
        const moved = inTime(heading, time);
        if (moved !== null && 'reason' in moved) {
          said.left.set(row, moved.reason);
          return [];
        }
        const read = moved === null ? first.get(one.unit) : undefined;
        if (read === undefined) {
          said.read.add(row);
          if (moved === null) first.set(one.unit, one);
          return [{ ...one, heading: moved?.heading ?? heading }];
        }
        if (isKnownBalance(heading) && this.cellOf(read.at)?.text !== this.cellOf(one.at)?.text)
          this.unlike.push({ row, text: heading.text, read: read.at, other: one.at });
        return [];
      });
  }

  private unitOf(group: Group, value: ValueColumn, day: Building['day'], row: number): Building {
    // Columns that run for other times are of one record.
    const of = value.time === null ? value.column.index : `of ${value.name ?? 'all'}`;
    const key = [group.key, of, day?.cell.text ?? ''].join('\n');
    let unit = this.units.get(key);
    if (unit === undefined) {
      unit = { group, value, day, figures: new Map(), says: new Map(), currency: null };
      this.units.set(key, unit);
      // A name written again on the first row of a record is the one that stands beside it.
      for (const { index: column } of this.rows.who)
        if (this.cellOf({ row, column }) !== undefined) unit.says.set(column, { row, column });
    }
    for (const column of this.rows.others) {
      const here = { row, column: column.index };
      const said = unit.says.get(column.index);
      if (this.cellOf(here) === undefined) continue;
      if (said === undefined) unit.says.set(column.index, here);
      else if (this.cellOf(said)?.text !== this.cellOf(here)?.text) this.varying.add(column);
    }
    return unit;
  }

  /** A figure given twice for one date has a column for each time, so that one is chosen and said. */
  private file({ row, over }: Line, own: readonly Own[]): void {
    const bySize = new Map<
      string,
      { heading: Heading; currencyCell: string | undefined; own: Own[] }
    >();
    for (const one of own) {
      const { unit, value, heading } = one;
      const { unit: size = null, currency = null, noCurrency = null } = over?.said ?? {};
      if (over !== null && (currency ?? noCurrency) !== null)
        unit.currency ??= { named: currency, words: over.words, cell: cellReference(over.at) };
      // Another currency than the one over the first of its figures is that of this one alone.
      const own = currency === unit.currency?.named ? null : currency;
      const headed = measured(heading, value.column.heading);
      const read = measured(headed, { unit: size, currency: own });
      const key = [read.key, read.unit ?? '', read.currency ?? ''].join('\n');
      const isOverAmounts = heading.currency === null && headed.currency !== null;
      const currencyCell = isOverAmounts ? value.column.cell : undefined;
      const some = bySize.get(key) ?? { heading: read, currencyCell, own: [] };
      bySize.set(key, some);
      some.own.push(one);
    }
    for (const [size, some] of bySize) {
      for (let time = 0; ; time += 1) {
        const key = `${size}\n${time}`;
        const figure = this.figures.get(key) ?? {
          heading: some.heading,
          currencyCell: some.currencyCell,
          index: this.firstFigure + this.figures.size,
          rows: new Set<number>(),
        };
        if (some.own.some(({ unit }) => unit.figures.has(figure.index))) continue;
        this.figures.set(key, figure);
        figure.rows.add(row);
        for (const { unit, at } of some.own) unit.figures.set(figure.index, at);
        break;
      }
    }
  }

  /* ---- The columns ---- */

  private filledIn({ index }: TableColumn): number {
    const { header, end, repeats } = this.table;
    let count = 0;
    for (let row = header + 1; row < end; row += 1)
      if (!repeats.has(row) && this.cellOf({ row, column: index }) !== undefined) count += 1;
    return count;
  }

  private columns(units: readonly Building[]): Unfolding {
    const { values, who, others, day, label } = this.rows;
    const over = units.find(({ group }) => group.over !== null)?.group.over;
    const headed = values.find(({ name }) => name !== null);
    const nameless = { index: NAMES_AT, letter: '', heading: readHeading('') };
    const names: TableColumn | null =
      over !== undefined && over !== null
        ? { ...nameless, cell: cellReference(over.at), place: 'the name over each group of rows' }
        : headed === undefined
          ? null
          : { ...nameless, cell: headed.column.cell, place: 'the name in each heading' };
    const kept = new Map(
      [...who, ...others.filter((column) => !this.varying.has(column))].map((column, i) => [
        column,
        { ...column, index: i + 1, holds: this.filledIn(column) },
      ]),
    );
    const index = this.firstFigure - 1;
    const [first] = values;
    const isDated = first !== undefined && units.some((unit) => unit.day !== null);
    const byLines = units.flatMap(({ day: of }) => (of?.ofLine === true ? [of.at] : []));
    const [line] = byLines;
    const dated: TableColumn | null =
      day !== undefined
        ? { ...day, index }
        : isDated
          ? {
              index,
              letter: '',
              heading: readHeading('Period end'),
              cell: line === undefined ? first.column.cell : cellReference(line),
              place: line === undefined ? IN_THE_HEADINGS : rowsOf(byLines.map(({ row }) => row)),
            }
          : null;
    const figures = [...this.figures.values()].map((figure): TableColumn => {
      const rows = [...figure.rows];
      return {
        index: figure.index,
        letter: '',
        heading: figure.heading,
        cell: cellReference({ row: rows[0] ?? 0, column: label.index }),
        place: rowsOf(rows),
        ...(figure.currencyCell === undefined ? {} : { currencyCell: figure.currencyCell }),
      };
    });
    return { names, kept, day: dated, figures };
  }

  run(): Unfolded {
    const building = [...this.units.values()];
    const columns = this.columns(building);
    const { firstFigure, table, rows } = this;
    const units = building.map(({ group, value, day, figures, says, currency }): Unit => {
      const places = new Map<number, Place>();
      if (group.over !== null) places.set(NAMES_AT, group.over.at);
      else if (value.name !== null) places.set(NAMES_AT, this.placeOfHeading(value.column));
      for (const [{ index }, own] of columns.kept) {
        const at = says.get(index) ?? group.who.get(index);
        if (at !== undefined) places.set(own.index, at);
      }
      if (day !== null) places.set(firstFigure - 1, day.at);
      for (const [index, at] of figures) places.set(index, at);
      const { text: name = value.name, label = null, isOpen = false } = group.over ?? {};
      return { places, day, name, label, isOpen, currency, value: value.column };
    });
    /** Where a column of the table stands on the sheet, for a cell of it that is empty. */
    const standsAt = new Map([...columns.kept].map(([{ index }, own]) => [own.index, index]));
    if (rows.day !== undefined) standsAt.set(firstFigure - 1, rows.day.index);
    return {
      ...columns,
      rowsOf: new Map(
        [...this.figures.values()].map(({ index, rows: on }) => [index, [...on]] as const),
      ),
      varying: this.varying,
      times: this.times,
      unlike: this.unlike,
      units,
      tableOf: (own, some) =>
        sideBySide(table, own, some, {
          firstFigure,
          columnOf: (index) => standsAt.get(index) ?? rows.label.index,
        }),
    };
  }
}

/** The table of some columns and some units, each cell called what it is on the sheet. */
function sideBySide(
  sheet: GridTable,
  columns: readonly TableColumn[],
  units: readonly Unit[],
  at: { firstFigure: number; columnOf: (index: number) => number },
): GridTable {
  const read = new Set(columns.map(({ index }) => index));
  const width = Math.max(0, ...read) + 1;
  // A record stands where its first figure does; one without a figure in these columns has no row.
  const records = units.flatMap((unit) => {
    const rows = [...unit.places].flatMap(([index, { row }]) =>
      index >= at.firstFigure && read.has(index) ? [row] : [],
    );
    return rows.length === 0 ? [] : [{ unit, row: Math.min(...rows) }];
  });
  const cellOf = ({ places, day, name }: Unit, index: number): BookCell => {
    const place = read.has(index) ? places.get(index) : undefined;
    if (place === undefined) return EMPTY;
    if (index === NAMES_AT) return { text: name ?? '', kind: 'text', percent: false };
    if (index === at.firstFigure - 1) return day?.cell ?? EMPTY;
    return sheet.grid.rows[place.row]?.[place.column] ?? EMPTY;
  };
  const rowOf = (record: number): number => records[record - 1]?.row ?? sheet.header;
  return {
    name: sheet.name,
    grid: {
      name: sheet.grid.name,
      rows: [
        [],
        ...records.map(({ unit }) =>
          Array.from({ length: width }, (_, index) => cellOf(unit, index)),
        ),
      ],
    },
    top: 0,
    headerTop: 0,
    header: 0,
    columns: [...columns],
    end: records.length + 1,
    repeats: new Set(),
    origin: {
      row: rowOf,
      cell: (record, index) =>
        records[record - 1]?.unit.places.get(index) ?? {
          row: rowOf(record),
          column: at.columnOf(index),
        },
      currency: (record) => records[record - 1]?.unit.currency ?? null,
    },
  };
}

/** Puts the figures of a sheet with a row for each side by side. */
export const unfold = (table: GridTable, rows: FigureRows): Unfolded =>
  new Unfolder(table, rows).run();
