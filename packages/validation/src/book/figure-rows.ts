import type { BookFinding, BookKind, BookSheet } from '@pb/contracts';
import { cellReference } from '@pb/xlsx';
import { normalizeName } from '../linking.js';
import { accountsIn, innerBalances, withBalances } from './balances.js';
import { OF_A_PERIOD } from './columns.js';
import {
  contentsOf,
  isCompanyLike,
  isDay,
  isFundLike,
  isNumber,
  isVehicleLike,
} from './contents.js';
import type { Contents } from './contents.js';
import { coversOf } from './covers.js';
import type { Length } from './covers.js';
import { areOverNames, dayAlone, dayBesideName, dayNotRead, daysOver } from './days-over.js';
import type { DayLine, DayOfRows, DaysOver, RowOfDays } from './days-over.js';
import {
  DATED_KINDS,
  OVER_A_YEAR,
  SAME_DAY,
  datedColumns,
  figureOf,
  isOnlyDay,
  keysOf,
  whyNotOnRecord,
} from './figures.js';
import { FORECAST, PART_OF_A_YEAR, WORKED_OUT } from './heading-words.js';
import {
  describesRow,
  fieldsOfHeading,
  headingKey,
  isOverFigures,
  knownHeading,
  readHeading,
  wordsBeside,
} from './headings.js';
import type { Heading } from './headings.js';
import { keptNowhere } from './kept-nowhere.js';
import { bookField } from './kinds.js';
import { fieldOfLabel, isLabel } from './labels.js';
import { isMeasured, lineOver } from './line-over.js';
import type { LineOver } from './line-over.js';
import { unmarked } from './measures.js';
import type { Measure } from './measures.js';
import type { FileNames } from './names.js';
import { whoseAccount } from './one-partner.js';
import { totalOfParts } from './parts-across.js';
import { isActual, isPlanned } from './plan-words.js';
import { plannedBy, plannedPeriods, saysWhich } from './planned.js';
import type { PlannedRows } from './planned.js';
import { BOOK_ANSWERS } from './questions.js';
import type { BookCell } from './reading.js';
import { REASONS, isNote, isTotalName, rowText } from './rows.js';
import type { NamedRow } from './sections.js';
import { isOfFigures, titlesOf } from './sheet-facts.js';
import { rowsUnder } from './table.js';
import type { GridTable, Place, TableColumn } from './table.js';
import { covering, inTheirTimes, inTime, isWhichQuarter, timesOf } from './times.js';
import type { Time, ValueColumn } from './times.js';
import { areWhich, whichFigures } from './which-figures.js';
import type { Which } from './which-figures.js';

/*
 * Which rows of a sheet give which figure of whom (decision 0041, D7), where every figure has a
 * row of its own: one company's revenue, EBITDA and net debt under each other, the same again
 * under the next company's name, or a list with the name of the figure in a column. A ledger
 * looks much the same and is none: it has a line for each thing that happened.
 */

/** Whose figures some rows give. */
export interface Group {
  key: string;
  /** The cells that say it, by their column on the sheet. */
  who: ReadonlyMap<number, Place>;
  /** A name alone over the rows, with the label it stands beside. */
  over: { text: string; label: string | null; at: Place; isOpen: boolean } | null;
}

/** What a line over some rows says their amounts are in. */
export interface OverRows {
  said: Measure;
  words: string;
  at: Place;
}

/** A row that gives one figure. */
export interface Line {
  row: number;
  heading: Heading;
  group: Group;
  /** What the name over the row, or a line of units under that, says of its amounts. */
  over: OverRows | null;
  /** The day a line over it gives, or the closing balance of the account it is in. */
  day: DayOfRows | null;
}

/** Why a column is not read, and whether something is lost with it. */
export interface Unread {
  reason: string;
  lost: boolean;
}

export interface FigureRows {
  /** The column with the names of the figures. */
  label: TableColumn;
  values: readonly ValueColumn[];
  /** Columns that say whose figures a row gives, the one with their date, and the rest. */
  who: readonly TableColumn[];
  day: TableColumn | undefined;
  /** The column with what each figure is measured in. */
  unit: TableColumn | undefined;
  others: readonly TableColumn[];
  /** Columns with amounts that are not read. */
  unread: ReadonlyMap<TableColumn, Unread>;
  lines: readonly Line[];
  /** The cell of a title that is the name of the first group, as the others have theirs over them. */
  title: Place | null;
  /** The names over groups, by row from 1, that can be the next company or a part of the last one. */
  open: readonly NamedRow[];
  /** A person said what such names are of. */
  isTold: boolean;
  /** The rows that give no figure, with a name over a group last said by its reason. */
  skipped: BookSheet['skipped'];
  /** What there is to say of how a row was read. */
  findings: readonly BookFinding[];
}

/** The heading over the figures of a table where none is left to read, and why: "Budget", "Prior year". */
export interface NoneLeft {
  noneLeft: { text: string; cell: string; why: 'planned' | 'answered' | { reason: string } };
}

export interface FigureRowsInput {
  table: GridTable;
  /** The columns a person gave, by letter. */
  given: Readonly<Record<string, string | null>>;
  /** The names other sheets of the file list. */
  names: FileNames;
  /** What a person said the names over groups of rows are of; null when nobody did. */
  sections: string | null;
  /** The names of several investments stand over its columns, with a word for them before. */
  isOfNames?: boolean;
}

/* ---- Words ---- */

/** Lines of a company's accounts that no record keeps: a sheet of them is still known for one. */
const ACCOUNT_LINES = keysOf(
  'gross profit|cost of goods sold|cogs|cost of sales|operating expense|opex|sg&a|selling general and ' +
    'administrative|depreciation|amortization|depreciation and amortization|d&a|ebit|ebita|operating ' +
    'income|operating profit|interest expense|tax|net income|net loss|capex|capital expenditure|free cash ' +
    'flow|fcf|operating cash flow|working capital|net working capital|total debt|gross debt|senior debt|' +
    'term loan|revolver|debt|total asset|total liability|headcount|employee|fte|arr|annual recurring ' +
    'revenue|recurring revenue|booking|backlog|customer|churn|retention|net retention|organic growth|' +
    'carried interest|net|net cash flow',
);
/** Headings over a part of one investment's figures, which name nobody. */
const PARTS = keysOf(
  'balance sheet|income statement|profit and loss|p&l|cash flow|cash flow statement|valuation|credit ' +
    'statistics|credit metrics|leverage|returns|operating metrics|operating performance|financials|' +
    'financial performance|financial summary|summary|key figures|key metrics|kpi|capital structure|' +
    'capitalization|highlights|performance|trading|actual|reported|adjusted|other|ratios|margins|growth|' +
    'memo|liquidity|debt|metrics|figures|overview|profitability|statistics|consolidated|pro forma|per ' +
    'share|capital account|roll forward|activity|position|last twelve months|quarterly|annual|' +
    'current|latest|most recent|today|historical|at acquisition|at closing|at close|original',
);
/** The parts that stand beside a budget or what was so at entry, and not inside it. */
const PARTS_APART = keysOf(
  'adjusted|trading|other|memo|pro forma|last twelve months|quarterly|annual|current|latest|most ' +
    'recent|today|original',
);
/** What the names over groups can be that a record is of. */
const PARTIES = new Set<string>(['vehicle', 'sponsor', 'fund', 'client', 'company']);
/** Headings over what the parts before them add up to. */
const WHOLE = keysOf('consolidated|combined|group|overall|total group|group total|whole group');
/** Titles that say that the names under them are those of companies, and not of parts of one. */
const OF_MANY = /\b(?:portfolio|companies|investments|investees)\b/i;
const IS_OF_PARTS =
  /\b(?:summary|schedule|breakdown|analysis|reconciliation|calculation|details?|statement|components?) (?:of|for)\b/i;
