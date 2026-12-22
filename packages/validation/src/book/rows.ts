import { D } from '@pb/calc';
import type { BookFinding, BookKind, BookParty, BookSheet } from '@pb/contracts';
import { foldAccents, normalizeName } from '../linking.js';
import { isMoney } from './columns.js';
import type { ReadColumn } from './columns.js';
import { currencyNamed } from './currencies.js';
import { datesAmong, headingKey, piecesOf } from './headings.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import type { BookField, BookFieldType } from './kinds.js';
import type { BookCell } from './reading.js';
import type { ColumnUse } from './recognize.js';
import { inSentence, spans } from './say.js';
import { IDENTITY, fieldsOfSections, isHowFar, sectionName } from './sections.js';
import { isSecurity, withoutSecurity } from './securities.js';
import type { AloneRow } from './sections.js';
import { cellAt, mergedRanges, rowAt } from './table.js';
import type { GridTable } from './table.js';
import type { TermLists } from './terms.js';
import { isGap, unitNamed } from './values.js';

/*
 * Which rows of a table are records (decision 0041, D7). Every other row is set aside with its
 * reason: an empty one, a heading over a group, a total, a note, headings printed again. A row
 * that could be either stays a record and says so, because a record left out in silence is the
 * worse mistake.
 */

/** What a heading over a group says of the rows under it. */
export interface SectionFact {
  field: string;
  text: string;
  cell: string;
}

export interface RecordRow {
  /** Zero-based, as the grid holds it. */
  index: number;
  sections: readonly SectionFact[];
  /** Cells left blank under a name that stands for them too, by column index, with where it stands. */
  carried: ReadonlyMap<number, { cell: BookCell; at: string }>;
}

export interface TotalRow {
  index: number;
  label: string;
  /** The records it adds up, by their place in the list. */
  covers: number[];
}

export interface SortedRows {
  records: RecordRow[];
  skipped: BookSheet['skipped'];
  totals: TotalRow[];
  /** Headings over groups that could name anything. */
  unnamed: { row: number; text: string }[];
  findings: BookFinding[];
}

export interface SortInput {
  table: GridTable;
  kind: BookKind;
  columns: readonly ReadColumn[];
  /** Every column of the table, for the ones that are not read. */
  uses: readonly ColumnUse[];
  /** Rows a person left out, as the spreadsheet counts them. */
  leaveOut: ReadonlySet<number>;
  known: (party: BookParty, name: string) => boolean;
  /** What a person said the headings over groups name. */
  answer: string | null;
  context: TermLists;
  /** An amount before it is rounded, or null when the cell holds none. */
  exactOf: (row: number, column: ReadColumn) => string | null;
  /** Every row is a record but a plain total, and a blank cell is blank. */
  plain: boolean;
}

export const REASONS = {
  empty: 'It is empty.',
  repeat: 'It repeats the headings.',
  leftOut: 'You left it out.',
  total: 'It is a total of other rows.',
  silentTotal: 'It adds up the rows above it, without saying so.',
  workedOut: 'It is worked out from other rows.',
  note: 'It is a note, not a row.',
  title: 'It stands over the table.',
  valueAtDate: 'It gives a value at a date, which is no cash flow.',
  counts: 'It counts the rows.',
  notInvested: 'It is cash, another asset or the net assets of the vehicle, and no investment.',
  totalOfAll: 'It adds up the rows with the cash and the other assets listed beside them.',
  howFar:
    'It is a heading over the rows under it, and says how far they are, not what they are of.',
} as const;

const TOTAL =
  /^(?:(?:grand|net|portfolio|overall|fund|group|combined) )?(?:sub ?-? ?)?totals?\b|\b(?:sub ?-? ?)?totals?\s?:?$|^(?:sum|summe|gesamt|insgesamt|zwischensumme|sous-total|totale|totaal)\s?:?$/i;
