import { D } from '@pb/calc';
import type { BookFinding, BookKind, BookSheet } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { daysDown, namesReturn, sortDays } from './across-days.js';
import { A_TOTAL, cellOf, isTotal } from './across-parts.js';
import type { Figure, Left, Named, Row } from './across-parts.js';
import type { ReadByFigure } from './by-figure.js';
import { cellsUnder, columnWords, isMoney, namedAt } from './columns.js';
import { contentsOf } from './contents.js';
import type { Contents } from './contents.js';
import { figureAround, isOfFigures, wordsAround } from './figures.js';
import type { Words } from './figures.js';
import { knownHeading, namesFigure, oneDay, readHeading, wordsBeside } from './headings.js';
import type { Heading } from './headings.js';
import { closesMonth } from './history.js';
import { nameByContents } from './identity.js';
import { bookField } from './kinds.js';
import { amountIn } from './ledger-form.js';
import type { FileNames } from './names.js';
import { goBothWays } from './payments.js';
import { cellsHeld, columnOf, whyLeftOut } from './read-table.js';
import type { BookCell } from './reading.js';
import { recognizeTable } from './recognize-table.js';
import { noRecordsReason } from './recognize.js';
import type { ColumnUse, SheetContext } from './recognize.js';
import { REASONS, isTotalName, rowText } from './rows.js';
import { factsAround, titlesOf } from './sheet-facts.js';
import { inSentence, listed, say, spans, upper } from './say.js';
import { cellAt } from './table.js';
import type { GridTable, SaidOver, TableColumn } from './table.js';
import { wordsOfList } from './terms.js';
import { roundingOf } from './totals.js';
import { laidOut } from './turn.js';
import type { Laid, Placed } from './turn.js';
import { typeOfLines } from './types-by-cells.js';
import { rowsUnderNames, sayNotKnown } from './under-names.js';
import type { UnderNames } from './under-names.js';
import { isValue } from './unfold.js';
import { dateParts } from './values.js';
import {
  CALLED,
  isKnownName,
  isOneCompany,
  namesNobody,
  partyAcross,
  partyUnder,
} from './whose.js';
import type { Over, Party } from './whose.js';
import { notRead, OF_A_PLAN, unread } from './wide.js';

/*
 * A table with names across the top (decision 0041, D7): a client on each row and a column for
 * each vehicle. Every filled cell is a record of its own, of the row it stands on and of the name
 * over it. The table is put together again with a row for each of them and the name in a column,
 * and read like any other; its entry on the page is of the sheet as the file has it. It is read
 * only where three things are certain: whose the names are, what the figures are, and what the
 * rows are of. Where one of them is not, nothing here is read, and what is said of it is said
 * elsewhere.
 */

/** What the made-up columns are known by, where those of a sheet are known by their letters. */
const NAMES = 'the names';
const FIGURES = 'the figures';

/** What the figures are, where a person has said only what the rows are. */
const FIGURE_OF: Partial<Record<BookKind, string>> = {
  client_commitment: 'committed',
  commitment: 'committed',
  mark: 'value',
  cash_flow: 'amount',
};
/** Payments, in words that sum nothing up: "Flows by vehicle". */
const OF_FLOWS = /\b(?:cash ?)?flows?\b/i;
/** How a deal is shared out: what each vehicle is to put in. */
const SHARED_OUT = /\ballocat(?:ions?|ed)\b/i;

/** What is planned, where a table with years across is a plan. */
const OF_COMMITMENTS = /\b(?:commitments?|pacing)\b/i;

const CHECKS = /^(?:check|control|diff(?:erence)?|variance|rounding)\b/i;
const ALL = /^(?:all|both|combined|together|sum)\b/i;

/** The columns of a table that is put together. */
interface MadeUp {
  names: TableColumn;
  figures: TableColumn;
  /** One for each row of words under the names. */
  words: readonly { row: number; column: TableColumn }[];
  /** The columns of the sheet that say what a row is of, as they are read. */
  ofRows: ReadonlyMap<TableColumn, TableColumn>;
  all: readonly TableColumn[];
}

/** What stands across the table, and what is under it. */
interface Settled {
  over: Over;
  figure: Figure;
  /** Nothing says whose the names are. */
  isGuess: boolean;
}

