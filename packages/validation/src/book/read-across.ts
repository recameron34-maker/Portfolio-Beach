import { D } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { CALLS_OF_VEHICLES } from './accounts-of-clients.js';
import {
  askWorth,
  daysDown,
  namesReturn,
  sayWorth,
  sortDays,
  worthAtTheEnd,
} from './across-days.js';
import {
  apartFrom,
  cellOf,
  isCheck,
  isNotSettled,
  isOfWhich,
  isSum,
  isTotal,
  NO_FIGURE,
  notTheSum,
  sortLabelled,
  totalRow,
} from './across-parts.js';
import type { Apart, Figure, Labelled, Left, Named, Row } from './across-parts.js';
import { SAID_OF_ITS_ROWS } from './by-figure.js';
import type { ReadByFigure, Turned } from './by-figure.js';
import { clientParts, partsNotRead, readTheWhole } from './client-parts.js';
import {
  ALL_AHEAD,
  NO_DAYS_DOWN,
  STILL_AHEAD,
  areWithoutDays,
  closingsDown,
  sayToDate,
} from './closings-down.js';
import type { ClosingsDown } from './closings-down.js';
import { cellsUnder, columnWords, isMoney, namedAt, whyNoRecord } from './columns.js';
import { contentsOf } from './contents.js';
import type { Contents } from './contents.js';
import { figureInTheCorner, isOverItsFigures } from './corner-figure.js';
import { sayInTheCorner, wordOfNames } from './corner-word.js';
import type { Corner } from './corner-word.js';
import {
  figureAround,
  figureOf,
  isOfFigures,
  isOnlyDay,
  isCashHeld,
  isPaid,
  sharesOut,
  wordsAround,
} from './figures.js';
import type { Words } from './figures.js';
import {
  fieldsOfHeading,
  knownHeading,
  nameIn,
  namesFigure,
  oneDay,
  readHeading,
  wordsBeside,
} from './headings.js';
import type { Heading } from './headings.js';
import { areDaysOfPayments, paymentsSaid } from './days-of-payments.js';
import type { DayOver } from './days-of-payments.js';
import { closesMonth } from './history.js';
import { nameByContents } from './identity.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import { amountIn } from './ledger-form.js';
import { areLinesOfAReturn, namesInvestment, rowOfItsValue } from './lines-of-a-return.js';
import type { FileNames } from './names.js';
import { withArticle } from './no-place.js';
import { goBothWays } from './payments.js';
import { isPivot } from './pivot.js';
import {
  areOfYears,
  hasFigure,
  ofCommitments,
  saysBoth,
  saysOfYear,
  wholePlan,
} from './plan-by-year.js';
import type { WholePlan } from './plan-by-year.js';
import { withPlanned } from './planned.js';
import { cellsHeld, whyLeftOut } from './read-table.js';
import type { BookCell } from './reading.js';
import { recognizeTable } from './recognize-table.js';
import { noRecordsOf } from './recognize.js';
import type { ColumnUse, Recognition, SheetContext } from './recognize.js';
import { headingBesideDays, isWithOne, wordsOverDay } from './rows-by-day.js';
import { columnsRead, REASONS, rowText } from './rows.js';
import { entryOfSheet } from './sheet-entry.js';
import { factsAround, titlesOf } from './sheet-facts.js';
import type { SheetFacts } from './sheet-facts.js';
import { inSentence, listed, say, upper } from './say.js';
import { groupedBy } from './sections.js';
import { areSumsOfPeriods, byDay } from './sums-by-period.js';
import { cellAt, placeAt } from './table.js';
import type { GridTable, SaidOver, TableColumn, WorthAt } from './table.js';
import { valueNamed, wordsOfList } from './terms.js';
import { laidOut } from './turn.js';
import type { Laid, Placed } from './turn.js';
import { typeOfLines } from './types-by-cells.js';
import { isOfAHolder, isOfEach, isOfInvestments } from './second-line.js';
import { rowsUnderNames, sayNotKnown, wordAt } from './under-names.js';
import type { UnderNames } from './under-names.js';
import { isValue } from './unfold.js';
import { dateParts } from './values.js';
import {
  areYearsOfOne,
  askWhose,
  besideOthers,
  CALLED,
  isKnownName,
  isNameWithYear,
  isOneCompany,
  isParty,
  isVehicleName,
  namesNobody,
  partyAcross,
  partyOfNames,
  partyUnder,
} from './whose.js';
import type { Over, Party } from './whose.js';
import { answered, notRead, OF_A_PLAN, unread } from './wide.js';

/*
 * A table with names across the top (decision 0041, D7): a client on each row and a column for
 * each vehicle. Every filled cell is a record of its own, of the row it stands on and of the name
 * over it. The table is put together again with a row for each of them and the name in a column,
 * and read like any other; its entry on the page is of the sheet as the file has it. It is read
 * only where three things are certain: whose the names are, what the figures are, and what the
 * rows are of. Where one of them is not, nothing here is read, and what is said of it is said
 * elsewhere. A column for each day is the same where payments stand under it (D51): every filled
 * cell is a payment of its row, on the day over it.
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

/** The columns of a table that is put together. */
interface MadeUp {
  names: TableColumn;
  figures: TableColumn;
  /** One for each row of words under the names. */
  words: readonly { row: number; column: TableColumn }[];
  /** The columns of the sheet that say what a row is of, as they are read. */
  ofRows: ReadonlyMap<TableColumn, TableColumn>;
  /** One for the days in the names of closings, or null. */
  dayOfEach: TableColumn | null;
  all: readonly TableColumn[];
}

/** What a table that is put together is recognized as. */
interface Recognized {
  columns: MadeUp;
  together: GridTable;
  found: Recognition;
}

/** What stands across the table, and what is under it. */
interface Settled {
  over: Over;
  figure: Figure;
  /** Nothing says whose the names are. */
  isGuess: boolean;
}

/** A cell that is put together out of what others say. */
const asCell = (text: string, kind: BookCell['kind']): BookCell => ({
  text,
  kind: text === '' ? 'empty' : kind,
  percent: false,
});
const OF_ANOTHER = 'It belongs to a second table.';
const IN_PERCENT = 'It gives percentages, where the other rows give amounts.';
const OVER_PERCENT = 'It stands over rows with percentages.';
const IS_OPEN = 'nothing of it is settled yet, and what is only expected is not on record';
/** Whether the figures under some names are what was committed, and no payments: "Amount" can be both. */
const isCommitted = ({ heading, field, areFlows }: Figure): boolean =>
  field === 'committed' ||
  (!areFlows && fieldsOfHeading('commitment', heading)[0]?.field === 'committed');

