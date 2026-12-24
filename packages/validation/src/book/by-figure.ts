import { isQuarterEnd } from '@pb/calc';
import type { BookFinding, BookKind, BookSheet } from '@pb/contracts';
import { cellReference } from '@pb/xlsx';
import { areTheirs, namesAcross } from './across.js';
import { caseByYear, isCaseByYear } from './base-cases.js';
import { withDifferences } from './by-group.js';
import { placeOf } from './columns.js';
import { isFundLike, isOurs, isVehicleLike, mostAre } from './contents.js';
import { coversOf } from './covers.js';
import type { Length } from './covers.js';
import { areDaysOfPayments } from './days-of-payments.js';
import type { DayOver } from './days-of-payments.js';
import { GIVES_NAME, figureRows, isSomebody, sentence } from './figure-rows.js';
import type { FigureRows, OverRows } from './figure-rows.js';
import { OVER_A_YEAR, figureOf, isPaid, saysLtm, wordsAround } from './figures.js';
import type { Named, Words } from './figures.js';
import { ONE_QUARTER } from './heading-words.js';
import { isOtherDay, readHeading, wordsBeside } from './headings.js';
import { shortOfAYear } from './how-long.js';
import type { Short } from './how-long.js';
import { bookField } from './kinds.js';
import { fieldOfLabel } from './labels.js';
import type { FileNames } from './names.js';
import { noAccount } from './no-account.js';
import { readOnItsSide } from './on-its-side.js';
import { isPlanByYear } from './plan-by-year.js';
import {
  NO_FIGURE_AT_ALL,
  cellsHeld,
  columnOf,
  noFigures,
  tableNotes,
  whyLeftOut,
} from './read-table.js';
import type { BookCell } from './reading.js';
import { namesAQuarter } from './part-of-a-year.js';
import { recognize } from './recognize.js';
import type { Asked, ColumnUse, Recognition, SheetContext } from './recognize.js';
import { REASONS, rowText } from './rows.js';
import { say, spans, upper } from './say.js';
import { IDENTITY, askNames, dateOver } from './sections.js';
import { factsAround, isSaidIn } from './sheet-facts.js';
import type { Fact, SheetFacts } from './sheet-facts.js';
import { quartersAcross } from './single-quarters.js';
import { areAddedUp, areSumsOfPeriods, byDay, isSoFar, saysOtherwise } from './sums-by-period.js';
import { NOT_EVERY_GROUP, isMoney } from './columns.js';
import type { GridTable, Place, TableColumn } from './table.js';
import { areLinesOfAReturn } from './lines-of-a-return.js';
import { labelOf } from './table-facts.js';
import { wordsOfList } from './terms.js';
import type { Time } from './times.js';
import { hasLineForEachPayment } from './types-by-cells.js';
import { isValue, unfold } from './unfold.js';
import type { Unfolded, Unit } from './unfold.js';
import {
  ENDS_NO_QUARTER,
  answered,
  askMonths,
  movedByPeriod,
  notRead,
  singleQuarters,
  unread,
} from './wide.js';

/*
 * A sheet with a row for each figure (decision 0041, D7): one company's accounts over time, the
 * same for one company after another, an account with a fund, or a long list with the name of the
 * figure in a column. The figures of one investment at one date are put side by side and read
 * like the rows of any other sheet. The entry on the page is of the sheet as the file has it, so
 * every row and column of it is there, read or left out with the reason.
 */

/**
 * What is said of the rows and not of how they are laid out: whose fund it is, that they add the
 * book up. A list of the same rows is told that as well, and an answer has either of them read.
 */
export const SAID_OF_ITS_ROWS: ReadonlySet<string> = new Set([
  'which_kind',
  'held_by_funds',
  'added_up',
]);

/** A sheet read as a table put together from it. */
export interface Turned {
  /** A row for each investment and date, a column for each figure that is read. */
  table: GridTable;
  /** The sheet as the words around it stand, where its headings are not the ones that were found. */
  around?: GridTable;
  /** What the words around the sheet say, with what the corner of its table adds. */
  facts: (around: SheetFacts) => SheetFacts;
  /** The entry of the sheet as the file has it, from the one of the table that was read. */
  entry: (read: BookSheet) => BookSheet;
}

export interface ReadByFigure {
  /** Of the table that was put together, or of the sheet's own when it is left out. */
  recognition: Recognition;
  /** Null when the sheet is known for what it is, and not read. */
  turned: Turned | null;
}

/** What is said to be read of a column that runs for a time of its own. */
const GIVES: Readonly<Record<Time['is'], string>> = {
  period: 'gives what moved in the period, and the balances',
  'to date': 'gives what moved since the start',
  year: 'gives the figures of twelve months',
  other: 'gives the balances that no other column has',
};

/** The same of a statement whose period is not the quarter that is usual. */
const TAKEN_FOR_THE_PERIOD: Partial<Record<Length, string>> = {
  month: 'covers one month, which is taken for the period of the statement',
  part: 'covers the year so far, which is taken for the period of the statement',
  year: 'covers a year, which is taken for the period of the statement',
};

/** The figures of one investment at one date, with the ones of them that are read. */
interface Kept extends Unit {
  /** The first row of the sheet with one of its figures, zero-based: the record stands there. */
  row: number;
}

