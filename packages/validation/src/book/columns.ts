import { D } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import type { BookFinding, BookKind, BookScale } from '@pb/contracts';
import { accountsAmong } from './bank-accounts.js';
import { bookField } from './kinds.js';
import type { BookField } from './kinds.js';
import { UNIT_WORDS } from './measures.js';
import { marksOfNames } from './note-marks.js';
import type { BookCell } from './reading.js';
import type { ColumnUse } from './recognize.js';
import { inSentence, listed, moneyWords, say, spans, upper } from './say.js';
import type { Fact } from './sheet-facts.js';
import type { GridTable, TableColumn } from './table.js';
import {
  dateEvidence,
  footnoteMark,
  isGap,
  markEvidence,
  numberParts,
  shareStyleOf,
} from './values.js';
import type { ColumnStyle, DateEvidence, MarkEvidence, Unit } from './values.js';
import type { SaidElsewhere } from './workbook-facts.js';
import { unitElsewhere, whySmall } from './workbook-unit.js';

/*
 * What is true of every cell of a column (decision 0041, D7): which mark is the decimal one,
 * which way round its dates go, whether 12.5 is a percentage, what its amounts are multiplied by.
 * The cells of the column settle it; when they do not, the other columns of the sheet and then
 * the other sheets of the file do, and that is said; when nothing does, the sheet is asked.
 */

/** A column that is read. */
export interface ReadColumn {
  use: ColumnUse;
  index: number;
  letter: string;
  field: BookField;
  style: ColumnStyle;
  /** The unit its own heading states; null when it is the sheet's. */
  unit: Unit | null;
}

export const isMoney = ({ type }: BookField): boolean => type === 'amount' || type === 'signed';
/** What a statement gives for a period, as a ledger does line by line. */
export const OF_A_PERIOD: ReadonlySet<string> = new Set([
  'contributionsInPeriod',
  'distributionsInPeriod',
  'feesInPeriod',
  'gainInPeriod',
]);
/** A figure that is no amount of money: a share, a multiple, or a number of shares and what one costs. */
export const isMeasure = ({ type }: BookField): boolean =>
  type === 'percent' || type === 'multiple' || type === 'quantity';
export const isDate = ({ type }: BookField): boolean => type === 'date' || type === 'quarter_end';

/** What a record is called where that is kept as free text, by its kind. */
const NAMES_IN_TEXT: ReadonlySet<string> = new Set(['deal.name', 'contact.fullName']);

/** The cells under a heading, repeated headings and blanks left out. */
export function* cellsUnder(table: GridTable, { index }: TableColumn): Generator<BookCell> {
  for (let row = table.header + 1; row < table.end; row += 1) {
    const cell = table.grid.rows[row]?.[index];
    if (cell !== undefined && cell.kind !== 'empty' && !table.repeats.has(row)) yield cell;
  }
}
/** Whether some cell under a heading says anything. */
export function isFilled(table: GridTable, column: TableColumn): boolean {
  for (const { text } of cellsUnder(table, column)) if (!isGap(text)) return true;
  return false;
}

/** Why some columns hold no record: none of it is an amount, but a part of something, or a result. */
export function whyNoRecord(table: GridTable, columns: readonly TableColumn[]): string | null {
  const cells = columns.flatMap((column) => [...cellsUnder(table, column)]);
  const marks = cells.flatMap(({ percent, text }) => {
    const parts = percent ? { suffix: 'percent' as const } : numberParts(text);
    return parts === null ? [] : [parts.suffix];
  });
  const [mark] = marks;
  const what = mark === 'percent' ? 'percentage' : mark === 'multiple' ? 'multiple' : null;
  if (what === null || marks.some((other) => other !== mark)) return null;
  return `only ${what}s stand under them. A ${what} by itself is no record, so nothing on it is read. The same table with the amounts would be read.`;
}

/* ---- How a file writes its figures and dates ---- */

/** What some columns show of how figures and dates are written. */
export interface Writing {
  marks: MarkEvidence;
  dates: DateEvidence;
}

const NO_WRITING: Writing = {
  marks: { point: false, comma: false, open: false },
  dates: { dayFirst: false, monthFirst: false, open: false },
};

