import { D } from '@pb/calc';
import { cellReference } from '@pb/xlsx';
import type {
  BookColumn,
  BookFinding,
  BookKind,
  BookScale,
  BookSheet,
  BookSheetChoice,
  BookValues,
} from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { NOT_IN, isOpeningAlone } from './account-ends.js';
import {
  cellsUnder,
  columnWords,
  isFilled,
  isMeasure,
  isMoney,
  isPageScale,
  namedAt,
  NOT_EVERY_GROUP,
  placeOf,
  readColumns,
  sizedLike,
} from './columns.js';
import type { ColumnsRead, ReadColumn } from './columns.js';
import { nameApart } from './beside-name.js';
import { isFundLike, isNumbered, isOneVehicle } from './contents.js';
import { countryNameOf } from './countries.js';
import { isInTotals } from './counted-by.js';
import { bookCurrencyOf, currencyOfCell, isSameCurrency } from './currencies.js';
import { currencyColumns } from './currency-columns.js';
import type { CurrencyColumns } from './currency-columns.js';
import { currenciesOfRows, currencyOfType, KEPT_IN_ONE } from './currency-in-title.js';
import { OF_THE_FIGURES, fillFrom, withoutFigures } from './details.js';
import type { Detail } from './details.js';
import { UNSAVED_FORMULA } from './grids.js';
import { EXCHANGE_RATE } from './heading-words.js';
import { EITHER_INVESTMENT } from './headings.js';
import { askHowFar, leavesOut, waitsForAnswer } from './how-far.js';
import type { Unplaced } from './how-far.js';
import { isOfSale, saysWhenItCloses } from './how-likely.js';
import { BOOK_KIND_SPECS, bookField, opensAlone, statesFigure } from './kinds.js';
import type { BookField } from './kinds.js';
import { isSameVehicle } from './names.js';
import { measureIn, measureOfCell, UNIT_WORDS, unmarked } from './measures.js';
import type { Measure } from './measures.js';
import { isCalledAsCurrency, nameOfNobody } from './no-names.js';
import { orChoose } from './no-place.js';
import { ONCE_MADE } from './not-made.js';
import { noteOfOtherCase, oddAmounts, oddShares } from './odd-figures.js';
import { TYPED_IN_FULL, typedInFull } from './typed-in-full.js';
import type { ReadFigure } from './odd-figures.js';
import { ownCurrency } from './own-currency.js';
import { takeOwnSigns } from './own-signs.js';
import { BOOK_ANSWERS, answerTo, scaleOf } from './questions.js';
import type { BookQuestion } from './questions.js';
import { cityAndCountry } from './cities.js';
import { GIVEN_IN_REASON, currencyOverRates } from './rate-words.js';
import type { BookCell, BookReadRow } from './reading.js';
import { splitRecallable } from './recallable-part.js';
import type { ColumnUse, Recognition } from './recognize.js';
import type { CodesColumn, ListSaid } from './one-currency.js';
import { settleCurrencies } from './row-currency.js';
import type { RowSaid } from './row-currency.js';
import { isTotalName, rowText, sortRows } from './rows.js';
import type { RecordRow, SortedRows } from './rows.js';
import { inOrderSaid } from './people.js';
import { tellsApart } from './planned.js';
import { cellsOf, positionsOf, takeFromParts } from './positions.js';
import type { Filled, PositionLine } from './positions.js';
import { counted, inSentence, listed, say, spans, upper } from './say.js';
import { DAY_OF, IDENTITY, askNames, dateOver } from './sections.js';
import { OF_POSITIONS, isSecurity, withoutSecurity } from './securities.js';
import { OVER_A_YEAR } from './figures.js';
import { columnOfFinal, estimatesIn } from './final-line.js';
import type { Fact, SheetFacts } from './sheet-facts.js';
import { against, isSaidIn, trustOf } from './sheet-facts.js';
import { quartersDown } from './single-quarters.js';
import {
  RUNS_AHEAD,
  isAhead,
  ownDaysOf,
  stillToCome,
  timeAhead,
  whyAhead,
} from './still-to-come.js';
import type { DayOfRow } from './still-to-come.js';
import { IN_THE_HEADINGS, cellAt, cornerOf, rowAt } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { asOwed } from './taken-off.js';
import { dayOrQuarter, labelOf, takeFacts } from './table-facts.js';
import type { FileContext } from './table-facts.js';
import { termOf, wordsOfList } from './terms.js';
import { typesOfClasses } from './terms-in-words.js';
import { heldBeside } from './total-beside.js';
import { totalsOf, totalsSaid } from './totals.js';
import type { AddedTogether } from './totals.js';
import { reportCurrencyOf, twinOf } from './two-currencies.js';
import type { ReportCurrency } from './two-currencies.js';
import { Unlisted } from './unlisted.js';
import { withUnsaidTotals } from './unsaid-totals.js';
import {
  LONGEST_TEXT,
  PLAIN_STYLE,
  faceAmount,
  isGap,
  isUnplaced,
  nameWithAddress,
  readCell,
} from './values.js';
import type { CellReading, ColumnStyle, Question, Said, Unit, UpTo } from './values.js';
import { dayOfFinancialYear, yearEndAround } from './year-ends.js';
import { partOf, partsOfAWeight, sayMethods, valuesByMethod } from './weighted.js';
import { unitOfPages } from './workbook-unit.js';
import { YOUR_ANSWER, noYearAbove, sayYears, upToOf, whyNoYear } from './years.js';
import type { YearsOpen, YearsTaken } from './years.js';

/*
 * One table to its rows and its entry on the page (decision 0041, D7). Everything read is shown
 * with where it came from; everything left out is listed with the reason; what the file does not
 * say and a record needs is asked once for the sheet, and until it is answered the rows it
 * touches are held with that reason. What a person answered stands above all of it.
 */

export interface TableInput {
  table: GridTable;
  kind: BookKind;
  recognition: Recognition;
  facts: SheetFacts;
  /** The years of days in the headings that name none, and the headings whose year nothing gives. */
  years: YearsTaken;
  choice: BookSheetChoice | undefined;
  file: FileContext;
  /** The table as the file has it, where this one was put together from it. */
  sheet?: GridTable;
  /** The rows of a day that has not come, with the reason of each, once they are looked for. */
  ahead?: ReadonlyMap<number, string>;
}

export interface TableReading {
  sheet: BookSheet;
  rows: BookReadRow[];
}
/** Why nothing of a table is read, which only its rows could tell. */
export interface TableLeftOut {
  leftOut: BookFinding;
  confidence: BookSheet['confidence'];
}

/* ---- The entry of a sheet ---- */

const LONGEST_SAMPLE = 80;
/** A cell for the page, close to how a person sees it. */
export function sampleOf({ text, kind, percent }: BookCell): string {
  if (kind === 'number' && percent) return `${D(text).times('100').toFixed()}%`;
  const line = text.trim().replace(/\s+/g, ' ');
  return line.length > LONGEST_SAMPLE ? `${line.slice(0, LONGEST_SAMPLE - 3)}...` : line;
}

/** A heading that says whose the shares under it are, or that it counts a note by its amount. */
const SAYS_WHOSE =
  /\b(?:held|hold|holdings?|own|owned|our|ours|purchased|acquired|bought|principal|nominal|notional|face|par)\b/i;
/** A column that sets each class against the whole company: "% fully diluted", "Ownership". */
const OF_ALL = /\b(?:diluted|ownership|of company|of class|of total)\b/i;

/** The scales the page knows. An amount in another is read as such, and shown as a whole one. */
const pageScale = (unit: string): BookScale => (isPageScale(unit) ? unit : '1');

/** One column as the page shows it. */
export function columnOf(table: GridTable, column: TableColumn, read?: ReadColumn): BookColumn {
  const samples: string[] = [];
  for (const cell of cellsUnder(table, column)) {
    samples.push(sampleOf(cell));
    if (samples.length === 3) break;
  }
  return {
    letter: column.letter,
    heading: column.heading.text,
    field: read?.field.key ?? null,
    scale: read !== undefined && isMoney(read.field) ? pageScale(read.style.unit) : '1',
    samples,
  };
}

/** What a workbook hides of a table. It is read like the rest, so a person must know it is there. */
function hiddenIn({ grid, top, end, columns }: GridTable): BookFinding[] {
  const { hidden } = grid;
  if (hidden === undefined) return [];
  const findings: BookFinding[] = [];
  const hides = (code: string, what: string, many: boolean): void => {
    const read = many ? 'They are' : 'It is';
    findings.push(say(code, 'note', `The workbook hides ${what}. ${read} read like the others.`));
  };
  if (hidden.sheet) hides('hidden_sheet', 'this sheet', false);
  const letters = columns.flatMap(({ letter }) =>
    hidden.columns.includes(letter) ? [letter] : [],
  );
  if (letters.length === 1) hides('hidden_columns', `column ${listed(letters)}`, false);
  if (letters.length > 1) hides('hidden_columns', `columns ${listed(letters)}`, true);
  const rows = hidden.rows.filter((row) => row > top && row <= end);
  if (rows.length === 1) hides('hidden_rows', `row ${spans(rows)}`, false);
  if (rows.length > 1) hides('hidden_rows', `rows ${spans(rows)}`, true);
  return findings;
}

/**
 * The formulas of a table whose results the file does not hold, as a program leaves them that
 * writes formulas and works none out. A total or a column of them would else go without a word.
 */
function unsavedIn({ grid, top, end, origin }: GridTable): BookFinding[] {
  // A table put together from one laid out another way: the sheet's own says it.
  if (origin !== undefined) return [];
  const cells: string[] = [];
  let count = 0;
  for (let row = top; row < end; row += 1)
    for (const [column, { kind, text }] of (grid.rows[row] ?? []).entries())
      if (kind === 'error' && text === UNSAVED_FORMULA) {
        count += 1;
        if (cells.length < 3) cells.push(cellReference({ row, column }));
      }
  if (count === 0) return [];
  const [holds, them] =
    count === 1
      ? ['holds a formula whose result was', 'it']
      : ['hold formulas whose results were', 'them'];
  const where = count > cells.length ? `${cells.join(', ')} and more` : listed(cells);
  const message = `${counted(count, 'cell')} ${holds} never saved (${where}), so nothing is read from ${them}. Open the file in Excel, save it and add it again.`;
  return [say('formulas_unsaved', 'warning', message)];
}

/** The title in the corner of a table: its row is one of headings, so nothing else says what became of it. */
function titleInCorner(table: GridTable): BookFinding[] {
  const corner = cornerOf(table);
  if (corner === null) return [];
  const under = table.columns.find(({ index }) => index === table.corner?.column);
  const instead =
    under?.heading.text === ''
      ? `the heading of column ${under.letter}`
      : 'a part of the heading under it';
  const message = `"${corner.cell.text}" is taken for a title of the sheet, and not for ${instead}.`;
  return [say('title_in_corner', 'note', message, null, corner.at)];
}

/** What is so of the cells of a sheet in the file, whichever way it is read. */
export const asSaved = (table: GridTable): BookFinding[] => [
  ...hiddenIn(table),
  ...unsavedIn(table),
];

/** What is true of the cells of a table whether they are read or not. */
export const tableNotes = (table: GridTable): BookFinding[] => [
  ...titleInCorner(table),
  ...asSaved(table),
];

/* ---- Questions about how a sheet is written ---- */

const ASKED: Readonly<Record<Question, { label: string; could: string }>> = {
  dateOrder: {
    label: 'Dates are written',
    could: 'which could have the day or the month first',
  },
  decimalMark: {
    label: 'The decimal mark is',
    could: 'which could be a figure in the thousands or one with decimals',
  },
  percentStyle: {
    label: 'Percentages are written',
    could: 'which could be that many percent or that share of one',
  },
};

/** How many cells of a column hold something, down to its last row: an error does, a dash does not. */
export function cellsHeld(table: GridTable, column: TableColumn): number {
  let held = 0;
  for (const { kind, text } of cellsUnder(table, column))
    if (kind === 'error' || !isGap(text)) held += 1;
  return held;
}

/** Why a column is not read. What is lost with it is a warning, what stands elsewhere a note. */
export function whyLeftOut(
  { column, reason, unknown, strength, differs }: ColumnUse,
  held: number,
): BookFinding {
  const because = held === 0 && strength !== 'given' ? 'it is empty' : reason;
  const why = `${upper(columnWords(column))} is not read: ${because ?? 'another column gives the same'}.`;
  if (differs !== undefined) {
    const apart = `${why} The two are not the same: row ${differs} is the first where they differ.`;
    return say('column_differs', 'warning', apart, null, column.cell);
  }
  if (unknown !== true || held === 0) return say('column_left_out', 'note', why, null, column.cell);
  const holds = `${why}${orChoose(reason)} It holds ${counted(held, 'cell')}.`;
  return say('column_unknown', 'warning', holds, null, column.cell);
}

/** Cells of a sheet over time where a figure would be, and is not. */
export function noFigures(cells: readonly string[]): BookFinding {
  const shown = cells.length > 3 ? `${cells.slice(0, 3).join(', ')} and more` : listed(cells);
  return say(
    'no_figure',
    'note',
    cells.length === 1
      ? `1 cell holds no figure (${shown}), so nothing is recorded for its date.`
      : `${cells.length} cells hold no figure (${shown}), so nothing is recorded for their dates.`,
  );
}
/** Why a row is set aside that has a gap wherever a figure could be. */
export const NO_FIGURE_AT_ALL = 'It holds no figure at any date.';