/** Whether a row gives what was called or paid out, or names no figure. */
const isOfPayments = (one: Named | null): boolean =>
  one === null || one.is === 'moved' || (one.is === 'figure' && isPaid(one.heading));

class ByFigure {
  private readonly side: Unfolded;
  private readonly isDated: boolean;
  /** Why some rows are not read whose figure is known: by row, zero-based. */
  private readonly rowReasons = new Map<number, string>();
  /** The rows a person left out that give one figure of a record, and not the row it stands on. */
  readonly linesLeftOut = new Set<number>();
  private readonly notes: BookFinding[] = [];
  /** What says that the figures cover less than twelve months. */
  private short: Short | null = null;

  constructor(
    private readonly table: GridTable,
    private readonly context: SheetContext,
    private readonly names: FileNames,
    private readonly rows: FigureRows,
  ) {
    this.side = unfold(table, rows);
    this.isDated = rows.values.some(({ column }) => column.heading.period !== null);
  }

  private cellOf({ row, column }: Place): BookCell | undefined {
    return this.table.grid.rows[row]?.[column];
  }

  /** The day over each column that has one. */
  private days(): DayOver[] {
    return this.rows.values.flatMap(({ column: { index, heading } }) =>
      heading.period === null ? [] : [{ day: heading.period, index }],
    );
  }

  run(): ReadByFigure | null {
    const { table, context, side } = this;
    const { names, kept, day, figures } = side;
    const named = figures.map(({ heading }) => figureOf(heading));
    // Each amount under a day on which money moved is a payment, and no sum of a period.
    if (named.every(isOfPayments) && areDaysOfPayments(table, this.days())) return null;
    const lines = { label: this.rows.label.index, days: this.days() };
    if (areLinesOfAReturn(table, lines, wordsOfList(context, 'flow_type'))) return null;
    const moved = named.find((one) => one?.is === 'moved');
    if (moved?.is === 'moved' && !named.some((one) => one?.is === 'figure')) {
      // With a date on each line it is the ledger itself.
      return this.isDated ? { recognition: movedByPeriod(table, moved.what), turned: null } : null;
    }
    const columns = [names, ...kept.values(), day, ...figures].filter((column) => column !== null);
    const together = side.tableOf(columns, side.units);
    const found = withDifferences(
      together,
      recognize(together, { ...context, dates: true, ofFunds: this.areOfFunds() }),
    );
    const { kind, use } = found;
    const read = found.columns.map(({ field }) => field);
    const another = noAccount(table, context, kind, read);
    if (another !== null) return { recognition: notRead(table, null, another), turned: null };
    if (kind === null || dateOver(kind) === undefined) return null;
    if (!use) {
      const own = table.columns.map((column) => unread(column, ''));
      return { recognition: { ...found, columns: own }, turned: null };
    }
    const whose = [names, ...kept.values()].flatMap((column) => column?.index ?? []);
    const rest =
      day === null ? found : this.withoutSums(together, found, { whose, day: day.index });
    return rest === null
      ? { recognition: movedByPeriod(table, 'cash flows'), turned: null }
      : this.readAs(kind, rest);
  }

  /**
   * What is read once what was called and distributed is left out, where that is of each period
   * and no total to date. Null when the table gives nothing else.
   */
  private withoutSums(
    together: GridTable,
    found: Recognition,
    at: { whose: readonly number[]; day: number },
  ): Recognition | null {
    if (saysOtherwise(this.context)) return found;
    const around = wordsAround(this.table, this.context.fileName, this.context.only);
    const isTotal = ({ field, strength }: ColumnUse): boolean =>
      strength !== 'given' && (field === 'paidIn' || field === 'distributions');
    const series = found.columns
      .filter(isTotal)
      .flatMap(({ column: { index } }) => byDay(together, { ...at, amount: index }));
    const names = around.map(({ text }) => text);
    if (!areSumsOfPeriods(series, names) && !this.areTotalled(found, isTotal)) return found;
    const reason = 'each amount is of one period, and no total to date';
    const columns = found.columns.map((use) =>
      isTotal(use) ? { ...use, field: null, reason, unknown: true as const } : use,
    );
    const isFigure = ({ field }: ColumnUse): boolean => {
      const own = found.kind === null || field === null ? undefined : bookField(found.kind, field);
      return own !== undefined && isMoney(own);
    };
    return columns.some(isFigure) ? { ...found, columns } : null;
  }

  /** Whether a column of the sheet, "Total" or "YTD", adds up what the ones of each period give. */
  private areTotalled(found: Recognition, isTotal: (use: ColumnUse) => boolean): boolean {
    const on = new Set(
      found.columns
        .filter(isTotal)
        .flatMap(({ column }) => this.side.rowsOf.get(column.index) ?? []),
    );
    const parts = this.rows.values.flatMap(({ column }) =>
      column.heading.period === null || isSoFar(column.heading) ? [] : [column],
    );
    return areAddedUp(this.table, parts, (row) => on.has(row));
  }