const NO_FIGURE = 'It has no figure under any name.';
const UNDER_THE_TOTAL = 'It stands under the total.';
const OF_ANOTHER = 'It belongs to a second table.';
/** What begins a line that says more of the ones over it: "of which signed". */
const OF_WHICH = /^(?:(?:there)?of which|o\/w)\b/i;
const A_PART = 'It is a part of the rows over it.';

class Across {
  private readonly contents: ReadonlyMap<number, Contents>;
  private named: Named[] = [];
  /** They are the years of a plan. */
  private areYears = false;
  private readonly left: Left[] = [];
  /** The columns that say what a row is of. */
  private readonly own: TableColumn[] = [];
  /** The one of them with the day of each row, where it is all that the rows say. */
  private days: TableColumn | null = null;
  /** The rows of words under the names. */
  private under: UnderNames[] = [];
  /** What a person should know of the rows. */
  private readonly ofRows: BookFinding[] = [];
  /** The words over all the names, where a row of them stands over the headings. */
  private over: readonly string[] = [];
  /** What each row of the sheet is. */
  private readonly rows = new Map<number, Row>();
  /** The end of the table, where another one stands under it. */
  private end: number;
  /** The row with the total of them all, or null. */
  private total: number | null = null;

  constructor(
    private readonly table: GridTable,
    private readonly context: SheetContext,
    private readonly file: FileNames,
  ) {
    this.contents = contentsOf(table);
    this.end = table.end;
  }

  private at(row: number, column: TableColumn): BookCell | undefined {
    return cellOf(this.table, row, column);
  }

  /* ---- What the columns are ---- */

  /** Sorts the columns, and says whether they are names over figures at all. */
  private sortColumns(): boolean {
    const { table } = this;
    const over = new Set<string>();
    const years: Named[] = [];
    for (const column of table.columns) {
      const groups = column.heading.groups ?? [];
      const heading =
        groups.length === 0
          ? column.heading
          : readHeading(this.at(table.header, column)?.text ?? '');
      const { filled = 0, numbers = 0 } = this.contents.get(column.index) ?? {};
      const isKnown = knownHeading(heading) !== null;
      const hasFigures = numbers * 2 > filled && (!isKnown || isOfFigures(heading));
      if (heading.text === '' || !(hasFigures || (filled === 0 && !isKnown))) {
        this.own.push(column);
        continue;
      }
      const at = { row: table.header, column: column.index };
      if (heading.isYear && heading.period !== null && groups.length === 0) {
        years.push({ name: heading.period.slice(0, 4), at, column, heading });
        continue;
      }
      // Figures at several dates are of the row, and are read elsewhere.
      if (heading.period !== null || heading.yearless !== null) return false;
      const left = this.leftOut(column, heading, filled);
      if (left !== null) {
        this.left.push(left);
        continue;
      }
      over.add(groups.join('\n'));
      this.named.push({ name: nameOver(heading), at, column, heading });
    }
    // Several names over the headings are of several figures each.
    const [words = '', another] = over;
    if (another !== undefined) return false;
    this.over = words === '' ? [] : words.split('\n');
    if (years.length > 0) {
      if (this.named.length > 0) return false;
      this.named = years;
      this.areYears = true;
    }
    return this.named.length > 1;
  }

  /** Why a column of figures is of no name, or null where its heading can be one. */
  private leftOut(column: TableColumn, heading: Heading, filled: number): Left | null {
    const words = heading.text;
    const left = (is: Left['is'], reason: Left['reason'], isLost = false): Left => ({
      column,
      heading,
      reason,
      isLost,
      is,
    });
    if (CHECKS.test(words)) return left('a check', () => 'it is a check of the others');
    if (heading.percent || this.areShares(column, filled))
      return left('a share', () => 'it is a share, which is worked out');
    if (isTotalName(words) || ALL.test(words)) return left('a sum', addsUp);
    if (namesNobody(words)) return left('of nobody', (over) => `it names no ${over}`, true);
    if (knownHeading(heading) !== null || namesFigure(heading))
      return left('given once', givenOnce, true);
    return null;
  }

  private areShares(column: TableColumn, filled: number): boolean {
    let shares = 0;
    for (let row = this.table.header + 1; row < this.end; row += 1)
      if (this.at(row, column)?.percent === true) shares += 1;
    return filled > 0 && shares * 2 > filled;
  }

