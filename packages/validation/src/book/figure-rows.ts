import type { BookSheet } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import {
  contentsOf,
  isCompanyLike,
  isDay,
  isFundLike,
  isNumber,
  isVehicleLike,
} from './contents.js';
import type { Contents } from './contents.js';
import {
  DATED_KINDS,
  OVER_A_YEAR,
  datedColumns,
  figureOf,
  isOnlyDay,
  keysOf,
  whyNotOnRecord,
} from './figures.js';
import { WORKED_OUT } from './heading-words.js';
import { fieldsOfHeading, headingKey, knownHeading, readHeading, wordsBeside } from './headings.js';
import type { Heading } from './headings.js';
import { bookField } from './kinds.js';
import { fieldOfLabel, isLabel } from './labels.js';
import { isMeasured, lineOver } from './line-over.js';
import type { LineOver } from './line-over.js';
import { unmarked } from './measures.js';
import type { Measure } from './measures.js';
import type { FileNames } from './names.js';
import type { BookCell } from './reading.js';
import { REASONS, isNote, isTotalName, rowText } from './rows.js';
import type { GridTable, Place, TableColumn } from './table.js';

/*
 * Which rows of a sheet give which figure of whom (decision 0041, D7), where every figure has a
 * row of its own: one company's revenue, EBITDA and net debt under each other, the same again
 * under the next company's name, or a list with the name of the figure in a column. A ledger
 * looks much the same and is none: it has a line for each thing that happened.
 */

/** A column that holds amounts, with the investment its heading names, if it names one. */
export interface ValueColumn {
  column: TableColumn;
  name: string | null;
}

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
    'share|capital account|roll forward|activity|position|last twelve months|quarterly|annual',
);
const PART_ENDS =
  /\b(?:case|scenario|basis|plan|budget|forecast|items?|data|information|section)$/i;
/** Headings over the names of figures. */
const OVER_NAMES = keysOf(
  'metric|measure|line item|item|line|kpi|figure|data point|account|description|financial metric|' +
    'financials|caption|category|type|field|indicator|key figure|key metric|name|particulars|value type|' +
    'amount type',
);
/** Headings over amounts that say nothing more. */
const OVER_AMOUNTS = keysOf('value|amount|figure|number|actual|data|result|balance|reported');
/** One of several figures somebody thinks possible. */
const CASE =
  /^(?:low|base|high|mid|minimum|min|maximum|max|bear|bull|upside|downside|(?:\w+ )?case|scenario \w+)$/i;
const A_CASE = 'it is one of several cases, not a figure on record';
const A_TOTAL = 'it is worked out from the columns beside it';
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

/** What a statement gives for a period, as a ledger does line by line. */
const OF_A_PERIOD = new Set([
  'contributionsInPeriod',
  'distributionsInPeriod',
  'feesInPeriod',
  'gainInPeriod',
]);
/** Whether a heading names what something is worth or adds up to on a day, which no line of a ledger is. */
const isBalance = (heading: Heading): boolean =>
  figureOf(heading)?.is === 'figure' &&
  !fieldsOfHeading('statement', heading).some(({ field }) => OF_A_PERIOD.has(field ?? ''));

/** Whether a name is one of an investment: listed as one in the file, or with the form of one. */
export const isSomebody = (name: string, names: FileNames): boolean =>
  (['company', 'fund', 'vehicle'] as const).some((party) => names.has(party, name)) ||
  isCompanyLike(name) ||
  isFundLike(name) ||
  isVehicleLike(name);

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

/** Why the rows under a heading such as "Budget" are not on record, and whether they are of a year. */
interface Part {
  reason: string | null;
  ltm: boolean;
}
const NO_PART: Part = { reason: null, ltm: false };
const NOBODY: Group = { key: '', who: new Map(), over: null };

/** What a line over some rows says of their amounts; null when it says nothing. */
const overRows = ({ line, at }: Alone): OverRows | null =>
  isMeasured(line) ? { said: line.said, words: line.words, at } : null;

class Finder {
  private readonly contents: ReadonlyMap<number, Contents>;
  private readonly headings = new Map<string, Heading>();
  private readonly numbered = new Map<number, boolean>();
  private readonly skipped: BookSheet['skipped'] = [];
  private readonly isDated: boolean;

  constructor(private readonly input: FigureRowsInput) {
    this.contents = contentsOf(input.table);
    this.isDated = input.table.columns.some(({ heading }) => heading.period !== null);
  }