  private readonly isOurVehicle = (name: string): boolean =>
    this.names.has('vehicle', name) ||
    (isOurs(name) && !this.names.has('fund', name) && !this.names.has('company', name));
  /** The names that titles give. */
  private namesAround(): SheetFacts['names'] {
    return this.withCorner(factsAround(this.table, 'statement', this.context.fileName)).names;
  }

  /** Whether the names over the figures are of funds; where there are none, the one a title gives. */
  private areOfFunds(): boolean {
    const isFund = (name: string): boolean =>
      this.names.has('fund', name) ||
      (isFundLike(name) && !isOurs(name) && !this.names.has('company', name));
    const over = this.side.units.flatMap(({ name }) => name ?? []);
    if (over.length > 0) return mostAre(over, isFund);
    if (this.rows.who.length > 0) return false;
    return this.namesAround().some(({ value }) => isFund(value));
  }

  private readAs(kind: BookKind, found: Recognition): ReadByFigure {
    const uses = new Map(found.columns.map((use) => [use.column.index, { ...use }]));
    const nameField = this.settleNames(kind, uses);
    this.settleDay(kind, uses);
    this.shareFields(uses);
    const { units: fitting, reasons } = this.atQuarterEnds(kind);
    const over = [...uses.values()].flatMap(({ field }) =>
      field !== null && OVER_A_YEAR.has(field) ? [field] : [],
    );
    const left = (finding: BookFinding): ReadByFigure => ({
      recognition: notRead(this.table, kind, finding),
      turned: null,
    });
    if (fitting.length === 0) return left(this.short?.nothingLeft(over) ?? noQuarters());
    const months = this.settleMonths(uses, fitting);
    if (months === null) return left(this.short?.nothingLeft(over) ?? singleQuarters());

    const read = [...uses.values()].filter(
      ({ field, column: { index } }) =>
        field !== null &&
        (!this.side.rowsOf.has(index) || months.units.some(({ places }) => places.has(index))),
    );
    const units = this.recordsOf(read, months.units);
    const table = this.side.tableOf(
      read.map(({ column }) => column),
      units,
    );
    this.sayLayout(kind, nameField);
    this.sayTimes();
    this.notes.push(...this.rows.findings, ...(found.notes ?? []));
    this.sayTwice(uses);
    this.sayRows(kind, uses);
    this.sayColumns(uses, reasons);
    const asked = [this.askNames(nameField, units), months.ask?.(units)];
    return {
      recognition: {
        ...found,
        columns: read,
        missing: found.missing.filter((key) => key !== dateOver(kind) && key !== nameField),
        loose: found.loose.filter((key) => !OVER_A_YEAR.has(key) && key !== nameField),
        dated: null,
        notes: this.notes,
        asked: asked.filter((one) => one !== undefined),
      },
      turned: {
        table,
        facts: this.withCorner,
        entry: (sheet) => this.entryOf(sheet, { kind, uses, units, nameField }),
      },
    };
  }

  /* ---- What the columns of the table are ---- */

  /** The names over groups, in the headings or in a column without one: whose the figures are. */
  private settleNames(kind: BookKind, uses: Map<number, ColumnUse>): string | null {
    const { names, kept } = this.side;
    const { who } = this.rows;
    const nameless = who.find(({ heading }) => heading.text === '');
    const column = names ?? (nameless === undefined ? undefined : kept.get(nameless));
    const use = column === undefined ? undefined : uses.get(column.index);
    const others = [...uses.values()].filter((other) => other !== use);
    const isGiven = (key: string): boolean => others.some(({ field }) => field === key);
    if (use === undefined) {
      return IDENTITY[kind].find(isGiven) ?? null;
    }
    const isVehicle = (name: string): boolean =>
      isVehicleLike(name) || this.names.has('vehicle', name);
    const texts = this.side.units.flatMap(({ name }) => name ?? []);
    const told = this.rows.isTold ? answered(this.context, 'sections') : null;
    let field = told ?? this.fieldOfLabels(kind) ?? IDENTITY[kind][0] ?? null;
    if (told !== null) {
      if (isGiven(told)) field = null;
    } else if (IDENTITY[kind].some(isGiven))
      field = mostAre(texts, isVehicle) && !isGiven('vehicle') ? 'vehicle' : null;
    // Our own vehicles beside each other are whose accounts they are, of the fund a title names.
    else if (field === IDENTITY[kind][0] && mostAre(texts, this.isOurVehicle)) {
      const isOverAll = this.namesAround().some(({ value }) => this.isOurVehicle(value));
      if (!isOverAll && !isGiven('vehicle')) field = 'vehicle';
    }
    if (field === null || bookField(kind, field) === undefined) {
      const { column: at } = use;
      uses.set(at.index, { ...unread(at, 'nothing says what its names are of'), unknown: true });
      return null;
    }
    const either = field === IDENTITY[kind][0] ? { either: true as const } : {};
    uses.set(use.column.index, {
      column: use.column,
      field,
      strength: 'strong',
      reason: null,
      ...either,
    });
    return field;
  }

  /** The question about names that can be the next company or a part of the last one. */
  private askNames(field: string | null, records: readonly Kept[]): Asked | undefined {
    const { open } = this.rows;
    if (open.length === 0 || field === null) return undefined;
    return {
      ...askNames(open),
      fields: [field],
      message: 'Nothing says what this name is of, so its figures wait for your answer.',
      about: (_, { row }) => records[row - 1]?.isOpen === true,
    };
  }