  /** Whose names a column has. */
  private partyOf({ heading, index }: TableColumn): Party | null {
    return partyUnder(heading, this.contents.get(index)?.texts ?? new Set(), this.file);
  }

  /** Whose names the rows have. */
  private partiesOfRows(): Set<Party> {
    return new Set(this.own.flatMap((column) => this.partyOf(column) ?? []));
  }

  /** Finds the columns that add the names up, whatever they are called. */
  private settleSums(): void {
    const { named, left, file } = this;
    for (const one of left)
      if (one.is === 'given once' && this.isSumOf(one.column, named))
        Object.assign(one, { is: 'a sum', reason: addsUp, isLost: false });
    // A vehicle that takes half of every deal is as much as the others together, and has a name.
    const sums = named.filter(
      ({ name, heading, column }) =>
        !isKnownName(heading, name, file) &&
        this.isSumOf(
          column,
          named.filter((other) => other.column !== column),
        ),
    );
    this.named = named.filter((one) => !sums.includes(one));
    for (const { column, heading } of sums)
      left.push({ column, heading, reason: addsUp, isLost: false, is: 'a sum' });
  }

  private isSumOf(column: TableColumn, names: readonly Named[]): boolean {
    let compared = 0;
    let isOfSeveral = false;
    for (let row = this.table.header + 1; row < (this.total ?? this.end); row += 1) {
      if (isTotal(this.label(row))) continue;
      const said = this.apart(row, column, names);
      if (said === null) continue;
      if (said.isApart) return false;
      compared += 1;
      isOfSeveral ||= said.figures.filter((figure) => !D(figure).isZero()).length > 1;
    }
    return compared > 1 && isOfSeveral;
  }

  /** A figure of a row beside what the names of the row add up to; null where one of them is missing. */
  private apart(
    row: number,
    column: TableColumn,
    names: readonly Pick<Named, 'column'>[],
  ): { stated: string; sum: string; figures: string[]; isApart: boolean } | null {
    const stated = amountIn(this.at(row, column));
    const figures = names.flatMap((one) => amountIn(this.at(row, one.column)) ?? []);
    if (stated === null || figures.length === 0) return null;
    const sum = figures.reduce((all, figure) => all.plus(figure), D('0'));
    const isApart = sum
      .minus(stated)
      .abs()
      .gt(roundingOf([...figures, stated], '1'));
    const places = Math.max(...[...figures, stated].map(placesOf));
    return { stated, sum: sum.toFixed(places), figures, isApart };
  }

  /* ---- What the figures are ---- */

  /** The lines around the table, the words over all the names first. */
  private words(isAll: boolean): Words[] {
    const over = this.over.map((text) => ({
      text,
      from: 'the heading over the names',
      loose: false,
    }));
    return [...over, ...wordsAround(this.table, this.context.fileName, isAll)];
  }

  /** What a plan with a column for each year is of; null where the table is no plan of commitments. */
  private planned(): Figure | null {
    const words = this.words(this.context.only);
    const named = figureAround(words)?.named;
    const isOther =
      named?.is === 'figure' || (named?.is === 'moved' && named.what !== 'commitments');
    const says = words.find(({ text }) => OF_A_PLAN.test(text));
    const from = words.find(({ text }) => OF_COMMITMENTS.test(text));
    if (isOther || says === undefined || from === undefined) return null;
    return {
      heading: readHeading('Planned commitments'),
      field: null,
      why: `, as ${from.from} says`,
      noughtIsNothing: false,
      areFlows: false,
    };
  }