type Skipped = BookSheet['skipped'][number];

/** What a deal is called where it has no name of its own, the first that is given. */
const NAMES_A_DEAL = ['company', 'fund'] as const;

/** Where a cell stands and what it says. */
interface Place {
  at: string;
  text: string;
  row: number;
}

/** What one of several columns gives of a figure on a row. */
interface Part extends Filled {
  column: ReadColumn;
  text: string;
}

/** A row being put together. */
interface Draft extends PositionLine {
  /** Which of the two payments of its line it is. */
  of?: string;
  /** Where the record stands in the table, zero-based. */
  index: number;
  record: number;
  said: RowSaid;
}

/** What stands beside a name and is said of the amounts, in its own words too. */
type NameSays = Measure & { words: string };
/** The unit some rows are said to be in; null where the words name none that is known. */
interface UnitSaid {
  named: Unit | null;
  words: string;
  from: string;
}
/** A name with nothing behind it cannot say more, and most rows have such a one. */
const COULD_SAY_MORE = /[([,;:|]| [-\u2013\u2014] | in /;
/** The lists of what a payment is. */
const OF_PAYMENTS: ReadonlySet<string | undefined> = new Set(['flow_type', 'notice_type']);

/** Whether a line over the group of a row gives it a field. */
const isOver = ({ sections }: RecordRow, key: string): boolean =>
  sections.some(({ field }) => field === key);

/** Whether a column of days is put together from the headings over the figures. */
const isInHeadings = ({ use }: ReadColumn): boolean => use.column.place === IN_THE_HEADINGS;
/** The day an investment or a commitment was made on, by the field that keeps it. */
const isDone = (field: string): boolean => field === 'entryDate' || field === 'commitmentDate';

/**
 * What the file leaves open of the currency of each line, once its totals have spoken. Nobody adds
 * euros to dollars: an amount that a total adds to ones in a named currency is in that one too, and
 * among others that nothing names a currency for it is in one with them.
 */
function openUnder(
  totals: readonly AddedTogether[],
  drafts: readonly Draft[],
): (line: Draft) => Pick<BookReadRow, 'unsaid'> {
  const open = new Set(
    drafts.flatMap(({ record, unsaid }) => (unsaid === undefined ? [] : record)),
  );
  /** By record, all that some totals add it to, one under the rows and one beside them alike. */
  const under = new Map<number, { cell: string; records: number[]; isNamed: boolean }>();
  for (const { cell, records } of [...totals].sort((a, b) => b.records.length - a.records.length)) {
    const [group = { cell, records: [], isNamed: false }, ...others] = new Set(
      records.flatMap((record) => under.get(record) ?? []),
    );
    const more = [
      ...records.filter((record) => !under.has(record)),
      ...others.flatMap((one) => one.records),
    ];
    for (const record of more) {
      group.isNamed ||= !open.has(record);
      group.records.push(record);
      under.set(record, group);
    }
  }
  return ({ record, unsaid }) => {
    const total = under.get(record);
    if (unsaid === undefined || total?.isNamed === true) return {};
    return { unsaid: total === undefined ? unsaid : { ...unsaid, total: total.cell } };
  };
}

/**
 * The figures of a column in lists that can be held against each other: an amount in yen has two
 * digits more than the same one in dollars. By the currency of each list, or '' for the most.
 */
function bySize(
  figures: readonly ReadFigure[],
  rows: ReadonlyMap<string, Draft>,
): ReadonlyMap<string, ReadFigure[]> {
  const alike = new Map<string, ReadFigure[]>();
  for (const figure of figures) {
    const like = sizedLike(rows.get(figure.at)?.values.get('currency')?.value ?? '');
    const others = alike.get(like);
    if (others === undefined) alike.set(like, [figure]);
    else others.push(figure);
  }
  return alike;
}

/** Whether a row gives a field: a cell that cannot be read was filled in all the same. */
const givenBy =
  ({ values, findings }: Draft) =>
  (key: string): boolean =>
    (values.get(key)?.value ?? null) !== null ||
    findings.some(({ severity, field }) => severity === 'error' && field === key);

class TableReader {
  /** The columns that give each field, on some row at least. */
  private readonly fields = new Map<string, ReadColumn[]>();
  /** Fields whose column gives nothing on any row, so that the sheet or the person can. */
  private readonly unfilled = new Set<string>();
  private readonly findings: BookFinding[] = [];
  private readonly needs: BookSheet['needs'] = [];
  /** What the person said of every row. */
  private readonly given = new Map<string, Fact>();
  /** Whether it reads the rows that are left out, for the sums alone. */
  private isApart = false;
  /** What the sheet says of every row, outside its table. */
  private taken: ReadonlyMap<string, Fact> = new Map();
  private readonly read: ColumnsRead;
  private readonly readings = new Map<ReadColumn, (CellReading | undefined)[]>();
  /** What other sheets say of the investment of each record. */
  private readonly details = new Map<RecordRow, readonly Detail[]>();
  /** The vehicle the sheet itself names for all its rows, or the person does. */
  private ofAll: string | null = null;
  /** What is true of many cells of a column, said once: by column, code and what is said. */
  private readonly once = new Map<string, { said: Said; column: ReadColumn; cells: Set<string> }>();
  /** The dates of a sheet with a column for each, in the order of its columns. */
  private readonly days: readonly string[];
  /** The day that a quarter without its year is counted back from. */
  private readonly upTo: UpTo | null;
  /** The cells of the column of days that name no year, found or not. */
  private yearless: YearsOpen['stops'] = [];
  /** The rows whose status does not tell whether they were made. */
  private unplaced: ReadonlyMap<number, Unplaced> = new Map();
  /** Cells of such a sheet that hold no figure, so that nothing is recorded for their date. */
  private readonly blank: string[] = [];
  /** Its rows that hold none at any date. */
  private readonly without: BookSheet['skipped'] = [];
  /** Questions about how the sheet is written, with the first cell that puts each. */
  private readonly asked = new Map<Question, string>();
  /** Deals without a name of their own, by what they are named after. */
  private readonly namedAfter = { company: 0, fund: 0 };
  /** The rows that open an investment and state no figure of it. */
  private openedAlone = 0;
  /** Companies whose region is the one of their head office's country. */
  private regionsOfCountries = 0;
  /** Answers a column says something else to, by field: how many rows. */
  private readonly differs = new Map<string, number>();
  /** Fields the headings over groups give for some rows only: an answer is for the others. */
  private readonly partly = new Set<string>();
  /** What the names on the rows say of the amounts, by the name. */
  private readonly inNames = new Map<string, NameSays | null>();
  /** The currency in the name of a vehicle or a fund, by the name. */
  private readonly keptIn = new Map<string, string | undefined>();
  /** What the cells that give a currency say of the amounts, by the cell. */
  private readonly inCodes = new Map<string, NameSays | null>();
  /** The currency in the type of a payment, by the type. */
  private readonly inTypes = new Map<string, string | null>();
  /** The column that gives the rows their currency, once it is looked for. */
  private codes: ReadColumn | null | undefined;
  /** The columns of nothing but currencies. */
  private readonly inCurrencies: CurrencyColumns;

  constructor(private readonly input: TableInput) {
    const { table, kind, recognition, facts, choice, file } = input;
    const answers = {
      mark: answerTo(choice, 'decimalMark') as ColumnStyle['mark'],
      order: answerTo(choice, 'dateOrder') as ColumnStyle['order'],
      share: (answerTo(choice, 'percentStyle') ??
        (file.isTemplate ? 'fraction' : null)) as ColumnStyle['share'],
    };
    this.read = readColumns({
      table,
      kind,
      columns: recognition.columns,
      scale: scaleOf(choice),
      stated: facts.unit?.unit ?? null,
      asksWhole: facts.unit?.asksWhole === true ? facts.unit.from : undefined,
      unread: facts.unread.unit,
      apart: facts.apart,
      currency: facts.currency?.value ?? null,
      elsewhere: facts.elsewhere,
      answers,
      file: file.writing,
    });
    this.inCurrencies =
      recognition.plain === true
        ? { own: null, other: null }
        : currencyColumns(kind, table, recognition.columns);
    this.days = [
      ...new Set(
        this.read.columns.flatMap(({ use }) => (use.undated === true ? [] : (use.of ?? []))),
      ),
    ];
    this.upTo = recognition.plain === true ? null : upToOf(table, facts, choice);
    const yearEnd = recognition.plain === true ? null : yearEndAround(table, file.fileName);
    for (const column of this.read.columns) {
      if (column.field.key === DAY_OF[kind] && !isInHeadings(column) && this.upTo !== null)
        column.style.upTo = this.upTo;
      if (column.field.key === DAY_OF[kind] && yearEnd !== null)
        column.style.ofYear = (period) => dayOfFinancialYear(period, yearEnd.month);
      if (!isFilled(table, column.use.column)) {
        this.unfilled.add(column.field.key);
        continue;
      }
      const held = this.fields.get(column.field.key);
      if (held === undefined) this.fields.set(column.field.key, [column]);
      else held.push(column);
    }
    this.takeAnswers({ ...PLAIN_STYLE, ...answers });
  }

  run(): TableReading | TableLeftOut {
    const { table, kind, recognition } = this.input;
    const sorted = this.sorted();
    const again = this.withUnitOver(sorted.records);
    if (again !== null) return new TableReader({ ...this.input, facts: again }).run();
    if (sorted.turned !== null) return this.withVehicles(sorted.turned).run();
    const come = this.withoutAhead(sorted.records);
    if (come !== null) return come instanceof TableReader ? come.run() : come;
    this.findings.push(...(recognition.notes ?? []), ...sayYears(this.input.years.taken));
    for (const { question, label, reason } of recognition.asked ?? [])
      this.need(question, label, reason);
    this.sayColumns(sorted.weighed);
    this.sayUnit();
    this.takeAround(sorted);
    this.unplaced = sorted.unplaced;
    if (recognition.plain !== true) this.yearless = this.cellsWithoutYear(sorted.records);
    this.askYears(sorted.open);
    const all = this.draftsIn(sorted);
    const drafts = this.withoutQuarters(
      this.withoutEstimates(this.withoutMethods(this.withClosing(all))),
    );
    this.turnWhatIsTakenOff(drafts);
    this.takeSigns(drafts);
    this.takeClassTypes(drafts);
    const list = this.asInFile(all, sorted);
    const ofFirst = [...sorted.titles, ...sorted.ofFirst];
    const currencies = this.settleCurrency(drafts, { list, titles: ofFirst });
    this.readInFull(drafts);
    this.askBlanks(this.isOfPositions ? takeFromParts(kind, drafts) : drafts);
    this.askTypes(drafts);
    for (const draft of drafts) this.sayMissing(draft);
    this.sayOdd(drafts);
    // Nobody is asked for the day of figures that no row states.
    if (drafts.length > 0 && this.openedAlone === drafts.length) this.forget(DAY_OF[kind]);
    this.sayOnce();
    this.sayBlank();
    this.sayDifferences();
    this.askSections(sorted);
    this.askHowFar(drafts);
    const { lines, added, within } = this.addedUp(drafts);
    const said = this.saidLeftOut(sorted, list);
    const { totals, findings, together } = totalsOf(table, sorted, this.read.columns, {
      exactOf: this.exactOf,
      currencyOf: (record) => currencies.get(record) ?? null,
      within,
      bookCurrency: this.input.file.bookCurrency,
    });
    const amounts = drafts.flatMap(({ record, said: { amounts: own } }) =>
      own.map(({ cell }) => [cell, { record, currency: currencies.get(record) ?? null }] as const),
    );
    const beside = heldBeside(table.totals ?? [], new Map(amounts));
    const openOf = openUnder([...together, ...beside.together], drafts);
    this.findings.push(...splitRecallable(kind, table, recognition.columns, lines));
    // A column that gives two fields is shown with the first.
    const byColumn = new Map([...this.read.columns].reverse().map((one) => [one.index, one]));
    return {
      sheet: {
        name: table.name,
        use: true,
        kind,
        confidence: this.confidence(),
        headerRow: table.header + 1,
        scale: pageScale(this.read.unit),
        columns: table.columns.map((column) => columnOf(table, column, byColumn.get(column.index))),
        fixed: [...this.given, ...this.taken].map(([field, fact]) => ({ field, ...fact })),
        needs: this.needs,
        skipped: [...sorted.skipped.map(said), ...this.without, ...added].sort(
          (a, b) => a.row - b.row,
        ),
        totals,
        findings: [
          ...tableNotes(table),
          ...this.findings,
          ...sorted.findings,
          ...findings,
          ...beside.findings,
        ],
        rowCount: sorted.records.length - added.length,
      },
      rows: withUnsaidTotals(
        kind,
        lines.map((line) => ({
          sheet: table.name,
          row: line.row,
          kind,
          values: Object.fromEntries([...line.values].map(([key, { value }]) => [key, value])),
          cells: Object.fromEntries(
            [...line.values].flatMap(([key, { cell }]) => (cell === null ? [] : [[key, cell]])),
          ),
          findings: line.findings,
          ...openOf(line),
        })),
      ),
    };
  }

  private sorted(): SortedRows {
    const { table, kind, recognition, facts, choice, file } = this.input;
    const sorted = sortRows({
      table,
      kind,
      columns: this.read.columns,
      uses: recognition.columns,
      leaveOut: new Set(choice?.leaveOut ?? []),
      known: (party, name) => file.names.has(party, name),
      isListed: (party, name) => file.names.isListed(party, name),
      answer: answerTo(choice, 'sections'),
      standing: answerTo(choice, 'standing'),
      upTo: this.upTo,
      day: recognition.dated?.value ?? facts.days[0]?.value ?? null,
      today: file.today,
      context: file,
      fileName: file.fileName,
      exactOf: this.exactOf,
      plain: recognition.plain === true,
      ahead: this.input.ahead,
    });
    if (this.inCurrencies.other === null) return sorted;
    const filled = (rows: readonly RecordRow[]): RecordRow[] =>
      rows.map((row) => this.withCurrency(row));
    return { ...sorted, records: filled(sorted.records), leftOut: filled(sorted.leftOut) };
  }

  /** A row whose cell for the currency is blank, with the one beside it that says a currency. */
  private withCurrency(record: RecordRow): RecordRow {
    const { own, other } = this.inCurrencies;
    const { index: row, carried } = record;
    if (own === null || other?.codes.has(row) !== true) return record;
    const { index } = own.use.column;
    const cell = this.input.table.grid.rows[row]?.[other.use.column.index];
    if (own.codes.has(row) || carried.has(index) || cell === undefined) return record;
    const at = cellAt(this.input.table, row, other.use.column.index);
    return { ...record, carried: new Map([...carried, [index, { cell, at }]]) };
  }

  /**
   * A reader of the table without what is of a day after today, or why none of it is read; null when
   * nothing on it is ahead. It is taken out before anything is read, so no total has it in it.
   */
  private withoutAhead(records: readonly RecordRow[]): TableReader | TableLeftOut | null {
    const { table, sheet = table, kind, recognition, choice, file, ahead } = this.input;
    if (ahead !== undefined || recognition.plain === true) return null;
    const found = stillToCome(kind, this.daysOf(records), {
      today: file.today,
      count: records.length,
      isTold: () => choice?.kind !== undefined || tellsApart(sheet, true),
    });
    if (found.is === 'nothing') return null;
    if (found.is === 'rows') return new TableReader({ ...this.input, ahead: found.rows });
    if (found.is === 'one day') return this.askingDay(found.day, records);
    const isOpen = found.finding.code === RUNS_AHEAD;
    return { leftOut: found.finding, confidence: isOpen ? 'unsure' : 'sure' };
  }

  /** The days of some rows that have to have come before they are on record. */
  private daysOf(records: readonly RecordRow[]): DayOfRow[] {
    const { table, kind, file } = this.input;
    const own = ownDaysOf(kind).filter((field) => !this.given.has(field));
    type OfRow = Pick<DayOfRow, 'day' | 'said' | 'isAcross'>;
    const dayOf = (record: RecordRow, key: string): OfRow | null => {
      for (const column of this.fields.get(key) ?? []) {
        const day = this.valueOn(record, column);
        const isAcross = !record.carried.has(column.index) && this.isOverRow(record, column);
        if (day !== null) return { day, isAcross };
        // "Closing: Q1 2027" names no day to record, and says all the same that it is still to come.
        const { text = '' } = table.grid.rows[record.index]?.[column.index] ?? {};
        const time = timeAhead(text, file.today);
        if (time !== null) return { ...time, isAcross };
      }
      const over = record.sections.find((section) => section.field === key);
      const field = bookField(kind, key);
      if (over === undefined || field === undefined) return null;
      const typed: BookCell = { text: over.text, kind: 'text', percent: false };
      const day = readCell(field, typed, PLAIN_STYLE, file).value;
      return day === null ? null : { day, isAcross: false };
    };
    return records.flatMap((record) => {
      const { index: row } = record;
      const line = table.origin?.row(row) ?? row;
      const given = own.flatMap((field) => {
        const found = dayOf(record, field);
        return found === null ? [] : [{ row, line, field, ...found }];
      });
      const isHad = given.some(({ field, day }) => isDone(field) && !isAhead(day, file.today));
      const toClose = isHad ? null : this.closesAhead(record);
      const days = toClose === null ? given : [...given, { row, line, ...toClose }];
      if (days.length === 0) return [];
      const names = IDENTITY[kind].flatMap((key) => this.fields.get(key) ?? []);
      const of = JSON.stringify(names.map((column) => this.valueOn(record, column)));
      return days.map((day) => ({ ...day, of }));
    });
  }
  /** The day a row should be closed on, by a column that gives it, where that lies ahead and nothing moved yet. */
  private closesAhead(
    record: RecordRow,
  ): Pick<DayOfRow, 'field' | 'day' | 'said' | 'called' | 'isAcross'> | null {
    const { table, kind, file, recognition } = this.input;
    const isMade = [...ONCE_MADE].some((key) =>
      (this.fields.get(key) ?? []).some((column) =>
        /[1-9]/.test(this.valueOn(record, column) ?? ''),
      ),
    );
    if (isMade || [...this.given.keys()].some(isDone)) return null;
    for (const { column, field, strength } of recognition.columns) {
      if (field !== null || strength === 'given' || !saysWhenItCloses(column.heading, kind))
        continue;
      if (isOfSale(table, column.heading, file.fileName)) return null;
      const { kind: is = 'empty', text = '' } = table.grid.rows[record.index]?.[column.index] ?? {};
      const day = is === 'date' && isAhead(text, file.today) ? { day: text } : null;
      const time = is === 'date' ? day : timeAhead(text, file.today);
      if (time !== null)
        return { ...time, field: 'closing', called: column.heading.text, isAcross: false };
    }
    return null;
  }
  /** Whether what a column gives a row stands in the headings over it: so in a table put together. */
  private isOverRow({ index }: RecordRow, column: ReadColumn): boolean {
    const { origin } = this.input.table;
    const isApart =
      origin !== undefined && origin.cell(index, column.index).row !== origin.row(index);
    return isApart || isInHeadings(column);
  }
  /** What a column gives a row, on it or on the row above that it is left blank under. */
  private valueOn({ index, carried }: RecordRow, column: ReadColumn): string | null {
    const above = carried.get(column.index);
    const reading =
      above === undefined ? this.readingAt(index, column) : this.readOne(column, above.cell);
    return reading?.value ?? null;
  }

  /** Asks for the day of the figures where the one that all of them have has not come. */
  private askingDay(day: string, records: readonly RecordRow[]): TableReader {
    const { table, kind, recognition, facts } = this.input;
    const key = DAY_OF[kind] ?? '';
    const [from = ''] = records.flatMap((record) =>
      (this.fields.get(key) ?? []).map((column) =>
        this.isOverRow(record, column)
          ? `the heading in ${cellAt(table, record.index, column.index)}`
          : columnWords(column.use.column),
      ),
    );
    return new TableReader({
      ...this.input,
      ahead: new Map(),
      recognition: {
        ...recognition,
        dated: null,
        columns: recognition.columns.map((use) =>
          use.field === key
            ? { column: use.column, field: null, strength: null, reason: whyAhead(kind, day) }
            : use,
        ),
      },
      facts: { ...facts, days: [{ value: day, from }], open: [] },
    });
  }

  /**
   * The facts of the sheet with the unit that the headings over its rows state, or with the
   * question about it where not all of them do; null when they add nothing. One unit is for every
   * amount of a sheet, as one answer is.
   */
  private withUnitOver(records: readonly RecordRow[]): SheetFacts | null {
    const { facts, choice } = this.input;
    if (facts.apart !== undefined || scaleOf(choice) !== null) return null;
    const { unread } = facts;
    const ofAll = facts.unit ?? unitOfPages(facts.elsewhere);
    const said = records.map((record) => this.unitOver(record));
    const first = said.find((one) => one !== null);
    if (first === undefined || first === null) return null;
    const { words: value, from } = first;
    if (said.some((one) => one !== null && one.named === null))
      return unread.unit === undefined
        ? { ...facts, unit: null, unread: { ...unread, unit: { value, from } } }
        : null;
    const [unit, another] = new Set(said.map((one) => one?.named ?? ofAll?.unit ?? null));
    // What the headings over all its rows say goes before what another page says.
    if (another === undefined && (facts.unit === null || facts.unit.unit === unit))
      return facts.unit !== null || unit === undefined || unit === null
        ? null
        : { ...facts, unit: { unit, from } };
    if (ofAll !== null) return { ...facts, unit: null, apart: against({ value, from }, ofAll) };
    const isOver = records.some((record) => record.unit !== null);
    const others = isOver ? NOT_EVERY_GROUP : 'not every row says so';
    return { ...facts, unit: null, apart: { value, from, against: others } };
  }

  /**
   * The column that gives each row its currency: that of the codes, or without one that of the
   * types, where some of them name the currency of their amount: "Capital call (EUR)".
   */
  private ofCodes(): ReadColumn | null {
    if (this.codes !== undefined) return this.codes;
    const { grid, header, end } = this.input.table;
    const isInType = ({ field, index }: ReadColumn): boolean =>
      OF_PAYMENTS.has(field.domain) &&
      grid.rows
        .slice(header + 1, end)
        .some((row) => this.currencyIn(row[index]?.text ?? '') !== null);
    const [codes = this.read.columns.find(isInType) ?? null] = this.fields.get('currency') ?? [];
    this.codes = codes;
    return codes;
  }

  /** Reads the column headed as the companies' as their vehicles, whose names stand under each company. */
  private withVehicles({ use: { column } }: ReadColumn): TableReader {
    const { recognition } = this.input;
    const message = `${upper(columnWords(column))} names the vehicles that hold each company under its name, so the vehicle of each row is read from it.`;
    const notes = [say('vehicles_under', 'note', message, 'vehicle', column.cell)];
    return new TableReader({
      ...this.input,
      recognition: {
        ...recognition,
        columns: recognition.columns.map((use) =>
          use.column === column ? { ...use, field: 'vehicle' } : use,
        ),
        missing: recognition.missing.filter((key) => key !== 'vehicle'),
        notes: [...(recognition.notes ?? []), ...notes],
      },
    });
  }

  /** The unit that the heading over a row says its amounts are in, or a name on it, or the cell of its currency. */
  private unitOver({ unit, index, carried }: RecordRow): UnitSaid | null {
    if (unit !== null) return { ...unit, from: `the heading in ${unit.cell}` };
    const { table, recognition } = this.input;
    if (recognition.plain === true) return null;
    for (const { field, index: column } of this.read.columns) {
      const isCurrency = field.type === 'currency';
      if (field.party === undefined && !isCurrency) continue;
      const text = (carried.get(column)?.cell ?? table.grid.rows[index]?.[column])?.text ?? '';
      const said = isCurrency ? this.inCurrency(text) : this.besideName(text);
      if (said === null || (said.unit === null && said.oddUnit === null)) continue;
      const cell = `cell ${carried.get(column)?.at ?? cellAt(table, index, column)}`;
      return {
        named: said.unit,
        words: said.words,
        from: isCurrency ? cell : `the name in ${cell}`,
      };
    }
    return null;
  }

  /** The same table by a reader of its own, so nothing about what that one reads is asked or said. */
  private apart(choice = this.input.choice): TableReader {
    const { file } = this.input;
    const apart = new TableReader({
      ...{ ...this.input, choice },
      file: { ...file, unlisted: new Unlisted(file, []), details: file.details.apart() },
    });
    apart.taken = this.taken;
    apart.isApart = true;
    for (const key of this.partly) apart.partly.add(key);
    return apart;
  }

  private draftsIn({ records }: SortedRows): Draft[] {
    return records.flatMap((one, i) => this.draftsOf(one, i));
  }

  /**
   * The amounts of the list with what its totals state of them, for their currency. The rows that a
   * person leaves out are read for it too: a total that adds them up is the sum of no others.
   */
  private asInFile(drafts: readonly Draft[], sorted: SortedRows): ListSaid {
    const { table, choice } = this.input;
    if (choice?.leaveOut !== undefined && choice.leaveOut.length > 0) {
      const apart = this.apart({ ...choice, leaveOut: [] });
      const whole = apart.sorted();
      return apart.asInFile(apart.draftsIn(whole), whole);
    }
    return {
      rows: drafts.map(({ said }) => said),
      totals: [
        ...totalsSaid(table, sorted, this.read.columns, this.exactOf, this.signOf),
        ...(table.totals ?? []).flatMap((one) => one.rows),
      ],
    };
  }

  /** Puts with each row left out what it would have recorded, for the sums of the sheet. */
  private saidLeftOut(
    { leftOut, titles, ofFirst }: SortedRows,
    list: ListSaid,
  ): (row: Skipped) => Skipped {
    if (leftOut.length === 0) return (row) => row;
    const { kind } = this.input;
    const apart = this.apart();
    const drafts = leftOut.flatMap((record, i) => apart.draftsOf(record, i));
    apart.settleCurrency(drafts, { list, titles: [...titles, ...ofFirst] });
    const says = new Map<number, BookValues[]>();
    for (const { row, values } of drafts) {
      const kept = [...values].flatMap(([key, { field, value }]) =>
        value === null || !isInTotals(kind, field) ? [] : [[key, value] as const],
      );
      const known = says.get(row);
      if (known === undefined) says.set(row, [Object.fromEntries(kept)]);
      else known.push(Object.fromEntries(kept));
    }
    // One row of the sheet can stand in the list twice, as two blocks side by side: said once.
    return (row) => {
      const own = says.get(row.row);
      says.delete(row.row);
      return own === undefined ? row : { ...row, says: own };
    };
  }

  /** What stands behind a name in a cell and is said of the amounts: "(EUR in thousands)". */
  private besideName(name: string): NameSays | null {
    if (!COULD_SAY_MORE.test(name)) return null;
    let said = this.inNames.get(name);
    if (said === undefined) {
      const { beside, isNobody } = nameApart(name);
      const words = beside.map((part) => unmarked(part, ' ()[]')).join(', ');
      said = isNobody || words === '' ? null : { ...measureIn(beside.join('; ')), words };
      this.inNames.set(name, said);
    }
    return said;
  }

  /**
   * What a cell says that gives the currency of a row: "EUR", or its unit as well, "EUR m". Of a
   * rate "JPY 1,000" says how many units it is the dollars of, and is told as no currency.
   */
  private inCurrency(text: string): NameSays | null {
    let said = this.inCodes.get(text);
    if (said === undefined) {
      const isNone = isGap(text) || this.input.kind === 'exchange_rate';
      const measure = isNone ? null : measureOfCell(text);
      this.inCodes.set(text, (said = measure && { ...measure, words: text.trim() }));
    }
    return said;
  }

  /** Whether its rows are positions, of which one can have several lines. */
  private get isOfPositions(): boolean {
    const { kind, recognition } = this.input;
    return OF_POSITIONS.has(kind) && recognition.plain !== true;
  }

  /** The lines of one position as one row, with the rows that are added to another. */
  private addedUp(drafts: Draft[]): {
    lines: Draft[];
    added: BookSheet['skipped'];
    within: ReadonlyMap<number, number>;
  } {
    const { kind, table } = this.input;
    if (!this.isOfPositions) return { lines: drafts, added: [], within: new Map() };
    const { lines, added } = positionsOf(kind, drafts);
    const within = new Map(
      added.flatMap(({ line, lead }) =>
        lead === undefined ? [] : [[line.record, lead.record] as const],
      ),
    );
    // On a sheet over time a row can be added up at one date and stand alone at another.
    const said = new Set(lines.map(({ row }) => row));
    const rows = new Map<number, BookSheet['skipped'][number]>();
    for (const { line, reason } of added)
      if (!said.has(line.row))
        rows.set(line.row, {
          row: line.row,
          reason,
          text: rowText(table.grid.rows[line.index] ?? []),
        });
    return { lines, added: [...rows.values()], within };
  }

  /* ---- The person's answers ---- */

  private takeAnswers(style: ColumnStyle): void {
    const { kind, choice, file } = this.input;
    for (const [key, text] of Object.entries(choice?.fixed ?? {})) {
      if (Object.hasOwn(BOOK_ANSWERS, key)) {
        const answer = answerTo(choice, key as BookQuestion);
        if (answer !== null && key !== 'scale')
          this.given.set(key, { value: answer, from: YOUR_ANSWER });
        continue;
      }
      const field = bookField(kind, key);
      if (field === undefined || text.trim() === '') continue;
      const typed: BookCell = { text, kind: 'text', percent: false };
      const { value, problem } = readCell(field, typed, style, file);
      if (value !== null) {
        this.given.set(key, { value, from: YOUR_ANSWER });
        continue;
      }
      const why = problem?.message ?? 'It could mean two things. Write a date as 30 Sep 2026.';
      this.findings.push(
        say(
          'answer_unread',
          'warning',
          `Your answer for the ${labelOf(kind, key)} was not used. ${why}`,
          key,
        ),
      );
    }
  }

  /* ---- Columns ---- */

  private sayColumns(weighed: ReadonlySet<TableColumn>): void {
    const { table, recognition, kind } = this.input;
    for (const use of recognition.columns) {
      if (use.field !== null) {
        const finding = this.looselyRead(use, use.field);
        if (finding !== null) this.findings.push(finding);
        continue;
      }
      if (use.isSaid === true) continue;
      const held = cellsHeld(table, use.column);
      // An empty column of the portal's own workbook goes without saying.
      const { unknown: _unknown, ...own } = use;
      const says =
        weighed.has(use.column) && use.planned === undefined
          ? { ...own, reason: leavesOut(kind) }
          : use;
      if (held > 0 || recognition.plain !== true) this.findings.push(whyLeftOut(says, held));
    }
    const asked = this.sharesOfWhom();
    if (asked !== null) this.findings.push(asked);
    this.findings.push(...this.read.findings);
  }

  /**
   * "Shares" over a list of classes is what we hold of each, and in the table a company keeps of its
   * own it is all there are, which would make every one of them ours. Asked where the heading does
   * not say whose they are and nothing beside it does.
   */
  private sharesOfWhom(): BookFinding | null {
    const { kind, recognition } = this.input;
    if (kind !== 'security') return null;
    const { columns } = recognition;
    const read = new Map(columns.map((use) => [use.field, use]));
    const held = read.get('sharesHeld');
    if (held === undefined || held.strength === 'given' || read.has('sharesOutstanding'))
      return null;
    if (SAYS_WHOSE.test(held.column.heading.text)) return null;
    const isOfAll = columns.some(
      (use) => use.field === null && OF_ALL.test(use.column.heading.text),
    );
    if (!isOfAll && (read.has('cost') || read.has('costPerShare'))) return null;
    return say(
      'shares_of_whom',
      'warning',
      `${upper(columnWords(held.column))} is read as the shares we hold. In a company's own table of its shares they would be all there are of each class: if so, choose "${bookField(kind, 'sharesOutstanding')?.label ?? ''}" for this column.`,
      'sharesHeld',
      held.column.cell,
    );
  }

  private looselyRead({ column, strength, of }: ColumnUse, key: string): BookFinding | null {
    if (strength !== 'weak' && strength !== 'near') return null;
    // The same heading stands over each date, and is said once.
    if (of !== undefined && of !== this.days.at(-1)) return null;
    const field = bookField(this.input.kind, key);
    const matters = field !== undefined && (field.required === true || isMoney(field));
    const slip = strength === 'near' ? ', as if it were misspelled' : '';
    return say(
      strength === 'near' ? 'heading_close' : 'heading_loose',
      matters ? 'warning' : 'note',
      `${upper(columnWords(column))} is read as the ${labelOf(this.input.kind, key)}${slip}. Check that this is right.`,
      key,
      column.cell,
    );
  }

  private sayUnit(): void {
    const { doubt, unit } = this.read;
    if (doubt !== null) this.need('scale', 'Amounts are in', doubt);
    const from = this.read.from ?? this.input.facts.unit?.from;
    if (unit === '1' || from === undefined || scaleOf(this.input.choice) !== null) return;
    this.findings.push(
      say('unit_taken', 'note', `Amounts are read in ${UNIT_WORDS[unit]}, as ${from} says.`),
    );
  }

  /** Asks once for the year of the days over the columns or the groups of rows, when nothing gives it. */
  private askYears(overGroups: YearsOpen | null): void {
    const { kind, years } = this.input;
    const day = bookField(kind, dateOver(kind) ?? '');
    const isByColumn = this.days.some(isUnplaced) || this.read.columns.some(isInHeadings);
    const inCells: YearsOpen | null =
      this.upTo === null && this.yearless.length > 0
        ? { stops: this.yearless, upTo: null, areCells: true }
        : null;
    const open = isByColumn ? years.open : (overGroups ?? inCells);
    if (open === null || day === undefined) return;
    this.need(day.key, day.label, whyNoYear(open, dayOrQuarter(day)));
  }

  private cellsWithoutYear(records: readonly RecordRow[]): YearsOpen['stops'] {
    const { table, kind } = this.input;
    const own = (this.fields.get(DAY_OF[kind] ?? '') ?? []).filter((one) => !isInHeadings(one));
    return own.flatMap((column) =>
      records.flatMap(({ index }) => {
        const { notes = [], problem } = this.readingAt(index, column) ?? {};
        if (problem?.code !== 'no_year' && !notes.some(({ code }) => code === 'year_taken'))
          return [];
        const { text = '' } = table.grid.rows[index]?.[column.index] ?? {};
        return [{ text: text.trim(), cell: cellAt(table, index, column.index) }];
      }),
    );
  }

  private need(field: string, label: string, reason: string): void {
    if (!this.needs.some((need) => need.field === field)) this.needs.push({ field, label, reason });
  }
  /** Takes back a question that no row turned out to need. */
  private forget(field: string | undefined): void {
    const at = this.needs.findIndex((need) => need.field === field);
    if (at >= 0) this.needs.splice(at, 1);
  }

  /* ---- Facts of the sheet ---- */

  private takeAround({ records, titles }: SortedRows): void {
    const { kind, facts } = this.input;
    if (records.length === 0) return;
    const day = DAY_OF[kind];
    const inSections = new Set(
      records.flatMap(({ sections }) => sections.map(({ field }) => field)),
    );
    // Rows over the first line with a day, or with the type of some payments, are still of none.
    for (const field of ['flowType', ...(day === undefined ? [] : [day])])
      if (!records.every((record) => isOver(record, field))) inSections.delete(field);
    // A title that is the heading of the first rows is said of those.
    const around = { ...facts, names: facts.names.filter((name) => !isSaidIn(name, titles)) };
    const hasOwn = (field: string): boolean =>
      this.fields.has(field) ||
      (this.days.length > 0 && field === dateOver(kind)) ||
      this.given.has(field) ||
      inSections.has(field) ||
      // A deal without a name of its own is called what the company or the fund is.
      (kind === 'deal' && field === 'name' && NAMES_A_DEAL.some((key) => this.fields.has(key)));
    const titled = hasOwn('vehicle') ? undefined : this.vehicleIn(around);
    const isFirm = titled !== undefined && this.isFirm(titled);
    this.ofAll = this.given.get('vehicle')?.value ?? (isFirm ? titled.value : null);
    const isListed = (field: string): boolean =>
      !OF_THE_FIGURES.has(field) &&
      !(field === 'vehicle' && isFirm) &&
      records.every((record) =>
        this.detailsOf(record).some(({ row }) => (row.values[field] ?? null) !== null),
      );
    const { taken, needs, findings } = takeFacts({
      ...this.input,
      facts: around,
      hasColumn: (field) => this.fields.has(field),
      gives: (field) => hasOwn(field) || isListed(field),
    });
    if (titled !== undefined && !isFirm && isListed('vehicle')) this.sayOverruled(titled, records);
    this.taken = taken;
    this.needs.push(...needs);
    this.askUncovered(records);
    this.findings.push(...findings);
  }

  /** The vehicle that the titles, the tab or the file name for all rows, beside sheets of facts. */
  private vehicleIn(facts: SheetFacts): Fact | undefined {
    if (this.input.kind !== 'holding' || this.input.file.details.isEmpty) return undefined;
    const only = { ...this.input, facts, hasColumn: () => false };
    return takeFacts({ ...only, gives: (field) => field !== 'vehicle' }).taken.get('vehicle');
  }

  /**
   * Whether a name around the table says of which vehicle its figures are, whatever a list of the
   * deals says of the companies: a company is held in two vehicles, and one list names one of
   * them. The name of all that a team runs of a sort does not, and a file is a copy of another.
   */
  private isFirm(fact: Fact): boolean {
    if (fact.from.startsWith('the name of the file')) return false;
    return isOneVehicle(fact.value) || this.input.file.names.has('vehicle', fact.value);
  }

  /** Says that the vehicles come from a list of the deals, where a title names another. */
  private sayOverruled({ value, from }: Fact, records: readonly RecordRow[]): void {
    if (from.startsWith('the name of')) return;
    const given = records.flatMap((record) =>
      this.detailsOf(record).filter(({ row }) => (row.values.vehicle ?? null) !== null),
    );
    const [first] = given;
    if (first === undefined) return;
    if (given.every(({ row }) => isSameVehicle(row.values.vehicle ?? '', value))) return;
    this.findings.push(
      say(
        'vehicle_listed',
        'warning',
        `${upper(from)} says "${value}", and the sheet "${first.sheet}" gives the vehicle of each row: that one is taken.`,
        'vehicle',
      ),
    );
  }

  /** Asks for what the headings over groups give, where some rows stand under none that does. */
  private askUncovered(records: readonly RecordRow[]): void {
    const { kind, table } = this.input;
    const identity = IDENTITY[kind];
    const isNamed = identity.some((key) => this.fields.has(key) || this.taken.has(key));
    const isCovered = (record: RecordRow, key: string): boolean =>
      identity.includes(key)
        ? isNamed || identity.some((one) => isOver(record, one))
        : isOver(record, key);
    for (const { key, label, required } of BOOK_KIND_SPECS[kind].fields) {
      const isWanted = (required === true && key !== DAY_OF[kind]) || identity.includes(key);
      if (!isWanted || this.fields.has(key) || this.taken.has(key)) continue;
      if (!records.some((record) => isOver(record, key))) continue;
      const rows = records.flatMap((record) =>
        isCovered(record, key) ? [] : [rowAt(table, record.index)],
      );
      if (rows.length === 0) continue;
      this.partly.add(key);
      if (this.given.has(key)) continue;
      const stand = rows.length === 1 ? `row ${spans(rows)} stands` : `rows ${spans(rows)} stand`;
      const them = rows.length === 1 ? 'that one' : 'those';
      this.need(
        key,
        label,
        `The headings over the rows give the ${inSentence(label)}, and ${stand} under none. An answer here is for ${them} alone.`,
      );
    }
  }

  /* ---- Rows ---- */

  private readingAt(row: number, column: ReadColumn): CellReading | undefined {
    let readings = this.readings.get(column);
    if (readings === undefined) this.readings.set(column, (readings = []));
    const known = readings[row];
    if (known !== undefined) return known;
    const cell = this.input.table.grid.rows[row]?.[column.index];
    if (cell === undefined || cell.kind === 'empty') return undefined;
    const reading = this.readOne(column, cell);
    readings[row] = reading;
    return reading;
  }
  /** Reads a cell; an ID as the name it stands for. */
  private readOne({ field, style, use }: ReadColumn, whole: BookCell): CellReading {
    const { file } = this.input;
    const cell = use.piece === undefined ? whole : use.piece(whole);
    if (cell === null) return { value: null };
    if (use.part === 'mixed' && isSecurity(cell.text)) return { value: null };
    const code = field.type === 'currency' ? (this.inCurrency(cell.text)?.currency ?? null) : null;
    if (code !== null) return readCell(field, { ...cell, text: code }, style, file);
    const behind = this.securityBehind(field, cell.text);
    if (behind !== null) {
      const { name, security } = behind;
      const reading = readCell(field, { ...cell, text: name }, style, file);
      const message = `The words "${security}" after "${name}" say which security it is, and are left off the name.`;
      const said: Said = { code: 'security_after', message, once: true };
      return { ...reading, notes: [...(reading.notes ?? []), said] };
    }
    if (use.stands === undefined || isGap(cell.text)) return readCell(field, cell, style, file);
    const id = cell.text.trim();
    const name = use.stands(id);
    if (name !== null) {
      const named: BookCell = { text: name, kind: 'text', percent: false };
      return readCell(field, named, style, file);
    }
    const message = `No sheet of this file says which ${inSentence(field.label)} the ID "${id}" is.`;
    return { value: null, problem: { code: 'unknown_id', message } };
  }
  /** A security written behind the name of its company. */
  private securityBehind(field: BookField, text: string): ReturnType<typeof withoutSecurity> {
    return field.party !== 'company' || this.input.recognition.plain === true
      ? null
      : withoutSecurity(text);
  }
  private readonly exactOf = (row: number, column: ReadColumn): string | null =>
    this.readingAt(row, column)?.exact ?? null;
  /** The currency beside the amount of a cell: typed there, or shown by its format. */
  private readonly signOf = (
    row: number,
    column: ReadColumn,
    reading = this.readingAt(row, column),
  ): { typed: string | null; shown: string | null } => {
    const named = reading?.currency ?? null;
    return this.input.table.grid.rows[row]?.[column.index]?.kind === 'text'
      ? { typed: named, shown: null }
      : { typed: null, shown: named };
  };

  /** The records a row holds: one, one for each date, or another for each further column of one sort of flow. */
  private draftsOf(record: RecordRow, place: number): Draft[] {
    const { columns } = this.read;
    if (this.days.length > 0) return this.draftsByDay(record, place);
    const shared = inOrderSaid(columns.filter(({ use }) => use.also !== 'row'));
    const extras = columns.filter(
      (column) =>
        column.use.also === 'row' && (this.readingAt(record.index, column)?.value ?? null) !== null,
    );
    // Interest beside a blank under "Dividend" is one cash flow, and no second one without an amount.
    const isOnlyFurther =
      extras.length > 0 &&
      !shared.some((column) => {
        const reading = this.readingAt(record.index, column);
        return isMoney(column.field) && reading !== undefined && this.saysSomething(reading);
      });
    const drafts = isOnlyFurther ? [] : [this.draftOf(record, place, shared)];
    const others = shared.filter(({ field }) => !isMoney(field));
    for (const extra of extras) drafts.push(this.draftOf(record, place, [...others, extra]));
    return drafts;
  }

  /** Leaves out the accounts of a list of statements whose own is not in yet. */
  private withClosing(drafts: Draft[]): Draft[] {
    const { kind, table } = this.input;
    if (kind !== 'statement' || !this.fields.has('value')) return drafts;
    return drafts.filter(({ values, row, index }) => {
      if (!isOpeningAlone((field) => values.get(field)?.value ?? null)) return true;
      this.without.push({ row, reason: NOT_IN, text: rowText(table.grid.rows[index] ?? []) });
      return false;
    });
  }

  /** The lines of company figures without the revenue and the EBITDA of one quarter. */
  private withoutQuarters(drafts: Draft[]): Draft[] {
    const { kind, table, recognition } = this.input;
    const period = this.fields.get(DAY_OF.quarter ?? '')?.[0];
    if (kind !== 'quarter' || recognition.plain === true || period === undefined) return drafts;
    if ([...OVER_A_YEAR].some((key) => this.given.has(key))) return drafts;
    const found = quartersDown(
      drafts.map(({ row, index, values }) => ({
        row,
        period: table.grid.rows[index]?.[period.index]?.text ?? '',
        who: values.get('company')?.value ?? '',
        values,
      })),
    );
    if (found === null) return drafts;
    this.findings.push(found.finding);
    // The debt at the end of a quarter stays, unless the line of its twelve months gives it too.
    const saysAsMuch = (line: Draft, other: Draft): boolean =>
      !found.rows.has(other.row) &&
      [...line.values].every(
        ([key, { value }]) => value === null || value === other.values.get(key)?.value,
      );
    return drafts.filter((line) => {
      const { row, index, values } = line;
      if (!found.rows.has(row)) return true;
      for (const key of OVER_A_YEAR) values.delete(key);
      const states = statesFigure(kind, (key) => (values.get(key)?.value ?? null) !== null);
      if (states && !drafts.some((other) => saysAsMuch(line, other))) return true;
      const text = rowText(table.grid.rows[index] ?? []);
      this.without.push({ row, reason: found.reason, text });
      return false;
    });
  }

  /** The lines without an estimate that another line gives the final value of. */
  private withoutEstimates(drafts: Draft[]): Draft[] {
    const { kind, table, recognition } = this.input;
    const day = DAY_OF[kind];
    if (recognition.plain === true || day === undefined) return drafts;
    const lines = drafts.map(({ values, index }) => ({
      row: index,
      of: JSON.stringify([...IDENTITY[kind], 'vehicle', day].map((key) => values.get(key)?.value)),
    }));
    const column = columnOfFinal(table, recognition.columns, lines);
    if (column === null) return drafts;
    const found = estimatesIn(table, column, lines);
    return drafts.filter(({ index, row, findings }) => {
      const said = found.get(index);
      if (said === undefined) return true;
      if ('finding' in said) {
        findings.push(said.finding);
        return true;
      }
      const text = rowText(table.grid.rows[index] ?? []);
      this.without.push({ row, reason: said.reason, text });
      return false;
    });
  }

  /** Of the methods a value is worked out from only the result is a value on record. */
  private withoutMethods(drafts: Draft[]): Draft[] {
    const { kind, table, recognition } = this.input;
    if (!this.isOfPositions && kind !== 'mark') return drafts;
    if (recognition.plain === true || !this.fields.has('method')) return drafts;
    const lines = drafts.flatMap(({ values, index }) => {
      const said = (key: string): string | null => values.get(key)?.value ?? null;
      const value = said('value');
      const of = JSON.stringify(['company', 'fund', 'vehicle', 'asOf'].map(said));
      return value === null ? [] : [{ row: index, of, value, method: said('method') }];
    });
    const parts = partsOfAWeight(table, lines);
    const kept = drafts.filter(({ index, row }) => {
      const result = parts.get(index);
      if (result === undefined) return true;
      const text = rowText(table.grid.rows[index] ?? []);
      this.without.push({ row, reason: partOf(result), text });
      return false;
    });
    const open = valuesByMethod(lines.filter(({ row }) => !parts.has(row)));
    for (const { index, findings } of kept) {
      const count = open.get(index);
      if (count !== undefined) findings.push(sayMethods(count));
    }
    return kept;
  }

  /** Net debt in brackets because it is taken off becomes what is owed. */
  private turnWhatIsTakenOff(drafts: readonly Draft[]): void {
    const { kind, recognition } = this.input;
    if (recognition.plain === true) return;
    const heading = this.fields.get('netDebt')?.[0]?.use.column.heading.text ?? null;
    const said = asOwed(kind, drafts, heading);
    if (said !== null) this.findings.push(said);
  }

  /** Where the sheet says itself what its signs mean, they are the type of each amount. */
  private takeSigns(drafts: readonly Draft[]): void {
    const { kind, facts, recognition } = this.input;
    const isTyped = this.fields.has('flowType') || this.given.has('flowType');
    if (isTyped || this.taken.has('flowType') || recognition.plain === true) return;
    const column = this.fields.get('amount')?.[0]?.use.column ?? null;
    const said = takeOwnSigns(kind, drafts, column, facts.signs);
    if (said !== null) this.findings.push(said);
  }

  /** Where no column gives the type of a security, the name of its class can. */
  private takeClassTypes(drafts: readonly Draft[]): void {
    const { kind, recognition, file } = this.input;
    const field = bookField(kind, 'securityType');
    if (field === undefined || this.fields.has(field.key) || recognition.plain === true) return;
    const classOf = ({ values }: Draft): string | null =>
      values.get('securityClass')?.value ?? null;
    const found = typesOfClasses(
      drafts.flatMap((draft) => classOf(draft) ?? []),
      file,
    );
    if (found === null) return;
    const { types, finding, asked } = found;
    const isGiven = this.given.has(field.key);
    // An answer is for the classes whose names do not say it, and for all of them where each does.
    if (asked === null && isGiven) return;
    for (const draft of drafts) {
      const term = types.get(classOf(draft) ?? '');
      const cell = draft.values.get('securityClass')?.cell ?? null;
      if (term !== undefined) draft.values.set(field.key, { field, value: term.code, cell });
    }
    this.findings.push(finding);
    this.forget(field.key);
    if (asked !== null && !isGiven) this.need(field.key, field.label, asked);
  }

  /** One record for every date a row has a figure at. */
  private draftsByDay(record: RecordRow, place: number): Draft[] {
    const { table, kind } = this.input;
    const { columns } = this.read;
    const day = bookField(kind, dateOver(kind) ?? '');
    const shared = columns.filter(({ use }) => use.of === undefined);
    const blank: string[] = [];
    const drafts = this.days.flatMap((value) => {
      const own = columns.filter(({ use }) => use.of === value);
      const says = own.filter((column) => {
        const reading = this.readingAt(record.index, column);
        return reading !== undefined && this.saysSomething(reading);
      });
      // A line with two payments has the day of each in a column, and that alone is no payment.
      const isTwo = kind === 'cash_flow';
      if (isTwo ? !says.some((column) => this.isPaid(record.index, column)) : says.length === 0) {
        const empty = own.filter((column) => !says.includes(column));
        if (!isTwo || says.some(({ field }) => !isMoney(field)))
          blank.push(...empty.map(({ index }) => cellAt(table, record.index, index)));
        return [];
      }
      const first = own.find(({ use }) => use.undated !== true);
      if (day === undefined || first === undefined)
        return [{ ...this.draftOf(record, place, [...shared, ...own]), of: value }];
      const { cell, heading } = first.use.column;
      const isOpen = isUnplaced(value);
      const dated = { field: day, value: isOpen ? null : value, cell };
      const draft = this.draftOf(record, place, [...shared, ...own], dated);
      if (isOpen)
        draft.findings.push(say('no_year', 'error', noYearAbove(heading.text), day.key, cell));
      return [draft];
    });
    if (drafts.length === 0) {
      const text = rowText(table.grid.rows[record.index] ?? []);
      const row = rowAt(table, record.index);
      this.without.push({ row, reason: NO_FIGURE_AT_ALL, text });
    } else this.blank.push(...blank);
    return drafts;
  }
  /** Whether a cell gives an amount that moved, or something to settle in place of one: not nought. */
  private isPaid(row: number, column: ReadColumn): boolean {
    const value = this.readingAt(row, column)?.value ?? null;
    return isMoney(column.field) && (value === null || !D(value).isZero());
  }
  /** Whether a cell without a value is still something to settle, and no mere gap. */
  private readonly isHeld = ({ problem, question }: CellReading): boolean =>
    problem !== undefined || question !== undefined;
  /** Whether a cell gives a value, or something to settle in place of one. */
  private readonly saysSomething = (reading: CellReading): boolean =>
    reading.value !== null || this.isHeld(reading);

  private draftOf(
    record: RecordRow,
    place: number,
    columns: readonly ReadColumn[],
    dated?: Filled,
  ): Draft {
    const { table } = this.input;
    const row = rowAt(table, record.index);
    const values = new Map<string, Filled>();
    const findings: BookFinding[] = [];
    const amounts: RowSaid['amounts'][number][] = [];
    let currency: RowSaid['column'];
    let unsettledUnit = false;
    let part = this.securityOf(record.index);
    const parts = new Map<BookField, Part[]>();
    for (const column of columns) {
      const { field, index } = column;
      const own = cellAt(table, record.index, index);
      const carried = record.carried.get(index);
      const at = carried?.at ?? own;
      const reading =
        carried === undefined
          ? this.readingAt(record.index, column)
          : this.readOne(column, carried.cell);
      const value = reading?.value ?? null;
      const whole = carried?.cell ?? table.grid.rows[record.index]?.[index];
      const said = whole === undefined ? undefined : (column.use.piece?.(whole) ?? whole);
      const text = said?.text.trim() ?? '';
      if (column.use.part === 'mixed' && isSecurity(text)) part = text;
      else part ??= this.securityBehind(field, text)?.security ?? null;
      if (reading !== undefined) this.judge(reading, column, { at, text, row }, findings);
      if (field.type === 'currency' && this.fields.has(field.key)) {
        const other = this.inCurrencies.other?.codes.get(record.index);
        const differs = value !== null && other !== undefined && !isSameCurrency(value, other);
        currency = { code: value, cell: at, unread: reading?.problem !== undefined, differs };
      } else if (column === this.ofCodes()) currency = { code: this.currencyIn(text), cell: at };
      // What one share costs is in a currency like any amount, and so is the face amount of a note.
      const isShares = field.type === 'quantity' && field.counts === undefined;
      const inMoney = isShares && column.use.column.heading.currency !== null;
      if (value !== null && inMoney && reading?.currency === undefined) {
        const { code, message } = faceAmount(text);
        findings.push(say(code, 'note', message, field.key, at));
      }
      const isPriced = field.counts === 'price' || inMoney || reading?.currency !== undefined;
      if (value !== null && (isMoney(field) || isPriced))
        amounts.push(this.saidOf(column, record.index, at, reading));
      unsettledUnit ||= value !== null && isMoney(field) && this.read.doubt !== null;
      const filled = { field, value, cell: reading === undefined ? null : at };
      if (this.isAddedUp(column)) {
        if (!parts.has(field)) values.set(field.key, filled);
        parts.set(field, [...(parts.get(field) ?? []), { ...filled, column, text }]);
      } else this.fill(values, filled, findings);
    }
    for (const [field, own] of parts) values.set(field.key, this.sumOf(field, own));
    if (dated !== undefined) values.set(dated.field.key, dated);
    for (const { field: key, text, cell } of record.sections) {
      const field = bookField(this.input.kind, key);
      // A name alone in its own column, or a company over its securities, is for rows without one.
      const isGiven = this.fields.has(key) && (values.get(key)?.value ?? null) !== null;
      if (field === undefined || isGiven) continue;
      const typed: BookCell = { text, kind: 'text', percent: false };
      const { value, problem } = readCell(field, typed, PLAIN_STYLE, this.input.file);
      if (problem !== undefined) {
        const said =
          problem.code === 'no_year' ? { ...problem, message: noYearAbove(text) } : problem;
        this.hold(said, field, { at: cell, text, row }, findings);
      }
      values.set(key, { field, value, cell });
    }
    this.fillDetails(values, record, findings);
    for (const [key, { value }] of this.taken) this.fillFact(values, key, value);
    for (const [key, { value }] of this.given)
      if (!this.isOfHeading(key, record, dated) && !(this.partly.has(key) && isOver(record, key)))
        this.overrule(values, key, value);
    this.partAddress(values);
    this.leaveNobody(values, findings);
    this.route(values);
    this.nameDeal(values);
    this.placeHeadOffice(values);
    findings.push(
      ...this.waiting(values, record.index),
      ...this.givenInAnother(record.index, values),
    );
    if (unsettledUnit)
      findings.push(
        say(
          'unit_unsure',
          'error',
          'It is not settled whether the amounts are whole, in thousands or in millions.',
          'scale',
        ),
      );
    return {
      row,
      index: record.index,
      record: place,
      values,
      findings,
      part,
      said: {
        row,
        amounts,
        column: currency,
        over: record.currency ?? undefined,
        name: this.currencyInName(values),
        beside: this.currencyBeside(record),
      },
    };
  }

  /** The currency that the type of a payment names. */
  private currencyIn(type: string): string | null {
    if (this.input.recognition.plain === true) return null;
    let code = this.inTypes.get(type);
    if (code === undefined) this.inTypes.set(type, (code = currencyOfType(type)));
    return code;
  }

  /** A rate the sheet says is in another currency than the dollar is none the record keeps. */
  private givenInAnother(row: number, values: ReadonlyMap<string, Filled>): BookFinding[] {
    const { recognition, table } = this.input;
    const refused = (what: string, cell: string | null): BookFinding[] => [
      say(
        'other_currency',
        'error',
        `${what}. The book keeps what one unit was worth in US dollars, so this row cannot be taken in.`,
        'dollars',
        cell,
      ),
    ];
    const use = recognition.columns.find(({ reason }) => reason === GIVEN_IN_REASON);
    const text = use === undefined ? '' : (table.grid.rows[row]?.[use.column.index]?.text ?? '');
    const named = currencyOfCell(text);
    if (use !== undefined && named !== null && !isSameCurrency(named, 'USD')) {
      const cell = cellAt(table, row, use.column.index);
      return refused(`Cell ${cell} says this rate is in ${named}`, cell);
    }
    // Under "Closing rate (EUR)" the rate of the euro is in dollars, and that of any other is in euros.
    const heading = recognition.columns.find(({ field }) => field === 'dollars')?.column.heading;
    const over = heading === undefined ? null : currencyOverRates(heading.text);
    const own = values.get('currency')?.value ?? null;
    if (recognition.kind !== 'exchange_rate' || over === null || own === null || own === over)
      return [];
    const cell = values.get('dollars')?.cell ?? null;
    return refused(`The rates are headed "${heading?.text ?? ''}" and this row is of ${own}`, cell);
  }

  /** A currency beside a name in the cells of a row, or in it: "Sample Beach Co-Invest II (EUR)". */
  private currencyInName(values: ReadonlyMap<string, Filled>): RowSaid['name'] {
    if (this.input.recognition.plain === true) return undefined;
    for (const { field, value, cell } of values.values()) {
      if (field.party === undefined || value === null || cell === null) continue;
      const inside = KEPT_IN_ONE.has(field.party) ? this.insideName(value) : undefined;
      const code = this.besideName(value)?.currency ?? inside;
      if (code !== undefined) return { code, cell };
    }
    return undefined;
  }

  /** The currency in the name of a vehicle or a fund: "Sample Beach Co-Invest II EUR". */
  private insideName(name: string): string | undefined {
    if (!this.keptIn.has(name)) this.keptIn.set(name, currenciesOfRows(name)[0]);
    return this.keptIn.get(name);
  }

  /** What is said of all the investments: around the table, or by the name of their one vehicle, which a cover can give. */
  private saidOfRows(): Fact | undefined {
    const { kind, facts, recognition } = this.input;
    if (facts.ofRows !== undefined || recognition.plain === true) return facts.ofRows;
    for (const [key, { value: name, from }] of [...this.given, ...this.taken]) {
      if (!KEPT_IN_ONE.has(bookField(kind, key)?.party)) continue;
      const value = this.besideName(name)?.currency ?? this.insideName(name);
      if (value !== undefined)
        return { value, from: from === YOUR_ANSWER ? 'the name you gave' : from };
    }
    return undefined;
  }

  /**
   * Whether a heading or a cell names the day of a row, so that a person's answer says only of
   * which year it is: one day for all the columns of a sheet would make them one.
   */
  private isOfHeading(key: string, record: RecordRow, dated: Filled | undefined): boolean {
    if (key !== DAY_OF[this.input.kind]) return false;
    if (dated !== undefined || isOver(record, key) || this.yearless.length > 0) return true;
    return (this.fields.get(key) ?? []).some(isInHeadings);
  }

  /** Which security a row says it is, in a column of its own. */
  private securityOf(row: number): string | null {
    const { table, recognition } = this.input;
    const use = recognition.columns.find(({ part }) => part === 'own');
    const cell = use === undefined ? undefined : table.grid.rows[row]?.[use.column.index];
    if (cell === undefined || cell.kind === 'empty' || isGap(cell.text)) return null;
    // "Total" among the tranches of a company is the line of the company, and no tranche.
    return isTotalName(cell.text) ? null : cell.text.trim().replace(/\s+/g, ' ');
  }

  /** What other sheets say of the investment of a row. */
  private detailsOf(record: RecordRow): readonly Detail[] {
    const { kind, recognition, file } = this.input;
    if (file.details.isEmpty || kind !== 'holding' || recognition.details === true) return [];
    const known = this.details.get(record);
    if (known !== undefined) return known;
    const says = (field: string): string | null => {
      const [column] = this.fields.get(field) ?? [];
      const own =
        column === undefined ? null : (this.readingAt(record.index, column)?.value ?? null);
      return own ?? record.sections.find((section) => section.field === field)?.text ?? null;
    };
    const details = file.details.of({
      investmentNumber: says('investmentNumber'),
      company: says('company'),
      vehicle: says('vehicle') ?? this.ofAll,
    });
    this.details.set(record, details);
    return details;
  }

  /** Fills the gaps of a row with what other sheets say of its investment. */
  private fillDetails(
    values: Map<string, Filled>,
    record: RecordRow,
    findings: BookFinding[],
  ): void {
    for (const detail of this.detailsOf(record)) {
      this.input.file.details.meet(detail);
      const said = fillFrom(
        detail,
        (key) => values.get(key),
        (field, filling) => values.set(field.key, { field, ...filling }),
      );
      findings.push(...said);
    }
  }

  /** The currency another sheet gives the investment of a row: the one to weigh where two do. */
  private currencyBeside(record: RecordRow): RowSaid['beside'] {
    const said = this.detailsOf(record).flatMap(({ sheet, row }) => {
      const { currency: code = null } = row.values;
      const { currency: cell } = row.cells;
      return code === null || cell === undefined ? [] : [{ code, sheet, cell }];
    });
    return said.find(({ code }) => code !== this.input.file.bookCurrency) ?? said[0];
  }

  /** Asks once whether the rows were made whose status does not tell. */
  private askHowFar(drafts: readonly Draft[]): void {
    const rows = drafts.flatMap(({ index }) => this.unplaced.get(index) ?? []);
    if (rows.length === 0) return;
    const { label, reason } = askHowFar(this.input.kind, rows);
    this.need('standing', label, reason);
  }

  /** What a row says of the questions the whole sheet waits on. */
  private waiting(values: ReadonlyMap<string, Filled>, row: number): BookFinding[] {
    const { kind, recognition } = this.input;
    const day = values.get(DAY_OF[kind] ?? '')?.value ?? null;
    const status = this.unplaced.get(row);
    const waits = status === undefined ? [] : [say('asked', 'error', waitsForAnswer(kind, status))];
    const ofSheet = (recognition.asked ?? []).flatMap(({ fields, message, about }) =>
      fields.flatMap((key) => {
        const filled = values.get(key);
        if (filled === undefined || filled.value === null) return [];
        if (about?.(key, { row, day }) === false) return [];
        return [say('asked', 'error', message, key, filled.cell)];
      }),
    );
    return [...waits, ...ofSheet];
  }

  /** The figures that were read from a column, each with the record it is of. */
  private figuresUnder(
    { field, index }: ReadColumn,
    drafts: readonly Draft[],
  ): { figures: ReadFigure[]; rows: Map<string, Draft> } {
    const { table } = this.input;
    const rows = new Map<string, Draft>();
    const figures: ReadFigure[] = [];
    for (const draft of drafts) {
      const at = cellAt(table, draft.index, index);
      const filled = draft.values.get(field.key);
      const cell = table.grid.rows[draft.index]?.[index];
      if (cell === undefined || filled?.cell !== at || rows.has(at)) continue;
      if (filled.value === null) continue;
      rows.set(at, draft);
      figures.push({ at, cell, value: filled.value });
    }
    return { figures, rows };
  }

  /** Takes an amount for what it says that was typed in full in a column of thousands or millions. */
  private readInFull(drafts: readonly Draft[]): void {
    const { kind } = this.input;
    if (this.read.doubt !== null) return;
    for (const column of this.read.columns) {
      const { field, style } = column;
      if (!isMoney(field) || style.unit === '1') continue;
      const { figures, rows } = this.figuresUnder(column, drafts);
      const of = { kind, field: field.key, unit: style.unit };
      for (const [currency, alike] of bySize(figures, rows))
        for (const [at, { value, finding }] of typedInFull(alike, { ...of, currency })) {
          const draft = rows.get(at);
          const filled = draft?.values.get(field.key);
          if (draft === undefined || filled === undefined) continue;
          draft.values.set(field.key, { ...filled, value });
          draft.findings.push(finding);
        }
    }
  }

  /** Says on its row what a figure is read as that is written in another way than the rest of its column. */
  private sayOdd(drafts: readonly Draft[]): void {
    const { kind } = this.input;
    for (const column of this.read.columns) {
      const { field, style } = column;
      const isShare = field.key === 'ownership' && style.share === 'points';
      if (!isShare && (!isMoney(field) || this.read.doubt !== null)) continue;
      const { figures, rows } = this.figuresUnder(column, drafts);
      const written = figures.filter(
        ({ at }) =>
          rows.get(at)?.findings.some((one) => one.code === TYPED_IN_FULL && one.cell === at) !==
          true,
      );
      // An amount in yen has two digits more than the same one in dollars.
      for (const [, group] of isShare ? [['', written] as const] : bySize(written, rows)) {
        const odd = isShare
          ? oddShares(group, field.key)
          : oddAmounts(group, { kind, field: field.key, unit: style.unit });
        for (const [at, finding] of odd) rows.get(at)?.findings.push(finding);
      }
    }
    for (const { values, findings } of drafts) {
      const said = noteOfOtherCase(kind, values.get('note'));
      if (said !== null) findings.push(said);
    }
  }

  /** What an amount says of its own currency. */
  private saidOf(
    column: ReadColumn,
    row: number,
    cell: string,
    reading: CellReading | undefined,
  ): RowSaid['amounts'][number] {
    const { heading, cell: at, currencyCell = at } = column.use.column;
    const { typed, shown } = this.signOf(row, column, reading);
    // "Base currency" over a column of codes is the currency of the report itself.
    const codes = this.fields.get('currency')?.[0]?.use.column.heading;
    const isReported =
      heading.currency === null &&
      column.use.twin !== undefined &&
      codes?.flags.has('base') === false;
    return {
      cell,
      typed,
      heading: heading.currency === null ? null : { named: heading.currency, cell: currencyCell },
      open:
        heading.currency === null && heading.flags.has('local')
          ? { value: heading.text, from: `the heading in ${at}` }
          : undefined,
      reported: isReported ? `${placeOf(column.use.column)} ("${heading.text}")` : undefined,
      shown,
    };
  }

  /** Puts with a row what keeps one of its cells from being read. */
  private hold(
    { code, message }: Said,
    field: BookField,
    { at, text, row }: Place,
    findings: BookFinding[],
  ): void {
    // The column an amount stands in says what it is, and the words beside it are only a remark.
    const isRemark =
      field.key === 'flowType' &&
      !this.fields.has('amount') &&
      (this.fields.has('contribution') || this.fields.has('distribution'));
    if (isRemark && code === 'unknown_term') return;
    findings.push(say(code, this.weightOf(field), message, field.key, at));
    if (code === 'unknown_term')
      this.input.file.unlisted.meet(field, text, this.input.table.name, row);
  }

  /** Files what reading a cell gave to say: with the row, once for the column, or as a question. */
  private judge(
    reading: CellReading,
    column: ReadColumn,
    place: Place,
    findings: BookFinding[],
  ): void {
    const { field } = column;
    const { problem, question, notes } = reading;
    const { at: cell, text } = place;
    if (problem !== undefined) {
      const isOpen = isInHeadings(column)
        ? this.input.years.open !== null
        : problem.code === 'no_year' &&
          field.key === DAY_OF[this.input.kind] &&
          this.yearless.length > 0;
      const said = isOpen ? { code: 'no_year', message: noYearAbove(text) } : problem;
      this.hold(said, field, place, findings);
    }
    if (question !== undefined) {
      const { label, could } = ASKED[question];
      const reason = `Cell ${cell} says "${text}", ${could}, and nothing in the file settles it.`;
      if (!this.asked.has(question)) {
        this.asked.set(question, reason);
        this.need(question, label, reason);
      }
      findings.push(
        say('asked', 'error', `"${text}" ${could.replace(/^which /, '')}.`, field.key, cell),
      );
    }
    for (const said of notes ?? [])
      if (said.once === true) this.noteOnce(said, column, cell);
      else findings.push(say(said.code, 'note', said.message, field.key, cell));
  }

  /** What is said of a column with its first cell, however many are like it. */
  private noteOnce(said: Said, column: ReadColumn, cell: string): void {
    // Each value read as another is said, whatever else the column says.
    const key = `${column.index}|${said.code}|${said.code === 'read_as' ? said.message : ''}`;
    const seen = this.once.get(key);
    if (seen === undefined) this.once.set(key, { said, column, cells: new Set([cell]) });
    else seen.cells.add(cell);
  }

  /** A figure or a name the record needs holds the row; anything else is left empty and said. */
  private weightOf(field: BookField): BookFinding['severity'] {
    const typeOfFlow = field.key === 'flowType' && this.fields.has('amount');
    // A list of deals or funds can do without a size. Every number of a class says who is paid what.
    const isNumber = isMoney(field) || (this.input.kind === 'security' && isMeasure(field));
    const isFigure = isNumber && BOOK_KIND_SPECS[this.input.kind].figures;
    return field.required === true || isFigure || field.type === 'currency' || typeOfFlow
      ? 'error'
      : 'warning';
  }

  /** Whether a column gives one amount of several, or one that counts otherwise than it is written. */
  private isAddedUp({ field, use }: ReadColumn): boolean {
    if (!isMoney(field)) return false;
    return use.counts !== undefined || (this.fields.get(field.key)?.length ?? 0) > 1;
  }

  /** What the columns of one figure come to, each as it counts, with the cells they stand in. */
  private sumOf(field: BookField, parts: readonly Part[]): Filled {
    const given = parts.flatMap((part) =>
      part.value === null ? [] : [{ ...part, amount: D(part.value) }],
    );
    const [first] = given;
    if (first === undefined) return parts[0] ?? { field, value: null, cell: null };
    const nought = D('0');
    let sum = nought;
    for (const { column, cell, text, amount } of given) {
      const { counts, column: at } = column.use;
      if (counts === 'taken off') continue;
      const isLoss = counts === 'a loss' && amount.gt(nought);
      sum = isLoss ? sum.minus(amount) : sum.plus(amount);
      const message = `"${text}" is read as a loss, because it is called "${at.heading.text}".`;
      if (isLoss) this.noteOnce({ code: 'read_as_loss', message, once: true }, column, cell ?? '');
    }
    // What is taken off is so whichever sign it has: the one of the fees tells which that is.
    const isBelow = sum.lt(nought);
    const isAlone = sum.isZero();
    for (const { column, cell, text, amount } of given) {
      if (column.use.counts !== 'taken off') continue;
      const isTurned = !isAlone && !amount.isZero() && amount.lt(nought) === isBelow;
      sum = isTurned ? sum.minus(amount) : sum.plus(amount);
      const message = `"${text}" is taken off the ${inSentence(field.label)}, because it is called "${column.use.column.heading.text}".`;
      if (isTurned) this.noteOnce({ code: 'taken_off', message, once: true }, column, cell ?? '');
    }
    const cells = given.flatMap(({ amount, cell }) =>
      amount.isZero() || cell === null ? [] : [cell],
    );
    const cell = cells.length === 0 ? first.cell : cellsOf(cells);
    return { field, value: sum.toFixed(2), cell };
  }

  /** Puts a value in its place, or adds it to the one a column of the same sort gave. */
  private fill(values: Map<string, Filled>, next: Filled, findings: BookFinding[]): void {
    const { field, cell } = next;
    const before = values.get(field.key);
    if (before === undefined || before.value === null || next.value === null) {
      if (before === undefined || next.value !== null) values.set(field.key, next);
      return;
    }
    // Two remarks are two sentences, and a first and a last name are one name.
    const isName = field.type !== 'text' || field.key === 'fullName';
    const between = isName || /[.!?;:]$/.test(before.value) ? ' ' : '; ';
    const value = `${before.value}${between}${next.value}`;
    if (value.length <= LONGEST_TEXT) values.set(field.key, { ...before, value });
    else
      findings.push(
        say(
          'text_too_long',
          'warning',
          `With cell ${cell ?? ''} the ${inSentence(field.label)} is longer than ${LONGEST_TEXT} characters, so that cell is left out of it.`,
          field.key,
          cell,
        ),
      );
  }

  private fillFact(values: Map<string, Filled>, key: string, value: string): void {
    const field = bookField(this.input.kind, key);
    const isOpen = !values.has(key) || (this.unfilled.has(key) && !this.fields.has(key));
    if (field !== undefined && isOpen) values.set(key, { field, value, cell: null });
  }

  private overrule(values: Map<string, Filled>, key: string, value: string): void {
    const field = bookField(this.input.kind, key);
    if (field === undefined) return;
    const before = values.get(key)?.value ?? null;
    const same = (a: string, b: string): boolean =>
      field.type === 'name' ? normalizeName(a) === normalizeName(b) : a === b;
    if (before !== null && !same(before, value))
      this.differs.set(key, (this.differs.get(key) ?? 0) + 1);
    values.set(key, { field, value, cell: null });
  }

  /** A deal most teams list by the company or the fund alone is called what that is. */
  private nameDeal(values: Map<string, Filled>): void {
    if (this.input.kind !== 'deal' || (values.get('name')?.value ?? null) !== null) return;
    const field = bookField('deal', 'name');
    const after = NAMES_A_DEAL.find((key) => (values.get(key)?.value ?? null) !== null);
    const named = after === undefined ? undefined : values.get(after);
    if (field === undefined || after === undefined || named === undefined) return;
    values.set('name', { ...named, field });
    this.namedAfter[after] += 1;
  }

  /**
   * One column can hold a city and its country, and a country says the region where no column does.
   * Our own workbook has a column for each, so there a blank cell stays blank.
   */
  private placeHeadOffice(values: Map<string, Filled>): void {
    const { kind, recognition, file } = this.input;
    const [region, country] = ['geography', 'headOfficeCountry'].map((key) => bookField(kind, key));
    if (region === undefined || country === undefined || recognition.plain === true) return;
    const city = values.get('headOfficeCity');
    const both = cityAndCountry(city?.value ?? '');
    if (city !== undefined && both !== null && (values.get(country.key)?.value ?? null) === null) {
      values.set(city.field.key, { ...city, value: both.city });
      values.set(country.key, { ...city, field: country, value: both.country });
    }
    const from = values.get(country.key);
    const isGiven = this.fields.has(region.key) || (values.get(region.key)?.value ?? null) !== null;
    if (from === undefined || from.value === null || isGiven) return;
    const term = termOf(countryNameOf(from.value), wordsOfList(file, region.domain ?? ''));
    if (term === null) return;
    values.set(region.key, { ...from, field: region, value: term.code });
    this.regionsOfCountries += 1;
  }

  /** A name that is none stays off the record it stands on: the company of a deal that says "tbc". */
  private leaveNobody(values: Map<string, Filled>, findings: BookFinding[]): void {
    const { kind, recognition, file } = this.input;
    if (recognition.plain === true || this.isApart) return;
    for (const [key, filled] of values) {
      const isGiven =
        this.given.has(key) ||
        this.fields.get(key)?.some(({ use }) => use.strength === 'given') === true;
      const { field, value, cell } = filled;
      if (value === null || isGiven) continue;
      if (field.party !== undefined && file.names.isListed(field.party, value)) continue;
      if (isCalledAsCurrency(value, values.get('currency')?.value ?? null)) continue;
      const message = nameOfNobody(kind, key, value);
      if (message === null) continue;
      values.set(key, { ...filled, value: null });
      findings.push(say('no_name', 'note', message, key, cell));
    }
  }

  /** "Investment" over companies and funds alike: each name goes where the file, or its form, puts it. */
  private route(values: Map<string, Filled>): void {
    const { kind, file } = this.input;
    if (bookField(kind, 'company') === undefined || bookField(kind, 'fund') === undefined) return;
    if (kind === 'holding' || kind === 'deal' || kind === 'fund_holding') return;
    for (const [from, to, isOther] of [
      ['company', 'fund', isFundLike],
      ['fund', 'company', () => false],
    ] as const) {
      const [column] = this.fields.get(from) ?? [];
      if (column === undefined || this.fields.has(to) || this.given.has(from)) continue;
      const { strength, either, column: at, others } = column.use;
      if (strength === 'given' || (either !== true && !EITHER_INVESTMENT.has(at.heading.key)))
        continue;
      const filled = values.get(from);
      const name = filled?.value ?? null;
      if (filled === undefined || name === null) continue;
      const known = file.names.has(to, name);
      // Whoever is paid goes by a number only as a fund: "Demo Orchard Europe IV".
      const isOne = isOther(name) || (others !== undefined && isNumbered(name));
      if (!known && (file.names.has(from, name) || !isOne)) continue;
      const field = bookField(kind, to);
      if (field === undefined) continue;
      values.delete(from);
      values.set(to, { ...filled, field });
      return;
    }
  }

  /** A name as a mail has it, "Kim Example <kim@firm.example>": the address goes where the row has none. */
  private partAddress(values: Map<string, Filled>): void {
    const filled = values.get('fullName');
    const field = bookField(this.input.kind, 'email');
    const parts = nameWithAddress(filled?.value ?? '');
    if (filled === undefined || field === undefined || parts === null) return;
    values.set('fullName', { ...filled, value: parts.name });
    if ((values.get('email')?.value ?? null) === null)
      values.set('email', { ...filled, field, value: parts.address });
  }

  /* ---- Currency ---- */

  /** What the amounts of a client say of their own currency goes into the column beside them (D40). */
  private takeOwnCurrency({ said, values, findings }: Draft): void {
    const field =
      bookField(this.input.kind, 'inCurrency') ?? bookField(this.input.kind, 'reportingCurrency');
    if (field === undefined) return;
    const own = ownCurrency(said, field.key, this.input.file.bookCurrency);
    if (own === null) return;
    if ('severity' in own) {
      findings.push(own);
      return;
    }
    if (own.cell === null) return;
    values.set(field.key, { field, value: own.code, cell: own.cell });
    if (field.key !== 'reportingCurrency') return;
    const message = `Cell ${own.cell} says ${own.code}, and the reporting currency is blank, so it is taken for that too.`;
    findings.push(say('currency_taken', 'note', message, field.key, own.cell));
  }

  /** Gives every row with an amount its currency, and says what it was taken from. */
  private settleCurrency(
    drafts: readonly Draft[],
    { list, titles }: { list: ListSaid; titles: readonly string[] },
  ): ReadonlyMap<number, string> {
    const codes = new Map<number, string>();
    const field = bookField(this.input.kind, 'currency');
    const given = this.given.get('currency');
    const inMoney = drafts.filter(({ said }) => said.amounts.length > 0);
    if (field === undefined) {
      for (const draft of inMoney) this.takeOwnCurrency(draft);
      return codes;
    }
    const codesIn = this.ofCodes();
    const column = codesIn?.use.column;
    const isByCells = codesIn?.use.byCells === true;
    const beside = this.localBeside();
    const { bookCurrency } = this.input.file;
    const report = reportCurrencyOf(
      this.input.table,
      this.input.recognition.columns,
      inMoney.map(({ index, said }) => ({ index, code: said.column?.code ?? null })),
    );
    // The currency of a title over the first rows alone is not the one of every group.
    const { currencies, currency: ofTitle, unread } = this.input.facts;
    const all = currencies.filter((fact) => !isSaidIn(fact, titles));
    const [ofAll] = all;
    // Beside amounts in the currency of each row, rates are what turns the ones into the others.
    const rates = this.input.recognition.columns.find(
      (use) => beside === null && use.field === null && use.reason === EXCHANGE_RATE,
    );
    const { rows, fixed, question, whetherOne, findings } = settleCurrencies({
      rows: inMoney.map(({ said }) => said),
      bookCurrency,
      sheet: ofAll ?? ofTitle,
      titles: all.filter(({ isOver }) => isOver === true),
      isOfFirst: ofAll === undefined || ofAll.butNotAll === true,
      open: unread.currency,
      ofRows: this.saidOfRows(),
      elsewhere: this.input.facts.elsewhere,
      local: beside !== null || (column?.heading.flags.has('local') ?? false),
      report,
      list,
      rates: rates && columnWords(rates.column),
      answer: this.given.get('amountsIn')?.value ?? null,
      column: column && {
        ...{ words: columnWords(column), cell: column.cell },
        isOfSome: isByCells || codesIn?.field.type !== 'currency',
        ...this.againstCodes(),
      },
      isOfAmounts: this.input.recognition.plain === true,
    });
    this.sayOwn(inMoney, rows, { local: beside, report });
    inMoney.forEach((draft, i) => {
      const { code = null, finding = null, unsaid, named = code } = rows[i] ?? {};
      if (given !== undefined) {
        codes.set(draft.record, given.value);
        if (code !== null && code !== given.value && !this.fields.has('currency'))
          this.differs.set('currency', (this.differs.get('currency') ?? 0) + 1);
        return;
      }
      if (named !== null) codes.set(draft.record, named);
      if (finding !== null) draft.findings.push(finding);
      if (unsaid !== undefined) draft.unsaid = unsaid;
      const { cell = null } = draft.values.get('currency') ?? {};
      const own = draft.said.column?.code ?? null;
      const isOwn = own === null || code === null || bookCurrencyOf(own, bookCurrency) === code;
      draft.values.set('currency', { field, value: code, cell: isOwn ? cell : null });
    });
    if (given !== undefined) return codes;
    if (fixed !== null) this.taken = new Map([...this.taken, ['currency', fixed]]);
    if (question !== null) this.need('currency', field.label, question);
    if (whetherOne !== null) this.need('amountsIn', 'Currency of the amounts', whetherOne);
    this.findings.push(...findings);
    return codes;
  }

  /**
   * What speaks against the column of the currencies being that of the amounts: another one that
   * says a different currency, or that no heading says what either is.
   */
  private againstCodes(): Pick<CodesColumn, 'against' | 'beside' | 'instead'> {
    const { own, other } = this.inCurrencies;
    if (other !== null) {
      const { column } = other.use;
      const [value = '', ...more] = new Set(other.codes.values());
      const from = namedAt(column);
      return more.length === 0
        ? { beside: { value, from } }
        : {
            against: `${from} says ${listed([value, ...more].sort())}`,
            instead: `If they are in what ${placeOf(column)} says, choose it as the currency.`,
          };
    }
    return own === null || own.isCalled
      ? {}
      : { against: 'no heading says what currency the amounts are in' };
  }

  /** "Commitment (local)" beside "Commitment (USD)", which is the one read. */
  private localBeside(): TableColumn | null {
    const twins = this.input.recognition.columns.map(twinOf);
    return twins.find((twin) => twin !== null) ?? null;
  }

  /** Says that a currency column is of the investments, where the amounts read are in another. */
  private sayOwn(
    drafts: readonly Draft[],
    settled: readonly { code: string | null }[],
    { local, report }: { local: TableColumn | null; report: ReportCurrency | null },
  ): void {
    const column = this.fields.get('currency')?.[0]?.use.column;
    const isReported = drafts.some(({ said }) =>
      said.amounts.some(({ reported }) => reported !== undefined),
    );
    if (local === null && !isReported) return;
    const others = drafts.flatMap(({ said }, i) => {
      const own = said.column?.code ?? null;
      const code = settled[i]?.code ?? null;
      return own === null || code === null || own === code ? [] : [{ own, code }];
    });
    if (column === undefined || others.length === 0) return;
    const owns = listed([...new Set(others.map(({ own }) => own))]);
    const codes = listed([...new Set(others.map(({ code }) => code))]);
    const title = this.input.facts.currency;
    const of =
      isReported || local === null
        ? 'the investment itself'
        : `${columnWords(local)} which is not read`;
    const why = !isReported
      ? 'as their headings say'
      : title !== null
        ? `as ${title.from} says`
        : (report?.shown ?? 'as the cells show');
    this.findings.push(
      say(
        'currency_local',
        'warning',
        `${upper(columnWords(column))} says ${owns} in ${counted(others.length, 'row')}. That is taken for the currency of ${of}: the amounts read are in ${codes}, ${why}.`,
        'currency',
        column.cell,
      ),
    );
  }

  /* ---- What a row lacks ---- */

  /** What a column gives on some rows, always the same, and not on others is asked once for them all. */
  private askBlanks(drafts: readonly Draft[]): void {
    const { kind, table } = this.input;
    for (const { key, label, type, party, required } of BOOK_KIND_SPECS[kind].fields) {
      const [column] = this.fields.get(key) ?? [];
      const canBeShared =
        key === DAY_OF[kind] ||
        type === 'term' ||
        (party !== undefined && !IDENTITY[kind].includes(key));
      if (required !== true || column === undefined || !canBeShared || this.given.has(key))
        continue;
      const said = new Map<string, Draft[]>();
      for (const draft of drafts) {
        const value = draft.values.get(key)?.value ?? null;
        // A cell that could not be read is no blank, and says so itself.
        if (value === null && draft.findings.some(({ field }) => field === key)) continue;
        // Nor is the date of figures that a row does not state.
        if (value === null && key === DAY_OF[kind] && opensAlone(kind, givenBy(draft))) continue;
        const same = said.get(value ?? '');
        if (same === undefined) said.set(value ?? '', [draft]);
        else same.push(draft);
      }
      const { length: blank } = said.get('') ?? [];
      const [[, filled = []] = [], ...others] = [...said].filter(([value]) => value !== '');
      const [first] = filled;
      if (blank === 0 || first === undefined || others.length > 0) continue;
      const text = table.grid.rows[first.index]?.[column.index]?.text.trim() ?? '';
      const where = filled.length === 1 ? `row ${first.row}` : counted(filled.length, 'row');
      const them = blank === 1 ? 'it' : 'them';
      this.need(
        key,
        label,
        `${upper(columnWords(column.use.column))} says "${text}" on ${where} and is blank on ${counted(blank, 'row')}. Is it the same for ${them}?`,
      );
    }
  }

  /** Money goes in or comes back by its type, or by its sign where some amounts have one. */
  private askTypes(drafts: readonly Draft[]): void {
    if (this.input.kind !== 'cash_flow' || this.fields.has('flowType')) return;
    const untyped = drafts.flatMap(({ values }) =>
      (values.get('flowType')?.value ?? null) === null ? (values.get('amount')?.value ?? []) : [],
    );
    if (untyped.length === 0 || untyped.some((amount) => D(amount).isNegative())) return;
    this.need(
      'flowType',
      labelOf('cash_flow', 'flowType').replace(/^t/, 'T'),
      'No column gives it and no amount is negative, so nothing tells money paid in from money that came back. Give it here if it is one for them all.',
    );
  }

  private sayMissing(draft: Draft): void {
    const { row, index, values, findings } = draft;
    const { kind, table } = this.input;
    const { fields, oneOf = [] } = BOOK_KIND_SPECS[kind];
    const held = new Set(
      findings.flatMap(({ severity, field }) => (severity === 'error' ? [field] : [])),
    );
    const lacks = (key: string): boolean => (values.get(key)?.value ?? null) === null;
    const isAlone = opensAlone(kind, givenBy(draft));
    if (isAlone) this.openedAlone += 1;
    const identity = IDENTITY[kind];
    const [main = ''] = identity;
    if (identity.every((key) => lacks(key) && !held.has(key))) {
      const label = labelOf(kind, main);
      findings.push(
        say(
          'names_nothing',
          'error',
          `Row ${row} has values and does not say which ${label} they are of.`,
          main,
        ),
      );
      held.add(main);
    }
    // Payments wait where a tab is called like one of our vehicles and it is asked whose they are.
    const isAsked =
      !this.fields.has('vehicle') && this.needs.some(({ field }) => field === 'vehicle');
    for (const { key, label, required } of fields) {
      const isWanted = required === true || (key === 'vehicle' && isAsked);
      if (!isWanted || !lacks(key) || held.has(key)) continue;
      if (isAlone && key === DAY_OF[kind]) continue;
      const column = this.fields
        .get(key)
        ?.find(({ use }) => draft.of === undefined || (use.of ?? draft.of) === draft.of);
      const cell = column === undefined ? null : cellAt(table, index, column.index);
      const where = cell === null ? 'Give it once for the sheet.' : `Cell ${cell} is empty.`;
      const what = upper(inSentence(label));
      findings.push(say('missing', 'error', `${what} is missing. ${where}`, key, cell));
      held.add(key);
    }
    if (isAlone) return;
    const isOfNames = kind === 'holding' && !statesFigure(kind, givenBy(draft));
    const orElse = isOfNames
      ? ' With its investment date or its exit date it goes in without them.'
      : '';
    for (const group of oneOf) {
      if (!group.every((key) => lacks(key) && !held.has(key)) || held.has(null)) continue;
      const labels = group.map((key) => labelOf(kind, key));
      findings.push(
        say(
          'missing',
          'error',
          `Row ${row} gives none of these: ${listed(labels, 'or')}.${orElse}`,
        ),
      );
      held.add(null);
    }
  }

  /* ---- What is said once ---- */

  private sayOnce(): void {
    this.findings.push(...withoutFigures(this.openedAlone));
    for (const after of NAMES_A_DEAL) {
      const count = this.namedAfter[after];
      if (count === 0) continue;
      const isOnly =
        !this.fields.has('name') && this.namedAfter.company * this.namedAfter.fund === 0;
      const which = isOnly
        ? 'No column names the deals, so each is'
        : `${counted(count, 'deal')} without a name ${count === 1 ? 'is' : 'are'}`;
      this.findings.push(
        say(`name_from_${after}`, 'note', `${which} named after the ${after}.`, 'name'),
      );
    }
    if (this.regionsOfCountries > 0)
      this.findings.push(
        say(
          'region_from_country',
          'note',
          `No column gives the geography, so it is the region of the head office\u2019s country in ${counted(this.regionsOfCountries, 'row')}.`,
          'geography',
        ),
      );
    for (const { said, column, cells } of this.once.values()) {
      const count = cells.size;
      const more =
        count === 1
          ? ''
          : ` ${counted(count - 1, 'more cell')} ${count === 2 ? 'is' : 'are'} like it.`;
      this.findings.push(
        say(
          said.code,
          'note',
          `${upper(placeOf(column.use.column))}: ${said.message}${more}`,
          column.field.key,
        ),
      );
    }
  }

  private sayBlank(): void {
    if (this.blank.length > 0) this.findings.push(noFigures(this.blank));
  }

  private sayDifferences(): void {
    for (const [key, count] of this.differs) {
      const label = labelOf(this.input.kind, key);
      this.findings.push(
        say(
          'answer_differs',
          'warning',
          `Your answer for the ${label} is used, and the file says something else in ${counted(count, 'row')}.`,
          key,
        ),
      );
    }
  }

  private askSections({ unnamed }: SortedRows): void {
    if (unnamed.length === 0) return;
    if (this.given.get('sections')?.value === 'none') return;
    const { question, label, reason } = askNames(unnamed);
    this.need(question, label, reason);
  }

  /** How sure the reading is once everything around the table has been read. */
  private confidence(): BookSheet['confidence'] {
    const { recognition } = this.input;
    const asked = this.needs.some(
      ({ field }) => bookField(this.input.kind, field)?.required === true,
    );
    // A tab and a file are named in a hurry.
    const near = [...this.taken.values()].some((fact) => trustOf(fact) > 0);
    return recognition.loose.length > 0 || asked || near ? 'likely' : 'sure';
  }
}

/** Reads one table as rows of a kind. */
export const readTable = (input: TableInput): TableReading | TableLeftOut =>
  new TableReader(input).run();