  /** What the labels beside the names say they are of: "Fund: Example Growth Partners III". */
  private fieldOfLabels(kind: BookKind): string | null {
    for (const { name, label } of this.side.units) {
      if (name === null || label === null) continue;
      const field = fieldOfLabel(kind, readHeading(label), name);
      if (field?.party !== undefined) return field.key;
    }
    return null;
  }

  /** The date over the figures or beside them is the day of the record. */
  private settleDay(kind: BookKind, uses: Map<number, ColumnUse>): void {
    const { day } = this.side;
    const field = dateOver(kind) ?? '';
    if (day === null || uses.get(day.index)?.strength === 'given') return;
    for (const use of uses.values())
      if (use.field === field)
        uses.set(use.column.index, unread(use.column, `${placeOf(day)} gives the date already`));
    uses.set(day.index, { column: day, field, strength: 'strong', reason: null });
  }

  /** Two rows that never stand for the same investment at the same date can be one figure: "Revenue" here, "Net sales" there. */
  private shareFields(uses: ReadonlyMap<number, ColumnUse>): void {
    for (const use of uses.values()) {
      const { second, column } = use;
      if (use.field !== null || second === undefined) continue;
      const holders = [...uses.values()].filter(({ field }) => field === second.field);
      const both = this.side.units.some(
        ({ places }) =>
          places.has(column.index) && holders.some((other) => places.has(other.column.index)),
      );
      if (!both) Object.assign(use, { ...second, reason: null });
    }
  }

  /** The units whose date a company quarter can have, and why the other columns are not read. */
  private atQuarterEnds(kind: BookKind): {
    units: readonly Unit[];
    reasons: ReadonlyMap<TableColumn, string>;
  } {
    const reasons = new Map<TableColumn, string>();
    if (kind !== 'quarter') return { units: this.side.units, reasons };
    const dated = this.rows.values.filter(({ column: { heading } }) => heading.period !== null);
    this.short = shortOfAYear(this.around(), () => [
      dated.flatMap(({ column }) => column.heading.period ?? []),
    ]);
    // "2026" beside "2025" under "Nine months to September 30": neither of them is a year.
    const areYears = dated.every(({ column }) => /^\s*\d{4}\s*$/.test(column.heading.text));
    for (const { column } of dated)
      if (!isQuarterEnd(column.heading.period ?? '')) reasons.set(column, ENDS_NO_QUARTER);
      else if (areYears && this.short !== null) reasons.set(column, this.short.reason);
    return { units: this.side.units.filter(({ value }) => !reasons.has(value)), reasons };
  }

  /* ---- Twelve months ---- */

  /** The words around the figures, with the ones over their names. */
  private around(): Words[] {
    const { table, context, rows } = this;
    const { text } = rows.label.heading;
    return [
      ...wordsAround(table, context.fileName, context.only),
      { text, from: `the heading in ${rows.label.cell}`, loose: false },
    ];
  }

  /** Revenue and EBITDA are kept for twelve months: a quarter's own is asked about, or left out. */
  private settleMonths(
    uses: ReadonlyMap<number, ColumnUse>,
    units: readonly Unit[],
  ): { units: readonly Unit[]; ask?: (records: readonly Kept[]) => Asked | undefined } | null {
    const over = [...uses.values()].filter(({ field }) => OVER_A_YEAR.has(field ?? ''));
    for (const use of over) if (use.strength === 'weak') use.strength = 'strong';
    if (this.around().some(({ text }) => saysLtm(text))) return { units };
    const open = over.filter(({ column }) => !column.heading.key.split(' ').includes('ltm'));
    const isOpen = ({ places, day }: Unit, { column }: ColumnUse): boolean =>
      day?.ofAYear !== true && isValue(this.cellAtPlace(places.get(column.index)));
    if (!units.some((unit) => open.some((use) => isOpen(unit, use)))) return { units };

    const answer = answered(this.context, 'months');
    if (answer === 'twelve') return { units };
    const lines = units.flatMap(({ places }) =>
      over.flatMap(({ column }) => places.get(column.index)?.row ?? []),
    );
    this.short ??= quartersAcross(this.table, [...new Set(lines)]);
    if (answer === 'quarter' || this.short !== null)
      return this.withoutQuarters(uses, units, open, isOpen);
    return {
      units,
      ask: (records) => {
        const [first] = records.filter((unit) => open.some((use) => isOpen(unit, use)));
        if (first === undefined) return undefined;
        const { value, day } = first;
        const named = value.heading.period === null ? day?.says : value.heading.text;
        return askMonths(
          this.timeOf(first, open),
          (field, { row }) => {
            const unit = records[row - 1];
            return (
              unit !== undefined && open.some((use) => use.field === field && isOpen(unit, use))
            );
          },
          named !== undefined && !namesAQuarter(named),
        );
      },
    };
  }

  private cellAtPlace(place: Place | undefined): BookCell | undefined {
    return place === undefined ? undefined : this.cellOf(place);
  }