/** Several columns, or several sheets, taken together. */
export const together = (all: readonly Writing[]): Writing =>
  all.reduce(
    (a, b) => ({
      marks: {
        point: a.marks.point || b.marks.point,
        comma: a.marks.comma || b.marks.comma,
        open: a.marks.open || b.marks.open,
      },
      dates: {
        dayFirst: a.dates.dayFirst || b.dates.dayFirst,
        monthFirst: a.dates.monthFirst || b.dates.monthFirst,
        open: a.dates.open || b.dates.open,
      },
    }),
    NO_WRITING,
  );

function writingOfColumn(table: GridTable, column: TableColumn, field: BookField): Writing {
  if (isDate(field)) return { ...NO_WRITING, dates: dateEvidence(cellsUnder(table, column)) };
  if (isMoney(field) || isMeasure(field))
    return { ...NO_WRITING, marks: markEvidence(cellsUnder(table, column)) };
  return NO_WRITING;
}

/** How a table writes its figures and dates, from the columns that are read. */
export function writingOf(
  table: GridTable,
  kind: BookKind,
  columns: readonly ColumnUse[],
): Writing {
  return together(
    columns.map(({ field, column }) => {
      const own = field === null ? undefined : bookField(kind, field);
      return own === undefined ? NO_WRITING : writingOfColumn(table, column, own);
    }),
  );
}

const markOf = ({ point, comma }: MarkEvidence): ColumnStyle['mark'] =>
  point === comma ? null : point ? 'point' : 'comma';
const orderOf = ({ dayFirst, monthFirst }: DateEvidence): ColumnStyle['order'] =>
  dayFirst === monthFirst ? null : dayFirst ? 'day first' : 'month first';

/** What a person answered of how the sheet is written. */
export interface WritingAnswers {
  mark: ColumnStyle['mark'];
  order: ColumnStyle['order'];
  share: ColumnStyle['share'];
}

/* ---- Units ---- */

/**
 * The digits of an amount before its decimal mark, none where it is less than one. The mark is the
 * one its column is read with: "EUR 210.000" beside "EUR 1.875.000" has six digits and not three.
 */
function digitsOf(cell: BookCell, mark: ColumnStyle['mark']): number | null {
  // A cell that its format shows in thousands holds the whole amount, whatever is said beside it.
  if (cell.percent || isGap(cell.text) || cell.shown?.dividedBy !== undefined) return null;
  let number = cell.text;
  if (cell.kind === 'text') {
    const parts = numberParts(cell.text);
    // A cell with its own unit says nothing of the others.
    if (parts?.unit !== null || parts.suffix !== null) return null;
    number = (mark === 'comma' ? parts.comma : null) ?? parts.point ?? parts.comma ?? '';
  } else if (cell.kind !== 'number') return null;
  const whole = /^-?0*(\d*)/.exec(number)?.[1] ?? '';
  return whole === '' && !/[1-9]/.test(number) ? null : whole.length;
}
/** The same for telling thousands from whole amounts, which one that is less than one does not. */
const sizeOf = (cell: BookCell, mark: ColumnStyle['mark']): number | null => {
  const digits = digitsOf(cell, mark);
  return digits === 0 ? null : digits;
};

const middle = (sizes: number[]): number | null =>
  sizes.sort((a, b) => a - b)[Math.floor(sizes.length / 2)] ?? null;

/**
 * How many digits half the amounts of a kind have at the least when they are whole: a position, a
 * commitment and a company's revenue are in the millions, and a fund raises tens of them. An
 * amount in thousands has fewer up to a billion, so below that the sheet is asked.
 */
const FEWEST_DIGITS: Partial<Record<BookKind, number>> = {
  fund: 8,
  // A payment can be a small part of what was committed, and a line of a statement is.
  cash_flow: 6,
  statement: 6,
  notice: 5,
  // One class of several: a strip of common can cost little beside the preferred.
  security: 5,
};
const FEWEST = 7;
/**
 * And how many where a title says thousands on a sheet that asks for whole amounts: a payment of
 * 25,000 is small and still possible, so that is asked. With fewer the title is borne out.
 */