  private figure(): Figure | null {
    const { context, named } = this;
    const given = named.map(({ column }) => context.given?.[column.letter]);
    const read = (heading: string, why: string, areFlows = false): Figure => ({
      heading: readHeading(heading),
      field: null,
      why,
      noughtIsNothing: areFlows || heading === 'Commitment',
      areFlows,
    });
    const asField = (field: string): Figure => ({
      ...read('', ''),
      field,
      noughtIsNothing: field === 'committed' || field === 'amount',
      areFlows: field === 'amount',
    });
    const told = given.find((field) => typeof field === 'string');
    if (typeof told === 'string') return asField(told);
    const words = this.words(context.only);
    const found = figureAround(words);
    const asSaid = ({ from }: Words): string => `, as ${from} says`;
    if (found?.named.is === 'figure')
      return { ...read('', asSaid(found.from)), heading: found.named.heading };
    if (found?.named.is === 'moved' && found.named.what === 'commitments')
      return read('Commitment', asSaid(found.from));
    const flows = found?.named.is === 'moved' ? found.from : this.flowsSaid(words);
    if (flows !== undefined && this.hasDays()) return read('Amount', asSaid(flows), true);
    const type = found === null && this.hasDays() ? this.types() : null;
    if (type !== null) return read('Amount', `: ${namedAt(type)} says what each payment is`, true);
    const back = words.find(({ text }) => namesReturn(text));
    if (back !== undefined && this.hasDays() && this.goBothWays())
      return read(
        'Amount',
        `: ${back.from} names a return, and money paid in and money received are what one is worked out from`,
        true,
      );
    const shared = words.find(({ text }) => SHARED_OUT.test(text));
    if (found === null && shared !== undefined) return read('Commitment', asSaid(shared));
    const ofKind = context.kind === undefined ? undefined : FIGURE_OF[context.kind];
    return ofKind === undefined ? null : asField(ofKind);
  }

  /** Whether some amounts under the names are above nought and some below. */
  private goBothWays(): boolean {
    return goBothWays(
      this.table,
      this.named.map(({ column }) => column.index),
    );
  }

  /** Whether most rows are of days on which no account is drawn up. */
  private onOrdinaryDays(): boolean {
    const days = this.own.flatMap((column) =>
      [...cellsUnder(this.table, column)].flatMap(({ text }) => {
        const parts = dateParts(text);
        return parts === null ? [] : (oneDay(parts) ?? []);
      }),
    );
    return days.length > 0 && days.filter((day) => !closesMonth(day)).length * 2 >= days.length;
  }

  /** The column that says of each row which payment it is, whichever names it is of. */
  private types(): TableColumn | null {
    const amounts = this.named.map(({ column }) => column.index);
    return typeOfLines(this.table, this.own, amounts, wordsOfList(this.context, 'flow_type'));
  }

  private flowsSaid(words: readonly Words[]): Words | undefined {
    return words.find(({ text }) => OF_FLOWS.test(text));
  }

  /** Whether a column gives the day of each row. */
  private hasDays(): boolean {
    return (
      this.days !== null ||
      this.own.some(({ index }) => {
        const { filled = 0, dates = 0 } = this.contents.get(index) ?? {};
        return dates * 2 > filled;
      })
    );
  }

  /** The one unit the names say their amounts are in, or undefined where they say several. */
  private unitSaid(): Heading['unit'] | undefined {
    const units = new Set(this.named.map(({ column }) => column.heading.unit));
    const [unit] = units;
    return units.size === 1 ? unit : undefined;
  }

  /* ---- What the rows are ---- */

  /** The words a row begins with, among the columns that say what it is of. */
  private label(row: number): string {
    const first = this.own.find((column) => isValue(this.at(row, column)));
    return first === undefined ? '' : (this.at(row, first)?.text.trim() ?? '');
  }

  /** In how many columns a row says what it is of. */
  private wordsOf(row: number): number {
    return this.own.filter((column) => isValue(this.at(row, column))).length;
  }

  /** Whether a cell under a name says nothing of it: a blank, a dash, or a commitment of nothing. */
  private isNothing(cell: BookCell | undefined, { noughtIsNothing }: Figure): boolean {
    if (!isValue(cell)) return true;
    const amount = noughtIsNothing ? amountIn(cell) : null;
    return amount !== null && D(amount).isZero();
  }

  /** Where a second table with the same names across stands under this one, and where its rows end. */
  private findSecond(): BookFinding[] {
    const { table, named } = this;
    for (let row = table.header + 1; row < table.end; row += 1) {
      const again = named.filter(({ column, heading }) => {
        const cell = this.at(row, column);
        return cell !== undefined && readHeading(cell.text).text === heading.text;
      });
      if (again.length * 2 <= named.length || table.repeats.has(row)) continue;
      // Its title stands right over it.
      const isUnderTitle =
        this.label(row - 1) !== '' &&
        !named.some(({ column }) => isValue(this.at(row - 1, column)));
      this.end = isUnderTitle ? row - 1 : row;
      let last = table.end - 1;
      while (last > row && rowText(table.grid.rows[last] ?? []) === '') last -= 1;
      for (let of = this.end; of < table.end; of += 1)
        this.rows.set(of, { is: 'left', reason: OF_ANOTHER });
      return [
        say(
          'second_table',
          'warning',
          `Rows ${this.end + 1} to ${last + 1} are a second table with the same names across, and are not read. Give that table a sheet of its own.`,
          null,
          cellAt(table, this.end, this.own[0]?.index ?? 0),
        ),
      ];
    }
    return [];
  }