  /** Where the time of a figure is said: over its column, beside it, or nowhere. */
  private timeOf({ value, day, places }: Unit, open: readonly ColumnUse[]): string {
    const { heading, letter } = value;
    if (heading.period !== null)
      return `Column ${letter}, "${heading.text}", names a ${namesAQuarter(heading.text) ? 'quarter' : 'date'}`;
    if (day !== null) {
      const at = this.side.day === null ? undefined : places.get(this.side.day.index);
      const cell = at === undefined ? 'The date' : `Cell ${cellReference(at)}`;
      return `${cell} says "${day.says.trim()}"`;
    }
    const [use] = open.filter(({ column }) => places.has(column.index));
    return use === undefined
      ? 'It names no period'
      : `${upper(placeOf(use.column))}, "${use.column.heading.text}", names no period`;
  }

  /** The units without the figures of a single quarter; null when nothing else is left. */
  private withoutQuarters(
    uses: ReadonlyMap<number, ColumnUse>,
    units: readonly Unit[],
    open: readonly ColumnUse[],
    isOpen: (unit: Unit, use: ColumnUse) => boolean,
  ): { units: readonly Unit[] } | null {
    const dropped = new Set<number>();
    const kept = units.map((unit): Unit => {
      const places = new Map(unit.places);
      for (const use of open) {
        const at = places.get(use.column.index);
        if (at === undefined || !isOpen(unit, use)) continue;
        places.delete(use.column.index);
        dropped.add(at.row);
      }
      return { ...unit, places };
    });
    const figures = [...uses.values()].flatMap(({ field, column }) =>
      field !== null && this.side.rowsOf.has(column.index) ? [column.index] : [],
    );
    const isLeft = ({ places }: Unit): boolean =>
      figures.some((index) => isValue(this.cellAtPlace(places.get(index))));
    if (!kept.some(isLeft)) return null;
    for (const row of dropped)
      this.rowReasons.set(row, sentence(this.short?.reason ?? ONE_QUARTER));
    const still = [...dropped].filter((row) =>
      kept.some(({ places }) =>
        figures.some((index) => {
          const at = places.get(index);
          return at?.row === row && isValue(this.cellOf(at));
        }),
      ),
    );
    if (still.length > 0) {
      const what = `${still.length === 1 ? 'Row' : 'Rows'} ${spans(still.map((row) => row + 1))}`;
      const only = `${what} ${still.length === 1 ? 'is' : 'are'} read where ${still.length === 1 ? 'it covers' : 'they cover'} twelve months only`;
      this.notes.push(
        say(
          'one_quarter',
          'note',
          `${only}: the other figures cover ${this.short === null ? 'one quarter, as you answered' : (this.short.others ?? 'less')}, and the record keeps the last twelve months.`,
        ),
      );
    }
    return { units: kept };
  }

  /* ---- The records ---- */

  /**
   * The units with a figure that is read, without the ones a person left out: a whole record when
   * the row left out is the one it stands on, and else what that row gives.
   */
  private recordsOf(read: readonly ColumnUse[], units: readonly Unit[]): Kept[] {
    const figures = new Set(
      read.flatMap(({ column }) => (this.side.rowsOf.has(column.index) ? [column.index] : [])),
    );
    const leftOut = new Set((this.context.choice?.leaveOut ?? []).map((row) => row - 1));
    const all = units.flatMap((unit): Kept[] => {
      const rows = [...unit.places].flatMap(([index, { row }]) =>
        figures.has(index) ? [row] : [],
      );
      return rows.length === 0 ? [] : [{ ...unit, row: Math.min(...rows) }];
    });
    const starts = new Set(all.map(({ row }) => row));
    const blank: string[] = [];
    const kept = all.flatMap((unit): Kept[] => {
      const isWhole = leftOut.has(unit.row);
      const places = new Map(unit.places);
      const cells: Place[] = [];
      for (const [index, at] of unit.places) {
        if (!figures.has(index)) continue;
        if (!isWhole && (starts.has(at.row) || !leftOut.has(at.row))) cells.push(at);
        else {
          places.delete(index);
          this.rowReasons.set(at.row, REASONS.leftOut);
          if (!isWhole) this.linesLeftOut.add(at.row);
        }
      }
      if (cells.some((at) => isValue(this.cellOf(at)))) return [{ ...unit, places }];
      blank.push(...cells.map((at) => cellReference(at)));
      return [];
    });
    if (blank.length > 0) this.notes.push(noFigures(blank));
    return kept;
  }

  /* ---- What is said of the sheet ---- */

  private sayLayout(kind: BookKind, nameField: string | null): void {
    const { label, values, unit } = this.rows;
    const whose = labelOf(kind, nameField ?? IDENTITY[kind][0] ?? '');
    const dated = this.side.day === null ? '' : ' at one date';
    const notes = [
      say(
        'by_figure',
        'note',
        `It has a row for each figure: the figures of one ${whose}${dated} are read together, as one row.`,
        null,
        label.cell,
      ),
    ];
    for (const { column, name, time } of values)
      if (name === null && time === null && column.heading.period === null)
        notes.push(
          say(
            'by_figure',
            'note',
            `${upper(placeOf(column))} holds the figures that ${placeOf(label)} names.`,
            null,
            column.cell,
          ),
        );
    if (unit !== undefined)
      notes.push(
        say(
          'by_figure',
          'note',
          `${upper(placeOf(unit))} says what each figure is in, and is read with it.`,
          null,
          unit.cell,
        ),
      );
    this.notes.unshift(...notes);
  }