const FEWEST_BESIDE_A_TITLE: Partial<Record<BookKind, number>> = {
  quarter: 7,
  fund: 7,
  cash_flow: 5,
  notice: 5,
  security: 5,
};
const FEWEST_BESIDE = 6;
/** And at the most: more digits than this once a stated unit is applied, and the unit is doubted. */
const MOST_DIGITS: Partial<Record<BookKind, number>> = { quarter: 12, fund: 12 };
const MOST = 9;
const zerosOf = (unit: Unit): number => unit.length - 1;
/** How many more digits an amount has in a currency of small units. */
const MORE_DIGITS: Readonly<Record<string, number>> = {
  JPY: 2,
  INR: 2,
  ISK: 2,
  HUF: 2,
  KRW: 3,
  CLP: 3,
  COP: 3,
  IDR: 4,
  VND: 4,
};
export const moreDigits = (currency: string): number => MORE_DIGITS[currency] ?? 0;
/** The amounts one can be compared with in size: those in its own currency where a unit is worth little, or '' for the rest. */
export const sizedLike = (currency: string): string =>
  Object.hasOwn(MORE_DIGITS, currency) ? currency : '';

/** Whether the sizes of some amounts bear out the unit they are said to be in, or null when there are none. */
function unitDoubt(
  kind: BookKind,
  sizes: number[],
  unit: Unit | null,
  currency: string | null,
): 'small' | 'large' | null {
  const size = middle(sizes);
  if (size === null) return null;
  if (unit === null) return size < (FEWEST_DIGITS[kind] ?? FEWEST) ? 'small' : null;
  if (unit === '1') return null;
  const most = (MOST_DIGITS[kind] ?? MOST) + (MORE_DIGITS[currency ?? ''] ?? 0);
  return size + zerosOf(unit) > most ? 'large' : null;
}

/** The units the page has a word for. An amount in another is read the same, and said to be in it. */
export const isPageScale = (unit: string): unit is BookScale =>
  unit === '1' || unit === '1000' || unit === '1000000';

/* ---- All of it ---- */

export interface ColumnsInput {
  table: GridTable;
  kind: BookKind;
  columns: readonly ColumnUse[];
  /** The unit a person gave; it holds for every amount. */
  scale: BookScale | null;
  /** The unit a title or the sheet's name states. */
  stated: Unit | null;
  /** Where it is stated on a sheet that asks for whole amounts. */
  asksWhole?: string | undefined;
  /** What a title says of the unit that is none the reader knows. */
  unread?: Fact | undefined;
  /** A unit that is said of some rows and not of others, with what is said against it. */
  apart?: (Fact & { against: string }) | undefined;
  /** The currency a title states. */
  currency?: string | null;
  /** What the other pages of the workbook say of all its sheets. */
  elsewhere?: SaidElsewhere | undefined;
  answers: WritingAnswers;
  /** How the rest of the file is written. */
  file: Writing;
}

export interface ColumnsRead {
  columns: ReadColumn[];
  /** What the amounts are in when a heading does not say. */
  unit: Unit;
  /** Where that stands when another page of the workbook says it. */
  from: string | null;
  /** Why the unit must be asked; null when it is settled. */
  doubt: string | null;
  findings: BookFinding[];
}

/** Something done to a whole column that is read. It names no cell: the page looks for those in the rows. */
const about = (code: string, field: string, message: string): BookFinding =>
  say(code, 'note', message, field);

/** What a column is called in the middle of a sentence: "column F", or "row 5" when it is one. */
export const placeOf = ({ letter, place }: TableColumn): string => place ?? `column ${letter}`;
/** Several of them: "columns E and F", "rows 8 and 11", or their headings when each is several rows. */
export function placesOf(columns: readonly TableColumn[]): string {
  const [first] = columns;
  if (first !== undefined && columns.length === 1) return placeOf(first);
  const rows = columns.map(({ place }) => /^row (\d+)$/.exec(place ?? '')?.[1]);
  if (rows.every((row) => row !== undefined)) return `rows ${spans(rows.map(Number))}`;
  return columns.every(({ letter }) => letter !== '')
    ? `columns ${listed(columns.map(({ letter }) => letter))}`
    : listed(columns.map(({ heading }) => `"${heading.text}"`));
}
/** The same with its heading: 'column F, "NAV",'. */
export const columnWords = (column: TableColumn): string =>
  column.heading.text === '' || column.isMadeUp === true
    ? placeOf(column)
    : `${placeOf(column)}, "${column.heading.text}",`;