  /** The row that adds all the others up: what stands under it is no row of the table. */
  private findTotal(): void {
    let records = 0;
    for (let row = this.table.header + 1; row < this.end; row += 1) {
      const label = this.label(row);
      if (A_TOTAL.test(label)) {
        if (records > 0 && !/\bsub/i.test(label)) this.total = row;
      } else if (this.named.some(({ column }) => isValue(this.at(row, column)))) records += 1;
    }
  }

  private sortRows(figure: Figure, over: Over): void {
    const { table, context, named, days, end } = this;
    const leftOut = new Set((context.choice?.leaveOut ?? []).map((row) => row - 1));
    const settled = new Map<number, Row>();
    for (const row of table.repeats) settled.set(row, { is: 'left', reason: REASONS.repeat });
    for (const row of leftOut) settled.set(row, { is: 'left', reason: REASONS.leftOut });
    for (const { row, heading } of this.under)
      if (!settled.has(row)) settled.set(row, { is: 'left', reason: saysOfNames(heading) });
    if (days !== null && over !== 'year') {
      const { areFlows } = figure;
      const isNothing = (cell: BookCell | undefined): boolean => this.isNothing(cell, figure);
      const words = this.words(context.only);
      const input = { table, days, named, over, areFlows, words, settled, end, isNothing };
      const { rows, findings } = sortDays(input);
      for (const [row, sort] of rows) this.rows.set(row, sort);
      this.ofRows.push(...findings);
      return;
    }
    const total = this.total ?? end;
    const sort = (row: number): Row => {
      const label = this.label(row);
      const words = this.wordsOf(row);
      // A line that names one thing under the total of all rows says more of the columns, not of a row.
      if (row > total && words < 2 && rowText(table.grid.rows[row] ?? []) !== '')
        return { is: 'left', reason: isTotalName(label) ? REASONS.workedOut : UNDER_THE_TOTAL };
      if (isTotal(label)) return { is: 'every' };
      if (OF_WHICH.test(label)) return { is: 'left', reason: A_PART };
      const cells = named.map(({ column }) => this.at(row, column));
      if (cells.some((cell) => !this.isNothing(cell, figure))) return { is: 'record' };
      const isBlank = cells.every((cell) => (cell?.kind ?? 'empty') === 'empty');
      return isBlank && words < 2 ? { is: 'every' } : { is: 'left', reason: NO_FIGURE };
    };
    for (let row = table.header + 1; row < end; row += 1)
      this.rows.set(row, settled.get(row) ?? sort(row));
  }

  /* ---- The table put together ---- */

  /** Whether a title names a company: "Trial Cedar Labs, revenue" over "Services | Products". */
  private isOfOneCompany(): boolean {
    const { table, context } = this;
    return factsAround(table, 'mark', context.fileName).names.some(({ value }) =>
      isOneCompany(value),
    );
  }

  /** Whose the names are and what the figures under them, or what to say where one is not known. */
  private settleNames(): Settled | ReadByFigure | null {
    const { table, context, file, named, left, days } = this;
    const figure = this.figure();
    const whose = partyAcross({
      names: named,
      rows: this.partiesOfRows(),
      said: this.words(true).map(({ text }) => text),
      file,
      lists: context,
      areOfSomebody: days !== null && figure !== null,
      isOfOne: this.isOfOneCompany(),
    });
    if (whose === null) return null;
    const { party, isSaid, isGuess = false } = whose;
    // By their form alone, names are none beside a figure that is given for the row as a whole.
    if (!isSaid && left.some(({ is }) => is === 'given once')) return null;
    if (figure !== null) return { over: party, figure, isGuess };
    return { recognition: notRead(table, null, this.noFigure(party)), turned: null };
  }