  /** What is read of each column that runs for a time of its own, and what is not. */
  private sayTimes(): void {
    for (const { column, time } of this.rows.values) {
      const inIt = this.side.times.get(column);
      if (time === null || inIt === undefined || inIt.read.size === 0) continue;
      const taken =
        time.is === 'period' ? TAKEN_FOR_THE_PERIOD[time.length ?? 'quarter'] : undefined;
      // One column that is read whole, as any other is, needs no word.
      const isPlain = !time.isOfMany && inIt.left.size === 0 && time.is !== 'to date';
      if (isPlain && taken === undefined) continue;
      const rows = [...inIt.left.keys()].map((row) => row + 1);
      const isMany = rows.length > 1;
      const not =
        rows.length === 0
          ? ''
          : ` It is not read in ${isMany ? 'rows' : 'row'} ${spans(rows)}: ${time.reason}.`;
      this.notes.push(
        say(
          'by_time',
          'note',
          `${upper(placeOf(column))}, "${column.heading.text}", ${taken ?? GIVES[time.is]}.${not}`,
          null,
          column.cell,
        ),
      );
    }
    for (const { row, text, read, other } of this.side.unlike) {
      const [one = '', another = ''] = [read, other].map(
        (at) => `${this.cellOf(at)?.text ?? ''} in ${cellReference(at)}`,
      );
      this.notes.push(
        say(
          'time_differs',
          'warning',
          `Row ${row + 1} ("${text}") says ${one} and ${another}, and a balance is the same in each column. ${cellReference(read)} is read.`,
          null,
          cellReference(other),
        ),
      );
    }
  }

  /** A figure that two rows give, each another amount: one of them is not the figure. */
  private sayTwice(uses: ReadonlyMap<number, ColumnUse>): void {
    for (const { column, reason, differs, field, second } of uses.values()) {
      if (field !== null || differs === undefined || !this.side.rowsOf.has(column.index)) continue;
      const taken = [...uses.values()].find((use) => use.field === second?.field);
      // The revenue of the quarter and of the twelve months stand under each other, and both are right.
      const isShorter =
        OVER_A_YEAR.has(taken?.field ?? '') &&
        saysLtm(taken?.column.heading.text ?? '') &&
        !saysLtm(column.heading.text);
      if (isShorter)
        this.notes.push(
          say(
            'column_differs',
            'note',
            `${upper(placeOf(column))} ("${column.heading.text}") is not read: ${placeOf(taken?.column ?? column)} ("${taken?.column.heading.text ?? ''}") gives the last twelve months, and the record keeps those.`,
            null,
            column.cell,
          ),
        );
      else
        this.notes.push(
          say(
            'column_differs',
            'warning',
            `${upper(placeOf(column))} ("${column.heading.text}") is not read: ${reason ?? ''}. The two are not the same. Take out the one that is wrong.`,
            null,
            column.cell,
          ),
        );
    }
  }

  /** Rows whose figure no field of the kind is for are lost, and said to be. */
  private sayRows(kind: BookKind, uses: ReadonlyMap<number, ColumnUse>): void {
    const lost: BookFinding[] = [];
    const seen = new Map<string, { text: string; rows: Set<number>; reason: string }>();
    for (const { column, field, reason, unknown } of uses.values()) {
      if (field !== null || unknown !== true || !this.side.rowsOf.has(column.index)) continue;
      const rows = (this.side.rowsOf.get(column.index) ?? []).filter((row) =>
        this.rows.values.some((value) => isValue(this.cellOf({ row, column: value.column.index }))),
      );
      const known = seen.get(column.heading.key);
      const all = known ?? { text: column.heading.text, rows: new Set<number>(), reason: '' };
      all.reason = reason ?? '';
      for (const row of rows) all.rows.add(row + 1);
      seen.set(column.heading.key, all);
    }
    for (const { text, rows, reason } of seen.values()) {
      if (rows.size === 0) continue;
      const [what, is] = rows.size === 1 ? ['Row', 'is'] : ['Rows', 'are'];
      lost.push(
        say(
          'row_unknown',
          'warning',
          `${what} ${spans([...rows])} ("${text}") ${is} not read: ${reason}.`,
        ),
      );
    }
    this.notes.push(...lost);
  }

  /** Columns of the sheet that are not read, with the reason. */
  private sayColumns(
    uses: ReadonlyMap<number, ColumnUse>,
    noQuarter: ReadonlyMap<TableColumn, string>,
  ): void {
    const { table, rows, side } = this;
    const varies = 'it says something else of each figure of one record';
    for (const column of table.columns) {
      const own = side.kept.get(column);
      const use = own === undefined ? undefined : uses.get(own.index);
      const left = rows.unread.get(column);
      const reason = left?.reason ?? noQuarter.get(column) ?? this.whyNoTime(column);
      const why: ColumnUse | null =
        reason !== undefined
          ? { ...unread(column, reason), ...(left?.lost === true ? { unknown: true } : {}) }
          : side.varying.has(column)
            ? { ...unread(column, varies), unknown: true }
            : use?.field === null
              ? { ...use, column }
              : null;
      if (why !== null) this.notes.push(whyLeftOut(why, cellsHeld(table, column)));
    }
  }