/** And for a reason that ends in it: 'column F ("NAV")'. */
export const namedAt = (column: TableColumn): string =>
  column.heading.text === '' || column.isMadeUp === true
    ? placeOf(column)
    : `${placeOf(column)} ("${column.heading.text}")`;
/** Why a column is not read whose field another one gives. */
export const givenAlready = (kind: BookKind, by: TableColumn, field: string): string =>
  `${namedAt(by)} gives the ${inSentence(bookField(kind, field)?.label ?? field)} already`;

/** Amounts that are paid out, or held at cost, are often written with a minus throughout. */
function isWrittenNegative(cells: Iterable<BookCell>): boolean {
  let negative = false;
  for (const cell of cells) {
    if (cell.kind !== 'number' && cell.kind !== 'text') continue;
    if (cell.kind === 'text' && isGap(cell.text)) continue;
    const parts = cell.kind === 'number' ? null : numberParts(cell.text);
    const number = cell.kind === 'number' ? cell.text : (parts?.point ?? parts?.comma ?? '');
    if (/^-?[0.]*$/.test(number)) continue;
    if (!number.startsWith('-')) return false;
    negative = true;
  }
  return negative;
}

/**
 * Whether the amounts of some row say that more was paid in than was committed, less what came back
 * and can be called again. Then less than nothing is left to call, and its minus means what it says.
 */
function isCalledBeyond(table: GridTable, uses: readonly ColumnUse[]): boolean {
  const amountOf = (row: number, field: string): Decimal | null => {
    const at = uses.find((use) => use.field === field)?.column.index;
    const cell = at === undefined ? undefined : table.grid.rows[row]?.[at];
    if (cell === undefined || table.repeats.has(row)) return null;
    if (cell.kind === 'number') return D(cell.text).abs();
    const parts = cell.kind === 'text' ? numberParts(cell.text) : null;
    const number = parts?.point ?? parts?.comma ?? null;
    return number === null ? null : D(number).abs();
  };
  for (let row = table.header + 1; row < table.end; row += 1) {
    const [committed, paidIn] = [amountOf(row, 'committed'), amountOf(row, 'paidIn')];
    if (committed === null || paidIn === null) continue;
    if (paidIn.minus(amountOf(row, 'recallable') ?? '0').gt(committed)) return true;
  }
  return false;
}

/** Whether two names of a column differ only by a mark at their end: then the mark is part of the name. */
function marksTellApart(cells: Iterable<BookCell>): boolean {
  const marks = new Map<string, string>();
  for (const { text } of cells) {
    const mark = footnoteMark(text.trim());
    if (mark === null) continue;
    const name = text.trim().slice(0, -mark.length).trimEnd();
    const other = marks.get(name);
    if (other !== undefined && other !== mark) return true;
    marks.set(name, mark);
  }
  return false;
}

/** A percentage column's style. A percent sign over numbers that are all below 1 leaves it open. */
function shareOf(
  { column }: ColumnUse,
  field: BookField,
  cells: Iterable<BookCell>,
  answer: ColumnStyle['share'],
): ColumnStyle['share'] {
  if (field.type !== 'percent') return null;
  if (answer !== null) return answer;
  const shown = shareStyleOf(field.key, cells);
  return column.heading.percent && shown === 'fraction' ? null : shown;
}

/** A way of writing, and what settled it when that was not the column itself or the person. */
interface Settled<T> {
  found: T | null;
  by: string | null;
}

function settle<T extends string>(
  own: T | null,
  answer: T | null,
  sheet: T | null,
  file: T | null,
): Settled<T> {
  if (own !== null || answer !== null) return { found: own ?? answer, by: null };
  if (sheet !== null) return { found: sheet, by: 'the other columns of the sheet show' };
  return { found: file, by: file === null ? null : 'the other sheets of the file show' };
}