  private read(text: string): Heading {
    const known = this.headings.get(text) ?? readHeading(text);
    this.headings.set(text, known);
    return known;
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

  run(): FigureRows | null {
    const { table } = this.input;
    const found = this.labelColumn();
    if (found === null) return null;
    const { label, ofCompany } = found;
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
    const others = rest.filter(
      (column) => column !== day && column !== unit && !who.includes(column),
    );
    const { lines, title } = this.lines({ label, unit, values, who });
    if (lines.length === 0) return null;
    if (!this.isDated && !ofCompany && this.isLedger(lines, day)) return null;
    return { label, values, who, day, unit, others, unread, lines, title, skipped: this.skipped };
  }

  /** Whether some lines are things that happened, a line for each, rather than several figures of one day. */
  private isLedger(lines: readonly Line[], day: TableColumn | undefined): boolean {
    if (!lines.some(({ heading }) => isBalance(heading))) return true;
    const of = (row: number): string => (day === undefined ? '' : this.textOf(row, day.index));
    const records = new Set(lines.map(({ row, group }) => `${group.key}\n${of(row)}`));
    return lines.length < 2 * records.size;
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
      const isOver = OVER_NAMES.has(heading.core) || knownHeading(heading) !== 'certain';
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
      const heading = this.read(cell.text);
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
    const unread = new Map<TableColumn, Unread>(
      [...reasons].map(([column, reason]) => [column, { reason, lost: false }]),
    );
    const could: { column: TableColumn; beside: string }[] = [];
    for (const column of this.isDated ? kept : others) {
      const { heading, index } = column;
      if (!this.isDated) {
        const counts = this.contents.get(index)?.counting === true;
        if (!this.isMostly(column, 'numbers') || counts) continue;
      }
      const beside = isOnlyDay(heading) ? '' : wordsBeside(heading);
      const own = this.read(beside);
      if (OVER_AMOUNTS.has(own.core)) could.push({ column, beside: '' });
      else if (figureOf(own) !== null) return null;
      else could.push({ column, beside });
    }
    const names = this.namesInHeadings(could.map(({ beside }) => beside));
    const values: ValueColumn[] = [];
    for (const { column, beside } of could) {
      const { heading, letter } = column;
      if (could.length > 1 && isTotalName(beside)) {
        unread.set(column, { reason: A_TOTAL, lost: false });
        continue;
      }
      const name = names.has(beside) ? beside : null;
      if (!this.isDated && name === null && beside !== '' && knownHeading(heading) !== null)
        continue;
      const twin = values.find(
        (value) => value.name === name && value.column.heading.period === heading.period,
      );
      const why =
        given[letter] === null
          ? YOU_LEFT_IT_OUT
          : (whyNotOnRecord(heading) ??
            (isWorkedOut(heading) ? WORKED_OUT : CASE.test(beside) ? A_CASE : null));
      if (why !== null) unread.set(column, { reason: why, lost: false });
      else if (twin === undefined) values.push({ column, name });
      else {
        const reason = `nothing says how it differs from column ${twin.column.letter}`;
        unread.set(column, { reason, lost: true });
      }
    }
    return { values, unread };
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
  }: {
    label: TableColumn;
    unit: TableColumn | undefined;
    values: readonly ValueColumn[];
    who: readonly TableColumn[];
  }): { lines: Line[]; title: Place | null } {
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
    let group = title === null ? NOBODY : this.groupUnder(title);
    let over = title === null ? null : overRows(title);
    let part = NO_PART;
    for (const [row, sort] of rows) {
      if (sort.is === 'alone' && named.has(row)) {
        group = this.groupUnder(sort);
        over = overRows(sort);
        part = NO_PART;
        this.skip(row, GIVES_NAME);
        continue;
      }
      const own = who.filter(({ index }) => this.cell(row, index) !== undefined);
      if (own.some(({ index }) => this.textOf(row, index) !== this.saidBy(group, index))) {
        group = this.groupOf(group, row, own);
        over = null;
        part = NO_PART;
      }
      if (sort.is === 'alone') {
        const says = own.length > 0 ? null : overRows(sort);
        over = says ?? over;
        this.skip(
          row,
          own.length > 0 ? GIVES_NAME : says === null ? this.whyAlone(sort.text) : SAYS_UNIT,
        );
        if (own.length > 0 || sort.line.isNobody) continue;
        const heading = this.read(sort.text);
        part = { reason: whyNotOnRecord(heading), ltm: heading.key.split(' ').includes('ltm') };
      } else if (sort.is === 'line') {
        if (this.isTotalGroup(group)) this.skip(row, REASONS.totalApart);
        else if (part.reason !== null) this.skip(row, sentence(part.reason));
        else {
          const { heading } = sort;
          const says = part.ltm ? this.read(`LTM ${heading.text}`) : heading;
          lines.push({ row, heading: { ...says, text: heading.text }, group, over });
        }
      }
    }
    return { lines, title: title?.at ?? null };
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
        const heading = this.read(measure === '' ? text : `${text} (${measure})`);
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
    return { is: 'alone', text: line.name, line, at: { row, column } };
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
    const times = new Map<string, number>();
    for (const sort of rows.values())
      if (sort.is === 'alone')
        times.set(headingKey(sort.text), (times.get(headingKey(sort.text)) ?? 0) + 1);
    const could: Named[] = [];
    /** The figures of the rows before the first name. */
    const before = new Set<string>();
    for (const [row, sort] of rows) {
      if (sort.is === 'line') (could.at(-1)?.figures ?? before).add(sort.heading.key);
      if (sort.is !== 'alone') continue;
      if ((times.get(headingKey(sort.text)) ?? 0) > 1 || this.isNobody(sort)) continue;
      could.push({ row, sort, figures: new Set() });
    }
    const title = before.size === 0 ? null : this.titleOver(could);
    // The same figures under one name after another are those of one investment after another.
    const seen = new Set<string>();
    let again = false;
    for (const figures of [...(title === null ? [] : [before]), ...could.map((one) => one.figures)])
      for (const key of figures) {
        again ||= seen.has(key);
        seen.add(key);
      }
    const all = again && (before.size === 0 || title !== null);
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
    const { text, line } = alone;
    if (line.isNobody) return true;
    return line.label === null ? this.namesNobody(text) : !this.isName(alone);
  }

  /** Whether some words over a part of the figures say what that part is, and not whose. */
  private namesNobody(text: string): boolean {
    const heading = this.read(text);
    return (
      PARTS.has(heading.key) || heading.flags.size > 0 || PART_ENDS.test(text) || isLine(heading)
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
export const figureRows = (input: FigureRowsInput): FigureRows | null => new Finder(input).run();