  /** A plan of commitments has a row for each vehicle, and one alone. */
  private settlePlan(): Settled | ReadByFigure | null {
    const figure = this.planned();
    if (figure === null) return null;
    const refuse = (message: string): ReadByFigure => ({
      recognition: notRead(this.table, 'commitment_plan', say('plan_by_year', 'warning', message)),
      turned: null,
    });
    if (!this.partiesOfRows().has('vehicle'))
      return refuse(
        'It plans commitments for each year and names no vehicle. A commitment plan is kept by vehicle and year, so nothing of it is read.',
      );
    if (this.namesAgain('vehicle'))
      return refuse(
        'It plans commitments for each year with more than one row for a vehicle. A commitment plan has one figure for each vehicle and year, so it is not read. Add the rows of each vehicle up on one line.',
      );
    return { over: 'year', figure, isGuess: false };
  }

  /** Whether more rows with figures are of one of these names, or give none. */
  private namesAgain(party: Party): boolean {
    const column = this.own.find((one) => this.partyOf(one) === party);
    const seen = new Set<string>();
    for (let row = this.table.header + 1; row < (this.total ?? this.end); row += 1) {
      const label = this.label(row);
      if (isTotal(label) || OF_WHICH.test(label) || column === undefined) continue;
      if (!this.named.some((one) => isValue(this.at(row, one.column)))) continue;
      const name = normalizeName(this.at(row, column)?.text ?? '');
      if (name === '' || seen.has(name)) return true;
      seen.add(name);
    }
    return false;
  }

  run(): ReadByFigure | null {
    const { table, context, file } = this;
    if (!this.sortColumns()) return null;
    const second = this.findSecond();
    this.days = this.areYears ? null : daysDown(table, this.own, this.named);
    this.under = rowsUnderNames(table, this.own, this.named, file);
    this.findTotal();
    this.settleSums();
    const { named, left } = this;
    const names = named.map(({ name }) => normalizeName(name));
    if (named.length < 2 || new Set(names).size < names.length) return null;
    // A person who gives a column of sums a field wants the row as a whole.
    if (left.some(({ column }) => typeof context.given?.[column.letter] === 'string')) return null;
    const unit = this.unitSaid();
    if (unit === undefined) return null;
    const settled = this.areYears ? this.settlePlan() : this.settleNames();
    if (settled === null || 'recognition' in settled) return settled;
    const { over, figure, isGuess } = settled;
    this.sortRows(figure, over);

    const columns = this.madeUp(over, { ...figure.heading, unit: unit ?? figure.heading.unit });
    const { figures } = columns;
    const together = laidOut(table, columns.all, this.laid(columns, figure));
    const given = {
      ...context.given,
      // "Fund" can be over our own vehicles as well, and here it is settled whose they are.
      ...(over === 'fund' ? { [NAMES]: over } : {}),
      ...(figure.field === null ? {} : { [FIGURES]: figure.field }),
    };
    const found = nameByContents(together, recognizeTable(together, { ...context, given }), file);
    const read = found.columns.find(({ column }) => column === figures);
    const field = found.kind === null ? undefined : bookField(found.kind, read?.field ?? '');
    if (!found.use || field === undefined || !isMoney(field)) return null;
    const layout = say(
      'by_name',
      'note',
      `It has a column for each ${over}: each row is read once for every ${over} it has a figure under. Each figure is read as "${field.label}"${figure.why}.`,
      null,
      named[0]?.column.cell,
    );
    // What is only taken for granted is said, and teaches the other sheets nothing.
    const sureOf = (use: ColumnUse): ColumnUse =>
      isGuess && use.column === columns.names ? { ...use, strength: 'weak' } : use;
    return {
      recognition: {
        ...found,
        columns: found.columns.filter((use) => use.field !== null).map(sureOf),
        notes: [
          layout,
          ...this.columnsNotRead(columns, over, found.columns),
          ...this.sumsApart(over),
          ...this.ofRows,
          ...second,
          ...(found.notes ?? []),
        ],
      },
      turned: {
        table: together,
        // The type of some payments is in the title: "Distributions by vehicle".
        facts: (around) => ({ ...around, titles: [...this.over, ...titlesOf(table)] }),
        entry: (sheet) => this.entryOf(sheet, together, columns),
      },
    };
  }

