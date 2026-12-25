import { D, dateWords } from '@pb/calc';
import type { BookFinding, BookKind, BookParty, BookSheet } from '@pb/contracts';
import { foldAccents, normalizeName } from '../linking.js';
import { cellsUnder, columnWords, isMoney } from './columns.js';
import type { ReadColumn } from './columns.js';
import { currencyNamed, currencyOfCell, isSameCurrency } from './currencies.js';
import { datesAmong, headingKey, onlyDay, piecesOf, readHeading } from './headings.js';
import { howFarBy, isLineOfGap } from './how-far.js';
import type { Unplaced, Verdict } from './how-far.js';
import { isOfSale, saysHowLikely } from './how-likely.js';
import { canBeProposed, saysHowFar } from './in-pipeline.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import type { BookField, BookFieldType } from './kinds.js';
import { addsUpThoseOver, namesPayment } from './flow-words.js';
import { FlowSums, givesValueNow, isValueNow, ledgerLineOf } from './ledger-lines.js';
import type { Flows } from './ledger-lines.js';
import { AS_OF_KEY, fieldOfLabel, isLabel, pairInside } from './labels.js';
import type { LabelledText } from './labels.js';
import { isMeasured, lineOver } from './line-over.js';
import type { LineOver } from './line-over.js';
import { countOfList, goesOn, partOfList } from './list-lines.js';
import { isTotalOfList } from './list-totals.js';
import { measureOf, unmarked } from './measures.js';
import type { Measure } from './measures.js';
import { namedTotals } from './named-totals.js';
import type { NamedLine } from './named-totals.js';
import { isNameAlone } from './names-in-title.js';
import { outlineRows } from './outline.js';
import type { Outline, OutlineLine } from './outline.js';
import { underProspects } from './no-client.js';
import type { NoClient } from './no-client.js';
import { isTotal } from './no-name.js';
import { isLastFirst, severalPeople } from './main-contact.js';
import { isCalledAsCurrency, rowOfNobody } from './no-names.js';
import { runsVehicles } from './own-firm.js';
import {
  NO_PAYMENT,
  askLastAmount,
  isBroughtForward,
  isSigned,
  valueAtTheEnd,
} from './no-payment.js';
import { NO_RECORD } from './not-made-sheet.js';
import { ONCE_MADE, makingOf } from './not-made.js';
import { groupsTold, placesInState, runOver, stateIn, totalsBeside } from './part-totals.js';
import { firmsFromAbove } from './people.js';
import { NOT_ON_RECORD, isOfPlans, isPlanned, planOf } from './plan-words.js';
import { isOwnTotal } from './position-totals.js';
import { namesInTitle } from './sheet-facts.js';
import type { BookCell } from './reading.js';
import type { ColumnUse } from './recognize.js';
import { counted, inSentence, listed, say, spans } from './say.js';
import { DAY_OF, IDENTITY, isOfSums, whatSectionsGive } from './sections.js';
import { isSecurity, withoutSecurity } from './securities.js';
import type { AloneRow, SectionGives } from './sections.js';
import { sumsBySign } from './sign-totals.js';
import type { LedgerLine } from './sign-totals.js';
import { sumsWithoutWords } from './sums-without-words.js';
import { cellAt, mergedRanges, rowAt, rowsUnder } from './table.js';
import type { GridTable, SaidOver, TableColumn } from './table.js';
import { listQuestion, termKey, termOf, valueNamed, wordsOfList } from './terms.js';
import type { TermLists, TermWords } from './terms.js';
import { isHowFar } from './title-words.js';
import { currencyAsName, isSaidOfSum, meansAll } from './total-names.js';
import { roundingOf } from './totals.js';
import { underTotal } from './under-total.js';
import { besideLast } from './unknown-heading.js';
import type { OverRows } from './unknown-heading.js';
import { dateParts, dayInYear, isGap, numberParts, unitNamed } from './values.js';
import type { Unit, UpTo } from './values.js';
import { datesOf, sayYears } from './years.js';
import type { DayStop, YearsOpen } from './years.js';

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
  currency: SaidOver<string> | null;
  unit: SaidOver<Unit> | null;
  /** Cells left blank under a name that stands for them too, by column index, with where it stands. */
  carried: ReadonlyMap<number, { cell: BookCell; at: string }>;
}

export interface TotalRow {
  index: number;
  label: string;
  /** The records it adds up, by their place in the list. */
  covers: number[];
  /** Stated without the minus its records have, as the total of a ledger's calls often is. */
  turned?: boolean;
}

export interface SortedRows {
  records: RecordRow[];
  skipped: BookSheet['skipped'];
  /** The skipped rows that are records all the same, for the sums of the sheet. */
  leftOut: RecordRow[];
  totals: TotalRow[];
  /** Headings over groups that could name anything. */
  unnamed: { row: number; text: string }[];
  /** The cells of the titles that are the headings of the first rows, as later groups have theirs. */
  titles: string[];
  /** The cell of a title that says what the first rows alone are in, as the next block has its own. */
  ofFirst: string[];
  /** Quarters and days alone over groups whose year nothing gives. */
  open: YearsOpen | null;
  /** The column headed as the companies' whose names are the vehicles that hold each. */
  turned: ReadColumn | null;
  /** Rows whose status does not tell whether they were made, by their place on the sheet. */
  unplaced: Map<number, Unplaced>;
  /** The columns of a status by which some rows were left out. */
  weighed: Set<TableColumn>;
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
  /** Whether the sheet of the file that lists a party has the name. */
  isListed?: (party: BookParty, name: string) => boolean;
  /** What a person said the headings over groups name. */
  answer: string | null;
  /** What a person said of the rows whose status does not tell whether they were made. */
  standing?: string | null;
  /** The day that a quarter without its year is counted back from. */
  upTo: UpTo | null;
  /** The day the headings or the titles give the figures. */
  day: string | null;
  today?: string | undefined;
  context: TermLists;
  fileName?: string;
  /** An amount before it is rounded, or null when the cell holds none. */
  exactOf: (row: number, column: ReadColumn) => string | null;
  /** Every row is a record but a plain total, and a blank cell is blank. */
  plain: boolean;
  /** Rows of a day that has not come, zero-based, with the reason of each. */
  ahead?: ReadonlyMap<number, string> | undefined;
}

export const REASONS = {
  empty: 'It is empty.',
  repeat: 'It repeats the headings.',
  leftOut: 'You left it out.',
  total: 'It is a total of other rows.',
  totalApart: 'It is a total of other rows, and is not compared with them here.',
  silentTotal: 'It adds up the rows above it, without saying so.',
  workedOut: 'It is worked out from other rows.',
  note: 'It is a note, not a row.',
  open: 'It is not filled in yet: it gives no date and no figure.',
  noRate: 'It is not filled in yet: it gives no rate.',
  hints: 'It says how to fill in the columns.',
  title: 'It stands over the table.',
  valueAtDate: 'It gives a value at a date, which is no cash flow.',
  commitment: 'It gives a commitment, which is no cash flow.',
  counts: 'It counts the rows.',
  notInvested: 'It is cash, another asset or the net assets of the vehicle, and no investment.',
  totalOfAll: 'It adds up the rows with the cash and the other assets listed beside them.',
  totalWithOthers: 'It adds up the rows with the ones beside them that are left out.',
  howFar:
    'It is a heading over the rows under it, and says how far they are, not what they are of.',
  when: 'It is a heading over the rows under it, and says when they are of.',
  noDay:
    'It is a heading over the rows under it, and says when they are of in words that are no date.',
  unitOver: 'It is a heading over the rows under it, and says what unit their amounts are in.',
  nobody: 'It is a heading over the rows under it, and says what they are, not whose.',
  notKnown: 'It is a heading over the rows under it, and what it names is not known.',
  plannedOver: 'It is a heading over the rows under it, and says that they are planned.',
  planned: 'It is planned or expected, and not on record.',
  otherCaseOver:
    'It is a heading over the rows under it, and says that they are of another case than the base case.',
  otherCase: 'It is of another case, and only the base case is kept.',
  sumsOver:
    'It is a heading over the rows under it, and says that they add up the others in another way.',
  sums: 'It adds up other rows in another way, as the heading over it says.',
  figure: 'It gives a figure on a line of its own, which is not read.',
  noRows: 'It is a group without any rows, and its figures are nil.',
} as const;

const givesTheir = (what: string): string =>
  `It is the heading of the rows under it, and gives their ${what}.`;
const isPartOf = (row: number): string =>
  `It is a part of the position on row ${row}, which has it added up already.`;
const addsUpRows = (rows: readonly number[], amounts: string): string =>
  rows.length === 1
    ? `It gives what row ${spans(rows)} does in ${amounts}, so it is read as a total of it.`
    : `It adds up rows ${spans(rows)} in ${amounts}, so it is read as their total.`;

/** Why a line of a ledger is no flow. */
const NO_FLOW = {
  value: REASONS.valueAtDate,
  net: REASONS.workedOut,
  commitment: REASONS.commitment,
} as const;

const TOTAL =
  /^(?:(?:grand|net|portfolio|overall|fund|group|combined) )?(?:sub ?-? ?)?totals?\b|\b(?:sub ?-? ?)?totals?\s?:?$|^(?:sum|summe|gesamt|insgesamt|zwischensumme|sous-total|totale|totaal)\s?:?$/i;