  /** Why nothing is read of a column that runs for another time than the record keeps. */
  private whyNoTime(column: TableColumn): string | undefined {
    const time = this.rows.values.find((value) => value.column === column)?.time ?? null;
    return time === null || (this.side.times.get(column)?.read.size ?? 0) > 0
      ? undefined
      : time.reason;
  }

  /** The unit, the currency and the name in the heading over the names of the figures. */
  private readonly withCorner = (around: SheetFacts): SheetFacts => {
    const { heading, cell } = this.rows.label;
    const from = `the heading in ${cell}`;
    const name = wordsBeside(heading);
    const facts = this.withGroups(around);
    const currency = heading.currency === null ? null : { value: heading.currency, from };
    return {
      ...facts,
      start: this.startOfPeriod() ?? facts.start,
      unit: heading.unit === null ? facts.unit : { unit: heading.unit, from },
      currency: currency ?? facts.currency,
      currencies: currency === null ? facts.currencies : [currency, ...facts.currencies],
      names: isSomebody(name, this.names) ? [{ value: name, from }, ...facts.names] : facts.names,
    };
  };

  /** The first day of the period, where the heading over it names it and there is one date. */
  private startOfPeriod(): Fact | null {
    const { values, lines } = this.rows;
    if (new Set(values.map(({ dated }) => dated.heading.period)).size > 1) return null;
    const [over, another] = new Set(lines.map(({ day }) => day));
    if (over?.start !== undefined && over.start !== null && another === undefined)
      return { value: over.start, from: `the heading in ${cellReference(over.at)}` };
    const own = values.find(({ time }) => time === null || time.is === 'period');
    const start = own === undefined ? null : (coversOf(own.column.heading)?.start ?? null);
    return own === undefined || start === null
      ? null
      : { value: start, from: `the heading in ${own.column.cell}` };
  }

  /**
   * The facts without those of a title that is the name of the first group alone, and with what
   * the names over groups say of a unit or a currency that not every group has, or nobody knows.
   */
  private withGroups(around: SheetFacts): SheetFacts {
    const { title, lines } = this.rows;
    const cells = title === null ? [] : [cellReference(title)];
    const isOfAll = <T extends { from: string }>(fact: T | null): fact is T =>
      fact !== null && !isSaidIn(fact, cells);
    const currencies = around.currencies.filter(isOfAll);
    const facts: SheetFacts = {
      ...around,
      names: around.names.filter(isOfAll),
      unit: isOfAll(around.unit) ? around.unit : null,
      currency: isOfAll(around.currency) ? around.currency : (currencies[0] ?? null),
      currencies,
      unread: { ...around.unread },
    };
    const factOf = ({ words, at }: OverRows): Fact => ({
      value: words,
      from: `the ${at === title ? 'title' : 'heading'} in ${cellReference(at)}`,
    });
    const overs = [...new Set(lines.flatMap(({ over }) => over ?? []))];
    const oddUnit = overs.find(({ said }) => said.oddUnit !== null);
    const noCurrency = overs.find(({ said }) => said.noCurrency !== null);
    if (oddUnit !== undefined) facts.unread.unit ??= factOf(oddUnit);
    if (noCurrency !== undefined) facts.unread.currency ??= factOf(noCurrency);
    const measured = overs.find(({ said }) => said.unit !== null);
    if (measured !== undefined && facts.unit === null)
      facts.apart = { ...factOf(measured), against: NOT_EVERY_GROUP };
    return facts;
  }

  /* ---- The entry of the sheet ---- */

  private entryOf(
    sheet: BookSheet,
    {
      kind,
      uses,
      units,
      nameField,
    }: {
      kind: BookKind;
      uses: ReadonlyMap<number, ColumnUse>;
      units: readonly Kept[];
      nameField: string | null;
    },
  ): BookSheet {
    const { table, rows, side } = this;
    const dayField = dateOver(kind) ?? null;
    const fieldOf = (column: TableColumn): string | null => {
      if (column === rows.day)
        return side.day === null ? null : (uses.get(side.day.index)?.field ?? null);
      const own = side.kept.get(column);
      if (own !== undefined) return uses.get(own.index)?.field ?? null;
      const value = rows.values.find((one) => one.column === column);
      if (value === undefined || !units.some((unit) => unit.value === column)) return null;
      if (column.heading.period !== null) return dayField;
      return value.name === null ? null : nameField;
    };
    const whose = nameField === null ? 'what they are of' : labelOf(kind, nameField);
    const given = `It is the heading of the rows under it, and gives their ${whose}.`;
    const own = rows.skipped.map((row) =>
      row.reason === GIVES_NAME ? { ...row, reason: given } : row,
    );
    return {
      ...sheet,
      headerRow: table.header + 1,
      columns: table.columns.map((column) => {
        const entry = columnOf(table, column);
        const field = fieldOf(column);
        return field === null ? entry : { ...entry, field, scale: sheet.scale };
      }),
      skipped: [...own, ...this.rowsNotRead(uses, units), ...sheet.skipped].sort(
        (a, b) => a.row - b.row,
      ),
      findings: [...tableNotes(table), ...sheet.findings],
    };
  }