  /** The columns of the table that is put together: those of the rows, and what stands over the figures. */
  private madeUp(over: Over, heading: Heading): MadeUp {
    const { table, named, under, own, days } = this;
    const width = Math.max(...table.columns.map(({ index }) => index)) + 1;
    const cell = named[0]?.column.cell ?? '';
    const names: TableColumn = {
      index: width,
      letter: NAMES,
      heading: readHeading(CALLED[over].heading),
      cell,
      place: 'the name over each column',
      isMadeUp: true,
    };
    const figures: TableColumn = {
      index: width + 1,
      letter: FIGURES,
      heading,
      cell,
      place: 'the figures under each name',
      isMadeUp: true,
    };
    const words = under.flatMap(({ row, heading: said }, i) =>
      said === null
        ? []
        : [
            {
              row,
              column: {
                index: width + 2 + i,
                letter: `the words in row ${row + 1}`,
                heading: said,
                cell: cellAt(table, row, named[0]?.column.index ?? 0),
                place: `the words in row ${row + 1}`,
                ...(isValue(this.at(row, own[0] ?? names)) ? {} : { isMadeUp: true as const }),
              },
            },
          ],
    );
    // A day of figures is the one they are at, whatever stands over it, and a payment has its own.
    const asDays = readHeading(heading.key === 'amount' ? 'Date' : 'As of');
    const ofRows = new Map(
      own.map((column) => [
        column,
        column === days ? { ...column, heading: { ...asDays, text: column.heading.text } } : column,
      ]),
    );
    const all = [...ofRows.values(), names, ...words.map(({ column }) => column), figures];
    return { names, figures, words, ofRows, all };
  }

  /** What to say where the names are known and what stands under them is not. */
  private noFigure(party: Party): BookFinding {
    const { named } = this;
    const shown = named.slice(0, 3).map(({ name, column }) => `${column.letter} "${name}"`);
    const more = named.length - shown.length;
    const which = more > 0 ? `${shown.join(', ')} and ${more} more` : listed(shown);
    const arePaid = this.goBothWays() || this.onOrdinaryDays();
    const what = !this.hasDays() ? 'Commitments' : arePaid ? 'Cash flows' : 'Values';
    return say(
      'by_party',
      'warning',
      `It has a column for each ${party} (${which}), and nothing says what the figures under them are, so it is not read. Say what the rows are, or write it in a line over the table, such as "${what} by ${party}".`,
      null,
      named[0]?.column.cell,
    );
  }

  /** Why nothing is read of a column, with the cells it holds on the sheet. */
  private columnsNotRead(
    { ofRows, words }: MadeUp,
    over: Over,
    uses: readonly ColumnUse[],
  ): BookFinding[] {
    const { table, context, left, named, under } = this;
    const notKnown = under.filter(({ row }) => {
      const made = words.find((one) => one.row === row)?.column;
      return (uses.find(({ column }) => column === made)?.field ?? null) === null;
    });
    const ofColumns = table.columns.flatMap((column) => {
      const held = cellsHeld(table, column);
      const read = ofRows.get(column);
      const use = uses.find((one) => one.column === read);
      if (use !== undefined) return use.field === null ? [whyLeftOut(use, held)] : [];
      const sum = left.find((one) => one.column === column);
      if (sum !== undefined)
        return [
          whyLeftOut(
            { ...unread(column, sum.reason(over)), ...(sum.isLost ? { unknown: true } : {}) },
            held,
          ),
        ];
      const isNamed = named.some((one) => one.column === column);
      return isNamed && context.given?.[column.letter] === null
        ? [whyLeftOut(unread(column, 'you left it out'), held)]
        : [];
    });
    return [...ofColumns, ...notKnown.map((row) => sayNotKnown(table, named, row))];
  }

  /** The totals of rows that are not what the names of the row add up to. */
  private sumsApart(over: Over): BookFinding[] {
    const { left, named } = this;
    const others = left.filter(({ is }) => is === 'of nobody');
    const all = [...named, ...others];
    return left.flatMap(({ is, column }) => {
      if (is !== 'a sum') return [];
      const rows: { row: number; stated: string; sum: string }[] = [];
      for (const [row, one] of this.rows) {
        const said = one.is === 'record' ? this.apart(row, column, named) : null;
        if (said?.isApart === true && this.apart(row, column, all)?.isApart === true)
          rows.push({ row, ...said });
      }
      const [first] = rows;
      if (first === undefined) return [];
      const where = `row${rows.length > 1 ? 's' : ''} ${spans(rows.map(({ row }) => row + 1))}`;
      const there = rows.length > 1 ? `in row ${first.row + 1}` : 'there';
      return [
        say(
          'total_disagrees',
          'warning',
          `${upper(columnWords(column))} is not the sum of the columns of the ${CALLED[over].many} in ${where}: it states ${first.stated} ${there}, and they add up to ${first.sum}. Check that no ${over} is missing.`,
          null,
          cellAt(this.table, first.row, column.index),
        ),
      ];
    });
  }

