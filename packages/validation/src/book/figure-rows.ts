import type { BookFinding, BookSheet } from '@pb/contracts';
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
import { bookField } from './kinds.js';
import { fieldOfLabel, isLabel } from './labels.js';
import { isMeasured, lineOver } from './line-over.js';
import type { LineOver } from './line-over.js';
import { unmarked } from './measures.js';
import type { Measure } from './measures.js';
import type { FileNames } from './names.js';
import { isActual, isPlanned } from './plan-words.js';
import { SAYS_WHICH, plannedBy, plannedPeriods } from './planned.js';
import type { PlannedRows } from './planned.js';
import type { BookCell } from './reading.js';
import { REASONS, isNote, isTotalName, rowText } from './rows.js';
import type { GridTable, Place, TableColumn } from './table.js';
import { covering, inTheirTimes, inTime, timesOf } from './times.js';
import type { Time, ValueColumn } from './times.js';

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
  over: { text: string; label: string | null; at: Place } | null;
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
  /** The rows that give no figure, with a name over a group last said by its reason. */
  skipped: BookSheet['skipped'];
  /** What there is to say of how a row was read. */
  findings: readonly BookFinding[];
}

/** The heading over all the figures of a table, where it says that they are planned: "Budget". */
export interface OnlyPlanned {
  onlyPlanned: { text: string; cell: string };
}

export interface FigureRowsInput {
  table: GridTable;
  /** The columns a person gave, by letter. */
  given: Readonly<Record<string, string | null>>;
  /** The names other sheets of the file list. */
  names: FileNames;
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
/** Our own account, as a statement calls it: "LP #5's Allocation of Total Fund", "Your share". */
const OURS =
  /\b(?:(?:lp|limited partner|investor)(?: ?#?\d{1,4})?(?:['\u2019]s)?|your|our) (?:share|allocation|portion|interest|account)\b/i;
/** The account of a whole fund, or of others in it: "Total Fund (incl. GP Allocation)". */
const NOT_OURS =
  /^(?:the )?(?:(?:total|whole|entire|all|combined) (?:fund|partnership|partners|limited partners|investors|lps)\b|(?:gp|general partner|limited partners|other partners)\b|fund level\b)/i;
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
  figureOf(heading) !== null || ACCOUNT_LINES.has(heading.core) || isWorkedOut(heading);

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

/** A name over some rows, with the figures under it. */
interface Named {
  row: number;
  sort: Alone;
  figures: Set<string>;
}
/** The names that could stand over the rows, or over those of one date where dates stand over names. */
interface CouldBeNames {
  could: Named[];
  /** The figures of the rows before the first of them. */
  before: Set<string>;
}

/** What a heading such as "Budget" or "Since inception" says of the rows under it. */
interface Part {
  /** Why they are not on record. */
  reason: string | null;
  /** The heading, where it says that they are planned. */
  plan: OnlyPlanned['onlyPlanned'] | null;
  /** They are of the last twelve months. */
  ltm: boolean;
  time: Time | null;
  /** No other part came before it under its name, so the ones after it can be inside it. */
  isFirst?: boolean;
}
const NO_PART: Part = { reason: null, plan: null, ltm: false, time: null };
const NOBODY: Group = { key: '', who: new Map(), over: null };
const NO_DAYS: DaysOver = { days: new Map(), lines: new Set(), findings: [] };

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
  /** The first heading that said of figures under it that they are planned. */
  private onlyPlanned: OnlyPlanned['onlyPlanned'] | null = null;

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

  run(): FigureRows | OnlyPlanned | null {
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
    for (const column of planned.keys()) unread.set(column, { reason: SAYS_WHICH, lost: false });
    const others = beside.filter((column) => !planned.has(column));
    const plans = [...planned.values(), ...(day === undefined ? [] : [plannedPeriods(table, day)])];
    const { lines: all, title, findings } = this.lines({ label, unit, values, who, day, plans });
    const lines = ofCompany ? all : this.withoutInner(all, label);
    if (lines.length === 0)
      return this.onlyPlanned === null ? null : { onlyPlanned: this.onlyPlanned };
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
    const own = { lines: read.lines, findings: [...findings, ...read.findings] };
    return { label, values, who, day, unit, others, unread, title, skipped, ...own };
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
      const { all, known, figures, ofCompany } = this.labelsIn(label);
      if (known * 5 < all * 2) continue;
      if (this.isDated && (figures >= 2 || (known > 0 && known === all)))
        return { label, ofCompany };
      // Without a date over the amounts, the heading must not say that the column is something else.
      const { heading } = label;
      const isOver = isOverFigures(heading) || knownHeading(heading) !== 'certain';
      if (figures >= 2 && isOver) return { label, ofCompany };
    }
    return null;
  }

  /** How many of a column's cells beside an amount are the names of figures. */
  private labelsIn({ index }: TableColumn): {
    all: number;
    known: number;
    figures: number;
    ofCompany: boolean;
  } {
    const { header, end, repeats } = this.input.table;
    const figures = new Set<string>();
    let [all, known, ofCompany] = [0, 0, false];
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
      ofCompany ||= isOfCompany(heading);
    }
    return { all, known, figures: figures.size, ofCompany };
  }