  /** The rows with a figure that no record has, each with its reason. */
  private rowsNotRead(
    uses: ReadonlyMap<number, ColumnUse>,
    units: readonly Kept[],
  ): BookSheet['skipped'] {
    const { side, table } = this;
    const reasons = new Map<number, string>();
    const isRead = new Set<number>();
    for (const [index, on] of side.rowsOf) {
      const use = uses.get(index);
      if (use?.field !== null) continue;
      const reason = sentence(use.reason ?? 'another row gives the same');
      for (const row of on) if (!reasons.has(row)) reasons.set(row, reason);
    }
    for (const { left } of side.times.values())
      for (const [row, reason] of left) if (!reasons.has(row)) reasons.set(row, sentence(reason));
    for (const { places } of units)
      for (const [index, { row }] of places)
        if (side.rowsOf.has(index) && (uses.get(index)?.field ?? null) !== null) isRead.add(row);
    return this.rows.lines.flatMap(({ row }) => {
      if (isRead.has(row)) return [];
      const reason = this.rowReasons.get(row) ?? reasons.get(row) ?? NO_FIGURE_AT_ALL;
      return [{ row: row + 1, reason, text: rowText(table.grid.rows[row] ?? []) }];
    });
  }
}

/** What is said when no date of a sheet of company figures is the end of a quarter. */
export const noQuarters = (): BookFinding =>
  say(
    'no_quarter',
    'warning',
    'None of its dates ends a quarter, and a company quarter is kept at the end of March, June, September or December, so nothing is read.',
  );

/**
 * Reads a table with a row for each figure, or gives null when it is laid out another way.
 * `names` are the ones the rest of the file lists, as far as they are known.
 */
export function recognizeByFigure(
  table: GridTable,
  context: SheetContext,
  names: FileNames,
): ReadByFigure | null {
  const planned = caseByYear(table, context);
  if (planned !== null) {
    const read = readByFigure(planned.table, planned.context, names);
    if (read !== null && isCaseByYear(read.recognition)) return read;
  }
  return readByFigure(table, context, names);
}

function readByFigure(
  table: GridTable,
  context: SheetContext,
  names: FileNames,
): ReadByFigure | null {
  const { kind, given = {} } = context;
  if (kind !== undefined && dateOver(kind) === undefined && kind !== 'cash_flow') return null;
  if (kind === undefined && isPlanByYear(table, wordsAround(table, context.fileName, context.only)))
    return null;
  const across = namesAcross(table.grid, table);
  const isOfNames = across.length === 1;
  const sections = answered(context, 'sections');
  const rows = figureRows({ table, given, names, sections, isOfNames });
  if (rows === null) return null;
  // The working of an IRR has "Call 1" and "NAV" in a column, and is a list of payments.
  const types = wordsOfList(context, bookField('cash_flow', 'flowType')?.domain ?? '');
  const isOpen = kind === undefined || kind === 'cash_flow';
  if (isOpen && !('noneLeft' in rows) && hasLineForEachPayment(table, rows, types)) return null;
  if ('noneLeft' in rows) {
    const { text, cell, why } = rows.noneLeft;
    const [code, severity, message] =
      why === 'answered'
        ? ([
            'names_left_out',
            'note',
            `All its figures stand under names such as "${text}", which name nothing to record by your answer, so nothing on it is read.`,
          ] as const)
        : why === 'planned'
          ? ([
              'planned',
              'warning',
              `All its figures stand under "${text}". What is planned or expected is not on record, so nothing on it is read.`,
            ] as const)
          : ([
              'not_on_record',
              'warning',
              `All its figures stand under "${text}", and nothing on it is read: ${why.reason}.`,
            ] as const);
    const finding = say(code, severity, message, null, cell);
    return { recognition: notRead(table, kind ?? null, finding), turned: null };
  }
  if (
    across.length > 0 &&
    !areTheirs(
      across,
      rows.values.flatMap(({ name }) => name ?? []),
    )
  )
    return readOnItsSide(table, context);
  const { heading, cell } = rows.label;
  if (isOtherDay(heading) && rows.values.some(({ column }) => column.heading.period !== null)) {
    const message = `The dates over its figures are those of "${heading.text}", and not the day the figures are of. Nothing says that day, or whose they are, so nothing on it is read.`;
    const finding = say('not_their_day', 'warning', message, null, cell);
    return { recognition: notRead(table, kind ?? null, finding), turned: null };
  }
  const all = new ByFigure(table, context, names, rows);
  const read = all.run();
  const left = all.linesLeftOut;
  if (left.size === 0) return read;
  // Another line can give what the one that is left out did.
  const skipped = [...left].map((row) => ({
    row: row + 1,
    reason: REASONS.leftOut,
    text: rowText(table.grid.rows[row] ?? []),
  }));
  const others = {
    ...rows,
    lines: rows.lines.filter(({ row }) => !left.has(row)),
    skipped: [...rows.skipped, ...skipped],
  };
  return new ByFigure(table, context, names, others).run();
}