  /** The rows of the table that is put together: those of the sheet once for every name. */
  private laid({ names, figures, words }: MadeUp, figure: Figure): Laid[] {
    const { own, context } = this;
    const rows: Laid[] = [];
    for (const { name, at, column } of this.named) {
      if (context.given?.[column.letter] === null) continue;
      const currency = currencyOver(column);
      for (const [row, { is }] of [...this.rows].sort(([a], [b]) => a - b)) {
        const isBlank = this.isNothing(this.at(row, column), figure);
        if (is === 'left' || (is === 'record' && isBlank)) continue;
        const cells = new Map<number, Placed>(
          own.map(({ index }) => [index, { at: { row, column: index } }]),
        );
        // A name on a line without a figure would make a record of it.
        if (is === 'record') {
          cells.set(names.index, { at, cell: { text: name, kind: 'text', percent: false } });
          for (const said of words)
            cells.set(said.column.index, { at: { row: said.row, column: column.index } });
        }
        cells.set(figures.index, { at: { row, column: column.index } });
        rows.push({ row, cells, currency });
      }
    }
    return rows;
  }

  /** The entry of the sheet as the file has it, from that of the table that was put together. */
  private entryOf(sheet: BookSheet, together: GridTable, { figures, ofRows }: MadeUp): BookSheet {
    const { table, named, context } = this;
    const skipped = new Map<number, BookSheet['skipped'][number]>();
    const skip = (row: number, reason: string): void => {
      const text = rowText(table.grid.rows[row] ?? []);
      const why = text === '' ? REASONS.empty : reason;
      if (!skipped.has(row)) skipped.set(row, { row: row + 1, reason: why, text });
    };
    for (let row = table.top; row < table.headerTop; row += 1) skip(row, REASONS.title);
    for (const [row, one] of this.rows) if (one.is === 'left') skip(row, one.reason);
    for (const { row, reason } of sheet.skipped) skip(row - 1, reason);
    const entries = new Map(together.columns.map((column, i) => [column, sheet.columns[i]]));
    return {
      ...sheet,
      headerRow: table.header + 1,
      columns: table.columns.map((column) => {
        const isNamed = named.some((one) => one.column === column);
        const isRead = isNamed && context.given?.[column.letter] !== null;
        const read = entries.get(isRead ? figures : (ofRows.get(column) ?? column));
        const entry = columnOf(table, column);
        return read === undefined ? entry : { ...entry, field: read.field, scale: read.scale };
      }),
      skipped: [...skipped.values()].sort((a, b) => a.row - b.row),
    };
  }
}

/** What the words under the names are, where a row of them stands. */
const saysOfNames = (heading: Heading | null): string =>
  heading === null
    ? 'It says something of each name, and no heading says what.'
    : `It gives the ${inSentence(heading.text)} of each name.`;

const addsUp = (over: Over): string => `it adds up the columns of the ${CALLED[over].many}`;
const givenOnce = (over: Over): string =>
  `it is given once for all the ${CALLED[over].many}, and nothing says whose it is`;

/** How many places a figure shows behind its point. */
function placesOf(figure: string): number {
  const point = figure.indexOf('.');
  return point < 0 ? 0 : figure.length - point - 1;
}

/** The name a heading is, without the unit and the currency it says its amounts are in. */
const nameOver = (heading: Heading): string =>
  heading.unit === null && heading.currency === null ? heading.text : wordsBeside(heading);

/** What a name says of the currency of the amounts under it. */
function currencyOver(column: TableColumn): SaidOver<string> | null {
  const { currency } = column.heading;
  return currency === null ? null : { named: currency, words: namedAt(column), cell: column.cell };
}

/**
 * Reads a table with a name over each column of figures, or gives null where it is none, or where
 * it is not certain whose the names are or what the figures are.
 */
export const recognizeAcross = (
  table: GridTable,
  context: SheetContext,
  names: FileNames,
): ReadByFigure | null =>
  // One that checks the others is known by its name.
  context.kind === undefined && noRecordsReason(table.grid.name) !== null
    ? null
    : new Across(table, context, names).run();