  /** The columns of amounts, and why some are not read; null when their headings are figures themselves. */
  private valueColumns(
    label: TableColumn,
  ): { values: ValueColumn[]; unread: Map<TableColumn, Unread> } | null {
    const { given } = this.input;
    const others = this.input.table.columns.filter((column) => column !== label);
    const { kept, reasons } = datedColumns(others);
    const covers = covering(others);
    // One of several times is no reason to leave a column out: its balances are the record's too.
    const isShort = (column: TableColumn): boolean =>
      covers.has(column) && [PART_OF_A_YEAR, SAME_DAY].includes(reasons.get(column) ?? '');
    const unread = new Map<TableColumn, Unread>();
    for (const [column, reason] of reasons)
      if (!isShort(column)) unread.set(column, { reason, lost: false });
    const could: { column: TableColumn; beside: string }[] = [];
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
      if (OVER_AMOUNTS.has(own.core) || OURS.test(beside)) could.push({ column, beside: '' });
      else if (!NOT_OURS.test(beside) && figureOf(own) !== null) return null;
      else could.push({ column, beside });
    }
    const isAllOthers = could.every(({ beside }) => NOT_OURS.test(beside));
    const ours = could.filter(({ column, beside }) => {
      const isOurs = isAllOthers || !NOT_OURS.test(beside);
      if (!isOurs) unread.set(column, { reason: OF_ALL, lost: false });
      return isOurs;
    });
    const names = this.namesInHeadings(ours.map(({ beside }) => beside));
    const values: Pick<ValueColumn, 'column' | 'name'>[] = [];
    for (const { column, beside } of ours) {
      const { heading, letter } = column;
      if (ours.length > 1 && isTotalName(beside)) {
        unread.set(column, { reason: A_TOTAL, lost: false });
        continue;
      }
      const name = names.has(beside) ? beside : null;
      const isKnown = beside !== '' && knownHeading(heading) !== null;
      if (!this.isDated && name === null && isKnown && !covers.has(column)) continue;
      const flagged = whyNotOnRecord(heading);
      const why =
        given[letter] === null
          ? YOU_LEFT_IT_OUT
          : ((flagged === PART_OF_A_YEAR && covers.has(column) ? null : flagged) ??
            (isWorkedOut(heading) ? WORKED_OUT : CASE.test(beside) ? A_CASE : null));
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
    if (heading.text === '') {
      // Without a heading it is the names when it stands before the figures' own, and a remark after them.
      const texts = [...(this.contents.get(index)?.texts ?? [])];
      return index < label.index && texts.some((text) => !this.namesNobody(text));
    }
    const given = this.input.given[letter];
    return DATED_KINDS.some((kind) =>
      [given, ...fieldsOfHeading(kind, heading).map(({ field }) => field)].some((field) => {
        const known = typeof field === 'string' ? bookField(kind, field) : undefined;
        return known?.party !== undefined || known?.key === 'investmentNumber';
      }),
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
    findings: readonly BookFinding[];
  } {
    const { table } = this.input;
    const rows = new Map<number, Sort>();
    for (let row = table.header + 1; row < table.end; row += 1) {
      const sort = this.sortOf(row, { label, unit, values });
      if (sort !== null) rows.set(row, sort);
    }
    const { named, title } =
      who.length > 0 ? { named: new Set<number>(), title: null } : this.namesOver(rows);
    for (let row = table.top; row < table.headerTop; row += 1) {
      const isEmpty = !(table.grid.rows[row] ?? []).some(isFilled);
      this.skip(row, row === title?.at.row ? GIVES_NAME : isEmpty ? REASONS.empty : REASONS.title);
    }

    const lines: Line[] = [];
    const isDayGiven = this.isDated || day !== undefined;
    const days = isDayGiven ? NO_DAYS : this.daysOver(rows, named, title);
    const times = this.timesOver(rows, values, days);
    const outer = [...rows].find(
      ([row, sort]) =>
        sort.is === 'alone' && !named.has(row) && (days.lines.has(row) || !sort.line.isNobody),
    );
    let group = title === null ? NOBODY : this.groupUnder(title);
    let over = title === null ? null : overRows(title);
    let part = NO_PART;
    let isFirst = true;
    const findings = [...days.findings];
    for (const [row, sort] of rows) {
      if (sort.is === 'alone' && named.has(row)) {
        group = this.groupUnder(sort);
        over = overRows(sort);
        part = NO_PART;
        isFirst = true;
        const beside = isDayGiven ? dayBesideName(sort.line, sort.at) : null;
        if (beside !== null) findings.push(dayNotRead(beside));
        this.skip(row, GIVES_NAME);
        continue;
      }
      if (sort.is === 'alone' && sort.day !== null && isDayGiven) {
        this.skip(row, REASONS.when);
        continue;
      }
      if (sort.is === 'alone' && days.lines.has(row)) {
        over = overRows(sort) ?? over;
        const own = this.partOf(sort, times.get(row) ?? null);
        // "Budget" under one date is not that of the next, and over several dates is that of each.
        const isOuter = outer !== undefined && days.lines.has(outer[0]);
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
        if (own.length > 0 || sort.line.isNobody) continue;
        const next = this.partOf(sort, times.get(row) ?? null);
        if (!this.isInside(sort, next, part)) part = { ...next, isFirst };
        isFirst = false;
      } else if (sort.is === 'line') {
        const { heading } = sort;
        const moved = part.time === null ? null : inTime(heading, part.time);
        const planned = plans.flatMap((plan) => plan.get(row) ?? [])[0];
        if (this.isTotalGroup(group)) this.skip(row, REASONS.totalApart);
        else if (planned !== undefined) this.skip(row, planned);
        else if (part.reason !== null) {
          this.onlyPlanned ??= part.plan;
          this.skip(row, sentence(part.reason));
        } else if (moved !== null && 'reason' in moved) this.skip(row, sentence(moved.reason));
        else {
          const says = part.ltm ? this.read(`LTM ${heading.text}`) : (moved?.heading ?? heading);
          const ofDay = days.days.get(row) ?? null;
          lines.push({ row, heading: { ...says, text: heading.text }, group, over, day: ofDay });
        }
      }
    }
    return { lines, title: title?.at ?? null, findings };
  }

  /** What a line alone says of when the rows under it are, with its label where it has one. */
  private whenOf({ text, line, day }: Alone): Heading {
    return this.read(day === null ? text : [line.label ?? '', line.whole].join(' '));
  }
  private partOf(alone: Alone, time: Time | null): Part {
    const heading = this.whenOf(alone);
    const ltm = heading.key.split(' ').includes('ltm');
    const isPlan = isPlanned(alone.text);
    const why = whyNotOnRecord(heading) ?? (isPlan ? FORECAST : null);
    const plan = isPlan ? { text: alone.text, cell: cellReference(alone.at) } : null;
    return { reason: time === null ? why : null, plan, ltm, time };
  }
  /** Whether a heading such as "Leverage" stands inside a budget, and does not end it. */
  private isInside({ text }: Alone, next: Part, part: Part): boolean {
    if (part.reason === null || part.isFirst !== true) return false;
    if (next.reason !== null || next.ltm || next.time !== null) return false;
    return !isActual(text) && !PARTS_APART.has(this.read(text).key);
  }

  /** The day of each row by the line that stands over it, or by what stands beside the name over it. */
  private daysOver(
    rows: ReadonlyMap<number, Sort>,
    named: ReadonlySet<number>,
    title: Alone | null,
  ): DaysOver {
    const all = [...rows].flatMap(([row, sort]): RowOfDays[] => {
      if (sort.is === 'none') return [];
      if (sort.is === 'line') return [{ row, is: 'line', day: null }];
      return named.has(row)
        ? [{ row, is: 'name', day: dayBesideName(sort.line, sort.at) }]
        : [{ row, is: 'other', day: sort.day }];
    });
    if (title === null) return daysOver(all);
    // A day that only the title gives is said of the whole sheet.
    const isOfFirst = all.some(({ day }) => day !== null);
    const day = isOfFirst ? dayBesideName(title.line, title.at) : null;
    return daysOver([{ row: title.at.row, is: 'name', day }, ...all]);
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
    const byDay = new Map<string, Map<Length, number[]>>();
    for (const [row, sort] of rows) {
      const covers = sort.is === 'alone' ? coversOf(this.whenOf(sort)) : null;
      if (covers?.isSure !== true || covers.name !== '') continue;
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
  private groupUnder({ line, at }: Alone): Group {
    const isListed = (['company', 'fund', 'vehicle', 'client', 'sponsor'] as const).some((party) =>
      this.input.names.has(party, line.whole),
    );
    const text = isListed ? line.whole : line.name;
    return { key: normalizeName(text), who: new Map(), over: { text, label: line.label, at } };
  }

  private isTotalGroup({ who, over }: Group): boolean {
    const [first] = who.values();
    const text = over?.text ?? (first === undefined ? '' : this.textOf(first.row, first.column));
    return isTotalName(text);
  }

  /** What one row is; null when it is set aside at once, and said to be. */
  private sortOf(
    row: number,
    {
      label,
      unit,
      values,
    }: { label: TableColumn; unit: TableColumn | undefined; values: readonly ValueColumn[] },
  ): Sort | null {
    const { table } = this.input;
    const filled = (table.grid.rows[row] ?? []).flatMap((cell, column) =>
      isFilled(cell) ? [column] : [],
    );
    const [first] = filled;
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
      const saysUnit = alone.line.isNobody && isMeasured(alone.line);
      if (filled.length === 1 && (saysUnit || !isNote(text))) return alone;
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
  private namesOver(rows: ReadonlyMap<number, Sort>): {
    named: ReadonlySet<number>;
    title: Alone | null;
  } {
    const alone = [...rows].flatMap(([row, sort]) => (sort.is === 'alone' ? [{ row, sort }] : []));
    const nobody = new Set(alone.filter(({ sort }) => this.isNobody(sort)).map(({ row }) => row));
    // Under each of several dates the same names come again.
    const isByDay = areOverNames(
      alone.map(({ row, sort: { day } }) => ({ is: nobody.has(row) ? 'other' : 'name', day })),
    );
    let block = 0;
    const times = new Map<string, number>();
    const keys = new Map<number, string>();
    for (const { row, sort } of alone) {
      if (isByDay && sort.day !== null) block += 1;
      const key = `${block} ${headingKey(sort.text)}`;
      keys.set(row, key);
      times.set(key, (times.get(key) ?? 0) + 1);
    }
    let own: CouldBeNames = { could: [], before: new Set() };
    const blocks = [own];
    for (const [row, sort] of rows) {
      if (sort.is === 'line') (own.could.at(-1)?.figures ?? own.before).add(sort.heading.key);
      if (sort.is !== 'alone') continue;
      if (isByDay && sort.day !== null) {
        own = { could: [], before: new Set() };
        blocks.push(own);
      }
      if ((times.get(keys.get(row) ?? '') ?? 0) > 1 || nobody.has(row)) continue;
      own.could.push({ row, sort, figures: new Set() });
    }
    const isBare = blocks.every(({ before }) => before.size === 0);
    const title = isBare || isByDay ? null : this.titleOver(own.could);
    // The same figures under one name after another are those of one investment after another.
    const isAgain = blocks.some(({ could, before }) => {
      const all = [...(title === null ? [] : [before]), ...could.map(({ figures }) => figures)];
      const keys = all.flatMap((figures) => [...figures]);
      return new Set(keys).size < keys.length;
    });
    const all = isAgain && (isBare || title !== null);
    const could = blocks.flatMap((one) => one.could);
    const names = all ? could : could.filter(({ sort }) => this.isName(sort));
    const isOfFirst = title !== null && names.length > 0 && (all || this.isName(title));
    return { named: new Set(names.map(({ row }) => row)), title: isOfFirst ? title : null };
  }

  /** The title that names the first group when the later ones have a name over each. */
  private titleOver(could: readonly Named[]): Alone | null {
    const { table } = this.input;
    const { grid, top, headerTop, repeats } = table;
    const labels = new Set(could.map(({ sort }) => headingKey(sort.line.label ?? '')));
    for (let row = headerTop - 1; row >= top; row -= 1) {
      const filled = (grid.rows[row] ?? []).flatMap((cell, i) => (isFilled(cell) ? [i] : []));
      const [first, second] = filled;
      if (first === undefined) continue;
      const isPair = filled.length === 2 && isLabel(this.textOf(row, first));
      const title = this.alone(row, first, isPair ? second : undefined);
      if (this.isNobody(title) || isNote(this.textOf(row, first))) continue;
      if (!labels.has(headingKey(title.line.label ?? ''))) continue;
      if (this.isName(title)) return title;
      // A plain name is one only where every block has its own headings under its name.
      const isBlock = could.every((one) => {
        const next = [...repeats].find((at) => at > one.row);
        return next !== undefined && next - one.row <= headerTop - row;
      });
      return isBlock && filled.length === 1 ? title : null;
    }
    return null;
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
export const figureRows = (input: FigureRowsInput): FigureRows | OnlyPlanned | null =>
  new Finder(input).run();