/** Works out how every column that is read is written. */
export function readColumns(input: ColumnsInput): ColumnsRead {
  const { table, kind, scale, stated, answers, file } = input;
  const findings: BookFinding[] = [];
  const sheet = writingOf(table, kind, input.columns);
  const sizes: number[] = [];
  /** What moved in a period can be small, so it counts only where there is nothing else. */
  const moved: number[] = [];
  let large: { column: TableColumn; unit: Unit } | null = null;
  /** The amounts whose heading states no unit, for one that another page of the workbook states. */
  const [bare, bareMoved]: [number[], number[]] = [[], []];
  const headed: { column: TableColumn; unit: Unit }[] = [];

  const columns: ReadColumn[] = [];
  for (const use of input.columns) {
    const field = use.field === null ? undefined : bookField(kind, use.field);
    if (field === undefined) continue;
    const { column } = use;
    const { heading, index, letter } = column;
    const cells = (): Iterable<BookCell> => cellsUnder(table, column);
    const own = writingOfColumn(table, column, field);
    const mark = settle(markOf(own.marks), answers.mark, markOf(sheet.marks), markOf(file.marks));
    if (own.marks.open && mark.found !== null && mark.by !== null) {
      findings.push(
        about(
          'mark_settled',
          field.key,
          `Figures in ${columnWords(column)} could be read two ways: the ${mark.found} is taken for the decimal mark, as ${mark.by}.`,
        ),
      );
    }
    const order = settle(
      orderOf(own.dates),
      answers.order,
      orderOf(sheet.dates),
      orderOf(file.dates),
    );
    if (own.dates.open && order.found !== null && order.by !== null) {
      findings.push(
        about(
          'order_settled',
          field.key,
          `Dates in ${columnWords(column)} could be read two ways: they are read ${order.found}, as ${order.by}.`,
        ),
      );
    }
    // What is left of a commitment is seldom below zero, so a minus down the whole column is a habit.
    const isLeft = field.key === 'unfunded';
    const flip =
      (field.type === 'amount' || isLeft) &&
      isWrittenNegative(cells()) &&
      !(isLeft && isCalledBeyond(table, input.columns));
    if (flip) {
      findings.push(
        about(
          'sign_flipped',
          field.key,
          `Every amount in ${columnWords(column)} is written with a minus. They are read as amounts without it.`,
        ),
      );
    }
    const unit = isMoney(field) ? (heading.unit ?? stated) : null;
    if (isMoney(field)) {
      const here = [...cells()].flatMap((cell) => sizeOf(cell, mark.found) ?? []);
      const isOpen = heading.unit === null && input.asksWhole !== undefined;
      if (unit === null || isOpen) (OF_A_PERIOD.has(field.key) ? moved : sizes).push(...here);
      if (
        unit !== null &&
        unitDoubt(kind, here, unit, heading.currency ?? input.currency ?? null) === 'large'
      )
        large ??= { column, unit };
      if (heading.unit !== null) {
        if (here.length > 0) headed.push({ column, unit: heading.unit });
      } else {
        const digits = [...cells()].flatMap((cell) => digitsOf(cell, mark.found) ?? []);
        (OF_A_PERIOD.has(field.key) ? bareMoved : bare).push(...digits);
      }
    }
    const style: ColumnStyle = {
      mark: mark.found,
      order: order.found,
      share: shareOf(use, field, cells(), answers.share),
      // "Shares (000s)" says it of the shares; what the sheet says is of its amounts of money.
      unit: field.type === 'quantity' ? sharesIn(field, heading.unit) : (scale ?? unit ?? '1'),
    };
    if (flip) style.flip = true;
    if (field.type === 'name' && marksTellApart(cells())) style.keepMarks = true;
    if (field.key === 'vehicle') {
      const accounts = accountsAmong(
        heading.text,
        Array.from(cells(), ({ text }) => text.trim()).filter((text) => !isGap(text)),
      );
      if (accounts !== null) style.accounts = accounts;
    }
    if (NAMES_IN_TEXT.has(`${kind}.${field.key}`)) {
      const marks = marksOfNames(
        table,
        Array.from(cells(), ({ text }) => text),
      );
      if (marks.size > 0) style.noteMarks = marks;
    }
    columns.push({ use, index, letter, field, style, unit: isMoney(field) ? heading.unit : null });
  }

  const weighed = sizes.length > 0 ? sizes : moved;
  const own = scale !== null ? null : doubtOf(kind, large, weighed, input);
  const says = [scale, stated, large, input.unread, input.apart];
  const far = says.some((one) => one !== null && one !== undefined)
    ? null
    : unitElsewhere({
        kind,
        elsewhere: input.elsewhere,
        digits: (bare.length > 0 ? bare : bareMoved).sort((a, b) => a - b),
        headed,
        more: MORE_DIGITS[input.currency ?? input.elsewhere?.currencies[0]?.value ?? ''] ?? 0,
      });
  const taken = far?.taken ?? null;
  if (taken !== null)
    for (const { use, field, style } of columns)
      if (isMoney(field) && use.column.heading.unit === null) style.unit = taken.unit;
  const doubt = taken === null ? (far?.question ?? own) : null;
  // Until it is settled every amount is shown as the file writes it.
  if (doubt !== null)
    for (const { field, style } of columns) if (field.type !== 'quantity') style.unit = '1';
  // The page has no word for billions, lakhs or crores, so a column of them is said to be one.
  for (const { use, field, style } of columns) {
    const { unit } = style;
    if (!isMoney(field) || isPageScale(unit)) continue;
    const said = [...cellsUnder(table, use.column)].find(
      (cell) => sizeOf(cell, style.mark) !== null,
    );
    if (said === undefined) continue;
    const { point = null, comma = null } = numberParts(said.text) ?? {};
    const number = (style.mark === 'comma' ? comma : point) ?? point ?? comma ?? said.text;
    const example = `${said.text.trim()} is read as ${moneyWords(D(number).times(unit).toFixed(2))}`;
    findings.push(
      about(
        `in_${UNIT_WORDS[unit]}`,
        field.key,
        `${upper(columnWords(use.column))} is in ${UNIT_WORDS[unit]}, so ${example}.`,
      ),
    );
  }
  const unit = scale ?? (doubt === null ? (stated ?? taken?.unit ?? '1') : '1');
  return { columns, unit, from: taken?.from ?? null, doubt, findings };
}