const PART_ENDS =
  /\b(?:case|scenario|basis|plan|budget|forecast|items?|data|information|section|reconciliation|summary|roll-? ?forward|activity|details?|overview|metrics)$/i;
/** Headings over amounts that say nothing more. */
const OVER_AMOUNTS = keysOf('value|amount|figure|number|actual|data|result|balance|reported');
/** One of several figures somebody thinks possible. */
const CASE =
  /^(?:low|base|high|mid|minimum|min|maximum|max|bear|bull|upside|downside|(?:\w+ )?case|scenario \w+)$/i;
const A_CASE = 'it is one of several cases, not a figure on record';
const A_TOTAL = 'it is worked out from the columns beside it';
const OF_ALL = 'it is of the whole fund, and the record keeps our own account';
/** Why a column of figures of the same investment is left out, by which of them its heading says they are. */
const NOT_THOSE: Partial<Record<Which, string>> = {
  case: A_CASE,
  difference: A_TOTAL,
  earlier: 'its figures are of an earlier day, and nothing says which',
  class: 'it is one of several classes, and no column adds them up',
};
/** Whether a heading over some figures says that they are compared with others: "Prior year", "vs budget". */
const isComparison = (beside: string, figure: ReturnType<typeof figureOf>): boolean => {
  const which = whichFigures(beside);
  return which === 'difference' || (which !== null && figure?.is === 'left out');
};
/** What stands before the name of a figure in an account, with the bracket it can stand in. */
const LEADS_A_LINE =
  /^[([]?\s*(?:(?:less|plus|add|minus|deduct)\b\s*:?|\+\s?\/\s?-|[-+=\u2013])\s*/i;
/** How a form says what to write on a line: "(input positive values)". */
const TO_FILL_IN = /\((?:please )?(?:input|enter) [^()]*\)/i;
const UNIT_COLUMN = /^(?:units?|uom|units? of measure|scale|denomination|currency ?\/ ?unit)$/i;

const NO_FIGURE = 'It holds no figure.';
const NO_NAME = 'Nothing on the row says what its figures are.';
const OVER_ROWS = 'It is a heading over the rows under it.';
const SAYS_UNIT = 'It says what the amounts under it are in.';
/** Said again with the field once it is known what the names are. */
export const GIVES_NAME = 'It is the heading of the rows under it, and says whose they are.';
const YOU_LEFT_IT_OUT = 'you left it out';

/** A reason that follows a colon elsewhere, as a sentence of its own. */
export const sentence = (reason: string): string =>
  `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`;

const isFilled = (cell: BookCell | undefined): cell is BookCell =>
  cell !== undefined && cell.kind !== 'empty';

/** Whether no record keeps what a heading names, because it is worked out from what one does. */
const isWorkedOut = (heading: Heading): boolean =>
  DATED_KINDS.some((kind) => fieldsOfHeading(kind, heading)[0]?.reason === WORKED_OUT);
/** Whether a heading is the name of a figure: one that is recorded, one worked out, a line of accounts. */
const isLine = (heading: Heading): boolean =>
  figureOf(heading) !== null ||
  ACCOUNT_LINES.has(heading.core) ||
  keptNowhere(heading) !== null ||
  isWorkedOut(heading);

/** Whether a heading names a figure of a company's accounts, which no line of a ledger does. */
const isOfCompany = (heading: Heading): boolean =>
  fieldsOfHeading('quarter', heading).some(({ field, strength }) => {
    const type = field === null ? undefined : bookField('quarter', field)?.type;
    if (field === null || (type !== 'amount' && type !== 'signed')) return false;
    return strength === 'strong' || OVER_A_YEAR.has(field);
  });

/** Whether a heading names what something is worth or adds up to on a day, which no line of a ledger is. */
const isBalance = (heading: Heading): boolean =>
  figureOf(heading)?.is === 'figure' &&
  !fieldsOfHeading('statement', heading).some(({ field }) => OF_A_PERIOD.has(field ?? ''));

/** Whether a field gives the name of somebody, or the number of an investment. */
const saysWhose = (kind: BookKind, key: string | null | undefined): boolean => {
  const field = typeof key === 'string' ? bookField(kind, key) : undefined;
  return field?.party !== undefined || field?.key === 'investmentNumber';
};
/** Whether a cell is what a column of names is called: "Vehicle", which stands before the name of one. */
const isOverNames = (heading: Heading): boolean =>
  DATED_KINDS.some((kind) =>
    fieldsOfHeading(kind, heading).some(
      ({ field, strength }) => strength === 'strong' && saysWhose(kind, field),
    ),
  );

/** Whether a name is one of an investment: listed as one in the file, or with the form of one. */
export const isSomebody = (name: string, names: FileNames): boolean =>
  (['company', 'fund', 'vehicle'] as const).some((party) => names.has(party, name)) ||
  // "Company" and "Fund" have the form of one, and head the names of them all.
  ((isCompanyLike(name) || isFundLike(name) || isVehicleLike(name)) &&
    !describesRow(readHeading(name)));

const ROWS_LOOKED_AT = 300;
/** Each name is looked up in the lists of several kinds, and a column of figures shows itself early. */
const NAMES_LOOKED_AT = 120;

/* ---- The rows ---- */

interface Alone {
  is: 'alone';
  /** What it says, without its number, its label and what stands beside its name. */
  text: string;
  line: LineOver;
  at: Place;
  /** The day it gives the rows under it, when it says nothing else. */
  day: DayLine | null;
}
type Sort =
  | { is: 'line'; heading: Heading }
  | Alone
  /** A row whose only use is the name it holds in its column. */
  | { is: 'none' };

/** The rows of some figures, each by the key of its name. */
type RowsByFigure = Map<string, number>;
/** A name over some rows, with the figures under it. */
interface Named {
  row: number;
  sort: Alone;
  figures: RowsByFigure;
}
/** The names that could stand over the rows, or over those of one date where dates stand over names. */
interface CouldBeNames {
  could: Named[];
  /** The figures of the rows before the first of them. */
  before: RowsByFigure;
}
/** What stands over the groups of rows. */
interface NamesOver {
  /** The rows of the names whose figures stand under them. */
  named: ReadonlySet<number>;
  /** The title that is the name of the first group. */
  title: Alone | null;
  /** Names that nothing settles: each gives the figures of another one with other amounts. */
  open: readonly Named[];
  /** The rows of the headings that end what stands under a name nobody records. */
  ends: ReadonlySet<number>;
  /** Dates stand over the names, and what stands right under each is of the first group again. */
  isByDay: boolean;
}
const NO_NAMES: NamesOver = {
  named: new Set(),
  title: null,
  open: [],
  ends: new Set(),
  isByDay: false,
};

/** What a heading such as "Budget" or "Since inception" says of the rows under it. */
interface Part {
  /** Why they are not on record. */
  reason: string | null;
  /** The heading that says so. */
  over: NoneLeft['noneLeft'] | null;
  /** They are of the last twelve months. */
  ltm: boolean;
  time: Time | null;
  /** No other part came before it under its name, so the ones after it can be inside it. */
  isFirst?: boolean;
  /** It stands under a name that a person said is none to record. */
  isOfNobody?: true;
}
const NO_PART: Part = { reason: null, over: null, ltm: false, time: null };
const NOBODY: Group = { key: '', who: new Map(), over: null };
const NO_DAYS: DaysOver = { days: new Map(), lines: new Set(), findings: [] };

const saidOver = ({ text, at }: Alone, why: NoneLeft['noneLeft']['why']): NoneLeft['noneLeft'] => ({
  text,
  cell: cellReference(at),
  why,
});

/** What a line over some rows says of their amounts; null when it says nothing. */
const overRows = ({ line, at }: Alone): OverRows | null =>
  isMeasured(line) ? { said: line.said, words: line.words, at } : null;

class Finder {
  private readonly contents: ReadonlyMap<number, Contents>;
  private readonly headings = new Map<string, Heading>();
  private readonly numbered = new Map<number, boolean>();
  private readonly skipped: BookSheet['skipped'] = [];
  private readonly isDated: boolean;
  /** The figures are those of companies, and not of an account. */
  private ofCompany = false;
  /** The first heading over figures that are not read. */
  private noneLeft: NoneLeft['noneLeft'] | null = null;

  constructor(private readonly input: FigureRowsInput) {
    this.contents = contentsOf(input.table);
    this.isDated = input.table.columns.some(({ heading }) => heading.period !== null);
  }

  private read(text: string): Heading {
    const known = this.headings.get(text) ?? readHeading(text);
    this.headings.set(text, known);
    return known;
  }
  /** The name of a figure as an account writes it: "Less: distributions", "(Less Contributions)". */
  private readLine(text: string): Heading {
    const whole = this.read(text);
    if (isLine(whole)) return whole;
    const plain = text.replace(TO_FILL_IN, ' ').replace(LEADS_A_LINE, '').trim();
    const own = plain === text ? whole : this.read(plain);
    return isLine(own) ? { ...own, text: whole.text } : whole;
  }
  private cell(row: number, column: number): BookCell | undefined {
    const cell = this.input.table.grid.rows[row]?.[column];
    return isFilled(cell) ? cell : undefined;
  }
  private textOf(row: number, column: number): string {
    return this.cell(row, column)?.text.trim() ?? '';
  }
  private skip(row: number, reason: string): void {
    const text = rowText(this.input.table.grid.rows[row] ?? []);
    this.skipped.push({ row: row + 1, reason, text });
  }
  /** Whether most filled cells of a column are of a sort. */
  private isMostly({ index }: TableColumn, sort: 'numbers' | 'dates'): boolean {
    const contents = this.contents.get(index);
    return contents !== undefined && contents.filled > 0 && contents[sort] * 2 > contents.filled;
  }
  /** Whether a column has a day beside most of the labels. The totals under a list may stand in it too. */
  private holdsDays({ index }: TableColumn, label: TableColumn): boolean {
    const { header, end } = this.input.table;
    let [filled, days] = [0, 0];
    for (let row = header + 1; row < Math.min(end, header + 1 + ROWS_LOOKED_AT); row += 1) {
      const cell = this.cell(row, index);
      if (cell === undefined || this.cell(row, label.index) === undefined) continue;
      filled += 1;
      if (isDay(cell)) days += 1;
    }
    return days * 2 > filled;
  }

  run(): FigureRows | NoneLeft | null {
    const { table } = this.input;
    const found = this.labelColumn();
    if (found === null) return null;
    const { label, ofCompany } = found;
    this.ofCompany = ofCompany;
    const taken = this.valueColumns(label);
    if (taken === null || taken.values.length === 0) return null;
    const { values, unread } = taken;
    const amounts = new Set(values.map(({ column }) => column));
    const rest = table.columns.filter(
      (column) => column !== label && !amounts.has(column) && !unread.has(column),
    );
    const unit = rest.find(({ heading }) => UNIT_COLUMN.test(heading.text));
    const day = this.isDated ? undefined : rest.find((column) => this.holdsDays(column, label));
    const who = rest.filter(
      (column) => column !== day && column !== unit && this.saysWho(column, label),
    );
    const beside = rest.filter(
      (column) => column !== day && column !== unit && !who.includes(column),
    );
    // One that a person left out says nothing: its rows are read.
    const planned = plannedBy(
      table,
      beside.filter(({ letter }) => this.input.given[letter] !== null),
    );
    for (const [column, rows] of planned)
      unread.set(column, { reason: saysWhich(rows), lost: false });
    const others = beside.filter((column) => !planned.has(column));
    const plans = [...planned.values(), ...(day === undefined ? [] : [plannedPeriods(table, day)])];
    const { lines: all, ...over } = this.lines({ label, unit, values, who, day, plans });
    const lines = ofCompany ? all : this.withoutInner(all, label);
    if (lines.length === 0) return this.noneLeft === null ? null : { noneLeft: this.noneLeft };
    const isTimed = values.some(({ time }) => time !== null);
    if (!this.isDated && !ofCompany && !isTimed && this.isLedger(lines, day)) return null;
    const isOfDays = this.isDated || day !== undefined || ofCompany;
    const read = isOfDays
      ? { lines, findings: [] }
      : withBalances(lines, {
          column: label.index,
          amountsOf: (row) => values.map(({ column }) => this.textOf(row, column.index)).join('|'),
        });
    const { skipped } = this;
    const own = { lines: read.lines, findings: [...over.findings, ...read.findings] };
    return { label, values, who, day, unit, others, unread, skipped, ...over, ...own };
  }

  /** The lines of an account without those of another balance that is worked out in the middle of it. */
  private withoutInner(lines: readonly Line[], label: TableColumn): readonly Line[] {
    const headings = new Set(
      this.skipped.flatMap(({ row, reason }) => (reason === OVER_ROWS ? [row - 1] : [])),
    );
    const { rows } = this.input.table.grid;
    const inner = innerBalances(lines, (row) => {
      let over = row - 1;
      while (over > 0 && !(rows[over] ?? []).some(isFilled)) over -= 1;
      return headings.has(over) ? over : null;
    });
    for (const [{ row }, over] of inner) {
      const text = this.textOf(over, label.index);
      this.skip(row, `It is of row ${over + 1} ("${text}"), a balance beside the account's own.`);
    }
    return lines.filter((line) => !inner.has(line));
  }

  /** Whether some lines are things that happened, a line for each, rather than several figures of one day. */
  private isLedger(lines: readonly Line[], day: TableColumn | undefined): boolean {
    if (!lines.some(({ heading }) => isBalance(heading))) return true;
    if (day === undefined) return lines.length < 2 * accountsIn(lines).length;
    const of = ({ row, group }: Line): string => `${group.key}\n${this.textOf(row, day.index)}`;
    return lines.length < 2 * new Set(lines.map(of)).size;
  }

  /* ---- Which column is what ---- */

  /** Whether a row has a number in some column. Every column of names asks it of the same rows. */
  private holdsNumber(row: number): boolean {
    let holds = this.numbered.get(row);
    if (holds === undefined) {
      holds = this.input.table.columns.some(({ index }) => isNumber(this.cell(row, index)));
      this.numbered.set(row, holds);
    }
    return holds;
  }

  /** The column whose cells are the names of figures, or null when the sheet has none. */
  private labelColumn(): { label: TableColumn; ofCompany: boolean } | null {
    const { table, given } = this.input;
    for (const label of table.columns) {
      if (this.isMostly(label, 'numbers') || (given[label.letter] ?? null) !== null) continue;
      const { all, known, figures, isBesideOthers, ofCompany } = this.labelsIn(label);
      if (known * 5 < all * 2) continue;
      if (this.isDated && (figures >= 2 || isBesideOthers || (known > 0 && known === all)))
        return { label, ofCompany };
      // Without a date over the amounts, the heading must not say that the column is something else.
      const { heading } = label;
      // "Company" before the names of several companies is over those, and not over the figures.
      const isOver =
        this.input.isOfNames === true ||
        isOverFigures(heading) ||
        knownHeading(heading) !== 'certain';
      if (figures >= 2 && isOver) return { label, ofCompany };
    }
    return null;
  }

  /** How many of a column's cells beside an amount are the names of figures. */
  private labelsIn({ index }: TableColumn): {
    all: number;
    known: number;
    figures: number;
    /** One is recorded and stands beside others that no record keeps: "Cash" among the KPIs. */
    isBesideOthers: boolean;
    ofCompany: boolean;
  } {
    const { header, end, repeats } = this.input.table;
    const figures = new Set<string>();
    let [all, known, ofCompany, isBesideOthers] = [0, 0, false, false];
    const last = Math.min(end, header + 1 + NAMES_LOOKED_AT) - 1;
    for (let row = header + 1; row <= last; row += 1) {
      // Too few rows are left for the names of figures to be the two in five that it takes.
      if ((known + last - row + 1) * 5 < (all + last - row + 1) * 2) break;
      const cell = this.cell(row, index);
      if (cell?.kind !== 'text' || repeats.has(row)) continue;
      if (!this.holdsNumber(row)) continue;
      all += 1;
      const heading = this.readLine(cell.text);
      if (!isLine(heading)) continue;
      known += 1;
      const named = figureOf(heading);
      if (named !== null && named.is !== 'left out') figures.add(heading.key);
      isBesideOthers ||= keptNowhere(heading) !== null;
      ofCompany ||= isOfCompany(heading);
    }
    isBesideOthers &&= figures.size > 0;
    return { all, known, figures: figures.size, isBesideOthers, ofCompany };
  }

  /** The columns of amounts, and why some are not read; null when their headings are figures themselves. */
  private valueColumns(
    label: TableColumn,
  ): { values: ValueColumn[]; unread: Map<TableColumn, Unread> } | null {
    const { given } = this.input;
    const others = this.input.table.columns.filter((column) => column !== label);
    const { kept, reasons } = datedColumns(others);
    const covers = covering(others, this.ofCompany);
    // One of several times is no reason to leave a column out: its balances are the record's too.
    const isShort = (column: TableColumn): boolean =>
      covers.has(column) && [PART_OF_A_YEAR, SAME_DAY].includes(reasons.get(column) ?? '');
    const unread = new Map<TableColumn, Unread>();
    for (const [column, reason] of reasons)
      if (!isShort(column)) unread.set(column, { reason, lost: false });
    const could: { column: TableColumn; beside: string }[] = [];
    let isCompared = false;
    const whose = whoseAccount(others.map(({ heading }) => wordsBeside(heading)));
    for (const column of others) {
      const { heading, index } = column;
      const isHeaded = kept.includes(column) || isShort(column);
      if (this.isDated ? !isHeaded && !covers.has(column) : unread.has(column)) continue;
      if (!isHeaded) {
        const counts = this.contents.get(index)?.counting === true;
        if (!this.isMostly(column, 'numbers') || counts) continue;
      }
      const words = isOnlyDay(heading) ? '' : wordsBeside(heading);
      const beside = covers.get(column)?.name ?? words;
      const own = this.read(beside);
      const figure = figureOf(own);
      if (OVER_AMOUNTS.has(own.core) || whose(beside) === 'ours')
        could.push({ column, beside: '' });
      // "Variance" and "Prior year" are the same figures again, of another day or against others.
      else if (isComparison(beside, figure) || whichFigures(heading.text) === 'difference') {
        const reason = figure?.is === 'left out' ? figure.reason : A_TOTAL;
        unread.set(column, { reason, lost: false });
        isCompared = true;
      } else if (whose(beside) !== 'not ours' && figure !== null) return null;
      else could.push({ column, beside });
    }
    // "Pack | Ledger | Difference" sets two sources of the same figures against each other.
    if (isCompared && could.some(({ beside }) => beside !== '' && whichFigures(beside) === null))
      return null;
    const isAllOthers = could.every(({ beside }) => whose(beside) === 'not ours');
    const ours = could.filter(({ column, beside }) => {
      const isOurs = isAllOthers || whose(beside) !== 'not ours';
      if (!isOurs) unread.set(column, { reason: OF_ALL, lost: false });
      return isOurs;
    });
    const words = ours.map(({ beside }) => beside);
    // "Actual | Variance | Prior year": which figures of one investment they are, and no names.
    const areOfOne = areWhich(words.filter((beside) => beside !== '' && !isTotalName(beside)));
    const names = areOfOne ? new Set<string>() : this.namesInHeadings(words);
    const isAnswered = ours.some(({ column }) => given[column.letter] !== undefined);
    // "LP | GP | Total fund" adds up too, and none of it is ours, whatever the sheet is said to hold.
    const whole =
      this.isDated || isAnswered || isAllOthers
        ? null
        : totalOfParts(this.input.table, ours, names, isSomebody, this.input.names);
    if (whole !== null) {
      const reason = `it is a part of what column ${whole.letter}, "${whole.heading.text}", gives`;
      for (const { column } of ours)
        if (column !== whole) unread.set(column, { reason, lost: false });
      return { values: [{ column: whole, name: null, time: null, dated: whole }], unread };
    }
    const values: Pick<ValueColumn, 'column' | 'name'>[] = [];
    for (const { column, beside } of ours) {
      const { heading, letter } = column;
      if (ours.length > 1 && isTotalName(beside)) {
        unread.set(column, { reason: A_TOTAL, lost: false });
        continue;
      }
      const name = names.has(beside) ? beside : null;
      const which = areOfOne ? whichFigures(beside) : null;
      const isKnown = beside !== '' && knownHeading(heading) !== null;
      if (!this.isDated && which === null && name === null && isKnown && !covers.has(column))
        continue;
      const flagged = whyNotOnRecord(heading);
      const why =
        given[letter] === null
          ? YOU_LEFT_IT_OUT
          : ((flagged === PART_OF_A_YEAR && covers.has(column) ? null : flagged) ??
            (isWorkedOut(heading)
              ? WORKED_OUT
              : CASE.test(beside)
                ? A_CASE
                : which === null
                  ? null
                  : (NOT_THOSE[which] ?? null)));
      if (why !== null) unread.set(column, { reason: why, lost: false });
      else values.push({ column, name });
    }
    const onTwin = (column: TableColumn, first: TableColumn): void => {
      const reason = `nothing says how it differs from column ${first.letter}`;
      unread.set(column, { reason, lost: true });
    };
    return { values: inTheirTimes(values, covers, this.ofCompany, onTwin), unread };
  }

  /**
   * The words of the headings that name an investment: ones that do by their form or by the rest
   * of the file, and the words no list knows when each of several columns has its own.
   */
  private namesInHeadings(words: readonly string[]): ReadonlySet<string> {
    const could = [...new Set(words)].filter((beside) => {
      const own = this.read(beside);
      if (own.core === '' || CASE.test(beside) || isTotalName(beside)) return false;
      return knownHeading(own) === null && !isLine(own);
    });
    return new Set(
      could.length > 1 ? could : could.filter((beside) => isSomebody(beside, this.input.names)),
    );
  }

  /** Whether a column says whose figures a row gives. */
  private saysWho(column: TableColumn, label: TableColumn): boolean {
    const { heading, letter, index } = column;
    const texts = [...(this.contents.get(index)?.texts ?? [])];
    // Without a heading it is the names when it stands before the figures' own, and a remark after them.
    if (heading.text === '')
      return index < label.index && texts.some((text) => !this.namesNobody(text));
    const given = this.input.given[letter];
    // "Vehicle" under "Company" is the label of the name beside it, as "Company" is.
    const holdsLabels = texts.some((text) => {
      const own = this.read(text);
      return own.core !== heading.core && isOverNames(own);
    });
    if (holdsLabels && typeof given !== 'string') return false;
    return DATED_KINDS.some((kind) =>
      [given, ...fieldsOfHeading(kind, heading).map(({ field }) => field)].some((field) =>
        saysWhose(kind, field),
      ),
    );
  }

  /* ---- Which row is what ---- */

  private lines({
    label,
    unit,
    values,
    who,
    day,
    plans,
  }: Pick<FigureRows, 'label' | 'unit' | 'values' | 'who' | 'day'> & {
    plans: readonly PlannedRows[];
  }): {
    lines: Line[];
    title: Place | null;
    open: readonly NamedRow[];
    isTold: boolean;
    findings: readonly BookFinding[];
  } {
    const { table } = this.input;
    const rows = new Map<number, Sort>();
    const hasAmount = (row: number): boolean =>
      values.some(({ column }) => this.cell(row, column.index) !== undefined);
    let last = table.end - 1;
    while (last > table.header && !hasAmount(last)) last -= 1;
    for (const row of rowsUnder(table)) {
      const sort = this.sortOf(row, { label, unit, values, last });
      if (sort !== null) rows.set(row, sort);
    }
    const names = who.length > 0 ? NO_NAMES : this.namesOver(rows, values);
    const { named, title, open: unsure, ends, isByDay } = names;
    const open = new Set(unsure.map(({ row }) => row));
    for (let row = table.top; row < table.headerTop; row += 1) {
      const isEmpty = !(table.grid.rows[row] ?? []).some(isFilled);
      this.skip(row, row === title?.at.row ? GIVES_NAME : isEmpty ? REASONS.empty : REASONS.title);
    }

    const lines: Line[] = [];
    const isDayGiven = this.isDated || day !== undefined;
    const titleDay = isDayGiven ? null : this.titleDay();
    const days = isDayGiven ? NO_DAYS : this.daysOver(rows, names, titleDay);
    const times = this.timesOver(rows, values, days);
    const outer = [...rows].find(
      ([row, sort]) =>
        sort.is === 'alone' && !named.has(row) && (days.lines.has(row) || !sort.line.isNobody),
    );
    // "Budget" under one date is not that of the next, and over several dates is that of each.
    const isOuter =
      (outer !== undefined && days.lines.has(outer[0])) ||
      [...days.days.values()].some((day) => day === titleDay);
    const first = title === null ? NOBODY : this.groupUnder(title);
    let group = first;
    let over = title === null ? null : overRows(title);
    let part = NO_PART;
    let namesUnderDay = 0;
    let isFirst = true;
    const findings = [...days.findings];
    for (const [row, sort] of rows) {
      if (sort.is === 'alone' && named.has(row)) {
        const isOpen = open.has(row) && this.input.sections === null;
        namesUnderDay += 1;
        group = this.groupUnder(sort, isOpen);
        over = overRows(sort);
        part = NO_PART;
        isFirst = true;
        const beside = isDayGiven ? dayBesideName(sort.line, sort.at) : null;
        if (beside !== null) findings.push(dayNotRead(beside));
        this.skip(row, isOpen || this.isTotalGroup(group) ? OVER_ROWS : GIVES_NAME);
        continue;
      }
      if (sort.is === 'alone' && open.has(row)) {
        part = this.partOfNobody(sort);
        this.skip(row, OVER_ROWS);
        continue;
      }
      if (sort.is === 'alone' && sort.day !== null && isDayGiven) {
        this.skip(row, REASONS.when);
        continue;
      }
      if (sort.is === 'alone' && days.lines.has(row)) {
        // The only name under one date can be left out under the next. No name is of several blocks.
        if (isByDay && (title !== null || namesUnderDay > 1)) group = first;
        namesUnderDay = 0;
        over = overRows(sort) ?? over;
        const own = this.partOf(sort, times.get(row) ?? null);
        if (own.time !== null || own.ltm || isOuter) part = own;
        this.skip(row, REASONS.when);
        continue;
      }
      const own = who.filter(({ index }) => this.cell(row, index) !== undefined);
      if (own.some(({ index }) => this.textOf(row, index) !== this.saidBy(group, index))) {
        group = this.groupOf(group, row, own);
        over = null;
        part = NO_PART;
        isFirst = true;
      }
      if (sort.is === 'alone') {
        const says = own.length > 0 ? null : overRows(sort);
        over = says ?? over;
        this.skip(
          row,
          own.length > 0 ? GIVES_NAME : says === null ? this.whyAlone(sort.text) : SAYS_UNIT,
        );
        if (part.isOfNobody && ends.has(row)) part = NO_PART;
        if (own.length > 0 || sort.line.isNobody) continue;
        const next = this.partOf(sort, times.get(row) ?? null);
        const isIn = part.isOfNobody ?? this.isInside(sort, next, part);
        if (!isIn) part = { ...next, isFirst };
        isFirst = false;
      } else if (sort.is === 'line') {
        const { heading } = sort;
        const moved = part.time === null ? null : inTime(heading, part.time);
        const planned = plans.flatMap((plan) => plan.get(row) ?? [])[0];
        if (this.isTotalGroup(group)) this.skip(row, REASONS.totalApart);
        else if (planned !== undefined) this.skip(row, planned);
        else if (part.reason !== null) {
          this.noneLeft ??= part.over;
          this.skip(row, sentence(part.reason));
        } else if (moved !== null && 'reason' in moved) this.skip(row, sentence(moved.reason));
        else {
          const says = part.ltm ? this.read(`LTM ${heading.text}`) : (moved?.heading ?? heading);
          const ofDay = days.days.get(row) ?? null;
          lines.push({ row, heading: { ...says, text: heading.text }, group, over, day: ofDay });
        }
      }
    }
    const asked = this.input.sections === null ? unsure : [];
    return {
      lines,
      title: title?.at ?? null,
      open: asked.map(({ row, sort }) => ({ row: row + 1, text: sort.text })),
      isTold: unsure.length > asked.length,
      findings,
    };
  }

  /** What a line alone says of when the rows under it are, with its label where it has one. */
  private whenOf(alone: Alone): Heading {
    const { text, line } = alone;
    const isWhole = this.dayOf(alone) !== null;
    return this.read(isWhole ? [line.label ?? '', line.whole].join(' ') : text);
  }
  private partOf(alone: Alone, time: Time | null): Part {
    const heading = this.whenOf(alone);
    const ltm = heading.key.split(' ').includes('ltm');
    const isPlan = isPlanned(alone.text);
    const why = whyNotOnRecord(heading) ?? (isPlan ? FORECAST : null);
    const reason = time === null ? why : null;
    const over = reason === null ? null : saidOver(alone, isPlan ? 'planned' : { reason });
    return { reason, over, ltm, time };
  }
  /** What stands under a name that a person said is none to record. */
  private partOfNobody(alone: Alone): Part {
    const answer = BOOK_ANSWERS.sections.find(({ value }) => value === this.input.sections);
    const reason = `it stands under "${alone.text}" in row ${alone.at.row + 1}, and your answer for such a name is "${answer?.words ?? ''}"`;
    return { ...NO_PART, reason, over: saidOver(alone, 'answered'), isOfNobody: true };
  }
  /** Whether a heading such as "Leverage" stands inside a budget, and does not end it. */
  private isInside({ text }: Alone, next: Part, part: Part): boolean {
    if (part.reason === null || part.isFirst !== true) return false;
    if (next.reason !== null || next.ltm || next.time !== null) return false;
    return !isActual(text) && !PARTS_APART.has(this.read(text).key);
  }

  /** The day that a line gives the rows under it, alone or beside words that name nobody. */
  private dayOf(alone: Alone): DayLine | DayOfRows | null {
    const { day, line, at } = alone;
    return day ?? (this.isNobody(alone) ? dayBesideName(line, at) : null);
  }

  /** The rows with what they say of days, each a figure, a name over some, or another line. */
  private withDays(rows: ReadonlyMap<number, Sort>, isName: (row: number) => boolean): RowOfDays[] {
    return [...rows].flatMap(([row, sort]): RowOfDays[] => {
      if (sort.is === 'none') return [];
      if (sort.is === 'line') return [{ row, is: 'line', day: null }];
      if (!isName(row)) return [{ row, is: 'other', day: this.dayOf(sort) }];
      const day = dayBesideName(sort.line, sort.at);
      return [{ row, is: 'name', name: headingKey(sort.text), day }];
    });
  }

  /** The day of the nearest title that gives one; null for a day no figures are of. */
  private titleDay(): DayOfRows | null {
    const { grid, top, headerTop } = this.input.table;
    for (let row = headerTop - 1; row >= top; row -= 1) {
      const filled = (grid.rows[row] ?? []).flatMap((cell, i) => (isFilled(cell) ? [i] : []));
      const [first, second] = filled;
      if (first === undefined) continue;
      const isPair = filled.length === 2 && isLabel(this.textOf(row, first));
      const { day, line, at } = this.alone(row, first, isPair ? second : undefined);
      const own = day ?? dayBesideName(line, at);
      const iso = own?.day ?? null;
      const words = [line.label ?? '', line.whole].join(' ');
      if (iso !== null && isOfFigures(words, iso)) return own;
    }
    return null;
  }

  /** The day of each row by the line that stands over it, or by what stands beside the name over it. */
  private daysOver(
    rows: ReadonlyMap<number, Sort>,
    { named, title, isByDay }: NamesOver,
    titleDay: DayOfRows | null,
  ): DaysOver {
    const all = this.withDays(rows, (row) => named.has(row));
    if (title === null || isByDay) return daysOver(all, { isOuter: isByDay, title: titleDay });
    // A day that only the title gives is said of the whole sheet, and one beside a name is its own.
    const isOfFirst = all.some(({ day }) => day !== null);
    const day = isOfFirst ? dayBesideName(title.line, title.at) : null;
    const rest = titleDay !== null && titleDay.at.row === title.at.row ? null : titleDay;
    return daysOver([{ row: title.at.row, is: 'name', day }, ...all], {
      isOuter: false,
      title: rest,
    });
  }

  /**
   * What the time that a line says of the rows under it is to their record, by the row of that
   * line, where no column has a time of its own.
   */
  private timesOver(
    rows: ReadonlyMap<number, Sort>,
    values: readonly ValueColumn[],
    { days }: DaysOver,
  ): ReadonlyMap<number, Time> {
    const times = new Map<number, Time>();
    if (values.some(({ time }) => time !== null)) return times;
    const over = [...rows].flatMap(([row, sort]) =>
      sort.is === 'alone' ? [{ row, heading: this.whenOf(sort) }] : [],
    );
    const timed = over.flatMap(({ row, heading }) => {
      const covers = coversOf(heading);
      return covers?.isSure === true && covers.name === '' ? [{ row, heading, covers }] : [];
    });
    const headingsOf = (some: readonly { heading: Heading }[]): Heading[] =>
      some.map(({ heading }) => heading);
    if (isWhichQuarter(headingsOf(timed), headingsOf(over))) return times;
    const byDay = new Map<string, Map<Length, number[]>>();
    for (const { row, covers } of timed) {
      const { day = null, text = '' } = days.get(row) ?? {};
      const own = byDay.get(day ?? text) ?? new Map<Length, number[]>();
      byDay.set(day ?? text, own.set(covers.length, [...(own.get(covers.length) ?? []), row]));
    }
    for (const own of byDay.values()) {
      const [lengths, at] = [[...own.keys()], [...own.values()]];
      const nameOf = (i: number): string => `what is under row ${(at[i]?.[0] ?? 0) + 1}`;
      timesOf(lengths, this.ofCompany, nameOf).forEach((time, i) => {
        for (const row of at[i] ?? []) times.set(row, time);
      });
    }
    return times;
  }

  /** The group under a name alone, called as the file lists it when it lists it at all. */
  private groupUnder({ line, at }: Alone, isOpen = false): Group {
    const isListed = (['company', 'fund', 'vehicle', 'client', 'sponsor'] as const).some((party) =>
      this.input.names.has(party, line.whole),
    );
    const text = isListed ? line.whole : line.name;
    const over = { text, label: line.label, at, isOpen };
    return { key: normalizeName(text), who: new Map(), over };
  }

  private isTotalGroup({ who, over }: Group): boolean {
    const [first] = who.values();
    if (over !== null) return this.isOfWhole(over.text);
    return first !== undefined && isTotalName(this.textOf(first.row, first.column));
  }
  /** Whether a name over some rows is that of a total: "Total", "Consolidated". */
  private isOfWhole(text: string): boolean {
    return isTotalName(text) || WHOLE.has(this.read(text).key);
  }

  /** What one row is; null when it is set aside at once, and said to be. */
  private sortOf(
    row: number,
    { label, unit, values, last }: Pick<FigureRows, 'label' | 'unit' | 'values'> & { last: number },
  ): Sort | null {
    const { table } = this.input;
    const filled = (table.grid.rows[row] ?? []).flatMap((cell, column) =>
      isFilled(cell) ? [column] : [],
    );
    const [first] = filled;
    const said = table.lines?.get(row);
    if (said !== undefined) return this.alone(row, said);
    if (first === undefined) this.skip(row, REASONS.empty);
    else if (table.repeats.has(row)) this.skip(row, REASONS.repeat);
    else if (this.isPair(row, filled)) return this.alone(row, first, filled[1]);
    else if (values.some(({ column }) => filled.includes(column.index))) {
      const text = this.textOf(row, label.index);
      const measure = unit === undefined ? '' : this.textOf(row, unit.index);
      if (text !== '') {
        const heading = this.readLine(measure === '' ? text : `${text} (${measure})`);
        return { is: 'line', heading: { ...heading, text } };
      }
      this.skip(row, NO_NAME);
    } else {
      const text = this.textOf(row, first);
      const alone = this.alone(row, first);
      // "As of June 30, 2026" is a remark under the last amounts, and a heading before them.
      const says =
        (alone.line.isNobody && isMeasured(alone.line)) || (alone.day !== null && row < last);
      if (filled.length === 1 && (says || !isNote(text))) return alone;
      this.skip(row, isNote(text) ? REASONS.note : NO_FIGURE);
      return { is: 'none' };
    }
    return null;
  }

  private alone(row: number, first: number, second?: number): Alone {
    const column = second ?? first;
    const label = second === undefined ? null : unmarked(this.textOf(row, first), ': ');
    const line = lineOver(this.textOf(row, column), label);
    const at = { row, column };
    return { is: 'alone', text: line.name, line, at, day: dayAlone(line, at) };
  }

  /** Whether a row holds a label and what it labels, and no figure: "Company:" beside its name. */
  private isPair(row: number, [first, second, ...more]: readonly number[]): boolean {
    if (first === undefined || second === undefined || more.length > 0) return false;
    const [label, value] = [this.textOf(row, first), this.cell(row, second)];
    if (value?.kind !== 'text' || isNumber(value) || isLine(this.read(unmarked(label, ': '))))
      return false;
    return isLabel(label) && !this.namesNobodyAtAll(value.text);
  }
  private namesNobodyAtAll(text: string): boolean {
    return !/\p{L}{2}/u.test(text) || CASE.test(text);
  }

  /**
   * The names alone on a line that say whose figures stand under them, by row, and the title that
   * is the first of them: each block of such a sheet has its name over it, and the first stands
   * over the headings.
   */
  private namesOver(rows: ReadonlyMap<number, Sort>, values: readonly ValueColumn[]): NamesOver {
    const alone = [...rows].flatMap(([row, sort]) => (sort.is === 'alone' ? [{ row, sort }] : []));
    const nobody = new Set(alone.filter(({ sort }) => this.isNobody(sort)).map(({ row }) => row));
    // Under each of several dates the same names come again.
    const isByDay = areOverNames(this.withDays(rows, (row) => !nobody.has(row)));
    let block = 0;
    const times = new Map<string, number>();
    const keys = new Map<number, string>();
    for (const { row, sort } of alone) {
      if (isByDay && this.dayOf(sort) !== null) block += 1;
      const key = [block, headingKey(sort.text), sort.line.day?.words ?? ''].join('\n');
      keys.set(row, key);
      times.set(key, (times.get(key) ?? 0) + 1);
    }
    let own: CouldBeNames = { could: [], before: new Map() };
    const blocks = [own];
    for (const [row, sort] of rows) {
      if (sort.is === 'line') {
        const figures = own.could.at(-1)?.figures ?? own.before;
        if (!figures.has(sort.heading.key)) figures.set(sort.heading.key, row);
      }
      if (sort.is !== 'alone') continue;
      if (isByDay && this.dayOf(sort) !== null) {
        own = { could: [], before: new Map() };
        blocks.push(own);
      }
      if ((times.get(keys.get(row) ?? '') ?? 0) > 1 || nobody.has(row)) continue;
      own.could.push({ row, sort, figures: new Map() });
    }
    const could = blocks.flatMap((one) => one.could);
    // The first figures of all show whether some stand under no name, but that of the title.
    const isBare = blocks.find((one) => one.before.size + one.could.length > 0)?.before.size === 0;
    const isAnySure = could.some(({ sort }) => this.isName(sort));
    const titles = this.titlesAbove();
    const title = isBare ? null : this.titleOver(could, titles, isAnySure);
    // The same figures under one name after another are those of one investment after another. The
    // same amounts too are only said again, unless the headings show where each one begins.
    const again = blocks.map((one) => this.givenAgain(one, title === null ? values : []));
    const all = again.some(({ size }) => size > 0) && (isBare || title !== null);
    const names = all ? could : could.filter(({ sort }) => this.isName(sort));
    const isOfFirst = title !== null && names.length > 0 && (all || this.isName(title));
    const found = {
      named: new Set(names.map(({ row }) => row)),
      title: isOfFirst ? title : null,
      isByDay,
    };

    const nearest = titles.find((one) => one.isOnly || this.isName(one.title))?.title ?? null;
    const isUnsure = isBare ? all && !isAnySure && this.isOfOneCompany(nearest) : title === null;
    const open = isUnsure
      ? blocks.flatMap((one, i) => this.namesInDoubt(one, again[i] ?? new Set<string>()))
      : [];
    if (open.length === 0) return { ...found, open, ends: new Set() };

    const whole = alone.filter(({ sort }) => this.isOfWhole(sort.text)).map(({ row }) => row);
    const sure = isBare ? [] : [...found.named];
    const { sections } = this.input;
    if (sections === null || PARTIES.has(sections)) {
      const named = new Set([...sure, ...whole, ...open.map(({ row }) => row)]);
      return { ...found, named, title: nearest, open, ends: new Set() };
    }
    // What comes once and after them all is of the one they are parts of.
    const last = Math.max(...open.map(({ row }) => row));
    const after = could.flatMap(({ row }) => (row > last ? [row] : []));
    const ends = new Set([...whole, ...after]);
    return { ...found, named: new Set(sure), title: null, open, ends };
  }

  /** The figures that rows under several names give, each with other amounts in some columns, or in none. */
  private givenAgain(
    { could, before }: CouldBeNames,
    values: readonly ValueColumn[],
  ): ReadonlySet<string> {
    const amountsOf = (row: number): string =>
      values.length === 0
        ? `row ${row}`
        : values.map(({ column }) => this.textOf(row, column.index)).join('|');
    const first = new Map<string, string>();
    const again = new Set<string>();
    for (const figures of [before, ...could.map((one) => one.figures)])
      for (const [key, row] of figures) {
        const amounts = amountsOf(row);
        if ((first.get(key) ?? amounts) !== amounts) again.add(key);
        if (!first.has(key)) first.set(key, amounts);
      }
    return again;
  }

  /** The names that most of another one's figures stand under again, or two of them at least. */
  private namesInDoubt({ could }: CouldBeNames, again: ReadonlySet<string>): Named[] {
    return could.filter(({ sort, figures }) => {
      if (this.isName(sort) || this.isOfWhole(sort.text)) return false;
      const count = [...figures.keys()].filter((key) => again.has(key)).length;
      return count > 1 || count * 2 > figures.size;
    });
  }

  /** Whether a sheet is of the one company its title names, so that names on it can be parts of that. */
  private isOfOneCompany(title: Alone | null): boolean {
    if (title === null || titlesOf(this.input.table).some((text) => OF_MANY.test(text)))
      return false;
    const { names } = this.input;
    return [title.text, title.line.whole].some(
      (name) =>
        names.has('company', name) ||
        (isCompanyLike(name) && !isFundLike(name) && !isVehicleLike(name)),
    );
  }

  /** The lines over the headings that can be a name, the nearest first. */
  private titlesAbove(): { row: number; title: Alone; isOnly: boolean }[] {
    const { grid, top, headerTop } = this.input.table;
    const found: { row: number; title: Alone; isOnly: boolean }[] = [];
    for (let row = headerTop - 1; row >= top; row -= 1) {
      const filled = (grid.rows[row] ?? []).flatMap((cell, i) => (isFilled(cell) ? [i] : []));
      const [first, second] = filled;
      if (first === undefined) continue;
      const isPair = filled.length === 2 && isLabel(this.textOf(row, first));
      const title = this.alone(row, first, isPair ? second : undefined);
      if (this.isNobody(title) || isNote(this.textOf(row, first))) continue;
      found.push({ row, title, isOnly: isPair || filled.length === 1 });
    }
    return found;
  }

  /**
   * The title that names the first group when the later ones have a name over each: every block has
   * its own headings under its name, or the title is surely a name and one of the others is too.
   */
  private titleOver(
    could: readonly Named[],
    titles: ReturnType<Finder['titlesAbove']>,
    isAnySure: boolean,
  ): Alone | null {
    const { headerTop, repeats } = this.input.table;
    const labels = new Set(could.map(({ sort }) => headingKey(sort.line.label ?? '')));
    const own = titles.find(({ title }) => labels.has(headingKey(title.line.label ?? '')));
    if (own === undefined) return null;
    const { row, title, isOnly } = own;
    const isName = this.isName(title);
    if (isName && isAnySure) return title;
    const isBlock = could.every((one) => {
      const next = [...repeats].find((at) => at > one.row);
      return next !== undefined && next - one.row <= headerTop - row;
    });
    return isBlock && (isName || isOnly) ? title : null;
  }

  /** Whether a line is surely the name of an investment, by its label, its form or the file. */
  private isName({ text, line }: Alone): boolean {
    if (line.label !== null)
      return DATED_KINDS.some(
        (kind) => fieldOfLabel(kind, this.read(line.label ?? ''), text)?.party !== undefined,
      );
    return isSomebody(line.whole, this.input.names) || isSomebody(text, this.input.names);
  }
  private isNobody(alone: Alone): boolean {
    const { text, line, day } = alone;
    if (line.isNobody || day !== null) return true;
    return line.label === null ? this.namesNobody(text) : !this.isName(alone);
  }

  /** Whether some words over a part of the figures say what that part is, and not whose. */
  private namesNobody(text: string): boolean {
    const heading = this.read(text);
    const covers = coversOf(heading);
    return (
      PARTS.has(heading.key) ||
      heading.flags.size > 0 ||
      PART_ENDS.test(text) ||
      IS_OF_PARTS.test(text) ||
      isPlanned(text) ||
      (covers?.isSure === true && covers.name === '') ||
      isLine(heading) ||
      // "Company" over the figures of the company itself, beside "Sponsor case".
      describesRow(heading)
    );
  }

  private saidBy({ who }: Group, column: number): string | null {
    const at = who.get(column);
    return at === undefined ? null : this.textOf(at.row, at.column);
  }

  /** A new name in one column ends what the columns to its right said of the last one. */
  private groupOf(before: Group, row: number, own: readonly TableColumn[]): Group {
    const from = own[0]?.index ?? 0;
    const who = new Map([
      ...[...before.who].filter(([index]) => index < from),
      ...own.map(({ index }): [number, Place] => [index, { row, column: index }]),
    ]);
    const key = [...who].map(
      ([index, at]) => `${index} ${normalizeName(this.textOf(at.row, at.column))}`,
    );
    return { key: key.join('\n'), who, over: null };
  }

  private whyAlone(text: string): string {
    const heading = this.read(text);
    return isLine(heading) && !PARTS.has(heading.key) ? NO_FIGURE : OVER_ROWS;
  }
}

/** Finds the rows of a sheet that give a figure each, or null when it is laid out another way. */
export const figureRows = (input: FigureRowsInput): FigureRows | NoneLeft | null =>
  new Finder(input).run();