/** Lines of figures that are worked out from the rows and are no sum of them. */
const WORKED_OUT =
  /^(?:(?:simple |weighted |wtd\.? )?(?:average|avg\.?|mean)|(?:gross |net )?(?:irr|xirr|moic|tvpi|dpi|rvpi)|median|min(?:imum)?|max(?:imum)?|count|check|control|difference|diff|variance|rounding|(?:% |percent |percentage )of (?:the )?(?:total|nav|portfolio|cost|fund|commitments?)|(?:number|no\.?|#) of [a-z -]+)\s?:?$/i;
/** "12 investments", under a list. */
const COUNT_OF_ROWS =
  /^\d{1,5} (?:rows?|records?|items?|entries|names|investments?|companies|company|funds?|managers?|sponsors?|gps?|positions?|holdings?|vehicles?|clients?|deals?|projects?|contacts?|people|persons|transactions?|cash flows?)$/i;
/**
 * What a schedule lists beside its investments: the vehicle's cash, what else it owns or owes, and
 * all of it together. Every word of the line must be one of these, so that a company called "Cash
 * Logistics Group" stays one.
 */
const BESIDE_INVESTMENTS = new Set(
  (
    'cash equivalents equivalent assets asset liabilities liability receivables receivable ' +
    'payables payable nav partners members shareholders capital equity working total net other ' +
    'current restricted accrued prepaid expenses income interest deposits deposit at bank banks on ' +
    'in hand held of and less excess minus plus to from the fund value due money market funds ' +
    'short term investments investment balance balances'
  ).split(' '),
);
const SAYS_SO =
  /\b(?:cash|liabilities|receivables?|payables?|nav|money market|net asset value|working capital|short term investments?|(?:partners|members|shareholders) (?:capital|equity))\b|^(?:(?:total|other|net|current) )*assets\b/;
const KINDS_WITH_OTHERS: ReadonlySet<BookKind> = new Set([
  'holding',
  'commitment',
  'mark',
  'statement',
  'fund_holding',
]);
/** Whether a name is the vehicle's own cash, other assets or net assets. */
function isBesideInvestments(name: string): boolean {
  const words = foldAccents(name)
    .replace(/['\u2019]/g, '')
    .split(/[^a-z\d]+/)
    .filter((word) => word !== '');
  return words.every((word) => BESIDE_INVESTMENTS.has(word)) && SAYS_SO.test(words.join(' '));
}
/** Words of a total's label that name nothing in particular. */
const OF_ALL = new Set(
  (
    'total totals sub subtotal subtotals grand net overall as of at on in for per the portfolio ' +
    'investments holdings positions commitments all companies funds active current direct ' +
    'co-investments primaries cash flows sum combined assets equity cost value nav contributions ' +
    'distributions realized unrealized program'
  )
    .split(' ')
    .map(headingKey),
);
/** The last line of many a ledger: what is still held, put in to work out a return. */
const VALUE_AT_DATE =
  /^(?:(?:ending|closing|residual|terminal|current|final|remaining|unrealized) )?(?:nav|value|fmv|fair value|market value|valuation|net asset value|balance)$/i;
const SET_ASIDE =
  /^(?:[a-z_]+\.)?(?:superseded|void(?:ed)?|cancell?ed|reversed|withdrawn|deleted|rejected|duplicate)$/i;
const STATUS = new Set(
  ['status', 'state', 'record status', 'row status', 'approval status'].map(headingKey),
);
const NOTE =
  /^(?:[*\u2020\u2021]|\(\w{1,2}\)|\[\w{1,2}\]|(?:foot)?notes?\b|n\.b\.|nb\b|source\b|sources\b|disclaimer|confidential|unaudited|prepared\b|printed\b|page \d|as (?:of|at)\b|all (?:amounts|figures|values)\b|(?:amounts|figures|values) (?:are|in)\b|excludes?\b|excluding\b|includes?\b|including\b|see\b)/i;
/** A line that calls itself a note, where every other line is a record. */
const NAMED_NOTE = /^(?:(?:foot)?notes?|sources?|comments?|remarks?)\s*:/i;
const LONGEST_HEADING = 80;

/** Whether a text on a line of its own is a remark rather than a heading. */
export const isNote = (text: string): boolean =>
  NOTE.test(text) ||
  text.length > LONGEST_HEADING ||
  (text.endsWith('.') && text.split(/\s+/).length > 6);

/** What a total's label names, without the words every total has: "Sample Beach I" of "Total Sample Beach I". */
function restOfTotal(label: string): string {
  const words = piecesOf(label.replace(/\bsub ?- ?total/gi, 'subtotal')).map(({ word }) => word);
  for (const { at, length } of datesAmong(words).reverse()) words.splice(at, length);
  return words
    .filter(
      (word) =>
        headingKey(word) !== '' &&
        !OF_ALL.has(headingKey(word)) &&
        currencyNamed(word) === null &&
        unitNamed(word) === null,
    )
    .join(' ');
}

/** Whether a name is the word for a total and names nothing else: "Total", "Portfolio total". */
export const isTotalName = (text: string): boolean =>
  (TOTAL.test(text) && restOfTotal(text) === '') || WORKED_OUT.test(text);

const LONGEST_TEXT = 200;
/** A row on one line, for the list of the rows that are not read. */
export function rowText(row: readonly BookCell[]): string {
  const line = row
    .flatMap(({ kind, text }) => (kind === 'empty' ? [] : [text.trim().replace(/\s+/g, ' ')]))
    .join(' | ');
  return line.length > LONGEST_TEXT ? `${line.slice(0, LONGEST_TEXT - 3)}...` : line;
}

type Amount = ReturnType<typeof D>;
const ZERO: Amount = D('0');

type Sort =
  | { is: 'skip'; reason: string }
  | { is: 'total'; label: string; rest: string; sure: boolean; beside?: true }
  | { is: 'alone'; at: number; text: string }
  | { is: 'record' };

class Sorter {
  private readonly out: SortedRows = {
    records: [],
    skipped: [],
    totals: [],
    unnamed: [],
    findings: [],
  };
  private readonly rows: readonly (readonly BookCell[])[];
  private readonly money: readonly ReadColumn[];
  private readonly identity: readonly ReadColumn[];
  /** Columns that describe a row: a total leaves them blank. */
  private readonly describing: readonly ReadColumn[];
  private readonly status: number | null;
  /** The column of a ledger that says what each line is. */
  private readonly flowType: number | null;
  private readonly isList: boolean;
  /** Rows that a merged cell above holds something for: what looks blank in them is not. */
  private readonly underMerge: ReadonlySet<number>;
  /** The sums of each amount column over the records so far. */
  private readonly sums: Amount[][];
  /** The records each name stands on, for a total that names what it adds up. */
  private readonly byName = new Map<string, number[]>();
  /** Rows of cash and other assets, which a total can have added in, and how many the last total closed. */
  private readonly beside: number[] = [];
  private besideSince = 0;
  /** The column that says which security a row is, beside the companies or among them. */
  private readonly security: number | null;
  private readonly mixed: number | null;
  /** The company of the last row that names one, for the securities on the rows under it. */
  private company: SectionFact | null = null;

  constructor(private readonly input: SortInput) {
    const { table, columns, uses, kind } = input;
    this.rows = table.grid.rows;
    this.money = columns.filter(({ field }) => isMoney(field));
    this.identity = columns.filter(({ field }) => IDENTITY[kind].includes(field.key));
    this.describing = columns.filter(
      ({ field: { type, key } }) =>
        type === 'name' || type === 'term' || type === 'email' || key === 'investmentNumber',
    );
    this.status =
      kind === 'deal'
        ? null
        : (uses.find(({ field, column }) => field === null && STATUS.has(column.heading.key))
            ?.column.index ?? null);
    this.flowType = columns.find(({ field }) => field.key === 'flowType')?.index ?? null;
    this.isList = !BOOK_KIND_SPECS[kind].figures;
    this.underMerge = new Set(
      mergedRanges(table.grid).flatMap(({ top, bottom }) => range(top + 1, bottom + 1)),
    );
    this.sums = this.money.map(() => [ZERO]);
    const at = (part: ColumnUse['part']): number | null =>
      uses.find((use) => use.part === part)?.column.index ?? null;
    this.security = at('own');
    this.mixed = at('mixed');
  }

  private cell(row: number, column: number): BookCell | undefined {
    const cell = this.rows[row]?.[column];
    return cell === undefined || cell.kind === 'empty' ? undefined : cell;
  }
  private textOf(row: number, column: number): string {
    return this.cell(row, column)?.text.trim().replace(/\s+/g, ' ') ?? '';
  }
  private says(row: number, { index }: Pick<ReadColumn, 'index'>): boolean {
    const cell = this.cell(row, index);
    return cell !== undefined && !(cell.kind === 'text' && isGap(cell.text));
  }
  private filled(row: number): number[] {
    return (this.rows[row] ?? []).flatMap(({ kind }, column) => (kind === 'empty' ? [] : [column]));
  }
  private skip(row: number, reason: string): void {
    const text = rowText(this.rows[row] ?? []);
    this.out.skipped.push({ row: rowAt(this.input.table, row), reason, text });
  }

  /** What a row is by itself. */
  private sortOf(row: number): Sort {
    const { table, leaveOut } = this.input;
    const filled = this.filled(row);
    const [first] = filled;
    if (first === undefined) return { is: 'skip', reason: REASONS.empty };
    if (leaveOut.has(row + 1)) return { is: 'skip', reason: REASONS.leftOut };
    if (table.repeats.has(row)) return { is: 'skip', reason: REASONS.repeat };
    const status = this.status === null ? undefined : this.cell(row, this.status)?.text.trim();
    if (status !== undefined && SET_ASIDE.test(status))
      return { is: 'skip', reason: `Its status is "${status}".` };
    if (this.flowType !== null && VALUE_AT_DATE.test(this.textOf(row, this.flowType)))
      return { is: 'skip', reason: REASONS.valueAtDate };
    const label = filled.find((column) => this.cell(row, column)?.kind === 'text');
    if (label === undefined) return { is: 'record' };
    const text = this.textOf(row, label);
    if (this.input.plain) {
      if (filled.length === 1 && NAMED_NOTE.test(text)) return { is: 'skip', reason: REASONS.note };
      return TOTAL.test(text) && restOfTotal(text) === ''
        ? { is: 'total', label: text, rest: '', sure: true }
        : { is: 'record' };
    }
    if (filled.length === 1 && COUNT_OF_ROWS.test(text))
      return { is: 'skip', reason: REASONS.counts };
    if (this.isBeside(row))
      return TOTAL.test(text)
        ? { is: 'total', label: text, rest: '', sure: true, beside: true }
        : { is: 'skip', reason: REASONS.notInvested };
    const total = this.totalOf(row, label, text) ?? this.totalInside(row, label);
    if (total !== null) return total;
    return filled.length === 1 && !this.underMerge.has(row)
      ? { is: 'alone', at: label, text }
      : { is: 'record' };
  }

  /** Whether a row of a schedule is the vehicle's own cash or other assets, with nothing said of it as of a company. */
  private isBeside(row: number): boolean {
    if (!KINDS_WITH_OTHERS.has(this.input.kind)) return false;
    const named = this.identity.filter(
      (column) => column.field.type === 'name' && this.says(row, column),
    );
    const others = this.describing.filter(
      ({ field: { key } }) => key !== 'vehicle' && key !== 'client' && key !== 'investmentNumber',
    );
    return (
      named.length > 0 &&
      [...named, ...others].every(
        ({ index }) =>
          this.cell(row, index) === undefined || isBesideInvestments(this.textOf(row, index)),
      )
    );
  }

  /** A row whose vehicle or date comes first, with the word "Total" where the name would be. */
  private totalInside(row: number, first: number): Sort | null {
    for (const { index } of this.describing) {
      const text = index === first ? '' : this.textOf(row, index);
      if (text === '' || !TOTAL.test(text) || restOfTotal(text) !== '') continue;
      return this.totalOf(row, index, text);
    }
    return null;
  }

  /** A row whose first words are a total's or an average's, or null. */
  private totalOf(row: number, at: number, text: string): Sort | null {
    const beside = this.describing.filter(
      (column) => column.index !== at && this.says(row, column),
    );
    if (WORKED_OUT.test(text) && beside.length === 0)
      return { is: 'skip', reason: REASONS.workedOut };
    if (!TOTAL.test(text)) return null;
    const rest = restOfTotal(text);
    if (rest === '') {
      // "Total" with the vehicle in its own column is the total of that vehicle.
      const named = beside.map(({ index }) => this.cell(row, index)?.text ?? '').join(' ');
      return { is: 'total', label: text, rest: named, sure: true };
    }
    if (beside.length > 0 || this.isList) return null;
    return { is: 'total', label: text, rest, sure: false };
  }

  run(): SortedRows {
    const { table } = this.input;
    for (let row = table.top; row < table.headerTop; row += 1)
      this.skip(row, this.filled(row).length === 0 ? REASONS.empty : REASONS.title);
    const sorts: { row: number; sort: Sort }[] = [];
    for (let row = table.header + 1; row < table.end; row += 1)
      sorts.push({ row, sort: this.sortOf(row) });
    const sections = this.sectionsOf(sorts);
    const carried = this.carriedDown(sorts, sections);

    let open: SectionFact[] = [];
    let opened = false;
    let since = 0;
    for (const { row, sort } of sorts) {
      if (sort.is === 'skip') {
        this.skip(row, sort.reason);
        if (sort.reason === REASONS.notInvested) this.beside.push(row);
        // The securities under a company are its own when the row of the company is left out.
        if (sort.reason === REASONS.leftOut) this.headingsOver(row, open);
        continue;
      }
      if (sort.is === 'total' && this.takeTotal(row, sort, since)) {
        this.company = null;
        this.besideSince = this.beside.length;
        const named = open.findIndex(
          ({ text }) => normalizeName(text) === normalizeName(sort.rest),
        );
        // What a total closes is over: its own section and the ones inside it.
        if (named >= 0) open = open.slice(0, named);
        else if (sort.rest === '') open = open.slice(0, -1);
        since = this.out.records.length;
        opened = false;
        continue;
      }
      const section = sections.get(row);
      if (section !== undefined) {
        this.skip(row, section.reason);
        if (section.fact !== null) open = nested(open, section.fact, opened);
        else if (section.reason !== REASONS.note && section.reason !== REASONS.howFar)
          this.out.unnamed.push({ row: rowAt(table, row), text: section.text });
        if (section.reason !== REASONS.note) {
          this.company = null;
          since = this.out.records.length;
          opened = true;
        }
        continue;
      }
      opened = false;
      if (!this.input.plain && this.isSilentTotal(row, since)) {
        this.skip(row, REASONS.silentTotal);
        this.out.totals.push({ index: row, label: '', covers: this.silentCover(row, since) });
        since = this.out.records.length;
        continue;
      }
      this.keep(row, this.headingsOver(row, open), carried.get(row) ?? NOTHING_CARRIED);
    }
    return this.out;
  }

  /** The headings over a row, with the company of a security that stands under a row of it. */
  private headingsOver(row: number, open: readonly SectionFact[]): readonly SectionFact[] {
    if (this.mixed === null) return open;
    const text = this.textOf(row, this.mixed);
    if (isSecurity(text)) {
      const { company } = this;
      return company === null
        ? open
        : [...open.filter(({ field }) => field !== 'company'), company];
    }
    const cell = cellAt(this.input.table, row, this.mixed);
    const name = withoutSecurity(text)?.name ?? text;
    this.company = text === '' ? null : { field: 'company', text: name, cell };
    return open;
  }

  private keep(row: number, sections: readonly SectionFact[], carried: RecordRow['carried']): void {
    const place = this.out.records.length;
    this.out.records.push({ index: row, sections, carried });
    this.money.forEach((column, i) => {
      const sums = this.sums[i] ?? [];
      const exact = this.input.exactOf(row, column);
      const before = sums[place] ?? ZERO;
      sums.push(exact === null ? before : before.plus(exact));
    });
    const names = new Set(sections.map(({ text }) => normalizeName(text)));
    for (const { index } of this.describing) {
      const text = this.cell(row, index)?.text ?? carried.get(index)?.cell.text;
      if (text !== undefined) names.add(normalizeName(text));
    }
    for (const name of names) {
      const places = this.byName.get(name);
      if (places === undefined) this.byName.set(name, [place]);
      else places.push(place);
    }
  }

  /* ---- Totals ---- */

  /** Whether a row's amounts are the sums over some records, given column by column. */
  private addsUp(row: number, sumOf: (column: number) => Amount): boolean {
    let compared = false;
    for (const [i, column] of this.money.entries()) {
      const stated = this.input.exactOf(row, column);
      if (stated === null) continue;
      if (!D(stated).eq(sumOf(i))) return false;
      compared = true;
    }
    return compared;
  }
  private readonly between =
    (from: number, to: number) =>
    (column: number): Amount => {
      const sums = this.sums[column] ?? [];
      return (sums[to] ?? ZERO).minus(sums[from] ?? ZERO);
    };
  private readonly over =
    (places: readonly number[]) =>
    (column: number): Amount =>
      places.reduce((sum, place) => sum.plus(this.between(place, place + 1)(column)), ZERO);

  /** The sums over some records and the cash and other assets listed with them. */
  private readonly withBeside =
    (from: number, to: number, besideFrom: number) =>
    (column: number): Amount => {
      const { money, beside } = this;
      const read = money[column];
      return beside.slice(besideFrom).reduce((sum, row) => {
        const exact = read === undefined ? null : this.input.exactOf(row, read);
        return exact === null ? sum : sum.plus(exact);
      }, this.between(from, to)(column));
    };

  /** Files a total with the records it adds up; false when the row turns out to be a record. */
  private takeTotal(
    row: number,
    { label, rest, sure, beside }: Extract<Sort, { is: 'total' }>,
    since: number,
  ): boolean {
    const count = this.out.records.length;
    const named = rest === '' ? undefined : this.byName.get(normalizeName(rest));
    const covers: (() => number[])[] = [];
    if (named !== undefined && this.addsUp(row, this.over(named))) covers.push(() => named);
    if (this.addsUp(row, this.between(since, count))) covers.push(() => range(since, count));
    if (this.addsUp(row, this.between(0, count))) covers.push(() => range(0, count));
    const [exact] = covers;
    if (exact === undefined) {
      const withOthers =
        this.addsUp(row, this.withBeside(since, count, this.besideSince)) ||
        this.addsUp(row, this.withBeside(0, count, 0));
      if (withOthers || beside === true) {
        this.skip(row, withOthers ? REASONS.totalOfAll : REASONS.notInvested);
        return true;
      }
    }
    if (exact === undefined && !sure && named === undefined && !this.isKnownName(rest)) {
      const at = this.filled(row)[0] ?? 0;
      this.out.findings.push({
        code: 'maybe_total',
        severity: 'warning',
        message: `"${label}" starts like a total and adds up no rows above it, so it is read as a name. Leave the row out if it is a total.`,
        field: null,
        cell: cellAt(this.input.table, row, at),
      });
      return false;
    }
    this.skip(row, REASONS.total);
    // One that agrees with nothing is compared with what its words say it adds up.
    const all = /\b(?:grand|overall|portfolio)\b/i.test(label) || (since === count && since > 0);
    const places = exact?.() ?? named ?? (all ? range(0, count) : range(since, count));
    this.out.totals.push({ index: row, label, covers: places });
    return true;
  }

  /** Whether what a total names is a record's name anywhere in the file. */
  private isKnownName(name: string): boolean {
    const { known } = this.input;
    return (['vehicle', 'client', 'sponsor', 'fund'] as const).some((party) => known(party, name));
  }

  /** Whether a row holds amounts, no word of what they are, and exactly the sum of rows above it. */
  private isSilentTotal(row: number, since: number): boolean {
    if (this.identity.length === 0 && this.describing.length === 0) return false;
    const { columns } = this.input;
    // A multiple or a return beside the sums is worked out like them.
    const other = columns.some(
      (column) =>
        !isMoney(column.field) && !BESIDE_SUMS.has(column.field.type) && this.says(row, column),
    );
    return !other && this.silentCover(row, since).length > 1;
  }
  private silentCover(row: number, since: number): number[] {
    const count = this.out.records.length;
    for (const from of [since, 0])
      if (count - from > 1 && this.addsUp(row, this.between(from, count)))
        return range(from, count);
    return [];
  }

  /* ---- Names alone over a group ---- */

  /** What each line that holds one text is: a heading over the rows under it, or a note. */
  private sectionsOf(
    sorts: readonly { row: number; sort: Sort }[],
  ): Map<number, { text: string; reason: string; fact: SectionFact | null }> {
    const { table, kind, columns } = this.input;
    const lastHeaded = Math.max(
      ...table.columns.flatMap(({ index, heading }) => (heading.text === '' ? [] : [index])),
    );
    const wide = new Set(
      mergedRanges(table.grid).flatMap(({ top, left, right }) => (right > left ? [top] : [])),
    );
    const headings: AloneRow[] = [];
    const found = new Map<number, { text: string; reason: string; fact: SectionFact | null }>();
    /** The first record under a line, or null when no record comes before the end or a total. */
    let next: number | null = null;
    for (const { row, sort } of [...sorts].reverse()) {
      if (sort.is === 'record') next = row;
      else if (sort.is === 'total') next = null;
      if (sort.is !== 'alone') continue;
      const { at, text } = sort;
      const cell = cellAt(table, row, at);
      if (next === null || at > lastHeaded || isNote(text)) {
        if (this.isNameOfList(at) && !isNote(text)) next = row;
        else found.set(row, { text, reason: REASONS.note, fact: null });
        continue;
      }
      if (this.isNameOfList(at) && !wide.has(row)) {
        next = row;
        continue;
      }
      const name = this.identity[0];
      const under = name === undefined ? '' : (this.cell(next, name.index)?.text ?? '');
      headings.unshift({ index: row, text, cell, under });
    }
    const gives = (field: string): boolean =>
      columns.some(({ field: { key }, index }) => key === field && index !== this.mixed);
    const fields = fieldsOfSections(headings, { ...this.input, gives });
    headings.forEach(({ index, text, cell }, i) => {
      const field = fields[i] ?? null;
      const label = field === null ? undefined : bookField(kind, field)?.label;
      const unknown = isHowFar(sectionName(text))
        ? REASONS.howFar
        : 'It is a heading over the rows under it, and what it names is not known.';
      found.set(index, {
        text: sectionName(text),
        reason:
          label === undefined
            ? unknown
            : `It is the heading of the rows under it, and gives their ${inSentence(label)}.`,
        fact: field === null ? null : { field, text: sectionName(text), cell },
      });
    });
    this.sayOnlyNames(sorts, found);
    return found;
  }

  /** Whether a name alone is all a row of this kind needs, and stands where the names do. */
  private isNameOfList(at: number): boolean {
    const { fields, oneOf } = BOOK_KIND_SPECS[this.input.kind];
    const required = fields.filter((field) => field.required === true);
    return (
      this.isList &&
      oneOf === undefined &&
      required.length === 1 &&
      this.input.columns.some(({ index, field }) => index === at && field === required[0])
    );
  }

  /** In a list of names a line with only a name is a record, and might have been meant as a heading. */
  private sayOnlyNames(
    sorts: readonly { row: number; sort: Sort }[],
    sections: ReadonlyMap<number, unknown>,
  ): void {
    if (this.input.columns.length < 2) return;
    const alone = sorts.filter(({ row, sort }) => sort.is === 'alone' && !sections.has(row));
    if (alone.length * 2 > sorts.length) return;
    for (const { row, sort } of alone) {
      if (sort.is !== 'alone') continue;
      this.out.findings.push({
        code: 'only_name',
        severity: 'warning',
        message: `Row ${rowAt(this.input.table, row)} holds only the name "${sort.text}", so it is read as a record. Leave it out if it is the heading of a group.`,
        field: null,
        cell: cellAt(this.input.table, row, sort.at),
      });
    }
  }

  /* ---- Names given once for several rows ---- */

  /** The blank cells a name above stands for, by row. */
  private carriedDown(
    sorts: readonly { row: number; sort: Sort }[],
    sections: ReadonlyMap<number, unknown>,
  ): Map<number, Map<number, { cell: BookCell; at: string }>> {
    const carried = new Map<number, Map<number, { cell: BookCell; at: string }>>();
    const put = (row: number, column: number, from: number): void => {
      const cell = this.cell(from, column);
      if (cell === undefined || this.cell(row, column) !== undefined) return;
      const here = carried.get(row) ?? new Map<number, { cell: BookCell; at: string }>();
      here.set(column, { cell, at: cellAt(this.input.table, from, column) });
      carried.set(row, here);
    };
    const records = new Set(
      sorts.flatMap(({ row, sort }) =>
        sort.is === 'record' || (sort.is === 'alone' && !sections.has(row)) ? [row] : [],
      ),
    );
    this.carryMerged(records, put);
    if (this.input.plain) return carried;

    const names = this.input.columns.filter(
      ({ field }) => !isMoney(field) && (field.type === 'name' || field.required === true),
    );
    const isFilled = (row: number, { index }: ReadColumn): boolean =>
      this.cell(row, index) !== undefined || carried.get(row)?.has(index) === true;
    const securities = this.carrySecurities(sorts, records, names, isFilled, put);
    const rows = sorts.flatMap(({ row }) =>
      records.has(row) && !securities.has(row) ? [row] : [],
    );
    for (const column of names) {
      const how = this.isWrittenOnce(column, rows, isFilled);
      if (how === null) continue;
      let from: number | null = null;
      const under: number[] = [];
      for (const { row, sort } of sorts) {
        if (records.has(row)) {
          if (this.cell(row, column.index) !== undefined) from = row;
          else if (from !== null) {
            put(row, column.index, from);
            under.push(rowAt(this.input.table, row));
          }
        } else if (sort.is !== 'skip') from = null;
      }
      if (under.length === 0) continue;
      const once = `Column ${column.letter} gives a ${inSentence(column.field.label)} once over the rows it is for:`;
      const blanks =
        under.length === 1
          ? `the blank cell in row ${spans(under)} is read as the one above it`
          : `the blank cells in rows ${spans(under)} are read as the ones above them`;
      this.out.findings.push({
        code: 'carried_down',
        severity: how === 'mostly' ? 'note' : 'warning',
        message:
          how === 'mostly'
            ? `${once} a blank cell is read as the one above it.`
            : `${once} ${blanks}. Check that this is right.`,
        field: column.field.key,
        cell: null,
      });
    }
    return carried;
  }

  /** The rows of further securities of a company, which leave blank what its first row says. */
  private carrySecurities(
    sorts: readonly { row: number; sort: Sort }[],
    records: ReadonlySet<number>,
    names: readonly ReadColumn[],
    isFilled: (row: number, column: ReadColumn) => boolean,
    put: (row: number, column: number, from: number) => void,
  ): ReadonlySet<number> {
    const { security } = this;
    const company = names.find(({ field }) => field.key === 'company');
    const under = new Set<number>();
    if (security === null || company === undefined) return under;
    let from: number | null = null;
    let blank = 0;
    for (const { row, sort } of sorts) {
      if (!records.has(row)) {
        if (sort.is !== 'skip') from = null;
      } else if (this.cell(row, company.index) !== undefined) from = row;
      else if (from !== null && this.says(row, { index: security })) {
        if (!isFilled(row, company)) blank += 1;
        for (const { index } of names) put(row, index, from);
        under.add(row);
      }
    }
    if (blank > 0)
      this.out.findings.push({
        code: 'carried_down',
        severity: 'note',
        message: `Column ${company.letter} gives a company once over its securities: a blank cell is read as the one above it.`,
        field: 'company',
        cell: null,
      });
    return under;
  }

  /** Whether a field names what a row is of, or the day it is of. */
  private tellsRowsApart({ key, type }: BookField): boolean {
    const isDay = type === 'date' || type === 'quarter_end';
    return IDENTITY[this.input.kind].includes(key) || (isDay && !PASSING_DATES.has(key));
  }

  /** A merged cell holds its words once for all its rows. A figure is not repeated: it may be for them all. */
  private carryMerged(
    records: ReadonlySet<number>,
    put: (row: number, column: number, from: number) => void,
  ): void {
    for (const { top, bottom, left } of mergedRanges(this.input.table.grid)) {
      const under = range(top + 1, bottom + 1).filter((row) => records.has(row));
      if (under.length === 0 || !records.has(top)) continue;
      const column = this.input.columns.find(({ index }) => index === left);
      if (column === undefined) continue;
      if (!FIGURES.has(column.field.type)) {
        for (const row of under) put(row, left, top);
        continue;
      }
      if (!this.says(top, column)) continue;
      const cell = cellAt(this.input.table, top, left);
      this.out.findings.push({
        code: 'merged_figure',
        severity: 'warning',
        message: `Cell ${cell} is merged over rows ${top + 1} to ${bottom + 1}, so its figure may be for all of them. It is read for row ${top + 1} only.`,
        field: column.field.key,
        cell,
      });
    }
  }

  /**
   * Whether a column names each group once, over its rows: the names or the days that tell the
   * rows apart are filled on every row and stand to its right, at least half of it is blank, and
   * no two rows in turn repeat a name. A blank among the facts of a row is a gap of that row. In a
   * list without figures one blank is enough under a name that comes first and that no row can do
   * without: a firm over two of its people. Money is never put under a name on so little.
   */
  private isWrittenOnce(
    column: ReadColumn,
    rows: readonly number[],
    isFilled: (row: number, column: ReadColumn) => boolean,
  ): 'mostly' | 'seldom' | null {
    const tell = this.input.columns.filter(
      (other) =>
        other !== column &&
        this.tellsRowsApart(other.field) &&
        rows.every((row) => isFilled(row, other)),
    );
    if (tell.length === 0 || tell.some(({ index }) => index < column.index)) return null;
    if (this.cell(rows[0] ?? -1, column.index) === undefined) return null;
    let blank = 0;
    let before: string | null = null;
    for (const row of rows) {
      const text = this.cell(row, column.index)?.text ?? null;
      if (text === null) blank += 1;
      else if (text === before) return null;
      before = text;
    }
    if (blank * 2 >= rows.length) return 'mostly';
    const { columns, kind } = this.input;
    const comesFirst = columns.every(({ index }) => index >= column.index);
    const { type, required } = column.field;
    const isNeeded = comesFirst && type === 'name' && required === true;
    return isNeeded && !BOOK_KIND_SPECS[kind].figures ? 'seldom' : null;
  }
}

/** Dates that go with a row, not with what it is of. */
const PASSING_DATES = new Set(['entryDate', 'exitDate', 'commitmentDate', 'finalCloseDate']);
const FIGURES: ReadonlySet<BookFieldType> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'count',
]);
const BESIDE_SUMS: ReadonlySet<BookFieldType> = new Set(['currency', 'percent', 'multiple']);
const NOTHING_CARRIED: RecordRow['carried'] = new Map();
const range = (from: number, to: number): number[] =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** What a ledger is of: a heading of the one ends a heading of the other. */
const isInvestment = (field: string): boolean => field === 'company' || field === 'fund';

/**
 * The headings in force once one more is read. One of a field already in force takes its place
 * and ends the ones inside it; one right under another goes inside it.
 */
function nested(open: readonly SectionFact[], next: SectionFact, inside: boolean): SectionFact[] {
  const at = open.findIndex(
    ({ field }) =>
      field === next.field || (!inside && isInvestment(field) && isInvestment(next.field)),
  );
  return [...(at < 0 ? open : open.slice(0, at)), next];
}

/** Sorts the rows of a table into records and the rows that are none, each with its reason. */
export const sortRows = (input: SortInput): SortedRows => new Sorter(input).run();