class Across {
  private readonly contents: ReadonlyMap<number, Contents>;
  private named: Named[] = [];
  /** They are the years of a plan. */
  private areYears = false;
  /** They are the days of some payments. */
  private areDays = false;
  /** The row with the plan of one vehicle as a whole, where the others are its parts. */
  private whole: { row: number; isSum: boolean } | null = null;
  private readonly left: Left[] = [];
  /** The columns that say what a row is of. */
  private readonly own: TableColumn[] = [];
  /** The word over the first of them, where it says what the names across are. */
  private corner: Corner | null = null;
  /** The same word where it says what the figures are: "Fair value" over companies. */
  private inCorner: Words | null = null;
  /** The one of them with the day of each row, where it is all that the rows say. */
  private days: TableColumn | null = null;
  /** The one of them that says only what the figures under some days are, and of nobody: "Net cash flow". */
  private labels: TableColumn | null = null;
  /** The rows of words under the names. */
  private under: UnderNames[] = [];
  /** What a person should know of the rows. */
  private readonly ofRows: BookFinding[] = [];
  /** Where it says what the investments are worth. */
  private readonly worth: WorthAt[] = [];
  /** The words over all the names, where a row of them stands over the headings. */
  private over: readonly string[] = [];
  /** What each row of the sheet is. */
  private readonly rows = new Map<number, Row>();
  /** The end of the table, where another one stands under it. */
  private end: number;
  /** The row with the total of them all, or null. */
  private total: number | null = null;
  /** The closings down the side, where the names are the clients who signed at them. */
  private closings: ClosingsDown | null = null;
  /** What to ask of the names where nothing on the sheet is read, and only a person can tell. */
  question: Recognition | null = null;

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
    const days: Named[] = [];
    const periods: Pick<Named, 'column' | 'heading'>[] = [];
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
      const isName = isNameWithYear(heading, this.file);
      const isOfGroup = groups.length > 0 && !areOfYears(groups);
      const year = isName || isOfGroup ? null : yearOf(heading);
      if (year !== null) {
        years.push({ name: year, at, column, heading });
        continue;
      }
      const day = isName ? null : dayOver(heading);
      if (day !== null) {
        over.add(wordsOverDay(groups, wordsOfList(this.context, 'flow_type')));
        days.push({ name: day, at, column, heading });
        continue;
      }
      if (!isName && (heading.period !== null || heading.yearless !== null)) {
        periods.push({ column, heading });
        continue;
      }
      const left = this.leftOut(column, heading, filled);
      if (left !== null) {
        this.left.push(left);
        continue;
      }
      over.add(groups.join('\n'));
      this.named.push({ name: nameIn(heading), at, column, heading });
    }
    // "H1 2026", "2026" and "YTD" beside some days add them up.
    const isTheirSum = ({ column }: Pick<Named, 'column'>): boolean =>
      days.length > 1 && this.isSumOf(column, days);
    for (const { column, heading } of [...periods, ...years, ...this.named].filter(isTheirSum))
      this.left.push({ column, heading, reason: addsUp, isLost: false, is: 'a sum' });
    // Figures at several dates are of the row, and are read elsewhere.
    if (!periods.every(isTheirSum)) return false;
    // Several names over the headings are of several figures each.
    const [words = '', another] = over;
    if (another !== undefined) return false;
    this.over = words === '' ? [] : words.split('\n');
    this.named = this.named.filter((one) => !isTheirSum(one));
    if (areYearsOfOne(this.named.map(({ heading }) => heading))) return false;
    const [apart, others] = [years.filter((one) => !isTheirSum(one)), days].filter(
      (of) => of.length > 0,
    );
    if (apart !== undefined) {
      if (this.named.length > 0 || others !== undefined) return false;
      this.named = apart;
      this.areYears = apart !== days;
      this.areDays = apart === days;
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
    if (isCheck(words)) return left('a check', () => 'it is a check of the others');
    if (heading.percent || this.areShares(column, filled))
      return left('a share', () => 'it is a share, which is worked out');
    if (isSum(words)) return left('a sum', addsUp);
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

  /** The word over the first column where it is one of the names across: "Vehicle" over companies. */
  private inTheCorner(): Corner | null {
    const { context, contents, file, named } = this;
    const [column] = this.own;
    if (column === undefined || named.some((one) => one.column.index < column.index)) return null;
    const party = bookField(context.kind ?? 'holding', context.given?.[column.letter] ?? '')?.party;
    const cells = contents.get(column.index);
    const across = named.map(({ name }) => name);
    return wordOfNames({ column, cells, across, told: isParty(party) ? party : null }, file);
  }

  /** What the rows beside some days go by, where the cell over them says nothing of them. */
  private besideDays(): Corner | null {
    const { table, file, named } = this;
    const [column] = this.own;
    if (!this.areDays || column === undefined) return null;
    const days = named.map((day) => day.column);
    const said = this.words(true).map(({ text }) => text);
    const rows = headingBesideDays(table, column, days, { said, file });
    return rows === null ? null : { column, rows, names: '', isWhole: false, isGuess: false };
  }

  /** Whether the rows beside some days are our vehicles, all of them with the investment of the title. */
  private areOursWithOne(): boolean {
    const [whose, another] = this.areDays ? this.partiesOfRows() : [];
    const { table, context, file } = this;
    return whose === 'vehicle' && another === undefined && isWithOne(table, context.fileName, file);
  }

  /** A column of the rows with the heading they go by. */
  private headed(column: TableColumn): TableColumn {
    const { corner, inCorner } = this;
    if (inCorner !== null && column === this.own[0]) return { ...column, heading: readHeading('') };
    return column === corner?.column ? { ...column, heading: corner.rows } : column;
  }

  private textsOf({ index }: TableColumn): ReadonlySet<string> {
    return this.contents.get(index)?.texts ?? new Set();
  }

  /** Whose names a column has. */
  private partyOf(column: TableColumn): Party | null {
    return partyUnder(this.headed(column).heading, this.textsOf(column), this.file);
  }

  /** A column of the rows with the heading it goes by beside the names across. */
  private beside(column: TableColumn, over: Over): TableColumn {
    const own = this.headed(column);
    if (!isParty(over)) return own;
    return {
      ...own,
      heading: besideOthers(own.heading, this.textsOf(column), over, this.file),
    };
  }

  /** Whose names the rows have. */
  private partiesOfRows(): Set<Party> {
    const parties = new Set(this.own.flatMap((column) => this.partyOf(column) ?? []));
    // With nothing over them our own vehicles are known by their form, and are not named again.
    const [first] = this.own;
    const isBlank = first !== undefined && this.headed(first).heading.text === '';
    if (isBlank && partyOfNames([...this.textsOf(first)], this.file) === 'vehicle')
      parties.add('vehicle');
    return parties;
  }

  /** Finds the columns that add the names up, whatever they are called. */
  private settleSums(): void {
    const { named, left, file } = this;
    for (const one of left)
      if (one.is === 'given once' && this.isSumOf(one.column, named))
        Object.assign(one, { is: 'a sum', reason: addsUp, isLost: false });
    // "Closing total" is headed like the number of a closing, and adds up what was signed at each.
    for (const column of this.own.filter((one) => !this.areDays && this.isSumOf(one, named))) {
      this.own.splice(this.own.indexOf(column), 1);
      left.push({ column, heading: column.heading, reason: addsUp, isLost: false, is: 'a sum' });
    }
    // A vehicle that takes half of every deal is as much as the others together, and has a name.
    const sums = named.filter(
      ({ name, heading, column }) =>
        !this.areDays &&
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

  private isSumOf(column: TableColumn, names: readonly Pick<Named, 'column'>[]): boolean {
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
  ): Apart | null {
    return apartFrom(
      this.at(row, column),
      names.map((one) => this.at(row, one.column)),
    );
  }

  /* ---- What the figures are ---- */

  /** The lines around the table, the words over all the names first. */
  private words(isAll: boolean): Words[] {
    const over = this.over.map((text) => ({
      text,
      from: 'the heading over the names',
      loose: false,
    }));
    const corner = this.inCorner === null ? [] : [this.inCorner];
    return [...over, ...corner, ...wordsAround(this.table, this.context.fileName, isAll)];
  }

  /** What a plan with a column for each year is of; null where the table is no plan of commitments. */
  private planned(): Figure | null {
    const words = this.words(this.context.only);
    const named = figureAround(words)?.named;
    const isOther =
      named?.is === 'figure' || (named?.is === 'moved' && named.what !== 'commitments');
    const isPlan =
      words.some(({ text }) => OF_A_PLAN.test(text)) ||
      this.named.some((one) => this.saysOf(one).some((text) => saysOfYear(text) === 'planned'));
    const from = ofCommitments(words);
    if (isOther || !isPlan || from === undefined) return null;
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
    const asSaid = ({ from }: Words): string => `, as ${from} says`;
    const paid = this.areDays ? paymentsSaid(words) : undefined;
    if (paid !== undefined) return read('Amount', asSaid(paid), true);
    // The lines say it themselves, under whatever a title calls the returns worked out from them.
    const typed = this.areDays && this.areOfAReturn(this.dayOf()) ? this.types() : null;
    if (typed !== null)
      return read('Amount', `: ${namedAt(typed)} says what each payment is`, true);
    const found = figureAround(words);
    if (
      found?.named.is === 'figure' &&
      isCashHeld(found.named.heading) &&
      this.arePaymentsBothWays()
    )
      return read('Amount', ': some are above nought and some below, as payments are', true);
    if (found?.named.is === 'figure') return this.asNamed(found.named.heading, asSaid(found.from));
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
    const shared = words.find(({ text }) => sharesOut(text));
    if (found === null && shared !== undefined) return read('Commitment', asSaid(shared));
    if (found === null && this.onOrdinaryDays() && this.goBothWays())
      return read(
        'Amount',
        ': some are above nought and some below, each on a day of its own, as payments are',
        true,
      );
    const ofKind = context.kind === undefined ? undefined : FIGURE_OF[context.kind];
    return ofKind === undefined ? this.figureOfSum() : asField(ofKind);
  }

  /**
   * A figure under the name it goes by. Money that moved is a payment on each ordinary day, and at
   * the ends of quarters where it falls from one to the next, which no total to date does.
   */
  private asNamed(heading: Heading, why: string): Figure {
    const { kind } = this.context;
    const areFlows =
      isPaid(heading) &&
      this.hasDays() &&
      (kind === undefined ? this.onOrdinaryDays() || this.fallBack() : kind === 'cash_flow');
    return { heading, field: null, why, noughtIsNothing: areFlows, areFlows };
  }

  /** Whether what stands under the names falls often from one day to the next. */
  private fallBack(): boolean {
    const day = this.own.find(({ index }) => {
      const { filled = 0, dates = 0 } = this.contents.get(index) ?? {};
      return dates * 2 > filled;
    });
    if (day === undefined) return false;
    const whose = this.own.flatMap(({ index }) => (index === day.index ? [] : [index]));
    return areSumsOfPeriods(
      this.named.flatMap(({ column: { index: amount } }) =>
        byDay({ ...this.table, end: this.end }, { whose, day: day.index, amount }),
      ),
      [],
    );
  }

  /** What the column that adds the names up is called, where nothing else says it: "Total cost". */
  private figureOfSum(): Figure | null {
    const { left, named } = this;
    const others = left.filter(({ is }) => is === 'of nobody');
    const found = left.flatMap(({ is, column, heading }) => {
      const figure = is === 'a sum' ? figureOf(heading) : null;
      if (figure === null || figure.is === 'left out') return [];
      const adds = this.isSumOf(column, named) || this.isSumOf(column, [...named, ...others]);
      return adds ? [{ column, heading }] : [];
    });
    const [sum, another] = found;
    if (sum === undefined || another !== undefined) return null;
    return this.asNamed(sum.heading, `: ${namedAt(sum.column)} adds them up`);
  }

  /** Whether some amounts under the names are above nought and some below. */
  private goBothWays(): boolean {
    return goBothWays(
      this.table,
      this.named.map(({ column }) => column.index),
    );
  }

  /** Whether what stands under some days was paid on them, in and out. */
  private arePaymentsBothWays(): boolean {
    return this.areDays && this.goBothWays() && areDaysOfPayments(this.table, this.dayOf());
  }

  /** Whether most rows are of days on which no account is drawn up. */
  private onOrdinaryDays(): boolean {
    const said = this.areDays
      ? this.named.map(({ name }) => name)
      : this.own.flatMap((column) => [...cellsUnder(this.table, column)].map(({ text }) => text));
    // "03/04/2025" is in the middle of a month whichever of the two it is.
    const areOrdinary = said.flatMap((text) => {
      const parts = dateParts(text);
      if (parts === null) return [];
      const { dayFirst, monthFirst, period } = parts;
      return ![dayFirst, monthFirst, period].some((day) => day !== null && closesMonth(day));
    });
    return areOrdinary.length > 0 && areOrdinary.filter(Boolean).length * 2 >= areOrdinary.length;
  }

  /** The column that says of each row which payment it is, whichever names it is of. */
  private types(): TableColumn | null {
    const amounts = this.named.map(({ column }) => column.index);
    return typeOfLines(this.table, this.own, amounts, wordsOfList(this.context, 'flow_type'));
  }

  /** The investment whose name stands over the types of its payments. */
  private overTypes(): SheetFacts['names'] {
    const types = this.areDays ? this.types() : null;
    const name = types === null ? '' : wordsBeside(types.heading);
    if (types === null || !namesInvestment(name, this.file)) return [];
    return [{ value: name, from: `the heading in ${types.cell}` }];
  }

  private flowsSaid(words: readonly Words[]): Words | undefined {
    return words.find(({ text }) => OF_FLOWS.test(text));
  }

  /** Whether a column gives the day of each row. */
  private hasDays(): boolean {
    return (
      this.areDays ||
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

  /** The rows of the table, by what they begin with. */
  private labelled(): Labelled {
    return {
      table: this.table,
      end: this.end,
      label: (row) => this.label(row),
      wordsOf: (row) => this.wordsOf(row),
      cells: (row) => this.named.map(({ column }) => this.at(row, column)),
    };
  }

  private sortRows(figure: Figure, over: Over): void {
    const { table, context, named, days, end } = this;
    const leftOut = new Set((context.choice?.leaveOut ?? []).map((row) => row - 1));
    const settled = new Map<number, Row>();
    for (const row of table.repeats) settled.set(row, { is: 'left', reason: REASONS.repeat });
    for (const row of leftOut) settled.set(row, { is: 'left', reason: REASONS.leftOut });
    for (const { row, heading } of this.under)
      if (!settled.has(row)) settled.set(row, { is: 'left', reason: saysOfNames(heading) });
    if (days !== null && isParty(over)) {
      const { areFlows } = figure;
      const isNothing = (cell: BookCell | undefined): boolean => this.isNothing(cell, figure);
      const words = this.words(context.only);
      const input = { table, days, named, over, areFlows, words, settled, end, isNothing };
      const { rows, findings, worth = [] } = sortDays(input);
      for (const [row, sort] of rows) this.rows.set(row, sort);
      this.ofRows.push(...findings);
      this.worth.push(...worth);
      return;
    }
    const isNothing = (cell: BookCell | undefined): boolean => this.isNothing(cell, figure);
    const types = this.areDays ? this.types() : null;
    const flows = wordsOfList(context, 'flow_type');
    // "Distributed" with nothing on any day is no heading of the lines under it, as a fund's name is.
    const isIdle = (row: number, { is }: Row): boolean =>
      is === 'every' &&
      types !== null &&
      valueNamed(this.at(row, types)?.text ?? '', flows) !== null;
    for (const [row, one] of sortLabelled(this.labelled(), settled, isNothing))
      this.rows.set(row, isIdle(row, one) ? { is: 'left', reason: NO_FIGURE } : one);
    if (!this.areDays) this.leaveShares();
    if (this.whole !== null) this.leaveParts(this.whole);
  }

  /** Leaves out the rows with a percentage under each name, where the others have amounts. */
  private leaveShares(): void {
    const isShare = (row: number): boolean =>
      this.named
        .map(({ column }) => this.at(row, column))
        .filter(isValue)
        .every((cell) => cell?.percent === true || cell?.text.trim().endsWith('%') === true);
    const records = [...this.rows].flatMap(([row, { is }]) => (is === 'record' ? [row] : []));
    const shares = records.filter(isShare);
    if (shares.length === records.length) return;
    for (const row of shares) {
      this.rows.set(row, { is: 'left', reason: IN_PERCENT });
      // "In % of the vehicle" stands over them alone, and is no name to ask about.
      if (this.rows.get(row - 1)?.is === 'every')
        this.rows.set(row - 1, { is: 'left', reason: OVER_PERCENT });
    }
  }

  /**
   * Finds the closings down the side of what clients signed, and leaves out those still to come.
   * What to say where nothing of them can be read, or null.
   */
  private settleClosings(): BookFinding | null {
    const { table, own, named, days, total, context } = this;
    const recorded = [...this.rows].flatMap(([row, { is }]) => (is === 'record' ? [row] : []));
    const rows = recorded.sort((a, b) => a - b);
    const down = { table, own, named, rows, days, total, today: context.today };
    this.closings = closingsDown(down);
    if (this.closings === null) return null;
    const ahead = [...this.closings.byRow.values()].filter(({ isAhead }) => isAhead);
    for (const { row } of ahead) this.rows.set(row, { is: 'left', reason: STILL_AHEAD });
    return ahead.length === rows.length ? ALL_AHEAD : sayToDate(this.closings, down);
  }

  /** Reads the line of the whole plan alone. */
  private leaveParts({ row: whole, isSum: isOfParts }: { row: number; isSum: boolean }): void {
    const { table } = this;
    const at = `row ${String(whole + 1)}`;
    const why = isOfParts
      ? `It is a part of the plan, and ${at} gives the whole.`
      : `Only what is planned for each year is read, and ${at} gives that.`;
    for (const [row, { is }] of this.rows) {
      if (row === whole || is === 'left') continue;
      const isBlank = !hasFigure(this.named.map(({ column }) => this.at(row, column)));
      this.rows.set(row, { is: 'left', reason: isBlank ? NO_FIGURE : why });
    }
    if (this.rows.get(whole)?.is !== 'left') this.rows.set(whole, { is: 'record' });
    this.ofRows.push(
      say(
        'plan_as_a_whole',
        'note',
        `Row ${String(whole + 1)}, "${this.label(whole)}", is read as the plan for each year.`,
        null,
        cellAt(table, whole, this.own[0]?.index ?? 0),
      ),
    );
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
    const rows = this.partiesOfRows();
    const isAnswered = rows.size > 0 && context.choice?.kind !== undefined;
    const whose = partyAcross({
      names: named,
      rows,
      said: [
        ...(this.corner === null ? [] : [`by ${this.corner.names}`]),
        ...this.words(true).map(({ text }) => text),
      ],
      file,
      lists: context,
      areOfSomebody: figure !== null && (days !== null || isAnswered),
      isOfOne: this.isOfOneCompany(),
      areInvestments: this.under.some(
        ({ heading }) => heading !== null && isOfInvestments(heading),
      ),
      areCommitments: figure !== null && isCommitted(figure),
    });
    if (whose === null) return null;
    const { party, isSaid, isGuess = false, isOpen = false } = whose;
    if (isOpen) {
      if (figure !== null) this.askWhose(party, figure);
      return null;
    }
    // By their form alone, names are none beside a figure that is given for the row as a whole.
    if (!isSaid && left.some(({ is }) => is === 'given once')) return null;
    if (figure !== null) return { over: party, figure, isGuess };
    // Each row says what its figures are: revenue and EBITDA, under "LTM 30 September 2026, $m".
    const [first] = this.own;
    const labels = this.contents.get(first?.index ?? -1)?.texts ?? [];
    if (first !== undefined && isOverItsFigures(first.heading, labels)) return null;
    // What a pivot table adds up is said of it as one.
    if (isPivot(table)) return null;
    return { recognition: notRead(table, null, this.noFigure(party)), turned: null };
  }

  /** Asks of names that nothing explains, unless something else on the sheet can be read. */
  private askWhose(party: Party, { heading }: Figure): void {
    const { table, context, named, left } = this;
    const isSaid = named.some(({ column }) => context.given?.[column.letter] !== undefined);
    if (isSaid || left.some(({ is }) => is === 'a sum' || is === 'given once')) return;
    const cell = named[0]?.column.cell ?? null;
    const figure = nameIn(heading);
    const finding = askWhose({ party, has: 'a column', which: this.which(), figure, cell });
    this.question = notRead(table, null, finding);
  }

  /** A plan of commitments has a row for each vehicle, and one alone, or it is of one as a whole. */
  private settlePlan(): Settled | ReadByFigure | null {
    const figure = this.planned();
    if (figure === null) return null;
    const refuse = (message: string): ReadByFigure => ({
      recognition: notRead(this.table, 'commitment_plan', say('plan_by_year', 'warning', message)),
      turned: null,
    });
    const areSaid = this.named.some((one) => this.saysOf(one).length > 0);
    const both = areSaid ? undefined : this.words(true).find(({ text }) => saysBoth(text));
    if (both !== undefined)
      return refuse(
        `${upper(both.from)} says that some of it is actual and some planned, and no year says which, so none of it is read. Write "Actual" or "Plan" over each year and load the file again.`,
      );
    this.leaveYearsDone();
    if (this.named.length === 0)
      return refuse(
        'It gives commitments for each year, and says of every year that it is done. What was committed is recorded once, on the day it was signed: add it as a list with a row for each commitment.',
      );
    const vehicles = this.vehiclesOfPlan();
    if (vehicles === null) {
      const whole = this.planAsAWhole();
      if (whole === null)
        return refuse(
          'It plans commitments for each year and names no vehicle. A commitment plan is kept by vehicle and year, so nothing of it is read.',
        );
      if ('why' in whole) return refuse(whole.why);
      this.whole = whole;
      return { over: 'year', figure, isGuess: false };
    }
    if (this.namesAgain(vehicles))
      return refuse(
        'It plans commitments for each year with more than one row for a vehicle. A commitment plan has one figure for each vehicle and year, so it is not read. Add the rows of each vehicle up on one line.',
      );
    return { over: 'year', figure, isGuess: false };
  }

  /** The words over a year and of its own heading that say whether it is done. */
  private saysOf({ column, heading }: Named): string[] {
    const said = [...(column.heading.groups ?? []), heading.text];
    return said.filter((text) => saysOfYear(text) !== null);
  }

  /** What was committed in a year that is done is no plan, whatever stands beside it. */
  private leaveYearsDone(): void {
    const done = this.named.filter((one) =>
      this.saysOf(one).some((text) => saysOfYear(text) === 'done'),
    );
    this.named = this.named.filter((one) => !done.includes(one));
    for (const one of done) {
      const [words = ''] = this.saysOf(one);
      const { column, heading } = one;
      const reason = (): string => `"${words}" says that it is done, and only a plan is read here`;
      this.left.push({ column, heading, reason, isLost: true, is: 'done' });
    }
  }

  /** The years of a plan that are over, where others are not and nothing says which are done. */
  private yearsOver(): BookFinding[] {
    const { context, named, areYears } = this;
    const now = context.today?.slice(0, 4);
    if (!areYears || now === undefined) return [];
    const over = named.filter((one) => one.name < now && this.saysOf(one).length === 0);
    const [first] = over;
    if (first === undefined || over.length === named.length) return [];
    const isOne = over.length === 1;
    const which = listed(over.map(({ name, column }) => `${column.letter} (${name})`));
    return [
      say(
        'years_over',
        'warning',
        `Column${isOne ? '' : 's'} ${which} ${isOne ? 'is of a year that is' : 'are of years that are'} over, and ${isOne ? 'is' : 'are'} read as what was planned for ${isOne ? 'it' : 'them'}. Leave ${isOne ? 'the column' : 'them'} out if ${isOne ? 'it gives' : 'they give'} what was signed.`,
        null,
        first.column.cell,
      ),
    ];
  }

  /** What the board approved for a year is its plan, unless it was signed since. */
  private yearsApproved(): BookFinding[] {
    if (!this.areYears) return [];
    return this.named.flatMap((one) => {
      const words = this.saysOf(one).find((text) => /\bapproved\b/i.test(text));
      const { column, name } = one;
      return words === undefined
        ? []
        : [
            say(
              'year_approved',
              'note',
              `${upper(columnWords(column))} is read as planned for ${name}. Leave the column out if that is signed already.`,
              null,
              column.cell,
            ),
          ];
    });
  }

  /** The column with the vehicles of a plan. Nobody but one of ours plans what to commit. */
  private vehiclesOfPlan(): TableColumn | null {
    const { own, file, context } = this;
    const calledSo = (column: TableColumn): string | undefined =>
      fieldsOfHeading('commitment_plan', column.heading).find(({ field }) => field === 'vehicle')
        ?.strength;
    const said = own.find(
      (column) => this.partyOf(column) === 'vehicle' || calledSo(column) === 'strong',
    );
    if (said !== undefined) return said;
    const could = own.find((column) => {
      if (this.partyOf(column) !== null) return false;
      const names = this.rowsWithFigures().map((row) => this.at(row, column)?.text.trim() ?? '');
      const parts = names.filter((name) => !isTotal(name) && !isOfWhich(name));
      const areVehicles = calledSo(column) !== undefined || partyOfNames(parts, file) === 'vehicle';
      return (
        areVehicles && parts.length > 0 && !parts.some((name) => groupedBy(name, context) !== null)
      );
    });
    return could ?? null;
  }

  private rowsWithFigures(): number[] {
    const { table, named, end } = this;
    const rows: number[] = [];
    for (let row = table.header + 1; row < end; row += 1)
      if (hasFigure(named.map(({ column }) => this.at(row, column)))) rows.push(row);
    return rows;
  }

  /** The plan of one vehicle as a whole, where the rows are its parts. */
  private planAsAWhole(): WholePlan | null {
    const { table, context, named, own } = this;
    const { names } = factsAround(table, 'commitment_plan', context.fileName);
    return wholePlan({
      rows: this.rowsWithFigures(),
      label: (row) => this.label(row),
      words: (row) => own.flatMap((column) => this.at(row, column)?.text ?? []),
      cells: (row) => named.map(({ column }) => this.at(row, column)),
      years: named,
      heading: own[0]?.heading ?? null,
      areParts:
        this.partiesOfRows().has('fund') ||
        names.some(({ value }) => isVehicleName(readHeading(value))),
      lists: context,
    });
  }

  /** The day over each column, where they are days. */
  private dayOf(): DayOver[] {
    return this.named.flatMap(({ name, column: { index } }) => {
      const parts = dateParts(name);
      const day = parts === null ? null : oneDay(parts);
      return day === null ? [] : [{ day, index }];
    });
  }

  /** Whether the lines under the days are those that a return is worked out from. */
  private areOfAReturn(days: readonly DayOver[]): boolean {
    const [first] = this.own;
    if (first === undefined) return false;
    const types = wordsOfList(this.context, 'flow_type');
    return areLinesOfAReturn(this.table, { label: first.index, days }, types);
  }

  /** What was paid on each of the days across, or null where what stands under them is no payment. */
  private settleDays(): Settled | null {
    const { context, table } = this;
    // At the ends of months the figures are of what was paid until then, unless a person says otherwise.
    const isOpen = context.kind === undefined && answered(context, 'figure') === null;
    const days = this.dayOf();
    const arePaydays = (): boolean =>
      this.onOrdinaryDays() || areDaysOfPayments(table, days) || this.areOfAReturn(days);
    if (isOpen ? !arePaydays() : context.kind !== 'cash_flow') return null;
    const figure = this.figure();
    return figure?.areFlows === true ? { over: 'day', figure, isGuess: false } : null;
  }

  /**
   * Finds the rows under some days that say what moved and not of whom: "Cash flow", under the
   * title of a company. False where they say several things, as one of them can add another up.
   */
  private settleLabels(): boolean {
    const [column] = this.own;
    if (column === undefined || this.types() === column) return true;
    const rowsOf = (is: Row['is']): number[] =>
      [...this.rows].flatMap(([row, one]) =>
        one.is === is && this.named.some((day) => amountIn(this.at(row, day.column)) !== null)
          ? [row]
          : [],
      );
    const records = rowsOf('record');
    // A net that stands alone is of nothing over it.
    const rows = records.length > 0 ? records : rowsOf('every');
    const says = rows.map((row) => readHeading(this.at(row, column)?.text ?? ''));
    if (!says.some(namesFigure)) return true;
    const isFlow = (heading: Heading): boolean => {
      const [first] = fieldsOfHeading('cash_flow', heading);
      return first?.field === 'amount' && first.strength === 'strong';
    };
    if (!says.every((one) => one.key === says[0]?.key && isFlow(one))) return false;
    for (const row of rows) this.rows.set(row, { is: 'record' });
    this.labels = column;
    return true;
  }

  /** Leaves the last of the days out where it gives what each investment is worth. */
  private settleLastDay(): BookFinding[] {
    const { context, left, table } = this;
    const [lines] = this.own;
    if (lines !== undefined && this.areOfAReturn(this.dayOf())) {
      // The sum has the value of today in it, and is compared with no payments.
      for (const row of this.rows.keys())
        if (isTotal(this.label(row))) this.rows.set(row, { is: 'left', reason: REASONS.workedOut });
      const row = rowOfItsValue(table, lines.index);
      if (row !== null) {
        for (const { day, index } of this.dayOf())
          if (!D(amountIn(table.grid.rows[row]?.[index]) ?? '0').isZero())
            this.worth.push(this.worthOn(row, index, day));
        const what = `Row ${row + 1}, "${this.label(row)}"`;
        const cell = cellAt(table, row, lines.index);
        return [sayWorth(what, 'investment', 'is no payment', { cell, isOne: true })];
      }
    }
    const rows = [...this.rows].flatMap(([row, { is }]) => (is === 'record' ? [row] : []));
    const amount = (row: number, { column }: Named): string | null =>
      amountIn(this.at(row, column));
    const days = this.named.filter((day) => rows.some((row) => amount(row, day) !== null));
    const last = days.at(-1);
    if (last === undefined || context.given?.[last.column.letter] !== undefined) return [];
    const words = this.words(context.only);
    const worth = worthAtTheEnd({
      days: days.map(({ name }) => {
        const parts = dateParts(name);
        return parts === null ? null : oneDay(parts);
      }),
      series: rows.map((row) => days.map((day) => amount(row, day))),
      said: words,
      hasReturn: [
        ...words.map(({ text }) => text),
        ...left.map(({ heading }) => heading.text),
        ...[...this.rows.keys()].map((row) => this.label(row)),
      ].some(namesReturn),
      each: 'day',
    });
    if (worth === null) return [];
    const { letter, cell } = last.column;
    const what = `Column ${letter}, ${last.name}`;
    if (!worth.isSure)
      return [askWorth(what, 'investment', { each: 'day', place: 'column', cell })];
    this.named = this.named.filter((one) => one !== last);
    const { index } = last.column;
    const { isGuess } = worth;
    for (const row of rows)
      if (!D(amount(row, last) ?? '0').isZero())
        this.worth.push({ ...this.worthOn(row, index, last.name), isGuess });
    return [sayWorth(what, 'investment', worth.why, { cell })];
  }

  /** Where an amount under a day says what the name of its line is worth. */
  private worthOn(row: number, column: number, on: string): WorthAt {
    const { table } = this;
    return { amount: placeAt(table, row, column), day: placeAt(table, table.header, column), on };
  }

  /** Leaves out what clients only say they will commit: "Fund IV (indicated)". */
  private leaveUnsettled(): void {
    const open = this.named.filter(({ heading }) => isNotSettled(heading.text));
    if (open.length === this.named.length) return;
    this.named = this.named.filter((one) => !open.includes(one));
    for (const { column, heading } of open)
      this.left.push({ column, heading, reason: () => IS_OPEN, isLost: false, is: 'of nobody' });
  }

  /** Whether more rows with figures are of one of the names of a column, or give none. */
  private namesAgain(column: TableColumn): boolean {
    const seen = new Set<string>();
    for (let row = this.table.header + 1; row < (this.total ?? this.end); row += 1) {
      const label = this.label(row);
      if (isTotal(label) || isOfWhich(label)) continue;
      if (!this.named.some((one) => isValue(this.at(row, one.column)))) continue;
      const name = normalizeName(this.at(row, column)?.text ?? '');
      if (name === '' || seen.has(name)) return true;
      seen.add(name);
    }
    return false;
  }

  /** Whose what stands across is, and what the figures under it are. */
  private settle(): Settled | ReadByFigure | null {
    if (this.areYears) return this.settlePlan();
    return this.areDays ? this.settleDays() : this.settleNames();
  }

  run(): ReadByFigure | null {
    const { table, context, file } = this;
    if (!this.sortColumns()) return null;
    const second = this.findSecond();
    const areNames = !this.areYears && !this.areDays;
    const [first] = this.own;
    const isBefore = this.named.every(({ column }) => column.index > (first?.index ?? 0));
    if (areNames && isBefore && context.given?.[first?.letter ?? ''] === undefined)
      this.inCorner = figureInTheCorner(first, this.contents.get(first?.index ?? -1));
    this.days = areNames ? daysDown(table, this.own, this.named) : null;
    this.under = rowsUnderNames(table, this.own, this.named, file);
    this.total = totalRow(this.labelled());
    this.settleSums();
    this.corner = areNames ? this.inTheCorner() : this.besideDays();
    const { left } = this;
    const names = this.named.map((one) => normalizeName(`${one.name} ${this.holderOf(one)}`));
    // Two payments can be of one day.
    if (names.length < 2 || (!this.areDays && new Set(names).size < names.length)) return null;
    // A person who gives a column of sums a field wants the row as a whole.
    if (left.some(({ column }) => typeof context.given?.[column.letter] === 'string')) return null;
    const unit = this.unitSaid();
    if (unit === undefined) return null;
    const settled = this.settle();
    if (settled === null || 'recognition' in settled) return settled;
    const { over, figure, isGuess } = settled;
    if (isCommitted(figure)) this.leaveUnsettled();
    this.sortRows(figure, over);
    if (over === 'day' && !this.settleLabels()) return null;
    const toDate = isCommitted(figure) && isParty(over) ? this.settleClosings() : null;
    if (toDate !== null) return { recognition: notRead(table, null, toDate), turned: null };
    const worth = over === 'day' ? this.settleLastDay() : [];
    const { named } = this;

    const areCalls = over === 'day' && context.kind === undefined && this.areOursWithOne();
    const asked = areCalls ? { ...context, kind: 'cash_flow' as const } : context;
    const given = {
      // Under no heading a column with a total at its foot is not known by its days.
      ...(figure.areFlows && this.days?.heading.key === '' ? { [this.days.letter]: 'date' } : {}),
      ...context.given,
      // "Fund" can be over our own vehicles as well, and here it is settled whose they are.
      ...(over === 'fund' ? { [NAMES]: over } : {}),
      ...(figure.field === null ? {} : { [FIGURES]: figure.field }),
    };
    const recognized = (under: readonly UnderNames[]): Recognized => {
      const columns = this.madeUp(over, figure, unit, under);
      const together = laidOut(table, columns.all, this.laid(columns, figure));
      const known = nameByContents(together, recognizeTable(together, { ...asked, given }), file);
      return { columns, together, found: withPlanned(together, known, table) };
    };
    const whole = recognized(this.under);
    // With a manager and a vintage the values of some funds look like a list of the funds.
    const needed = this.under.filter(({ heading }) => heading === null || !isOfEach(heading));
    const isEnough = whole.found.use || needed.length === this.under.length;
    const { columns, together, found } = isEnough ? whole : recognized(needed);
    const { figures } = columns;
    const refuse = (finding: BookFinding): ReadByFigure => ({
      recognition: notRead(table, null, finding),
      turned: null,
    });
    const parts = clientParts(together, found, file);
    // Whoever says that these are commitments of the clients has looked at them.
    const isParted =
      context.kind === undefined ? parts !== null : bookField(context.kind, 'client') === undefined;
    if (over === 'client' && isParted) {
      const whole = this.asAWhole(figure);
      if (whole !== null) return whole;
      if (parts !== null)
        return refuse(partsNotRead(parts, { has: 'a column', which: this.which() }));
    }
    const read = found.columns.find(({ column }) => column === figures);
    const field = found.kind === null ? undefined : bookField(found.kind, read?.field ?? '');
    const isRead = found.use && field !== undefined && isMoney(field);
    const place = found.columns.find(({ column }) => column === columns.names)?.field ?? null;
    // What is said of the rows, and not of how they are laid out, a list of them is told as well.
    const isOfRows = over === 'day' || SAID_OF_ITS_ROWS.has(found.finding?.code ?? '');
    if (over === 'day' && found.use && place !== 'date') {
      const [whose, another] = this.partiesOfRows();
      const areOurs = whose === 'vehicle' && another === undefined;
      return areOurs ? refuse(CALLS_OF_VEHICLES) : null;
    }
    // Clients commit to vehicles, which can be called like anything.
    const isKind = isRead || (parts !== null && found.kind === 'client_commitment');
    if (isKind && found.kind !== null && place === null && isParty(over))
      return refuse(this.noPlace(over, found.kind));
    if (parts !== null && context.kind === undefined) return refuse(partsNotRead(parts, null));
    const readAs = (column: TableColumn): TableColumn | undefined => {
      const isTaken = context.given?.[column.letter] !== null;
      const isNamed = named.some((one) => one.column === column);
      return isNamed ? (isTaken ? figures : undefined) : columns.ofRows.get(column);
    };
    const turned: Turned = {
      table: together,
      // The type of some payments is in the title: "Distributions by vehicle".
      facts: (around) => ({
        ...around,
        titles: [...this.over, ...titlesOf(table)],
        names: [...this.overTypes(), ...around.names],
        ...(areWithoutDays(this.closings) ? { asks: { commitmentDate: NO_DAYS_DOWN } } : {}),
      }),
      entry: (sheet) => entryOfSheet(sheet, { table, together, left: this.rowsLeft(), readAs }),
    };
    if (!found.use && !isGuess && found.finding !== null && isOfRows)
      return { recognition: found, turned };
    if (!isRead) return null;
    const layout = say(
      'by_name',
      'note',
      `It has a column for each ${over}: each row is read once for every ${over} it has a figure under. Each figure is read as "${field.label}"${figure.why}.`,
      null,
      named[0]?.column.cell,
    );
    // What is only taken for granted is said, and teaches the other sheets nothing.
    const guessed = new Set([
      ...(isGuess ? [columns.names.index] : []),
      ...(this.corner?.isGuess === true ? [this.corner.column.index] : []),
    ]);
    const sureOf = (use: ColumnUse): ColumnUse =>
      guessed.has(use.column.index) ? { ...use, strength: 'weak' } : use;
    return {
      recognition: {
        ...found,
        columns: columnsRead(found.columns).map(sureOf),
        notes: [
          layout,
          ...sayInTheCorner(this.corner),
          ...this.columnsNotRead(columns, over, found),
          ...this.sumsApart(over),
          ...this.yearsOver(),
          ...this.yearsApproved(),
          ...worth,
          ...this.ofRows,
          ...second,
          ...(found.notes ?? []),
        ],
        worth: this.worth,
      },
      turned,
    };
  }

  /** Whom a line around the names says that one of them is held by: a company stands once for each vehicle. */
  private holderOf({ column }: Named): string {
    const holders = this.under.filter(({ heading }) => heading !== null && isOfAHolder(heading));
    return holders
      .map(({ row }) => this.at(row, { ...column, index: wordAt(this.table, row, column.index) }))
      .map((cell) => cell?.text ?? '')
      .join(' ');
  }

  /** The rows nothing is read of, with the reason of each. */
  private rowsLeft(): (readonly [number, string])[] {
    const over = this.under.filter(({ row }) => row < this.table.headerTop);
    return [
      ...over.map(({ row, heading }) => [row, saysOfNames(heading)] as const),
      ...[...this.rows].flatMap(([row, one]) =>
        one.is === 'left' ? [[row, one.reason] as const] : [],
      ),
    ];
  }

  /** The table with what all the clients come to, where the book does not keep the part of each. */
  private asAWhole(figure: Figure): ReadByFigure | null {
    const { table, context, file, left, named, end } = this;
    const sums = left.filter(({ is, column }) => is === 'a sum' && this.addsUpMost(column));
    const [sum, another] = sums.map(({ column }) => column);
    if (sum === undefined || another !== undefined) return null;
    const parts = named.map(({ column }) => column);
    const { text, unit, currency } = sum.heading;
    const as = figure.heading;
    const heading = { ...as, text, unit: unit ?? as.unit, currency: currency ?? as.currency };
    const isOther = (column: TableColumn): boolean => column !== sum && !parts.includes(column);
    const taken = figure.field === null ? {} : { [sum.letter]: figure.field };
    return readTheWhole(
      {
        table,
        end,
        parts,
        sums: new Map([[sum, heading]]),
        others: new Map(table.columns.filter(isOther).map((one) => [one, this.headed(one)])),
        has: 'a column',
        which: this.which(),
        cell: parts[0]?.cell ?? '',
        why: figure.why,
        given: { ...context.given, ...taken },
        left: this.rowsLeft(),
        titles: [...this.over, ...titlesOf(table)],
        notes: [...sayInTheCorner(this.corner), ...this.sumsApart('client')],
      },
      context,
      file,
    );
  }

  /** Whether a column that is called a total is the one of the names, but for a slip in a row or two. */
  private addsUpMost(column: TableColumn): boolean {
    const compared = [...this.rows].flatMap(([row, { is }]) =>
      is === 'record' ? (this.apart(row, column, this.named) ?? []) : [],
    );
    const agree = compared.filter(({ isApart }) => !isApart);
    return agree.length * 2 > compared.length;
  }

  /** The columns of the table that is put together: those of the rows, and what stands over the figures. */
  private madeUp(
    over: Over,
    figure: Figure,
    unit: Heading['unit'],
    under: readonly UnderNames[],
  ): MadeUp {
    const { table, named, own, days } = this;
    const heading = { ...figure.heading, unit: unit ?? figure.heading.unit };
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
    const { areFlows } = figure;
    const asDays = readHeading(
      areFlows ? 'Date' : isCommitted(figure) ? 'Commitment date' : 'As of',
    );
    const asNumbers = readHeading('Closing number');
    // The words before the line of a whole plan are those of its parts.
    const ofRows = new Map(
      (this.whole === null ? own : []).map((column) => [
        column,
        column === days
          ? { ...column, heading: { ...asDays, text: column.heading.text } }
          : column === this.closings?.column
            ? { ...column, heading: { ...asNumbers, text: column.heading.text || asNumbers.text } }
            : this.beside(column, over),
      ]),
    );
    const closings = [...(this.closings?.byRow.values() ?? [])];
    // "First close (28 March 2024)" gives a number and a day.
    const dayOfEach: TableColumn | null = closings.some((one) => one.named !== null)
      ? {
          ...names,
          index: width + 2 + words.length,
          letter: 'the days of the closings',
          heading: readHeading('Commitment date'),
          cell: this.closings?.column?.cell ?? cell,
          place: 'the names of the closings',
        }
      : null;
    const all = [
      ...ofRows.values(),
      ...(dayOfEach === null ? [] : [dayOfEach]),
      names,
      ...words.map(({ column }) => column),
      figures,
    ];
    return { names, figures, words, ofRows, all, dayOfEach };
  }

  /** The names across, with the column of each. */
  private which(): string {
    const { named } = this;
    const shown = named.slice(0, 3).map(({ name, column }) => `${column.letter} "${name}"`);
    const more = named.length - shown.length;
    return more > 0 ? `${shown.join(', ')} and ${more} more` : listed(shown);
  }

  /** What to say where what the rows are is kept of others than the names across. */
  private noPlace(party: Party, kind: BookKind): BookFinding {
    const { plural } = BOOK_KIND_SPECS[kind];
    const isOfVehicles = bookField(kind, 'vehicle') !== undefined;
    const ask = `If these are vehicles, write it in a line over the table: "${kind === 'client_commitment' ? 'Commitments' : plural} by vehicle".`;
    return say(
      'by_party',
      'warning',
      `It has a column for each ${party} (${this.which()}), and ${withArticle(kind)} has no place for one, so it is not read.${isOfVehicles ? ` ${ask}` : ''}`,
      null,
      this.named[0]?.column.cell,
    );
  }

  /** What to say where the names are known and what stands under them is not. */
  private noFigure(party: Party): BookFinding {
    const { named } = this;
    const arePaid = this.goBothWays() || this.onOrdinaryDays();
    const what = !this.hasDays() ? 'Commitments' : arePaid ? 'Cash flows' : 'Values';
    const said = figureAround(this.words(this.context.only));
    const none = whyNoRecord(
      this.table,
      named.map(({ column }) => column),
    );
    return say(
      'by_party',
      'warning',
      `It has a column for each ${party} (${this.which()}), and ${
        said?.named.is === 'left out'
          ? `${said.from.from} names figures that are not recorded: ${said.named.reason}.`
          : (none ??
            `nothing says what the figures under them are, so it is not read. Say what the rows are, or write it in a line over the table, such as "${what} by ${party}".`)
      }`,
      null,
      named[0]?.column.cell,
    );
  }

  /** Why nothing is read of a column, with the cells it holds on the sheet. */
  private columnsNotRead(
    { ofRows, words }: MadeUp,
    over: Over,
    { kind, columns: uses }: Recognition,
  ): BookFinding[] {
    const { table, context, left, named, under } = this;
    const notKnown = under.filter(({ row }) => {
      const made = words.find((one) => one.row === row)?.column;
      return (uses.find(({ column }) => column === made)?.field ?? null) === null;
    });
    const ofColumns = table.columns.flatMap((column) => {
      const held = cellsHeld(table, column);
      if (column === this.labels)
        return [whyLeftOut(unread(column, 'it says what the figures are'), held)];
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
    return [...ofColumns, ...notKnown.map((row) => sayNotKnown(table, named, row, kind))];
  }

  /** The totals of rows that are not what the names of the row add up to. */
  private sumsApart(over: Over): BookFinding[] {
    const { left, named } = this;
    const others = left.filter(({ is }) => is === 'of nobody' || is === 'done');
    const all = [...named, ...others];
    return left.flatMap(({ is, column }) => {
      if (is !== 'a sum') return [];
      const rows: { row: number; stated: string; sum: string }[] = [];
      for (const [row, one] of this.rows) {
        const said = one.is === 'record' ? this.apart(row, column, named) : null;
        if (said?.isApart === true && this.apart(row, column, all)?.isApart === true)
          rows.push({ row, ...said });
      }
      return notTheSum(this.table, column, over, rows);
    });
  }

  /** The rows of the table that is put together: those of the sheet once for every name. */
  /**
   * The row with the name of each line that only says which payment it gives: "Distributed" under
   * the "Called" of a fund, whose name stands once. By column, and then by row.
   */
  private namesOver(): ReadonlyMap<number, ReadonlyMap<number, number>> {
    const types = this.areDays ? this.types() : null;
    const found = new Map<number, ReadonlyMap<number, number>>();
    if (types === null) return found;
    for (const column of this.own) {
      if (column === types || this.partyOf(column) === null) continue;
      const over = new Map<number, number>();
      let last: number | null = null;
      for (const [row, { is }] of [...this.rows].sort(([a], [b]) => a - b)) {
        if (isValue(this.at(row, column))) last = is === 'every' ? null : row;
        else if (!isValue(this.at(row, types))) last = null;
        else if (last !== null && is === 'record') over.set(row, last);
      }
      if (over.size > 0) found.set(column.index, over);
    }
    return found;
  }

  private laid({ names, figures, words, dayOfEach }: MadeUp, figure: Figure): Laid[] {
    const { own, context, closings } = this;
    const ofClosings = own.find((column) => column === closings?.column);
    const over = this.namesOver();
    const rows: Laid[] = [];
    for (const { name, at, column } of this.named) {
      if (context.given?.[column.letter] === null) continue;
      const currency = currencyOver(column);
      for (const [row, { is }] of [...this.rows].sort(([a], [b]) => a - b)) {
        const isBlank = this.isNothing(this.at(row, column), figure);
        if (is === 'left' || (is === 'record' && isBlank)) continue;
        const saying = own.filter(
          (one) => is !== 'record' || (one !== this.labels && this.whole === null),
        );
        const cells = new Map<number, Placed>(
          saying.map(({ index }) => [
            index,
            { at: { row: over.get(index)?.get(row) ?? row, column: index } },
          ]),
        );
        const closing = is === 'record' ? closings?.byRow.get(row) : undefined;
        if (closing !== undefined && ofClosings !== undefined) {
          const { number, named: day } = closing;
          const at = { row, column: ofClosings.index };
          cells.set(at.column, { at, cell: asCell(String(number ?? ''), 'number') });
          if (dayOfEach !== null)
            cells.set(dayOfEach.index, { at, cell: asCell(day ?? '', 'date') });
        }
        // A name on a line without a figure would make a record of it.
        if (is === 'record') {
          const said = this.at(at.row, column);
          const isAsSaid = this.areDays && said !== undefined && dateParts(said.text) !== null;
          const cell: BookCell = isAsSaid ? said : { text: name, kind: 'text', percent: false };
          cells.set(names.index, { at, cell });
          for (const said of words) {
            const word = wordAt(this.table, said.row, column.index);
            cells.set(said.column.index, { at: { row: said.row, column: word } });
          }
        }
        cells.set(figures.index, { at: { row, column: column.index } });
        rows.push({ row, cells, currency, under: name });
      }
    }
    return rows;
  }
}

/** What the words under the names are, where a row of them stands. */
const saysOfNames = (heading: Heading | null): string =>
  heading === null
    ? 'It says something of each name, and no heading says what.'
    : `It gives the ${inSentence(heading.text)} of each name.`;

/** The day a heading is, and no month or quarter; null where it says something else. */
function dayOver(heading: Heading): string | null {
  const parts = dateParts(heading.text);
  if (parts !== null) return parts.period === null ? heading.text : null;
  return isOnlyDay(heading) && heading.spans !== true ? heading.period : null;
}

/** A year with the word that says it is one, where no period is read from it. */
const NAMED_YEAR = /^(?:(?:fiscal|financial|calendar) year|vintage) ((?:19|20)\d{2})$/i;
/** The year a heading stands for: "FY 2027", "Commitments 2027", "Vintage 2027". */
const yearOf = ({ isYear, period, text }: Heading): string | null =>
  isYear && period !== null ? period.slice(0, 4) : (NAMED_YEAR.exec(text)?.[1] ?? null);

const addsUp = (over: Over): string => `it adds up the columns of the ${CALLED[over].many}`;
const givenOnce = (over: Over): string =>
  over === 'day'
    ? 'it is of the whole row, and of none of the days'
    : `it is given once for all the ${CALLED[over].many}, and nothing says whose it is`;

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
  context.kind === undefined && noRecordsOf(table, context) !== null
    ? null
    : new Across(table, context, names).run();

/** What to ask of names over columns of figures that only a person can tell; null for every other table. */
export function askOfNames(
  table: GridTable,
  context: SheetContext,
  names: FileNames,
): Recognition | null {
  const across = new Across(table, context, names);
  return across.run() === null ? across.question : null;
}