/** What a number of shares is multiplied by. What one of them costs is never in thousands. */
const sharesIn = ({ counts }: BookField, unit: Unit | null): Unit =>
  (counts === undefined ? unit : null) ?? '1';

/** What is said against a unit that only some of the groups of rows state. */
export const NOT_EVERY_GROUP = 'not every group of rows says so';

/** Why the unit of the amounts must be asked, as the question itself; null when nothing speaks against it. */
function doubtOf(
  kind: BookKind,
  large: { column: TableColumn; unit: Unit } | null,
  sizes: number[],
  {
    stated,
    asksWhole,
    unread,
    apart,
    elsewhere,
  }: Pick<ColumnsInput, 'stated' | 'asksWhole' | 'unread' | 'apart' | 'elsewhere'>,
): string | null {
  if (large !== null) {
    const { column, unit } = large;
    const { heading, letter } = column;
    const says = heading.unit === unit ? `The heading of column ${letter}` : 'The sheet';
    return `Are the amounts whole, or in ${UNIT_WORDS[unit]}? ${says} says ${UNIT_WORDS[unit]}, and the figures look whole already.`;
  }
  if (apart !== undefined && sizes.length > 0)
    return `${upper(apart.from)} says "${apart.value}", and ${apart.against}. One answer is for every row: amounts in two units belong on two sheets. Are they whole, in thousands or in millions?`;
  // What the sheet says and cannot be read holds for the amounts whose heading states no unit.
  if (unread !== undefined && sizes.length > 0)
    return `${upper(unread.from)} says "${unread.value}", and that is no unit this portal reads. Are the amounts whole, in thousands or in millions?`;
  if (stated !== null && asksWhole !== undefined) {
    const size = middle(sizes);
    return size === null || size < (FEWEST_BESIDE_A_TITLE[kind] ?? FEWEST_BESIDE)
      ? null
      : `Are the amounts whole, or in ${UNIT_WORDS[stated]}? ${upper(asksWhole)} says ${UNIT_WORDS[stated]}, and the workbook asks for whole amounts.`;
  }
  return unitDoubt(kind, sizes, null, null) === 'small' ? whySmall(elsewhere) : null;
}