/** Lines of figures that are worked out from the rows and are no sum of them. */
const WORKED_OUT =
  /^(?:(?:simple |weighted |wtd\.? )?(?:average|avg\.?|mean)|(?:(?:gross|net|pooled|since inception) )?(?:irr|xirr|moic|tvpi|dpi|rvpi|multiple(?: of (?:cost|money|invested capital))?|money multiple)|median|min(?:imum)?|max(?:imum)?|count|check|control|difference|diff|variance|rounding|(?:% |percent |percentage )of (?:the )?(?:total|nav|portfolio|cost|fund|commitments?)|(?:number|no\.?|#) of [a-z -]+)\s?:?$/i;
/** What a template says under a heading: whether the column is needed, or how to write in it. */
const HINT =
  /^\(?(?:required|optional|mandatory|needed|not required|if (?:any|known|applicable|available)|(?:free )?text|string|number|numeric|integer|decimal|date|currency|percent|percentage|multiple|amount|yes ?\/ ?no|true ?\/ ?false|y ?\/ ?n|(?:choose |pick )?from (?:the )?list|see (?:the )?lists?|list|yyyy-mm-dd|dd\/mm\/yyyy|mm\/dd\/yyyy|0(?:\.0{1,4})?[%x]|#,##0(?:\.0{1,4})?)\)?$/i;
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
  /^(?:[a-z_]+\.)?(?:superseded|void(?:ed)?|cancell?ed|reversed|withdrawn|deleted|rejected|duplicate|declined|turned down|not approved|abgelehnt)(?:$|\s*[(,;:-])/i;
/** What a committee decided says it too (D51): what it declined was never committed. */
const STATUS = new Set(
  (
    'status|state|record status|row status|approval status|decision|ic decision|final decision|' +
    'our decision|committee decision|investment committee decision|outcome|ic outcome|result|' +
    'ic result|ic status|approval|ic approval|vote|ic vote|entscheidung|beschluss'
  )
    .split('|')
    .map(headingKey),
);
/**
 * A proposal that the committee still has was not made either (D51). Only what is decided says so:
 * an investment whose status is "Open" is one we hold.
 */
const DECISION = new Set(
  (
    'decision|ic decision|final decision|our decision|committee decision|' +
    'investment committee decision|ic approval|vote|ic vote|entscheidung|beschluss'
  )
    .split('|')
    .map(headingKey),
);
const UNDECIDED =
  /^(?:open|pending|tb[acd]|to be (?:decided|confirmed|discussed)|undecided|not (?:yet )?decided|(?:under|in) review|deferred|postponed|on hold|offen|ausstehend|vertagt|en attente)$/i;
/**
 * Whether a column gives the status of each row. One that a person left out says nothing, and a
 * decision that is kept as the note still says what was declined.
 */
const isStatus = ({ field, column: { heading }, strength }: ColumnUse): boolean =>
  (field === null || field === 'note') &&
  strength !== 'given' &&
  (STATUS.has(heading.key) || saysHowFar(heading) || saysHowLikely(heading));
const statusIs = (
  { heading }: Pick<TableColumn, 'heading'>,
  status: string,
  cell: string | null = null,
): string =>
  `Its ${inSentence(heading.text.replace(/^(?:our|the) /i, ''))}${cell === null ? '' : ` in ${cell}`} is "${status}".`;
/** Whether a column that is not read says of some rows that they are left out: by a status, or as planned. */
const saysWhichRows = (use: ColumnUse): boolean =>
  use.field === null && (use.planned !== undefined || isStatus(use));
/**
 * The columns of a table that was put together from a sheet: the ones that are read, and the ones
 * that say which rows are not. Why any other is not read is said of the sheet's own columns.
 */
export const columnsRead = (columns: readonly ColumnUse[]): ColumnUse[] =>
  columns.flatMap((use) => {
    if (use.field !== null) return [use];
    return saysWhichRows(use) ? [{ ...use, isSaid: true }] : [];
  });
const NOTE =
  /^(?:[*\u2020\u2021]|\(\w{1,2}\)|\[\w{1,2}\]|(?:foot)?notes?\b|n\.b\.|nb\b|source\b|sources\b|disclaimer|confidential|unaudited|prepared\b|printed\b|page \d|as (?:of|at)\b|all (?:amounts|figures|values)\b|(?:amounts|figures|values) (?:are|in)\b|excludes?\b|excluding\b|includes?\b|including\b|see\b)/i;
/** A line that calls itself a note, where every other line is a record. */
const NAMED_NOTE = /^(?:(?:foot)?notes?|sources?|comments?|remarks?)\s*:/i;
const LONGEST_HEADING = 80;
/** The columns of plain text that say which record a row is, beside those of names and lists. */
const NAMES_A_ROW: ReadonlySet<string> = new Set(['investmentNumber', 'securityClass']);

/** Whether a text on a line of its own is a remark rather than a heading. */
export const isNote = (text: string): boolean =>
  NOTE.test(text) ||
  partOfList(text) !== null ||
  text.length > LONGEST_HEADING ||
  (text.endsWith('.') && text.split(/\s+/).length > 6 && !isNameAlone(text));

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

/** Whether what a total names is a group of some name: "Sample Beach I" is one of "Sample Beach Fund I". */
function isTotalOf(rest: string, name: string): boolean {
  const called = normalizeName(rest);
  return called !== '' && [name, restOfTotal(name)].some((one) => normalizeName(one) === called);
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
  /** A record can be left out for what it is or by whom: by its status, as cash, by a person. */
  | { is: 'skip'; reason: string; isRecord?: boolean }
  | {
      is: 'total';
      label: string;
      /** Where its words stand. */
      at: number;
      /** What it is the total of, when it says so. */
      rest: string;
      sure: boolean;
      beside?: true;
      /** In a ledger, the types of the flows it names. */
      types?: ReadonlySet<string>;
      /** The rows it adds up, where those say that it is a total and its name does not. */
      covers?: readonly number[];
    }
  /** One text, or a name with its label in the cell before it. */
  | { is: 'alone'; at: number; text: string; label: string | null }
  /** A year, a quarter, a month or a day and nothing else. */
  | ({ is: 'when'; at: number; isDay: boolean } & Pick<DayStop, 'text' | 'day' | 'isYear'> & {
        yearless: string | null;
      })
  /** A name in a column that the rows under it leave blank, with the columns it gives them. */
  | { is: 'lead'; gives: readonly ReadColumn[] }
  | { is: 'record' }
  /** A record that is not taken. Its name can still be the one of the rows under it. */
  | { is: 'aside'; reason: string; isApart?: true };
/** Whether a row holds a record that is left out for what it is, and that a total can count all the same. */
const isLeftOut = (sort: Sort): boolean => sort.is === 'skip' && sort.isRecord === true;

/**
 * A heading in force over some rows. One that gives them no field can still say what their amounts
 * are in, and is ended by a total like any other.
 */
interface OpenHeading extends OverRows {
  text: string;
  cell: string;
  /** What it says beside its name; none for a day alone. */
  line: LineOver | null;
  /** What a total of its rows can call it. */
  names: readonly string[];
  /** Another heading stands between it and its first row, so it is of the outer ones. */
  isOuter?: boolean;
  /** The only line of units right under a name: a total closes both. */
  joins?: boolean;
  /** It says whether what is under it came true. */
  plan?: 'planned' | 'actual';
  /** What is under it was not signed, paid or invested; asked where nobody can tell. */
  notMade?: 'left out' | 'asked';
  /** What is under it, up to the next heading, adds up rows that stand elsewhere. */
  isOfSums?: true;
}
/** What the headings in force say of every row under them. */
interface UnderHeadings {
  open: readonly OpenHeading[];
  facts: readonly SectionFact[];
  currency: SaidOver<string> | null;
  unit: SaidOver<Unit> | null;
  names: readonly string[];
  /** Why none of the rows is taken: they are planned, or add up others. */
  apart: string | null;
  /** The one that says of its rows that they were not made. */
  notMade: OpenHeading | null;
}
/** A heading over a group, and the first record it stands over. */
interface HeadingRow extends AloneRow {
  next: number;
}
/** What a line alone over some rows is, and what it says of them. */
interface Heading {
  text: string;
  reason: string;
  open: OpenHeading | null;
  /** It could name anything, so a person is asked. */
  isOpen?: true;
}
/** A line that names when the rows under it are of, and the first record it stands over. */
interface WhenLine {
  row: number;
  next: number;
  sort: Extract<Sort, { is: 'when' }>;
}
/** What is known of the groups of a column before it is told whether each is named once. */
interface GroupsSeen {
  /** Rows that were replaced, or are left out. */
  asides: ReadonlySet<number>;
  /** Whether the next group outside them begins on a row. */
  begins: (row: number) => boolean;
  /** A total by the name closes some blank cells under it. */
  isProven: boolean;
  /** A column to the left names its groups once. */
  isOutline: boolean;
}

/** A total that stands over its rows, with the records and the stops there were before it. */
interface TotalAhead {
  row: number;
  total: Extract<Sort, { is: 'total' }>;
  from: number;
  stops: number;
}
/** How many of the next headings and totals the rows under such a total can end at. */
const STOPS_TRIED = 4;
const NO_TYPES: ReadonlySet<string> = new Set();
/** The kinds whose row is a figure on a day, and nothing without the two. */
const OF_A_DAY: ReadonlySet<BookKind> = new Set([
  'cash_flow',
  'mark',
  'quarter',
  'statement',
  'base_case',
  'base_case_year',
  'commitment_plan',
]);
/** The fields that say what a figure is of, and neither its day nor how much it is. */
const NAMING: ReadonlySet<BookFieldType> = new Set([
  'name',
  'text',
  'term',
  'currency',
  'country',
  'flag',
]);
/** Over the whole list, and not over the rows since the last total. */
const OF_THE_LIST = /\b(?:grand|overall|portfolio)\b/i;
/** The longest list whose columns are tried for the rows a total can be over. */
const MOST_GROUPED = 1000;

class Sorter {
  private readonly out: SortedRows = {
    records: [],
    skipped: [],
    leftOut: [],
    totals: [],
    unnamed: [],
    titles: [],
    ofFirst: [],
    open: null,
    turned: null,
    unplaced: new Map(),
    weighed: new Set(),
    findings: [],
  };
  private readonly rows: readonly (readonly BookCell[])[];
  private readonly money: readonly ReadColumn[];
  private readonly identity: readonly ReadColumn[];
  /** Whether the people of a list have their last names first, once somebody asks. */
  private turned: boolean | null = null;
  /** Columns that describe a row: a total leaves them blank. */
  private readonly describing: readonly ReadColumn[];
  /** The columns that say what became of each row. */
  private readonly statuses: readonly TableColumn[];
  /** Whether a row can be something that was only proposed. */
  private readonly isProposed: boolean;
  /** What says of each row whether it was made, with the column it stands in. */
  private readonly proposals: readonly (readonly [TableColumn, (text: string) => Verdict])[];
  /** The rows of a list of clients under a line that says "Prospects". */
  private readonly noClients: ReadonlyMap<number, NoClient>;
  /** The column of a ledger that says what each line is, with the words for that. */
  private readonly flowType: number | null;
  private readonly types: TermWords | null;
  /** The flows by type, where one column has the amounts of all of them. */
  private readonly flows: FlowSums | null;
  private readonly amount: ReadColumn | undefined;
  /** The records the last total closed: the next one is often of them too, by another type. */
  private closed = { from: 0, to: 0 };
  private readonly isList: boolean;
  /** The rows are plans themselves, so a line can say which case the ones under it are of. */
  private readonly ofPlans: boolean;
  /** Rows that a merged cell above holds something for: what looks blank in them is not. */
  private readonly underMerge: ReadonlySet<number>;
  /** The sums of each amount column over the records so far. */
  private readonly sums: Amount[][];
  /** The records each name stands on, for a total that names what it adds up. */
  private readonly byName = new Map<string, number[]>();
  /** Rows of cash and other assets, which a total can have added in, and how many the last total closed. */
  private readonly beside: number[] = [];
  private besideSince = 0;
  /** Whether a line that names nobody is among them. */
  private hasNobody = false;
  /** The columns that say which rows are planned. */
  private readonly plans: readonly ReadonlyMap<number, string>[];
  /** The rows of a list of payments that are with nobody we invest in. */
  private readonly others: ReadonlyMap<number, string>;
  /** Totals of what is so far beside a total of what is not: each is over a part of the rows. */
  private besideOther: ReadonlySet<number> = new Set();
  /** How many rows are left out so far as planned, or as sums of others. */
  private readonly apart: number[] = [];
  /** Values among payments that are left out so far: what adds up the payments can have them in it. */
  private readonly valued: number[] = [];
  /** The column that says which security a row is, beside the companies or among them. */
  private readonly security: number | null;
  private readonly mixed: number | null;
  /** Rows that hold the day of the rows under them, with the column it stands in. */
  private readonly dayHeadings = new Map<number, number>();
  /** The company of the last row that names one, for the securities on the rows under it. */
  private company: SectionFact | null = null;
  /** What the headings over the last record say. */
  private force: UnderHeadings | null = null;
  /** Totals over their rows, and how many records there were at each heading and total. */
  private readonly ahead: TotalAhead[] = [];
  private readonly stops: number[] = [];

  constructor(private readonly input: SortInput) {
    const { table, columns, uses, kind } = input;
    this.rows = table.grid.rows;
    this.money = columns.filter(({ field }) => isMoney(field));
    this.identity = columns.filter(({ field }) => IDENTITY[kind].includes(field.key));
    this.describing = columns.filter(
      ({ field: { type, key } }) =>
        type === 'name' || type === 'term' || type === 'email' || NAMES_A_ROW.has(key),
    );
    this.isProposed = canBeProposed(kind);
    const isOfItsSale = ({ column: { heading } }: ColumnUse): boolean =>
      saysHowLikely(heading) && isOfSale(table, heading, input.fileName ?? '');
    this.statuses = uses.flatMap((use) =>
      kind !== 'deal' && isStatus(use) && !isOfItsSale(use) ? [use.column] : [],
    );
    this.noClients = kind === 'client' ? underProspects(table) : new Map();
    // On a list of clients any column can say who is only a prospect: "Type", "Relationship".
    const saysIt =
      kind === 'client'
        ? uses.flatMap((use) => (use.field === null && use.strength !== 'given' ? use.column : []))
        : this.statuses;
    this.proposals = saysIt.flatMap((column) => {
      const texts = new Set([...cellsUnder(table, column)].map(({ text }) => text.trim()));
      const verdictOf = howFarBy(column.heading, texts, kind, input.context);
      return verdictOf === null ? [] : [[column, verdictOf] as const];
    });
    this.flowType = columns.find(({ field }) => field.key === 'flowType')?.index ?? null;
    this.types = kind === 'cash_flow' ? wordsOfList(input.context, 'flow_type') : null;
    this.amount =
      kind === 'cash_flow' ? columns.find(({ field }) => field.key === 'amount') : undefined;
    this.flows = this.amount === undefined ? null : new FlowSums(this.flowType === null);
    this.plans = uses.flatMap(({ planned }) => planned ?? []);
    this.others = new Map(uses.flatMap(({ others }) => [...(others ?? [])]));
    // The companies of a fund are a list of names until a sheet has figures of them.
    this.isList =
      !BOOK_KIND_SPECS[kind].figures || (kind === 'fund_holding' && this.money.length === 0);
    this.ofPlans = isOfPlans(kind);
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
    const own = this.input.table.lines?.get(row);
    if (own !== undefined) return [own];
    return (this.rows[row] ?? []).flatMap(({ kind }, column) => (kind === 'empty' ? [] : [column]));
  }
  private skip(row: number, reason: string): void {
    const text = rowText(this.rows[row] ?? []);
    this.out.skipped.push({ row: rowAt(this.input.table, row), reason, text });
  }

  /** What a row is by itself. */
  private sortOf(row: number): Sort {
    const filled = this.filled(row);
    const [first] = filled;
    if (first === undefined) return { is: 'skip', reason: REASONS.empty };
    const { table, leaveOut } = this.input;
    const isLine = table.lines?.has(row) === true;
    if (table.repeats.has(row) && !isLine) return { is: 'skip', reason: REASONS.repeat };
    const sort = isLine ? this.lineIn(row, first) : this.sortFilled(row, filled);
    if (leaveOut.has(row + 1))
      return isRow(sort)
        ? { is: 'aside', reason: REASONS.leftOut }
        : { is: 'skip', reason: REASONS.leftOut, isRecord: this.holdsRecord(sort) };
    const noClient = isRow(sort) || sort.is === 'alone' ? this.noClients.get(row) : undefined;
    if (noClient !== undefined) return noClient;
    const planned =
      sort.is === 'record'
        ? (this.whyPlanned(row) ?? this.input.ahead?.get(row) ?? this.whyOpen(row))
        : null;
    return planned === null ? sort : { is: 'aside', reason: planned, isApart: true };
  }

  /** Whether some words say which case of a plan the rows under them are of. */
  private namesCase(text: string): boolean {
    return planOf(lineOver(text), this.input.kind, false) !== null;
  }

  /** Whether a row that is none by itself holds a record: one left out for what it is, or a name alone. */
  private holdsRecord(sort: Sort): boolean {
    return isLeftOut(sort) || (sort.is === 'alone' && this.isNameOfList(sort.at));
  }

  /** What the words are that some headings begin with: they are said of the rows, and are none. */
  private lineIn(row: number, at: number): Sort {
    return this.whenOf(row, at) ?? { is: 'alone', at, text: this.textOf(row, at), label: null };
  }

  /** What a row with something in it is, when nobody left it out. */
  private sortFilled(row: number, filled: readonly number[]): Sort {
    for (const { index, heading } of this.statuses) {
      const status = this.cell(row, index)?.text.trim() ?? '';
      const isOpen = this.isProposed && DECISION.has(heading.key) && UNDECIDED.test(status);
      if (!isOpen && !SET_ASIDE.test(status)) continue;
      return { is: 'aside', reason: statusIs({ heading }, status, this.elsewhere(row, index)) };
    }
    // One such word alone says it right under the headings, and is a name anywhere else.
    if (
      (filled.length > 1 || row === this.input.table.header + 1) &&
      filled.every((column) => HINT.test(this.textOf(row, column)))
    )
      return { is: 'skip', reason: REASONS.hints };
    if (this.flowType !== null && VALUE_AT_DATE.test(this.textOf(row, this.flowType)))
      return { is: 'skip', reason: REASONS.valueAtDate, isRecord: true };
    if (this.lacksRate(row)) return { is: 'skip', reason: REASONS.noRate };
    if (this.input.plain) {
      const label = filled.find((column) => this.cell(row, column)?.kind === 'text');
      const text = label === undefined ? '' : this.textOf(row, label);
      if (filled.length === 1 && (NAMED_NOTE.test(text) || partOfList(text) !== null))
        return { is: 'skip', reason: REASONS.note };
      // The workbook asks for the base case alone, and a person can set another under a line of its own.
      if (filled.length === 1 && label !== undefined && this.ofPlans && this.namesCase(text))
        return { is: 'alone', at: label, text, label: null };
      if (label !== undefined && TOTAL.test(text) && restOfTotal(text) === '')
        return { is: 'total', label: text, at: label, rest: '', sure: true };
      return this.isOpen(row, filled) ? { is: 'skip', reason: REASONS.open } : { is: 'record' };
    }
    const label = filled.find((column) => this.holdsWords(row, column));
    if (label === undefined)
      return this.givesOnlyValue(row)
        ? { is: 'skip', reason: REASONS.valueAtDate, isRecord: true }
        : this.withoutWords(row, filled);
    const when = filled.length === 1 ? this.whenOf(row, label) : null;
    const labelled = when ?? this.labelledOn(row, filled);
    if (labelled !== null) return labelled;
    const text = this.textOf(row, label);
    if (filled.length === 1 && countOfList(text) !== null)
      return { is: 'skip', reason: REASONS.counts };
    if (this.isBeside(row))
      return TOTAL.test(text)
        ? { is: 'total', label: text, at: label, rest: '', sure: true, beside: true }
        : { is: 'skip', reason: REASONS.notInvested, isRecord: true };
    const line =
      filled.length > 1 ? (this.underLedger(row, filled) ?? this.noPayment(row, filled)) : null;
    if (line !== null) return line;
    if (this.isOfItsParts(row)) return { is: 'record' };
    const total = this.totalOf(row, label, text) ?? this.totalInside(row, label);
    if (total !== null) return total;
    if (this.underMerge.has(row)) return { is: 'record' };
    if (filled.length === 1) return { is: 'alone', at: label, text, label: null };
    const units = this.unitsOn(row, filled);
    if (units === null) return { is: 'record' };
    const { name, words } = units;
    return {
      is: 'alone',
      at: label,
      text: name === null ? words : `${name} (${words})`,
      label: null,
    };
  }

  /** A row whose names are none: "Calls expected", "Other investors". A person's choice of the column stands. */
  private ofNobody(row: number): ReturnType<typeof rowOfNobody> {
    const other = this.others.get(row);
    if (other !== undefined) return { reason: other, isOfFigures: false };
    const names = this.identity.flatMap(({ field: { key, party }, index, use }) => {
      const text = this.textOf(row, index);
      const isKnown =
        use.strength === 'given' ||
        use.stands !== undefined ||
        // The first payment for a company stands under it, and is a part of its position.
        (index === this.mixed && this.company !== null && isSecurity(text)) ||
        (party !== undefined && this.input.isListed?.(party, text) === true) ||
        isCalledAsCurrency(text, this.currencyAt(row));
      return text === '' || isGap(text) ? [] : [{ field: key, text, isKnown }];
    });
    if (this.input.plain) return null;
    const people = this.input.kind === 'contact' ? severalPeople(names, this.isTurned()) : null;
    if (people !== null) return { reason: people, isOfFigures: false };
    // The list itself has the firm among the vehicles, so that it is on one says nothing for it.
    const isGiven = this.identity.some(({ use }) => use.strength === 'given');
    const runs = isGiven ? null : this.runsOurs(row, names[0]?.text ?? '');
    if (runs !== null) return { reason: runs, isOfFigures: false };
    if (names.some(({ isKnown }) => isKnown === true)) return null;
    return rowOfNobody(this.input.kind, names);
  }

  /** Whether the people of a list have their last names first. */
  private isTurned(): boolean {
    const { table } = this.input;
    const column = this.identity.find(({ field }) => field.key === 'fullName');
    if (column === undefined) return false;
    this.turned ??= isLastFirst(
      rowsUnder(table).flatMap((row) =>
        row > table.header ? this.textOf(row, column.index) || [] : [],
      ),
    );
    return this.turned;
  }

  /** Why a line of a list of vehicles is the firm that runs them. */
  private runsOurs(row: number, name: string): string | null {
    const type = this.input.columns.find(({ field }) => field.key === 'vehicleType');
    return runsVehicles(
      this.input.kind,
      name,
      type === undefined ? null : { text: this.textOf(row, type.index), column: type.use.column },
    );
  }

  /** The cell a column has a row's text from, where that is on another line of the sheet: its deals stand across. */
  private elsewhere(row: number, column: number): string | null {
    const { table } = this.input;
    const cell = cellAt(table, row, column);
    return cell.replace(/^[A-Z]+/, '') === String(rowAt(table, row)) ? null : cell;
  }

  /** Whether money has moved on a row, or it is worth something. */
  private wasMade(row: number): boolean {
    const amounts = this.amountsOf(row);
    return this.money.some(
      ({ field: { key } }, i) => ONCE_MADE.has(key) && amounts[i]?.isZero() === false,
    );
  }

  /** Why a row is a proposal: its status says so, and nothing was paid on it or is worth anything yet. */
  private whyOpen(row: number): string | null {
    for (const [column, verdictOf] of this.proposals) {
      const { text = '', kind, percent } = this.cell(row, column.index) ?? {};
      const status = text.trim();
      const verdict = verdictOf(status);
      if (verdict === 'made') continue;
      if (this.wasMade(row)) continue;
      if (verdict === 'open' || this.input.standing === 'no') {
        this.out.weighed.add(column);
        const isShare = kind === 'number' && percent === true;
        const shown = isShare ? `${D(status).times('100').toFixed()}%` : status;
        return statusIs(column, shown, this.elsewhere(row, column.index));
      }
      if (this.input.standing !== 'yes') this.out.unplaced.set(row, { column, status });
    }
    return null;
  }

  /** Why a row is planned, by a column that says so or by the words of its type; null when it is not. */
  private whyPlanned(row: number): string | null {
    for (const plan of this.plans) {
      const why = plan.get(row);
      if (why !== undefined) return why;
    }
    if (this.flowType === null || this.input.plain) return null;
    const type = this.textOf(row, this.flowType);
    return isPlanned(type, true, this.input.kind) && this.typeCalled(type) === null
      ? `Its type is "${type}", ${NOT_ON_RECORD}`
      : null;
  }

  /**
   * The unit or the currency that stands where the amounts of a row would be, the same in each,
   * and the name before them if there is one: "Sample Beach Co-Invest II | | EUR 000 | EUR 000".
   */
  private unitsOn(
    row: number,
    filled: readonly number[],
  ): { name: string | null; words: string } | null {
    let first: number | undefined;
    let words: string | undefined;
    for (const column of filled) {
      if (this.money.some(({ index }) => index === column)) {
        const text = this.textOf(row, column);
        if (words !== undefined && words !== text) return null;
        words = text;
      } else if (first === undefined) first = column;
      else return null;
    }
    if (words === undefined || measureOf(words) === null) return null;
    const name = first === undefined ? null : this.textOf(row, first);
    return { name, words: unmarked(words, ' ()[]') };
  }

  /** A label with what it labels and nothing else: "Vehicle: Sample Beach Co-Invest I", in one cell or two. */
  private labelledOn(row: number, filled: readonly number[]): Sort | null {
    const [first = 0, second] = filled;
    if (filled.length > 2 || this.underMerge.has(row)) return null;
    const text = this.textOf(row, first);
    if (TOTAL.test(text)) return null;
    const at = second ?? first;
    const pair = second === undefined ? pairInside(text) : this.labelBeside(row, first, second);
    if (pair === null) return null;
    const { label, value } = pair;
    if (!this.isOfDay(label, value))
      return {
        is: 'alone',
        at,
        text: second === undefined ? text : value,
        label: second === undefined ? null : label,
      };
    const day = second === undefined ? onlyDay(value) : null;
    const when =
      second !== undefined
        ? this.whenOf(row, second)
        : day === null
          ? null
          : { ...day, is: 'when' as const, at, text: value };
    // Its own label says of what the day is, so it is not for one column.
    return when?.is === 'when'
      ? { ...when, text: `${label} ${value}`, isDay: false }
      : { is: 'skip', reason: REASONS.noDay };
  }

  /** Whether a label is for the day the figures are of. */
  private isOfDay(label: string, value: string): boolean {
    const { kind } = this.input;
    const day = DAY_OF[kind];
    const heading = readHeading(label);
    if (day === undefined) return false;
    return heading.key === AS_OF_KEY || fieldOfLabel(kind, heading, value)?.key === day;
  }

  /** The label in one cell for a name, a day or a currency in another; null when the two are a record. */
  private labelBeside(row: number, first: number, second: number): LabelledText | null {
    const cell = this.cell(row, second);
    const text = this.textOf(row, first);
    const label = unmarked(text, ': ');
    const isDate = cell?.kind === 'date';
    if (cell === undefined || !(isDate || cell.kind === 'text') || isGap(cell.text)) return null;
    if (label === '' || !isLabel(label) || isLabel(cell.text)) return null;
    if (!isDate && !this.holdsWords(row, second) && !this.isOfDay(label, cell.text)) return null;
    const pair = { label, value: cell.text.trim().replace(/\s+/g, ' ') };
    if (text.endsWith(':')) return pair;
    // Without its colon it could be a value of the column, as "Client" is under "Type".
    const field = fieldOfLabel(this.input.kind, readHeading(label), cell.text);
    const isNamed = field?.party !== undefined || field?.type === 'currency';
    return (isNamed || this.isOfDay(label, cell.text)) && !this.isValueOf(first, text)
      ? pair
      : null;
  }

  /** Whether a text stands in a column on a row that says more. */
  private isValueOf(column: number, text: string): boolean {
    const { table } = this.input;
    if (table.columns.length < 3) return true;
    return range(table.header + 1, table.end).some(
      (row) =>
        !table.repeats.has(row) && this.textOf(row, column) === text && this.filled(row).length > 2,
    );
  }

  /** Whether a row names a currency, and a day, and waits for what that was worth. */
  private lacksRate(row: number): boolean {
    const { kind, columns } = this.input;
    if (kind !== 'exchange_rate') return false;
    const [rate, currency] = ['dollars', 'currency'].map((key) =>
      columns.find(({ field }) => field.key === key),
    );
    return (
      rate !== undefined &&
      currency !== undefined &&
      this.says(row, currency) &&
      !this.says(row, rate)
    );
  }

  /** Whether a row of the entry workbook names what a figure would be of and waits for its day and the figure. */
  private isOpen(row: number, filled: readonly number[]): boolean {
    const { kind, columns } = this.input;
    if (!OF_A_DAY.has(kind)) return false;
    const naming = new Set(
      columns.flatMap(({ field: { type }, index }) => (NAMING.has(type) ? [index] : [])),
    );
    return filled.every((index) => naming.has(index) || !this.says(row, { index }));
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

  /** What a row is that holds figures, dates and dashes only. */
  private withoutWords(row: number, filled: readonly number[]): Sort {
    const [at = 0, more] = filled;
    if (!filled.some((index) => this.says(row, { index })))
      return more === undefined && this.isLineOfGap(row, at)
        ? { is: 'alone', at, text: this.textOf(row, at), label: null }
        : { is: 'skip', reason: REASONS.empty };
    if (more !== undefined || this.money.some(({ index }) => index === at)) return { is: 'record' };
    return this.whenOf(row, at) ?? { is: 'record' };
  }

  /** Whether "Pending" alone in the first column stands over the rows under it, and is no name still to come. */
  private isLineOfGap(row: number, at: number): boolean {
    const { table, kind } = this.input;
    if (at !== table.columns[0]?.index) return false;
    return isLineOfGap(this.textOf(row, at), kind, () =>
      range(table.header + 1, table.end).some((other) => {
        const [first, more] = this.filled(other);
        const text = first === at && more === undefined ? this.textOf(other, at) : '';
        return text !== '' && makingOf(text, kind) === 'made';
      }),
    );
  }

  /** What the one cell of a row says that holds a day, a quarter or a year and nothing else. */
  private whenOf(row: number, at: number): Sort | null {
    const { kind = 'empty', text = '' } = this.cell(row, at) ?? {};
    if (kind === 'date')
      return {
        is: 'when',
        at,
        text,
        day: text,
        yearless: text.slice(5),
        isYear: false,
        isDay: true,
      };
    // The number 2,021 is a year only when it stands alone, over rows.
    if (kind === 'number' && !/^(?:19|20)\d\d$/.test(text)) return null;
    const said = onlyDay(text);
    if (said === null) return null;
    const { day, yearless, isYear, spans } = said;
    return { is: 'when', at, text: text.trim(), day, yearless, isYear, isDay: !spans };
  }

  /** What a line of a ledger is when it is no flow, by the words in place of a type or the first on the row. */
  private underLedger(row: number, filled: readonly number[]): Sort | null {
    const { types, flowType } = this;
    if (types === null) return null;
    const isTyped = flowType !== null && this.holdsWords(row, flowType);
    const type = isTyped ? this.typeCalled(this.textOf(row, flowType)) : null;
    if (isTyped && type !== null && !this.isNetOfOthers(row, flowType, type)) return null;
    const at = isTyped ? flowType : filled.find((column) => this.holdsWords(row, column));
    if (at === undefined) return null;
    const text = this.textOf(row, at);
    const line = ledgerLineOf(text, types);
    if (line === null) return null;
    if (line.is !== 'total') {
      const isOwn = line.is === 'net' && isTyped && this.isOfItsOwn(row);
      if (isOwn && /\b(?:gains?|loss(?:es)?|profits?)\b/i.test(text))
        return { is: 'skip', reason: NO_PAYMENT.gain, isRecord: true };
      return { is: 'skip', reason: NO_FLOW[line.is], isRecord: line.is !== 'net' };
    }
    const beside = this.describing.filter(
      (column) => column.index !== at && this.says(row, column),
    );
    // "Distributed", with nothing else on the row, is a sum too.
    const isAlone =
      beside.length === 0 &&
      line.rest === '' &&
      !this.input.columns.some(
        (column) => column.field.type === 'date' && column.index !== at && this.says(row, column),
      );
    if (!TOTAL.test(text) && (isTyped || !isAlone)) return null;
    const rest = line.rest || beside.map(({ index }) => this.textOf(row, index)).join(' ');
    return { is: 'total', label: text, at, rest, sure: line.rest === '', types: line.types };
  }

  /** Whether a line of a ledger has a day, and an investment where the ledger names them. */
  private isOfItsOwn(row: number): boolean {
    const says = ({ index }: { index: number }): boolean => this.says(row, { index });
    const days = this.input.columns.filter(({ field }) => field.type === 'date');
    return (
      (days.length === 0 || days.some(says)) &&
      (this.identity.length === 0 || this.identity.some(says))
    );
  }

  /**
   * Whether "Net proceeds" or "Realised gains" for a type is the net of the lines over it. On a day
   * and an investment of its own it says what was paid out, and is a payment like its neighbours.
   */
  private isNetOfOthers(row: number, flowType: number, type: string): boolean {
    const { types, input, identity } = this;
    if (types === null || ledgerLineOf(this.textOf(row, flowType), types)?.is !== 'net')
      return false;
    if (!this.isOfItsOwn(row)) return true;
    if (identity.length > 0) return false;
    const [column] = this.money;
    const amount = column === undefined ? null : input.exactOf(row, column);
    if (column === undefined || amount === null) return false;
    const over = range(input.table.header + 1, row).flatMap((other) => {
      const one = input.table.repeats.has(other) ? null : input.exactOf(other, column);
      return one === null
        ? []
        : [{ type: this.typeCalled(this.textOf(other, flowType)), amount: one }];
    });
    return addsUpThoseOver(type, amount, over);
  }

  /** What a line of a ledger is that names an investment and is no payment, by its remark or by what it lacks. */
  private noPayment(row: number, filled: readonly number[]): Sort | null {
    const { types, flowType, input } = this;
    if (types === null) return null;
    const isTyped = flowType !== null && this.holdsWords(row, flowType);
    if (isTyped && this.typeCalled(this.textOf(row, flowType)) !== null) return null;
    const named = new Set(this.identity.map(({ index }) => index));
    const said = isTyped
      ? [flowType]
      : filled.filter((column) => !named.has(column) && this.holdsWords(row, column));
    for (const column of said) {
      const text = this.textOf(row, column);
      if (isBroughtForward(text)) return { is: 'skip', reason: NO_PAYMENT.before, isRecord: true };
      if (isValueNow(text)) return { is: 'skip', reason: REASONS.valueAtDate, isRecord: true };
      if (isTyped && isSigned(text))
        return { is: 'skip', reason: NO_PAYMENT.signed, isRecord: true };
    }
    const says = ({ index }: { index: number }): boolean => this.says(row, { index });
    const days = input.columns.filter(({ field }) => field.type === 'date');
    // Shares that were paid out have their worth there too, and that is not what is still held.
    const isPaid = isTyped && namesPayment(termKey(this.textOf(row, flowType)));
    if (this.givesOnlyValue(row) && !isPaid)
      return { is: 'skip', reason: REASONS.valueAtDate, isRecord: true };
    return days.length === 0 || [...days, ...this.money].some(says)
      ? null
      : { is: 'skip', reason: NO_PAYMENT.notYet, isRecord: true };
  }

  /** Whether a line of a ledger has its one amount under "Value", beside what was paid and received. */
  private givesOnlyValue(row: number): boolean {
    if (this.types === null || this.money.some((column) => this.says(row, column))) return false;
    return this.input.uses.some(
      ({ field, column }) =>
        field === null && givesValueNow(column.heading) && this.says(row, column),
    );
  }

  /** Whether a cell holds words, and not a date or a number written as text. */
  private holdsWords(row: number, column: number): boolean {
    const cell = this.cell(row, column);
    if (cell?.kind !== 'text' || isGap(cell.text)) return false;
    return numberParts(cell.text) === null && dateParts(cell.text) === null;
  }

  /** The type of a flow that some words name, on the list or by a person's answer. */
  private typeCalled(text: string): string | null {
    const said = this.input.context.answers?.get(listQuestion('flow_type', text) ?? '');
    const term = said === undefined && this.types !== null ? valueNamed(text, this.types) : said;
    return term?.code ?? null;
  }

  /** A row whose vehicle or date comes first, with the word "Total" where the name would be. */
  private totalInside(row: number, first: number): Sort | null {
    const { context } = this.input;
    for (const { index, field } of this.describing) {
      const text = index === first ? '' : this.textOf(row, index);
      if (text === '' || !TOTAL.test(text) || restOfTotal(text) !== '') continue;
      // A value of the column's own list sums no rows up. What a cap counts can be the total in
      // any words, so those are read as what they are and asked about where the list has none.
      if (field.domain === 'cap_basis') continue;
      if (field.domain !== undefined && termOf(text, wordsOfList(context, field.domain)) !== null)
        continue;
      if (field.type === 'term' && this.isOnlyLineOf(row, first)) continue;
      return this.totalOf(row, index, text);
    }
    return null;
  }

  /** Whether a row names a company or a fund that no line over or under it is of: it adds nothing up. */
  private isOnlyLineOf(row: number, column: number): boolean {
    if (!this.identity.some(({ index }) => index === column)) return false;
    const name = this.textOf(row, column);
    return [row - 1, row + 1].every((near) => {
      const isEnd = near === this.input.table.header || near >= this.input.table.end;
      const beside = this.textOf(near, column);
      return isEnd || this.filled(near).length === 0 || (beside !== '' && beside !== name);
    });
  }

  /** Whether a row is the line of one company, called "Total" where its other lines name a tranche. */
  private isOfItsParts(row: number): boolean {
    const { security } = this;
    const company = this.identity.find(({ field }) => field.key === 'company');
    if (security === null || company === undefined) return false;
    return isOwnTotal(row, this.input.table.header, {
      nameAt: (at) => this.textOf(at, company.index),
      partAt: (at) => this.textOf(at, security),
      figuresAt: (at) => this.amountsOf(at),
      isTotal: isTotalName,
    });
  }

  /** The amounts of a row, by the columns of money. */
  private amountsOf(row: number): (Amount | null)[] {
    return this.money.map((column) => {
      const exact = this.input.exactOf(row, column);
      return exact === null ? null : D(exact);
    });
  }

  /** A row whose first words are a total's or an average's, or null. */
  private totalOf(row: number, at: number, text: string): Sort | null {
    const beside = this.describing.filter(
      (column) => column.index !== at && this.says(row, column),
    );
    // The figure of "IRR" may stand under the types, and is none.
    if (WORKED_OUT.test(text) && !beside.some(({ index }) => this.holdsWords(row, index)))
      return { is: 'skip', reason: REASONS.workedOut };
    if (!TOTAL.test(text)) return null;
    const rest = restOfTotal(text);
    if (rest === '') {
      // "Total" with the vehicle in its own column is the total of that vehicle.
      const named = beside.map(({ index }) => this.cell(row, index)?.text ?? '').join(' ');
      return { is: 'total', label: text, at, rest: named, sure: true };
    }
    if (isTotalOfList(text, rest, beside.length === 0))
      return { is: 'total', label: text, at, rest, sure: true };
    if (beside.length > 0 || this.isList) return null;
    return { is: 'total', label: text, at, rest, sure: false };
  }

  run(): SortedRows {
    const { table } = this.input;
    const sorts: { row: number; sort: Sort }[] = [];
    for (const row of rowsUnder(table)) sorts.push({ row, sort: this.sortOf(row) });
    const said = this.findSaidTotals(sorts);
    this.leaveLastValue(sorts);
    const outline = this.outlined(sorts);
    this.findTotalsByCurrency(sorts);
    this.findNamedTotals(sorts, said);
    if (!this.input.plain) {
      this.closeTotals(sorts);
      this.findSumsBySign(sorts);
      const lines = sorts.filter(({ sort: { is } }) => is === 'total' || is === 'record');
      this.besideOther = totalsBeside(
        lines.map(({ row, sort }) => ({ row, total: sort.is === 'total' ? sort.label : null })),
      );
    }
    const { found: sections, first } = this.sectionsOf(sorts);
    const carried = this.carriedDown(sorts, sections, outline?.leads);
    for (let row = table.top; row < table.headerTop; row += 1)
      this.skip(
        row,
        this.filled(row).length === 0
          ? REASONS.empty
          : (sections.get(row)?.reason ?? REASONS.title),
      );

    let open = first;
    let opened = false;
    let since = 0;
    for (const { row, sort } of sorts) {
      if (sort.is === 'skip') {
        this.skip(row, sort.reason);
        if (isLeftOut(sort)) this.out.leftOut.push(this.recordAt(row, open, carried.get(row)));
        if (sort.reason === REASONS.notInvested) this.beside.push(row);
        if (sort.reason === REASONS.valueAtDate) this.valued.push(row);
        // A company alone on a line that a person left out is still the one of the rows under it.
        if (sort.reason === REASONS.leftOut) this.headingsOver(row, this.under(open).facts);
        continue;
      }
      if (sort.is === 'lead') {
        const given = sort.gives.map(({ field }) => inSentence(field.label));
        this.skip(row, givesTheir(listed([...new Set(given)])));
        this.company = null;
        since = this.stop();
        opened = false;
        continue;
      }
      const taken = sort.is === 'total' ? this.takeTotal(row, sort, since, opened) : 'a record';
      // A total over its rows closes nothing: they are still to come.
      if (taken === 'ahead') continue;
      if (sort.is === 'total' && taken === 'filed') {
        this.company = null;
        this.besideSince = this.beside.length;
        const count = this.out.records.length;
        const rest = normalizeName(sort.rest);
        const named = open.findIndex(({ names }) => names.includes(rest));
        // What a total closes is over: its own section and the ones inside it. A total of what was
        // called and one of what came back close the same section.
        const again = sort.types !== undefined && since === count;
        if (named >= 0) open = open.slice(0, named);
        // A quarter over several vehicles goes on after the total of one of them, and so does a plan.
        else if (
          sort.rest === '' &&
          !again &&
          !this.isDay(open.at(-1)) &&
          open.at(-1)?.plan === undefined
        )
          open = open.slice(0, open.at(-1)?.joins === true ? -2 : -1);
        if (since < count) this.closed = { from: since, to: count };
        since = this.stop();
        opened = false;
        continue;
      }
      const section = sections.get(row);
      const over = section === undefined ? this.under(open) : null;
      const apart = over?.apart ?? (sort.is === 'record' ? this.whyNotMade(row, over) : null);
      const aside = this.whyAside(sort, apart);
      if (aside !== null) {
        this.skip(row, aside.reason);
        this.out.leftOut.push(this.recordAt(row, open, carried.get(row)));
        if (aside.isApart === true) this.apart.push(row);
        // The securities under a company are its own when the row of the company is left out.
        this.headingsOver(row, this.under(open).facts);
        opened = false;
        continue;
      }
      if (section !== undefined) {
        this.skip(row, section.reason);
        if (section.open !== null)
          open = nested(
            open.filter(({ isOfSums }) => isOfSums !== true),
            section.open,
            opened,
          );
        if (section.isOpen === true)
          this.out.unnamed.push({ row: rowAt(table, row), text: section.text });
        if (section.reason !== REASONS.note && section.reason !== REASONS.figure) {
          this.company = null;
          since = this.stop();
          opened = true;
        }
        continue;
      }
      opened = false;
      const { plain } = this.input;
      const silent = plain ? this.calledTotal(row, since) : this.silentTotal(row, since);
      if (silent !== null) {
        const unsaid = silent.total === null ? REASONS.workedOut : REASONS.silentTotal;
        this.skip(row, plain ? REASONS.total : (silent.reason ?? unsaid));
        if (silent.total !== null) this.out.totals.push(silent.total);
        since = this.out.records.length;
        this.besideSince = this.beside.length;
        continue;
      }
      const ofNobody = this.ofNobody(row);
      if (ofNobody !== null) {
        this.skip(row, ofNobody.reason);
        // What it gives is in the total of the list all the same.
        if (!ofNobody.isOfFigures) {
          this.out.leftOut.push(this.recordAt(row, open, carried.get(row)));
          this.beside.push(row);
          this.hasNobody = true;
        }
        continue;
      }
      this.keep(row, open, carried.get(row) ?? NOTHING_CARRIED);
    }
    this.fileAhead();
    if (outline !== null) this.fileSums(outline);
    this.sayCount();
    return this.out;
  }

  /** The last line of an IRR's working is the value of today, and no money received. */
  private leaveLastValue(sorts: readonly { row: number; sort: Sort }[]): void {
    const { table, columns, plain } = this.input;
    const date = columns.find(({ field }) => field.key === 'date')?.index;
    const { amount } = this;
    if (plain || date === undefined || amount === undefined) return;
    const words = table.columns
      .map(({ index }) => index)
      .filter((index) => index !== date && index !== amount.index);
    const records = sorts.filter(({ sort }) => sort.is === 'record');
    const rows = records.map(({ row }) => row);
    const { day, today } = this.input;
    const last = valueAtTheEnd(table, { date, amount: amount.index, words }, rows, { day, today });
    const found = records.find(({ row }) => row === last?.row);
    if (last === null || found === undefined) return;
    if (last.is === 'perhaps')
      this.out.findings.push(
        askLastAmount(rowAt(table, last.row), last.day, cellAt(table, last.row, date)),
      );
    else {
      const reason = last.is === 'named' ? REASONS.valueAtDate : NO_PAYMENT.atTheEnd;
      found.sort = { is: 'skip', reason, isRecord: true };
    }
  }

  /** A line that counts more rows than there are, left out or not: some of the list is not here. */
  private sayCount(): void {
    const { table } = this.input;
    const there = this.out.records.length + this.out.leftOut.length;
    for (const row of [...range(table.top, table.headerTop), ...rowsUnder(table)]) {
      const [at, ...others] = this.filled(row);
      if (at === undefined || others.length > 0) continue;
      const text = this.textOf(row, at);
      const count = countOfList(text);
      // "2026 investments" are those of a year.
      if (count === null || count <= there || (count >= 1990 && count < 2100)) continue;
      const says = `"${text}" and this sheet has ${counted(there, 'row')} of them`;
      const message = goesOn(rowAt(table, row), says);
      this.out.findings.push(say('list_cut', 'warning', message, null, cellAt(table, row, at)));
      return;
    }
  }

  /** What a total is that adds up the records with what is listed beside them. */
  private withOthers(): string {
    return this.hasNobody ? REASONS.totalWithOthers : REASONS.totalOfAll;
  }

  /** Marks where a heading or a total stands among the records, and gives that place. */
  private stop(): number {
    const count = this.out.records.length;
    this.stops.push(count);
    return count;
  }

  /** Why a row is not taken: by what it says itself, or by what a heading over it says of all under it. */
  private whyAside(sort: Sort, apart: string | null): { reason: string; isApart?: true } | null {
    if (sort.is === 'aside') return sort;
    return apart === null ? null : { reason: apart, isApart: true };
  }

  /** Why a row is none by the line over it: that says that nothing under it is signed, paid or invested yet. */
  private whyNotMade(row: number, over: UnderHeadings | null): string | null {
    const heading = over?.notMade ?? null;
    if (heading === null || this.wasMade(row)) return null;
    if (heading.notMade === 'left out' || this.input.standing === 'no')
      return `It stands under "${heading.text}". ${NO_RECORD[this.input.kind]?.why ?? ''}.`;
    if (this.input.standing !== 'yes')
      this.out.unplaced.set(row, { column: null, status: heading.text });
    return null;
  }

  private isDay(heading: OpenHeading | undefined): boolean {
    const day = DAY_OF[this.input.kind];
    return day !== undefined && heading?.field === day;
  }

  /** What the headings in force say, worked out once for all the rows under them. */
  private under(open: readonly OpenHeading[]): UnderHeadings {
    if (this.force?.open === open) return this.force;
    this.force = {
      open,
      facts: this.factsOf(open),
      currency: saidOver(open, ({ currency, noCurrency }) => [currency, noCurrency]),
      unit: saidOver(open, ({ unit, oddUnit }) => [unit, oddUnit]),
      names: open.flatMap(({ names }) => names),
      apart: open.some(({ plan }) => plan === 'planned')
        ? this.ofPlans
          ? REASONS.otherCase
          : REASONS.planned
        : open.some((heading) => heading.isOfSums === true)
          ? REASONS.sums
          : null,
      notMade: open.findLast(({ notMade }) => notMade !== undefined) ?? null,
    };
    return this.force;
  }

  /** What the headings in force give a row. A day is the one of the nearest that names any. */
  private factsOf(open: readonly OpenHeading[]): SectionFact[] {
    const day = DAY_OF[this.input.kind];
    const facts = open.flatMap((one) =>
      one.field === null || this.isDay(one)
        ? []
        : [{ field: one.field, text: one.text, cell: one.cell }],
    );
    const dated = open.findLast((one) => this.isDay(one) || (one.line?.day?.iso ?? null) !== null);
    if (day === undefined || dated === undefined) return facts;
    const { text, cell, line } = dated;
    return [...facts, { field: day, text: line?.day?.iso ?? text, cell }];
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

  /** A record with what the headings in force say of it. */
  private recordAt(
    row: number,
    open: readonly OpenHeading[],
    carried: RecordRow['carried'] = NOTHING_CARRIED,
  ): RecordRow {
    const { facts, currency: named, unit } = this.under(open);
    const currency = named ?? this.input.table.origin?.currency(row) ?? null;
    return { index: row, sections: facts, currency, unit, carried };
  }

  private keep(row: number, open: readonly OpenHeading[], carried: RecordRow['carried']): void {
    const place = this.out.records.length;
    const { facts, names: called } = this.under(open);
    const sections = this.headingsOver(row, facts);
    this.out.records.push({ ...this.recordAt(row, open, carried), sections });
    this.addFlow(row);
    this.money.forEach((column, i) => {
      const sums = this.sums[i] ?? [];
      const exact = this.input.exactOf(row, column);
      const before = sums[place] ?? ZERO;
      sums.push(exact === null ? before : before.plus(exact));
    });
    const names = new Set([...sections.map(({ text }) => normalizeName(text)), ...called]);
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

  /** Adds a flow to the sums by type: the type its column gives, or where there is none the one its sign does. */
  private addFlow(row: number): void {
    const { flows, amount, flowType } = this;
    if (flows === null || amount === undefined) return;
    const exact = this.input.exactOf(row, amount);
    const bySign = exact !== null && D(exact).isNegative() ? 'contribution' : 'distribution';
    const text = flowType === null ? bySign : this.textOf(row, flowType);
    flows.add(this.typeCalled(text), exact);
  }

  /* ---- Rows that stand for others ---- */

  /**
   * Sorts the rows that stand for others as what they are: the heading of a group with its sum,
   * a part of a position that is added up already, a line of a summary.
   */
  private outlined(sorts: { row: number; sort: Sort }[]): Outline | null {
    const { table, kind, columns, known, isListed = nowhere, context, exactOf, plain } = this.input;
    if (plain) return null;
    const outline = outlineRows({
      kind,
      columns,
      lines: linesOf(sorts),
      says: (row, index) => this.says(row, { index }),
      textOf: (row, column) => this.textOf(row, column),
      exactOf,
      known,
      isListed,
      isTotalOf,
      context,
      hasSecurities: this.security !== null || this.mixed !== null,
      numberOf: (row) => rowAt(table, row),
      cellOf: (row, column) => cellAt(table, row, column),
    });
    for (const one of sorts)
      if (one.sort.is === 'record') one.sort = this.standsFor(one.row, outline) ?? one.sort;
    this.out.turned = outline.turned;
    this.out.findings.push(...outline.findings);
    return outline;
  }

  private standsFor(row: number, { leads, heads, parts, sums }: Outline): Sort | null {
    const [lead, head, part, sum] = [leads.get(row), heads.get(row), parts.get(row), sums.get(row)];
    if (lead !== undefined) return { is: 'lead', gives: lead.gives };
    if (head?.under.length === 0) return { is: 'aside', reason: REASONS.noRows };
    if (head !== undefined)
      return { is: 'alone', at: head.at, text: this.textOf(row, head.at), label: null };
    if (part !== undefined) return { is: 'aside', reason: isPartOf(rowAt(this.input.table, part)) };
    return sum === undefined ? null : { is: 'aside', reason: sum, isApart: true };
  }

  /** The column that names what each row is of. */
  private get own(): ReadColumn | undefined {
    return this.identity.find(({ field }) => field.type === 'name');
  }

  /** The currency its column gives a row; null without one. */
  private currencyAt(row: number): string | null {
    const column = this.input.columns.find(({ field }) => field.type === 'currency');
    return column === undefined ? null : currencyOfCell(this.textOf(row, column.index));
  }

  /** Sorts the rows whose name can mean nothing but all of them as totals, and gives those rows. */
  private findSaidTotals(sorts: { row: number; sort: Sort }[]): ReadonlySet<number> {
    const { own } = this;
    const said = new Set<number>();
    if (this.input.plain || own === undefined) return said;
    for (const one of sorts) {
      const label = one.sort.is === 'record' ? this.textOf(one.row, own.index) : '';
      if (!meansAll(label)) continue;
      one.sort = { is: 'total', label, at: own.index, rest: '', sure: true };
      said.add(one.row);
    }
    return said;
  }

  /** Sorts the rows named by nothing but what others are in as their totals: "EUR" under them. */
  private findTotalsByCurrency(sorts: { row: number; sort: Sort }[]): void {
    const { own } = this;
    if (this.input.plain || own === undefined) return;
    const parties = this.wordsBeside(own).filter(({ field }) => field.type === 'name');
    for (const one of sorts) {
      if (one.sort.is !== 'record') continue;
      const label = this.textOf(one.row, own.index);
      const currency = currencyAsName(label);
      if (currency === null) continue;
      // "Euro Private Credit" can be the name of a fund, and then its vehicle stands beside it.
      const isAlone = currencyNamed(label) !== null;
      if (!isAlone && parties.some((column) => this.says(one.row, column))) continue;
      const isOfOthers = sorts.some(
        ({ row, sort }) =>
          row !== one.row && isRow(sort) && isSameCurrency(this.currencyAt(row) ?? '', currency),
      );
      if (isOfOthers) one.sort = { is: 'total', label, at: own.index, rest: '', sure: true };
    }
  }

  /** The columns that say something of a row in words or by a day, beside its name. */
  private wordsBeside(own: ReadColumn): readonly ReadColumn[] {
    return this.input.columns.filter(
      ({ index, field }) => index !== own.index && !isMoney(field) && !FIGURES.has(field.type),
    );
  }

  /** The lines of the table with their names, for what tells its totals. */
  private namedLines(
    sorts: readonly { row: number; sort: Sort }[],
    own: ReadColumn,
    said: ReadonlySet<number> = new Set(),
  ): NamedLine[] {
    const others = this.wordsBeside(own);
    return sorts.flatMap(({ row, sort }): NamedLine[] => {
      const says = new Map<number, string>();
      if (sort.is !== 'record' && !said.has(row)) {
        const is = sort.is === 'total' ? 'total' : 'heading';
        return sort.is === 'skip' || sort.is === 'aside' ? [] : [{ row, is, name: '', says }];
      }
      for (const column of others)
        if (this.says(row, column)) says.set(column.index, this.textOf(row, column.index));
      const name = this.says(row, own) ? this.textOf(row, own.index) : '';
      return [{ row, is: 'record', name, says }];
    });
  }

  /** Sorts the rows that add up others under a name of their own as the totals they are. */
  private findNamedTotals(sorts: { row: number; sort: Sort }[], said: ReadonlySet<number>): void {
    const { kind, plain, known, isListed = nowhere } = this.input;
    const { own } = this;
    if (plain || own === undefined) return;
    const party = own.field.party ?? 'company';
    const others = this.wordsBeside(own);
    const indexesOf = (is: (field: BookField) => boolean): number[] =>
      others.flatMap(({ index, field }) => (is(field) ? [index] : []));
    const lines = this.namedLines(sorts, own, said);
    const totals = namedTotals({
      lines,
      figuresOf: (row) =>
        this.money.map((column) => {
          const exact = this.input.exactOf(row, column);
          return exact === null ? null : D(exact);
        }),
      roundingOf: (column, figures) =>
        roundingOf(
          figures.map((figure) => figure.toFixed()),
          this.money[column]?.style.unit ?? '1',
        ),
      parts: indexesOf(
        ({ type, key }) =>
          type === 'currency' ||
          key === 'vehicle' ||
          key === 'client' ||
          key === DAY_OF[kind] ||
          key === 'flowType' ||
          key === 'year',
      ),
      parties: new Set(indexesOf(({ key }) => key === 'vehicle' || key === 'client')),
      areOurs: party === 'vehicle',
      isVehicle: (name) => known('vehicle', name),
      isListed: (name) => isListed(party, name),
    });
    for (const one of sorts) {
      const covers = totals.get(one.row);
      if (covers === undefined) continue;
      const label = this.textOf(one.row, own.index);
      one.sort = { is: 'total', label, at: own.index, rest: '', sure: true, covers };
    }
  }

  /** Sets aside what stands under the last total and says something of the sum, and points out what may. */
  private closeTotals(sorts: { row: number; sort: Sort }[]): void {
    const { own } = this;
    if (own === undefined) return;
    const last = sorts.findLast(({ sort }) => sort.is === 'record');
    const isClosed = sorts.some(({ sort }) => sort.is === 'total');
    if (last === undefined || !(isClosed || isSaidOfSum(this.textOf(last.row, own.index)))) return;
    const { table, isListed = nowhere } = this.input;
    const party = own.field.party ?? 'company';
    const what = inSentence(own.field.label);
    const { said, open, total } = underTotal({
      lines: this.namedLines(sorts, own),
      describing: this.describing.flatMap(({ index, field: { key } }) =>
        index === own.index || key === 'vehicle' || key === 'client' ? [] : [index],
      ),
      isListed: (name) => isListed(party, name),
      addsUp: (row, over) => this.isSumOver(row, over),
    });
    for (const one of sorts) {
      const over = said.get(one.row);
      if (over === undefined) continue;
      const where =
        over === null
          ? 'says something of the list over it'
          : `stands under the total on row ${rowAt(table, over)}`;
      one.sort = { is: 'skip', reason: `It ${where} and names no ${what}.` };
    }
    const [first] = open;
    if (total === null || first === undefined) return;
    const names = listed(
      open.slice(0, LINES_QUOTED).map((row) => `"${this.textOf(row, own.index)}"`),
    );
    const [rows, stand, them, they] =
      open.length === 1
        ? ['Row', 'stands', 'it', `it names no ${what}`]
        : ['Rows', 'stand', 'them', 'they name none'];
    const numbers = spans(open.map((row) => rowAt(table, row)));
    const message = `${rows} ${numbers} (${names}) ${stand} under the total on row ${rowAt(table, total)}, which does not count ${them}. Leave ${them} out if ${they}.`;
    const cell = cellAt(table, first, own.index);
    this.out.findings.push(say('under_total', 'warning', message, null, cell));
  }

  /** Leaves out the lines under a ledger that add up what was paid, and what came back. */
  private findSumsBySign(sorts: { row: number; sort: Sort }[]): void {
    const { own, amount } = this;
    const day = this.input.columns.find(({ field }) => field.key === 'date');
    if (own === undefined || amount === undefined || day === undefined) return;
    const lines = sorts.flatMap(({ row, sort }): LedgerLine[] => {
      const exact = sort.is === 'total' ? null : this.input.exactOf(row, amount);
      const isBare = !this.says(row, own) && !this.says(row, day);
      // A line that is left out already is a movement where it has its day, and no sum.
      if (exact === null || (isBare && sort.is !== 'record')) return [];
      return [{ row, amount: D(exact), isBare }];
    });
    const found = sumsBySign(lines);
    for (const one of sorts) {
      const sign = found.get(one.row);
      if (sign !== undefined)
        one.sort = { is: 'skip', reason: `It adds up the ${sign} amounts over it.` };
    }
  }

  /** Whether a row states what some others add up to, in every amount it has. */
  private isSumOver(row: number, over: readonly number[]): boolean {
    const own = this.money.map((column) => this.input.exactOf(row, column));
    if (own.every((stated) => stated === null)) return false;
    return own.every((stated, i) => {
      const column = this.money[i];
      if (stated === null || column === undefined) return true;
      const sum = over.reduce((so, one) => so.plus(this.input.exactOf(one, column) ?? 0), ZERO);
      return sum.eq(stated);
    });
  }

  /** Files a total that its figures give away with the rows it adds up. */
  private takeNamedTotal(
    row: number,
    { label, covers = [] }: Extract<Sort, { is: 'total' }>,
  ): boolean {
    if (covers.length === 0) return false;
    const covered = new Set(covers);
    const places = this.out.records.flatMap(({ index }, place) =>
      covered.has(index) ? [place] : [],
    );
    if (places.length < covers.length) return false;
    const { table } = this.input;
    const rows = covers.map((one) => rowAt(table, one));
    const labels = this.money.flatMap((column) =>
      this.input.exactOf(row, column) === null ? [] : [inSentence(column.field.label)],
    );
    this.skip(row, addsUpRows(rows, listed([...new Set(labels)])));
    this.out.totals.push({ index: row, label, covers: places });
    return true;
  }

  /** Files the figures of the rows over groups as the totals of those. */
  private fileSums({ leads, heads }: Outline): void {
    // Where one column has every type of flow, their sum says nothing.
    if (this.flows !== null) return;
    const places = new Map(this.out.records.map(({ index }, place) => [index, place]));
    for (const [row, { covers }] of [...leads, ...heads]) {
      const own = (covers ?? []).flatMap((under) => places.get(under) ?? []);
      if (own.length === 0) continue;
      const label = this.textOf(row, this.filled(row)[0] ?? 0);
      this.out.totals.push({ index: row, label, covers: own });
    }
    this.out.totals.sort((a, b) => a.index - b.index);
  }

  /** Files the totals that stand over their rows, now that those are known. */
  private fileAhead(): void {
    const count = this.out.records.length;
    for (const { row, total, from, stops } of this.ahead) {
      const { label, rest } = total;
      if (this.flows !== null) {
        const named = this.byName.get(normalizeName(rest));
        if (from > 0 || !this.takeFlows(row, total, named, 0)) this.skip(row, REASONS.totalApart);
        continue;
      }
      const ends = [...this.stops.slice(stops, stops + STOPS_TRIED), count];
      const to = ends.find((end) => this.addsUp(row, this.between(from, end)));
      if (
        to === undefined &&
        from === 0 &&
        this.addsUp(row, this.withRows(0, count, this.beside))
      ) {
        this.skip(row, this.withOthers());
        continue;
      }
      if (to === undefined && this.apart.length > 0) {
        this.skip(row, REASONS.totalApart);
        continue;
      }
      this.skip(row, REASONS.total);
      const isOfAll = from === 0 || OF_THE_LIST.test(label);
      const nearest = isOfAll ? count : (ends.find((end) => end > from) ?? count);
      this.out.totals.push({ index: row, label, covers: range(from, to ?? nearest) });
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

  /** The sums over some records and rows that are none: the cash and other assets listed with them. */
  private readonly withRows =
    (from: number, to: number, rows: readonly number[]) =>
    (column: number): Amount => {
      const read = this.money[column];
      return rows.reduce((sum, row) => {
        const exact = read === undefined ? null : this.input.exactOf(row, read);
        return exact === null ? sum : sum.plus(exact);
      }, this.between(from, to)(column));
    };
  /** Whether a row adds up the records over it with rows among them that are left out. */
  private isOfBoth(row: number, since: number, leftOut: readonly number[]): boolean {
    const { records } = this.out;
    return [since, 0].some((from) => {
      const start = records[from - 1]?.index ?? -1;
      const apart = leftOut.filter((one) => one > start);
      if (apart.length === 0 || records.length - from + apart.length < 2) return false;
      return this.addsUp(row, this.withRows(from, records.length, apart));
    });
  }

  /** Files a total with the records it adds up, or keeps it for later where they are under it. */
  private takeTotal(
    row: number,
    total: Extract<Sort, { is: 'total' }>,
    since: number,
    opened: boolean,
  ): 'filed' | 'ahead' | 'a record' {
    const { label, at, rest, sure, beside, types } = total;
    if (this.takeNamedTotal(row, total)) return 'filed';
    const count = this.out.records.length;
    // The rows of that name so far: the same sector can come again under the next vehicle.
    const named = rest === '' ? undefined : this.byName.get(normalizeName(rest))?.slice();
    const covers: (() => number[])[] = [];
    // Where one column has every type, the rows are not simply added up for a total that names one.
    if (types === undefined || this.flows === null) {
      const [from, to] = since < count ? [since, count] : [this.closed.from, this.closed.to];
      if (named !== undefined && this.addsUp(row, this.over(named))) covers.push(() => named);
      if (this.addsUp(row, this.between(from, to))) covers.push(() => range(from, to));
      if (this.addsUp(row, this.between(0, count))) covers.push(() => range(0, count));
    }
    const part = covers.length > 0 || named !== undefined ? null : this.partOf(row, total);
    if (part?.isExact === true) covers.push(() => part.places);
    const [exact] = covers;
    if (exact === undefined) {
      if (this.takeFlows(row, total, named, since)) return 'filed';
      const withOthers =
        this.addsUp(row, this.withRows(since, count, this.beside.slice(this.besideSince))) ||
        this.addsUp(row, this.withRows(0, count, this.beside));
      if (withOthers || beside === true) {
        this.skip(row, withOthers ? this.withOthers() : REASONS.notInvested);
        return 'filed';
      }
      const isTold = sure || named !== undefined || this.isKnownName(rest);
      if (isTold && (opened || count === 0)) {
        this.ahead.push({ row, total, from: count, stops: this.stops.length });
        return 'ahead';
      }
      // What planned rows add up to is no sum of the ones on record, and neither is a total of both.
      if (isPlanned(rest, true, this.input.kind) || (this.apart.length > 0 && isTold)) {
        this.skip(row, REASONS.totalApart);
        return 'filed';
      }
      if (named === undefined && part === null && this.besideOther.has(row)) {
        this.skip(row, REASONS.totalApart);
        return 'filed';
      }
    }
    if (exact === undefined && !sure && named === undefined && !this.isKnownName(rest)) {
      // Where no name can stand the words name none: it is a total of something not told here.
      if (!this.holdsNames(at) || isTotal(label)) {
        this.skip(row, REASONS.totalApart);
        return 'filed';
      }
      const cell = cellAt(this.input.table, row, this.filled(row)[0] ?? 0);
      this.out.findings.push(maybeTotal(label, cell));
      return 'a record';
    }
    this.skip(row, REASONS.total);
    // One that agrees with nothing is compared with what its words say it adds up.
    const all = OF_THE_LIST.test(label) || (since === count && since > 0);
    const places =
      exact?.() ?? named ?? part?.places ?? (all ? range(0, count) : range(since, count));
    this.out.totals.push({ index: row, label, covers: places });
    return 'filed';
  }

  /**
   * The records that a total of some of them is over, and whether they add up to it: "Total
   * realized", "Subtotal software". Its figures tell, or the column that says how far each row is.
   * Null where neither does.
   */
  private partOf(
    row: number,
    { label, rest, sure }: Extract<Sort, { is: 'total' }>,
  ): { places: number[]; isExact: boolean } | null {
    const state = stateIn(label);
    if (this.flows !== null || OF_THE_LIST.test(label)) return null;
    if (this.input.plain || (rest === '' && !isHowFar(state))) return null;
    const statesOf = ({ index }: TableColumn): string[] =>
      this.out.records.map((record) => stateIn(this.textOf(record.index, index)));
    const told = this.statuses.flatMap((column) => placesInState(state, statesOf(column)));
    const own = told.find((places) => this.addsUp(row, this.over(places)));
    if (own !== undefined) return { places: own, isExact: true };
    const stated = this.amountsOf(row);
    // One amount alone can agree by chance, so it tells only where the words say that it is a total.
    const isTold = sure || stated.filter((one) => one?.isZero() === false).length > 1;
    const run = isTold ? runOver(stated, this.sums, sure ? 1 : 2) : null;
    if (run !== null) return { places: range(run.from, run.to), isExact: true };
    const group = isTold ? this.groupAddedUp(row) : undefined;
    if (group !== undefined) return { places: group, isExact: true };
    const [closest] = told;
    return closest === undefined ? null : { places: closest, isExact: false };
  }

  /** The records that some column tells from the others and that add up to a total, if any do. */
  private groupAddedUp(row: number): number[] | undefined {
    const { records } = this.out;
    if (records.length > MOST_GROUPED) return undefined;
    for (const { index } of this.input.table.columns) {
      if (this.money.some((column) => column.index === index)) continue;
      const says = records.map((record) => this.textOf(record.index, index));
      const own = groupsTold(says).find((places) => this.addsUp(row, this.over(places)));
      if (own !== undefined) return own;
    }
    return undefined;
  }

  /**
   * Files a total of a ledger with the flows whose sum it states, by the types it names or by its
   * figure alone; false when neither tells which flows they are.
   */
  private takeFlows(
    row: number,
    { label, rest, types = NO_TYPES }: Extract<Sort, { is: 'total' }>,
    named: readonly number[] | undefined,
    since: number,
  ): boolean {
    const { flows, amount } = this;
    const stated = amount === undefined ? null : this.input.exactOf(row, amount);
    if (flows === null || stated === null) return false;
    const among = named === undefined ? this.groupsUpTo(since, label) : [named];
    const [first] = among;
    const isTold = types.size > 0 && (rest === '' || named !== undefined);
    const cover =
      flows.coverOf(stated, types, among) ??
      (isTold && first !== undefined && this.apart.length === 0
        ? flows.ofTypes(stated, types, first)
        : null);
    if (cover === null) {
      if (types.size > 0 || !flows.isNet(stated, among)) return false;
      this.skip(row, REASONS.workedOut);
      return true;
    }
    this.skip(row, REASONS.total);
    this.out.totals.push({ index: row, label, covers: cover.places, turned: cover.turned });
    return true;
  }

  /** The records a total can be over: those since the last one, or that it closed, and the whole list. */
  private groupsUpTo(since: number, label: string): Flows[] {
    const count = this.out.records.length;
    const group = since < count ? { from: since, to: count } : this.closed;
    const all = { from: 0, to: count };
    return OF_THE_LIST.test(label) ? [all, group] : [group, all];
  }

  /** Whether the name of a record could stand in a column. */
  private holdsNames(at: number): boolean {
    return this.input.columns.some(
      ({ index, field: { type, key } }) =>
        index === at && (type === 'name' || IDENTITY[this.input.kind].includes(key)),
    );
  }

  /** Whether what a total names is a record's name anywhere in the file. */
  private isKnownName(name: string): boolean {
    const { known } = this.input;
    return (['vehicle', 'client', 'sponsor', 'fund'] as const).some((party) => known(party, name));
  }

  /**
   * What a row is that holds amounts, no word of what they are, and exactly the sum of rows above
   * it: a total, or in a ledger the net of its flows, which is no sum. Null when it is neither.
   */
  private silentTotal(
    row: number,
    since: number,
  ): { total: TotalRow | null; reason?: string } | null {
    const { columns } = this.input;
    // Where the title names whose the payments are, a line without a day is all that can add them up.
    const day = columns.find(({ field: { key } }) => key === 'date');
    if (this.identity.length === 0 && this.describing.length === 0)
      if (day === undefined || this.says(row, day)) return null;
    // A multiple or a return beside the sums is worked out like them.
    const other = columns.some(
      (column) =>
        !isMoney(column.field) && !BESIDE_SUMS.has(column.field.type) && this.says(row, column),
    );
    if (other) return null;
    const covers = this.silentCover(row, since);
    if (covers.length > 1) return { total: { index: row, label: '', covers } };
    if (this.isOfBoth(row, since, [...this.apart, ...this.valued]))
      return { total: null, reason: REASONS.totalApart };
    const beside = this.beside.slice(this.besideSince);
    if (this.isOfBoth(row, since, beside) || this.isOfBoth(row, 0, this.beside))
      return { total: null, reason: this.withOthers() };
    const { flows, amount } = this;
    const stated = amount === undefined ? null : this.input.exactOf(row, amount);
    if (flows === null || stated === null) return null;
    const among = this.groupsUpTo(since, '');
    const cover = flows.coverOf(stated, NO_TYPES, among);
    if (cover !== null && cover.places.length > 1)
      return { total: { index: row, label: '', covers: cover.places, turned: cover.turned } };
    return flows.isNet(stated, among) ? { total: null } : null;
  }
  private silentCover(row: number, since: number): number[] {
    const count = this.out.records.length;
    for (const from of [since, 0])
      if (count - from > 1 && this.addsUp(row, this.between(from, count)))
        return range(from, count);
    // Under a list in several currencies the sum of each stands beside its name alone.
    const currency = this.currencyAt(row);
    if (currency === null) return [];
    const own = this.out.records.flatMap(({ index }, place) =>
      this.currencyAt(index) === currency ? [place] : [],
    );
    return own.length > 1 && this.addsUp(row, this.over(own)) ? own : [];
  }

  /**
   * A row of the workbook that calls itself a total of something, and is one. Every row there is a
   * record, so the word alone does not tell: it names a vehicle, or it adds up the rows it names or
   * the ones over it. "Total Sample Beach I" is no company, and "Total Cedar Systems" is.
   */
  private calledTotal(
    row: number,
    since: number,
  ): { total: TotalRow | null; reason?: string } | null {
    const { describing, out } = this;
    const at = describing.find(({ index }) => TOTAL.test(this.textOf(row, index)))?.index;
    if (at === undefined || this.isList) return null;
    const { columns, table } = this.input;
    const label = this.textOf(row, at);
    const rest = restOfTotal(label);
    const vehicle = columns.find(({ field }) => field.key === 'vehicle');
    const names = (index: number): boolean => {
      const text = vehicle === undefined ? '' : this.textOf(index, vehicle.index);
      // A vehicle can be called so itself: "Total Return Fund I".
      return normalizeName(text) !== normalizeName(label) && isTotalOf(rest, text);
    };
    const ofVehicle = out.records.flatMap(({ index }, place) => (names(index) ? [place] : []));
    if (ofVehicle.length > 0) return { total: { index: row, label, covers: ofVehicle } };
    if (names(row)) return { total: null };
    const named = this.byName.get(normalizeName(rest));
    if (named !== undefined && this.addsUp(row, this.over(named)))
      return { total: { index: row, label, covers: named.slice() } };
    const isBare = !columns.some(
      (column) =>
        column.index !== at &&
        !isMoney(column.field) &&
        !BESIDE_SUMS.has(column.field.type) &&
        !BESIDE_TOTALS.has(column.field.key) &&
        this.says(row, column),
    );
    if (!isBare || at === vehicle?.index) return null;
    const covers = this.silentCover(row, since);
    if (covers.length > 0) return { total: { index: row, label, covers } };
    const doubt = maybeTotal(label, cellAt(table, row, at));
    const isSaid = isTotal(label) || out.findings.some(({ message }) => message === doubt.message);
    if (!isSaid) out.findings.push(doubt);
    return null;
  }

  /* ---- Names alone over a group ---- */

  /**
   * What each line that holds one text is, a heading over the rows under it or a note, and the
   * titles that are the headings of the first rows.
   */
  private sectionsOf(sorts: readonly { row: number; sort: Sort }[]): {
    found: Map<number, Heading>;
    first: OpenHeading[];
  } {
    const { table } = this.input;
    const lastHeaded = Math.max(
      ...table.columns.flatMap(({ index, heading }) => (heading.text === '' ? [] : [index])),
    );
    const wide = new Set(
      mergedRanges(table.grid).flatMap(({ top, left, right }) => (right > left ? [top] : [])),
    );
    const headings: HeadingRow[] = [];
    const lines: WhenLine[] = [];
    const found = new Map<number, Heading>();
    /** The first record under a line, or null when no record comes before the end or a total. */
    let next: number | null = null;
    for (const { row, sort } of [...sorts].reverse()) {
      if (isRow(sort) || sort.is === 'lead') next = row;
      else if (sort.is === 'total') next = null;
      if (sort.is === 'when') {
        const { at, text } = sort;
        const field = next === null ? undefined : this.dayGiven(sort, next);
        const reason =
          next === null
            ? REASONS.note
            : field === undefined
              ? REASONS.when
              : givesTheir(inSentence(field.label));
        found.set(row, { text, reason, open: null });
        if (field !== undefined) this.dayHeadings.set(row, at);
        else if (next !== null) lines.unshift({ row, next, sort });
      }
      if (sort.is !== 'alone') continue;
      const { at, text, label } = sort;
      const line = lineOver(text, label);
      // "Amounts in EUR" over some rows is said of them, and no remark.
      const isRemark =
        !(line.isNobody && isMeasured(line)) && isNote(label === null ? text : `${label}: ${text}`);
      const isName = line.label === null && table.lines?.has(row) !== true && this.isNameOfList(at);
      if (next === null || at > lastHeaded || isRemark) {
        if (isName && !isRemark) next = row;
        else found.set(row, { text, reason: REASONS.note, open: null });
        continue;
      }
      if (isName && !wide.has(row)) {
        next = row;
        continue;
      }
      headings.unshift(this.headingAt(row, at, line, next));
    }
    const records = sorts.flatMap(({ row, sort }) => (sort.is === 'record' ? [row] : []));
    const titles = next === null ? [] : this.namedTitles(next);
    if (next !== null) this.out.ofFirst = this.titleOfBlock(headings, next);
    const first = this.filed(titles, headings, records, found);
    this.dateGroups(lines, sorts, found);
    this.sayOnlyNames(sorts, found);
    return { found, first };
  }

  private headingAt(row: number, at: number, line: LineOver, next: number): HeadingRow {
    const [name] = this.identity;
    const under = name === undefined ? '' : (this.cell(next, name.index)?.text ?? '');
    const column = this.input.columns.find(({ index }) => index === at);
    const cell = cellAt(this.input.table, row, at);
    return { index: row, line, cell, inColumn: column?.field.key ?? null, under, next };
  }

  /**
   * The title that says what the first rows are in, where a line over later ones says it of those
   * and has the headings under it once more: "Holdings (USD)" and "Holdings (EUR)" are two blocks,
   * and neither speaks of the other.
   */
  private titleOfBlock(headings: readonly HeadingRow[], first: number): string[] {
    const { table } = this.input;
    const inOne = headings.filter(({ line }) => line.said.currency !== null);
    const isBlock = inOne.some(({ index, next }) =>
      [...table.repeats].some((row) => row > index && row < next),
    );
    if (!isBlock || inOne.some(({ next }) => next === first)) return [];
    const said = range(table.top, table.headerTop).flatMap((row) =>
      this.filled(row).flatMap((column) =>
        lineOver(this.textOf(row, column)).said.currency === null ? [] : cellAt(table, row, column),
      ),
    );
    return said.slice(-1);
  }

  /** The lines over the table that hold a name, which can be the heading of the first rows. */
  private namedTitles(next: number): HeadingRow[] {
    const { table } = this.input;
    return range(table.top, table.headerTop).flatMap((row) => {
      const [first, ...others] = this.filled(row);
      if (first === undefined || this.cell(row, first)?.kind !== 'text') return [];
      const text = this.textOf(row, first);
      const [second] = others;
      const isPair = others.length === 1 && isLabel(text);
      // The day or the unit can stand at the other end of the line.
      if (!isPair && !others.every((column) => this.namesNobody(row, column))) return [];
      const at = isPair ? (second ?? first) : first;
      const line = lineOver(this.textOf(row, at), isPair ? unmarked(text, ': ') : null);
      const [name] = line.label === null ? namesInTitle(text) : [line.name];
      if (line.isNobody || name === undefined) return [];
      return [this.headingAt(row, at, { ...line, name }, next)];
    });
  }

  private namesNobody(row: number, column: number): boolean {
    const cell = this.cell(row, column);
    return cell?.kind === 'date' || (cell?.kind === 'text' && lineOver(cell.text).isNobody);
  }

  /**
   * Files each heading over a group with what it gives the rows under it. Where the ones of later
   * rows say whose they are and the first rows stand under none, their title is the heading of
   * those: each block of such a sheet has one, and the first stands over the headings.
   */
  private filed(
    titles: readonly HeadingRow[],
    headings: readonly HeadingRow[],
    records: readonly number[],
    found: Map<number, Heading>,
  ): OpenHeading[] {
    const columns = this.input.columns.filter(
      (column) => column.index !== this.mixed && records.some((row) => this.says(row, column)),
    );
    const columnOf = (key: string): ReadColumn | undefined =>
      columns.find(({ field }) => field.key === key);
    const all = [...titles, ...headings];
    const given = whatSectionsGive(all, {
      ...this.input,
      gives: (key) => columnOf(key) !== undefined,
    });
    const day = DAY_OF[this.input.kind];
    const hasDays = day === undefined || columnOf(day) !== undefined;
    const first: OpenHeading[] = [];
    all.forEach((heading, i) => {
      const { index, next } = heading;
      const told = given[i] ?? { is: 'unknown' };
      // Over the first rows there is nothing yet that they could add up.
      const isFirst = told.is === 'sums' && !records.some((row) => row < index);
      const what: SectionGives = isFirst ? { is: 'unknown' } : told;
      if (i < titles.length) {
        const field = what.is === 'given' ? what.field : null;
        const same = given.findIndex(
          (one, j) => j > i && one.is === 'given' && one.field === field,
        );
        const over = same < 0 ? undefined : all[same];
        // The nearest title counts, and only where no heading of the same stands over the first row.
        if (field === null || over === undefined || over.index <= next) return;
      }
      const column = what.is === 'in column' ? columnOf(what.field)?.use.column : undefined;
      const said = this.headingOf(heading, what, column);
      this.sayDay(heading, hasDays);
      const isUnder = all[i - 1]?.next === next && i > titles.length;
      const isOuter = all[i + 1]?.next === next && i >= titles.length;
      const joins = isUnder && what.is === 'nobody' && given[i + 1]?.is !== 'nobody';
      const open = said.open === null ? null : { ...said.open, isOuter, joins };
      found.set(index, { ...said, open: i < titles.length ? null : open });
      if (i >= titles.length || open === null) return;
      first.push(open);
      this.out.titles.push(open.cell);
    });
    return first;
  }

  /** One heading with its reason on the page and what it says while it is in force. */
  private headingOf(
    { line, cell }: AloneRow,
    gives: SectionGives,
    column: TableColumn | undefined,
  ): Heading {
    const { kind } = this.input;
    const { name, whole, said, label } = line;
    const open = (field: string | null, text: string): OpenHeading => {
      const names = [text, name, whole].flatMap((one) => [one, restOfTotal(one)]);
      const called = [...new Set(names.map(normalizeName))].filter((one) => one !== '');
      return { field, text, cell, line, names: called };
    };
    const fieldLabel = (key: string): string => inSentence(bookField(kind, key)?.label ?? key);
    const over = 'It is a heading over the rows under it';
    switch (gives.is) {
      case 'given':
        return {
          text: gives.text,
          reason: givesTheir(fieldLabel(gives.field)),
          open: open(gives.field, gives.text),
        };
      case 'in column': {
        const where = column === undefined ? 'a column' : columnWords(column);
        const reason = `${over}, and ${where} gives the ${fieldLabel(gives.field)} of each.`;
        return { text: name, reason, open: open(null, name) };
      }
      case 'placeless': {
        const record = BOOK_KIND_SPECS[kind].label.toLowerCase();
        const what = gives.what ?? inSentence(label ?? '');
        const reason = `${over}. It gives their ${what}, and a ${record} is recorded without one.`;
        return { text: name, reason, open: open(null, name) };
      }
      case 'figure':
        return { text: name, reason: REASONS.figure, open: null };
      case 'nobody': {
        const ofUnit =
          said.unit === null && said.oddUnit === null ? REASONS.nobody : REASONS.unitOver;
        const isCurrency = said.currency !== null || said.noCurrency !== null;
        const reason = isCurrency ? givesTheir('currency') : ofUnit;
        return { text: name, reason, open: isMeasured(line) ? open(null, name) : null };
      }
      case 'how far':
        return { text: name, reason: REASONS.howFar, open: open(null, name) };
      case 'planned':
      case 'actual': {
        const planned = this.ofPlans ? REASONS.otherCaseOver : REASONS.plannedOver;
        const reason = gives.is === 'planned' ? planned : REASONS.nobody;
        return { text: name, reason, open: { ...open(null, name), plan: gives.is } };
      }
      case 'not made': {
        const made = NO_RECORD[kind]?.made ?? '';
        const reason = gives.isAsked
          ? REASONS.howFar
          : `${over}, and says that they are not ${made} yet.`;
        const notMade = gives.isAsked ? 'asked' : 'left out';
        return { text: name, reason, open: { ...open(null, name), notMade } };
      }
      case 'sums':
        return {
          text: name,
          reason: REASONS.sumsOver,
          open: { ...open(null, name), isOfSums: true },
        };
      case 'unknown':
        return {
          text: name,
          reason: REASONS.notKnown,
          open: { ...open(null, name), isUnknown: true },
          isOpen: true,
        };
    }
  }

  /** Says that the day beside a name is not read, where the rows have their own or it is none. */
  private sayDay({ line: { day }, cell }: AloneRow, hasDays: boolean): void {
    if (day === null || (!hasDays && day.iso !== null)) return;
    const why = hasDays ? 'each row has its own date' : 'it is no full date or could be two';
    const message = `The heading in ${cell} also says "${day.words}". That is not read: ${why}.`;
    this.out.findings.push(say('day_over', hasDays ? 'note' : 'warning', message, null, cell));
  }

  /* ---- Days alone over a group ---- */

  /** Gives the rows under a quarter or a day that stands alone over them that day, where no column does. */
  private dateGroups(
    lines: readonly WhenLine[],
    sorts: readonly { row: number; sort: Sort }[],
    found: Map<number, Heading>,
  ): void {
    const { table, kind, columns, upTo } = this.input;
    const field = bookField(kind, DAY_OF[kind] ?? '');
    const records = sorts.flatMap(({ row, sort }) => (sort.is === 'record' ? [row] : []));
    const isGiven = columns.some(
      (column) =>
        column.use.of !== undefined ||
        (column.field === field && records.some((row) => this.says(row, column))),
    );
    if (field === undefined || isGiven) return;
    const groups: { line: WhenLine; stop: DayStop; year: number | null }[] = [];
    let year: number | null = null;
    lines.forEach((line, i) => {
      const { row, next, sort } = line;
      const { at, text, day, yearless, isYear } = sort;
      if (isYear) year = day === null ? null : Number(day.slice(0, 4));
      // "2025" right over "Q3" is the year of it. By itself it is the year of a company's figures,
      // and over anything else as likely the one the investments were made in.
      const isOver = lines[i + 1]?.next === next;
      if (yearless === null || (isYear && (isOver || kind !== 'quarter'))) return;
      const own = day ?? (year === null ? null : dayInYear(yearless, year));
      const stop = { text, cell: cellAt(table, row, at), day: own, yearless, isYear };
      groups.push({ line, stop, year });
    });
    if (!this.areOfFigures(groups, records)) {
      this.sayOtherDays(groups);
      return;
    }
    const stops = groups.map(({ stop }) => stop);
    const lacking = stops.filter(({ day }) => day === null);
    const dated = lacking.length === 0 ? null : datesOf(stops, upTo);
    if (lacking.length > 0 && dated === null) this.out.open = { stops: lacking, upTo };
    if (dated !== null) {
      const { days, because, isLoose = false } = dated;
      const taken = stops.flatMap(({ text, cell, day }, i) =>
        day === null ? [{ text, cell, day: days[i] ?? '', because, isLoose }] : [],
      );
      this.out.findings.push(...sayYears(taken));
    }
    const reason = givesTheir(inSentence(field.label));
    groups.forEach(({ line: { row, sort }, stop: { day, cell } }, i) => {
      const { text } = sort;
      const names = [normalizeName(text)];
      const open = {
        field: field.key,
        text: day ?? dated?.days[i] ?? text,
        cell,
        line: null,
        names,
      };
      found.set(row, { text, reason, open });
    });
  }

  /** Says which days over some rows are not taken for the one of their figures, where the sheet gives another. */
  private sayOtherDays(groups: readonly { line: WhenLine; stop: DayStop }[]): void {
    const { day, table } = this.input;
    const others = groups.filter(({ stop }) => stop.day !== null && stop.day !== day);
    const [first, second] = others;
    if (day === null || first === undefined) return;
    const rows = spans(others.map(({ line }) => rowAt(table, line.row)));
    const words = listed(others.slice(0, LINES_QUOTED).map(({ stop }) => `"${stop.text}"`));
    const [what, stand, name] =
      second === undefined
        ? ['Row', 'stands', 'names another day']
        : ['Rows', 'stand', 'name other days'];
    const message = `${what} ${rows} (${words}) ${stand} over some rows and ${name} than the one they are read as of, ${dateWords(day)}. Check that this is right.`;
    this.out.findings.push(say('day_over', 'warning', message, null, first.stop.cell));
  }

  /**
   * Whether the quarters and days over groups of rows are the ones their figures are of. A
   * company's always are. Over a schedule they can be when its investments were made, so there they
   * say it themselves ("as of"), are after the day of the sheet, come back over the same names, or
   * one stands over all the rows.
   */
  private areOfFigures(
    groups: readonly { line: WhenLine; stop: DayStop }[],
    records: readonly number[],
  ): boolean {
    const [first, second] = groups;
    if (first === undefined) return false;
    if (this.input.kind === 'quarter') return true;
    if (groups.every(({ line }) => SAYS_OF_WHEN.test(line.sort.text))) return true;
    const { day } = this.input;
    if (second === undefined && records.every((row) => row > first.line.row))
      return day === null || day === first.stop.day || first.stop.day === null;
    if (day !== null && groups.some(({ stop }) => stop.day !== null && stop.day > day)) return true;
    const seen = new Map<string, number>();
    return records.some((row) => {
      const group = groups.findLastIndex(({ line }) => line.row < row);
      const name = this.identity
        .map(({ index }) => normalizeName(this.textOf(row, index)))
        .join('|');
      const before = seen.get(name) ?? group;
      seen.set(name, group);
      return group >= 0 && before !== group && name.replaceAll('|', '') !== '';
    });
  }

  /** The date that a day alone gives the rows under it, when they leave the column it stands in blank. */
  private dayGiven(
    { at, isDay }: Extract<Sort, { is: 'when' }>,
    next: number,
  ): BookField | undefined {
    if (!isDay || this.cell(next, at) !== undefined) return undefined;
    const column = this.input.columns.find(({ index }) => index === at);
    return column?.field.type === 'date' || column?.field.type === 'quarter_end'
      ? column.field
      : undefined;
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
      // One that names nobody is no record either way, and is said to be left out.
      if (sort.is !== 'alone' || this.ofNobody(row) !== null) continue;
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
    leads: Outline['leads'] = new Map(),
  ): Map<number, Map<number, { cell: BookCell; at: string }>> {
    const carried = new Map<number, Map<number, { cell: BookCell; at: string }>>();
    const give = (row: number, column: number, from: number): void => {
      const cell = this.cell(from, column);
      if (cell === undefined) return;
      const here = carried.get(row) ?? new Map<number, { cell: BookCell; at: string }>();
      here.set(column, { cell, at: cellAt(this.input.table, from, column) });
      carried.set(row, here);
    };
    const put = (row: number, column: number, from: number): void => {
      if (this.cell(row, column) === undefined) give(row, column, from);
    };
    // The nearest one over a row comes last, and a dash under its name is a blank.
    for (const [from, { under, gives }] of leads)
      for (const column of gives)
        for (const row of under) if (!this.says(row, column)) give(row, column.index, from);
    // The name over a block holds for its lines and not for the sum under them.
    const sums = this.input.plain ? new Set<number>() : sumsWithoutWords(this.input.table);
    const records = new Set(
      sorts.flatMap(({ row, sort }) =>
        !sums.has(row) && (isRow(sort) || (sort.is === 'alone' && !sections.has(row))) ? [row] : [],
      ),
    );
    const asides = new Set(sorts.flatMap(({ row, sort }) => (sort.is === 'aside' ? [row] : [])));
    this.carryMerged(records, put);
    if (this.input.plain) return carried;
    let day: number | null = null;
    for (const { row, sort } of sorts) {
      if (sections.has(row) || sort.is === 'total') day = this.dayHeadings.has(row) ? row : null;
      const at = day === null ? undefined : this.dayHeadings.get(day);
      if (day !== null && at !== undefined && records.has(row)) put(row, at, day);
    }

    const names = this.input.columns.filter(
      ({ field }) => !isMoney(field) && (field.type === 'name' || field.required === true),
    );
    const isFilled = (row: number, { index }: ReadColumn): boolean =>
      this.cell(row, index) !== undefined || carried.get(row)?.has(index) === true;
    const securities = this.carrySecurities(sorts, records, names, isFilled, put);
    const rows = sorts.flatMap(({ row }) =>
      records.has(row) && !securities.has(row) ? [row] : [],
    );
    // What an investment is worth is one of its lines too, though it is no payment.
    const lines = sorts.flatMap(({ row, sort }) =>
      (records.has(row) || (sort.is === 'skip' && sort.reason === REASONS.valueAtDate)) &&
      !securities.has(row)
        ? [row]
        : [],
    );
    // A sector over its companies is written once like a vehicle, and inside one.
    const groups = this.input.columns
      .filter((column) => names.includes(column) || column.field.type === 'term')
      .sort((a, b) => a.index - b.index);
    // A name on a row that is left out stands over the rows under it like any other.
    const naming = sorts.flatMap(({ row, sort }) =>
      records.has(row) || isLeftOut(sort) ? [row] : [],
    );
    let isOutline = false;
    for (const column of groups) {
      let outside: ReadonlySet<number> | undefined;
      const begins = (row: number): boolean =>
        (outside ??= this.nextOutside(column, groups, naming)).has(row);
      const isProven = this.isClosedByTotals(column, sorts, records);
      const how = this.isOfNobody(column, rows)
        ? null
        : this.isWrittenOnce(column, lines, isFilled, { asides, begins, isProven, isOutline });
      if (how === null) {
        this.carryFirm(column, rows, put);
        continue;
      }
      const under: number[] = [];
      for (const [row, from] of this.fromAbove(column, groups, sorts, { records, begins })) {
        put(row, column.index, from);
        if (records.has(row) && !asides.has(row)) under.push(rowAt(this.input.table, row));
      }
      if (under.length === 0) continue;
      isOutline = true;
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

  /** Whether a row without the name of a person has an address of its own: a mailbox, and not the person over it. */
  private isOfNobody({ field, index }: ReadColumn, rows: readonly number[]): boolean {
    if (this.input.kind !== 'contact' || field.key !== 'fullName') return false;
    const email = this.input.columns.find((column) => column.field.key === 'email');
    return (
      email !== undefined &&
      rows.some((row) => this.cell(row, index) === undefined && this.says(row, email))
    );
  }

  /** A firm written once over its people, found by where their addresses are. */
  private carryFirm(
    { field, index, letter }: ReadColumn,
    rows: readonly number[],
    put: (row: number, column: number, from: number) => void,
  ): void {
    const email = this.input.columns.find((column) => column.field.key === 'email');
    if (this.input.kind !== 'contact' || field.key !== 'sponsor' || email === undefined) return;
    const people = rows.map((row) => ({
      row,
      firm: this.textOf(row, index),
      email: this.textOf(row, email.index),
    }));
    const { from, sure } = firmsFromAbove(people);
    for (const [row, above] of from) put(row, index, above);
    if (from.size === 0) return;
    const where = sure ? ' where the address is at the same place.' : '. Check that this is right.';
    this.out.findings.push(
      say(
        'carried_down',
        sure ? 'note' : 'warning',
        `Column ${letter} gives a ${inSentence(field.label)} once over its people: a blank cell is read as the one above it${where}`,
        field.key,
      ),
    );
  }

  /** The rows where the next group outside the ones of a column begins: the next vehicle, over its sectors. */
  private nextOutside(
    column: ReadColumn,
    groups: readonly ReadColumn[],
    rows: readonly number[],
  ): Set<number> {
    const begins = new Set<number>();
    for (const { index } of groups) {
      if (index >= column.index) continue;
      let last: string | undefined;
      for (const row of rows) {
        const text = this.cell(row, index)?.text;
        if (text === undefined) continue;
        if (last !== undefined && last !== text) begins.add(row);
        last = text;
      }
    }
    return begins;
  }

  /** The rows that leave a column of groups blank, each with the row that names its group. */
  private fromAbove(
    column: ReadColumn,
    groups: readonly ReadColumn[],
    sorts: readonly { row: number; sort: Sort }[],
    { records, begins }: { records: ReadonlySet<number>; begins: GroupsSeen['begins'] },
  ): [row: number, from: number][] {
    const own = IDENTITY[this.input.kind];
    /** Whether a total is of a group inside this one, so that this one goes on: a sector of a vehicle. */
    const isInside = ({ at, rest }: Extract<Sort, { is: 'total' }>, from: number): boolean =>
      column.index < at &&
      groups.some(({ index, field }) => index === at && !own.includes(field.key)) &&
      !isTotalOf(rest, this.textOf(from, column.index));
    const found: [number, number][] = [];
    let from: number | null = null;
    for (const { row, sort } of sorts) {
      const isRecord = records.has(row);
      if (!isRecord && !isLeftOut(sort)) {
        const goesOn = sort.is === 'total' && from !== null && isInside(sort, from);
        if (sort.is !== 'skip' && !goesOn) from = null;
        continue;
      }
      if (begins(row)) from = null;
      if (this.cell(row, column.index) !== undefined) {
        // "Cash" is no name, and the vehicle beside it is one.
        if (isRecord || !isBesideInvestments(this.textOf(row, column.index))) from = row;
      } else if (isRecord && this.isOfOneCompany(column) && this.namesCompany(row)) from = null;
      else if (from !== null) found.push([row, from]);
    }
    return found;
  }

  /** Whether a total by the name over some blank cells closes them: "Sample Beach Co-Invest I Total". */
  private isClosedByTotals(
    { index }: ReadColumn,
    sorts: readonly { row: number; sort: Sort }[],
    records: ReadonlySet<number>,
  ): boolean {
    let name = '';
    let isBlank = false;
    for (const { row, sort } of sorts) {
      const cell = records.has(row) ? this.cell(row, index) : undefined;
      if (cell !== undefined) name = cell.text;
      if (records.has(row)) isBlank = cell === undefined;
      else if (sort.is === 'total' && isBlank && isTotalOf(sort.rest, name)) return true;
    }
    return false;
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
        if (isLeftOut(sort) && this.cell(row, company.index) !== undefined) from = row;
        else if (sort.is !== 'skip') from = null;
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

  /** Whether a column holds what belongs to the company of its row, which another company ends. */
  private isOfOneCompany({ field }: ReadColumn): boolean {
    return OF_ONE_COMPANY[this.input.kind]?.includes(field.key) ?? false;
  }
  /** Whether a row names its company itself. */
  private namesCompany(row: number): boolean {
    return this.identity.some(({ index }) => this.cell(row, index) !== undefined);
  }

  /** Whether a field names what a row is of, or the day it is of. */
  private tellsRowsApart({ key, type }: BookField): boolean {
    const { kind } = this.input;
    const isDay = type === 'date' || type === 'quarter_end';
    return (
      IDENTITY[kind].includes(key) ||
      (OF_ONE_COMPANY[kind]?.includes(key) ?? false) ||
      (isDay && !PASSING_DATES.has(key))
    );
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
   * no two rows in turn repeat a name of the same group. One blank is enough where a total by the
   * name over it closes it, inside a group that is itself written once, and in a list without
   * figures under a name that comes first and that no row can do without: a firm over two of its
   * people. Money is never put under a name on so little. A sector and the like, which a row can do
   * without, has to stand once in all, and a person is told. A blank among the other facts of a row
   * is a gap of that row.
   */
  private isWrittenOnce(
    column: ReadColumn,
    rows: readonly number[],
    isFilled: (row: number, column: ReadColumn) => boolean,
    { asides, begins, isProven, isOutline }: GroupsSeen,
  ): 'mostly' | 'seldom' | null {
    // The company over a class tells its rows from those of another company, not from each other.
    const isInside = this.isOfOneCompany(column);
    const tell = this.input.columns.filter(
      (other) =>
        other !== column &&
        this.tellsRowsApart(other.field) &&
        !(isInside && this.identity.includes(other)) &&
        rows.every((row) => isFilled(row, other)),
    );
    if (tell.length === 0 || tell.some(({ index }) => index < column.index)) return null;
    if (this.cell(rows[0] ?? -1, column.index) === undefined) return null;
    let blank = 0;
    let before: string | null = null;
    let wasAside = false;
    const named = new Set<string>();
    for (const row of rows) {
      const text = this.cell(row, column.index)?.text ?? null;
      const isAside = asides.has(row);
      if (text === null) blank += 1;
      else {
        // A row that was replaced is often followed by the one in its place.
        if (text === before && !isAside && !wasAside && !begins(row)) return null;
        named.add(text);
      }
      before = text;
      wasAside = isAside;
    }
    if (isProven) return 'mostly';
    const isMost = blank * 2 >= rows.length;
    const { type, required } = column.field;
    if (type === 'term' && required !== true) {
      const isOnce = named.size > 1 && named.size + blank === rows.length;
      return isOutline || (isMost && isOnce) ? 'seldom' : null;
    }
    if (isMost) return 'mostly';
    if (isOutline) return 'seldom';
    const { columns, kind } = this.input;
    const comesFirst = columns.every(({ index }) => index >= column.index);
    const isOver = OF_ONE_COMPANY[kind] !== undefined && IDENTITY[kind].includes(column.field.key);
    const isNeeded = comesFirst && ((type === 'name' && required === true) || isOver);
    return isNeeded && this.isList ? 'seldom' : null;
  }
}

/** What a line alone says that is over the day of the figures under it, and of nothing else. */
const SAYS_OF_WHEN = /\b(?:as (?:of|at)|end(?:ed|ing|s)?|valued|valuation)\b/i;

const LINES_QUOTED = 3;

/** What stands beside a total of a vehicle that is no more than its place, its day and a remark. */
const BESIDE_TOTALS: ReadonlySet<string> = new Set([
  'vehicle',
  'asOf',
  'date',
  'periodEnd',
  'note',
]);
/** What is said of a row whose name starts like a total and that nothing proves to be one. */
const maybeTotal = (label: string, cell: string): BookFinding =>
  say(
    'maybe_total',
    'warning',
    `"${label}" starts like a total and adds up no rows above it, so it is read as a name. Leave the row out if it is a total.`,
    null,
    cell,
  );

/** Dates that go with a row, not with what it is of. */
const PASSING_DATES = new Set([
  'entryDate',
  'exitDate',
  'commitmentDate',
  'finalCloseDate',
  'investmentPeriodEnd',
  'termEnd',
  'plannedExit',
  'accruesFrom',
  'firstCompounding',
  'expiryDate',
  'maturityDate',
]);
/** What tells the rows of one company apart where neither a name nor a day does: its classes, and the rights of a class. */
const OF_ONE_COMPANY: Partial<Record<BookKind, readonly string[]>> = {
  security: ['securityClass'],
  security_right: ['securityClass', 'rightType'],
};
const FIGURES: ReadonlySet<BookFieldType> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'quantity',
  'count',
]);
const BESIDE_SUMS: ReadonlySet<BookFieldType> = new Set([
  'currency',
  'percent',
  'multiple',
  'quantity',
]);
const NOTHING_CARRIED: RecordRow['carried'] = new Map();
const range = (from: number, to: number): number[] =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** Whether a row holds a record, taken or not. */
const isRow = ({ is }: Sort): boolean => is === 'record' || is === 'aside';

const nowhere = (): boolean => false;
/** The lines of a table for its outline. What stands under "By sector" is no part of it. */
function linesOf(sorts: readonly { row: number; sort: Sort }[]): OutlineLine[] {
  const lines: OutlineLine[] = [];
  let isApart = false;
  for (const { row, sort } of sorts) {
    const line = lineOf(row, sort);
    if (line?.is === 'line' || line?.is === 'total')
      isApart = sort.is === 'alone' && isOfSums(sort.text) && lines.some(({ is }) => is === 'row');
    if (line !== null && !(isApart && line.is === 'row')) lines.push(line);
  }
  return lines;
}
/** A row as its outline has it; null for an empty one, and for one that was replaced or is planned. */
function lineOf(row: number, sort: Sort): OutlineLine | null {
  switch (sort.is) {
    case 'record':
      return { row, is: 'row' };
    case 'aside':
      return sort.reason === REASONS.leftOut ? { row, is: 'row' } : null;
    case 'total':
      return { row, is: 'total', rest: sort.rest };
    case 'skip':
      if (sort.reason === REASONS.empty) return null;
      return sort.reason === REASONS.notInvested
        ? { row, is: 'beside' }
        : { row, is: 'line', at: null };
    case 'alone':
    case 'when':
      return { row, is: 'line', at: sort.at };
    case 'lead':
      return null;
  }
}

/** What a ledger is of: a heading of the one ends a heading of the other. */
const isInvestment = (field: string): boolean => field === 'company' || field === 'fund';

/**
 * The headings in force once one more is read. One of a field already in force takes its place
 * and ends the ones inside it; one right under another goes inside it. One that gives no field
 * takes the place of the last such, or of the first when it is an outer one itself.
 */
function nested(open: readonly OpenHeading[], next: OpenHeading, inside: boolean): OpenHeading[] {
  const beside = besideLast(open, next, inside);
  if (beside !== null) return beside;
  const isPlan = next.plan !== undefined;
  const isSame = ({ field, plan, inPlaceOf }: OpenHeading): boolean =>
    // "Projected" ends "Actual", and neither ends a name or is ended by one inside it.
    isPlan || plan !== undefined
      ? isPlan && plan !== undefined
      : field === next.field ||
        (inPlaceOf !== undefined && inPlaceOf === next.field) ||
        (!inside &&
          field !== null &&
          next.field !== null &&
          isInvestment(field) &&
          isInvestment(next.field));
  const isInner = next.field === null && !isPlan && next.isOuter !== true;
  const at = isInner ? open.findLastIndex(isSame) : open.findIndex(isSame);
  const stays = at < 0 || (inside && next.field === null && !isPlan);
  return [...(stays ? open : open.slice(0, at)), next];
}

/** What the last heading in force that says it has the amounts in. */
function saidOver<T>(
  open: readonly OpenHeading[],
  read: (said: Measure) => readonly [T | null, string | null],
): SaidOver<T> | null {
  for (const { line, cell } of [...open].reverse()) {
    const [named, odd] = line === null ? [null, null] : read(line.said);
    if (line !== null && (named !== null || odd !== null))
      return { named, words: line.words, cell };
  }
  return null;
}

/** Sorts the rows of a table into records and the rows that are none, each with its reason. */
export const sortRows = (input: SortInput): SortedRows => new Sorter(input).run();
