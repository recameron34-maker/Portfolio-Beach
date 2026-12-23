import { D } from '@pb/calc';
import type { BookKind, BookPointed } from '@pb/contracts';
import {
  bookField,
  fieldsFromPage,
  inSentence,
  samePlace,
  takesPiece,
  typedAnswer,
} from '@pb/validation';
import type { BookField, BookLists } from '@pb/validation';
import { amountOf } from './amounts.js';
import type { Amount } from './amounts.js';
import { CURRENCY_UNKNOWN, SCALE_UNKNOWN } from './answers.js';
import { withoutTail } from './dated.js';
import { datesIn, readBothWays } from './dates.js';
import { unitsOf, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import type { FigureKind, PaperKind } from './figures.js';
import { labelReader, mannerOf, readLines } from './lines.js';
import type { Manner, ReadLine } from './lines.js';
import type { Paper } from './paper.js';
import { piecesOn, placeOf } from './pieces.js';
import type { PaperPiece, PaperPlace } from './pieces.js';
import { shortened } from './quotes.js';
import { besidePage } from './read.js';
import { foundAt, gap } from './reading.js';
import type { Found, ReadFigure } from './reading.js';
import { labelWords } from './remembered.js';
import { tablesOf } from './tables.js';
import type { Table } from './tables.js';
import { ACCOUNT_WORDS, CALL_WORDS, COMPANY_WORDS, PAYMENT_WORDS } from './vocabulary.js';
import type { Vocabulary } from './vocabulary.js';
import { plainWords } from './words.js';

/*
 * What a person points at on a page for a field of the record (decision 0041, D41). It is read where
 * it stands, as the reader would have read it: an amount in the unit of its column and its page, a
 * payment by its size, a day as the paper writes its days, a name as it is printed. What stood there
 * when it was pointed at has to stand there still, and has to be a value of its field: if not, that
 * is said, and what the reader found itself stands. A page that is a picture has nothing to point at:
 * what a person types with it in sight is taken as an answer in a form is, with the page beside it.
 */

export type PointedType = FigureKind | 'name' | 'term';

export interface PointedFigure {
  field: string;
  heading: string;
  type: PointedType;
  figure: ReadFigure;
  /** Null for one that was typed with the page in sight. */
  place: PaperPlace | null;
  /** The currency of an amount, as it is printed with it or said over it. */
  currency: string | null;
}
/** What could not be used, and why. */
export interface PointedInVain {
  field: string;
  page: number;
  why: string;
  /** It was typed with the page in sight, not pointed at. */
  typed: boolean;
}

export interface PointedInput {
  /** The whole file: a cover page may say what the statement behind it leaves out. */
  file: Paper;
  kind: BookKind;
  paperKind: PaperKind;
  pointed: readonly BookPointed[];
  lists: BookLists;
  bookCurrency: string;
}

/** Each thing pointed at, read for its field. A field the kind does not have is passed over. */
export function readPointed(input: PointedInput): {
  figures: PointedFigure[];
  inVain: PointedInVain[];
} {
  const figures = new Map<string, PointedFigure>();
  const inVain: PointedInVain[] = [];
  if (input.pointed.length === 0) return { figures: [], inVain };
  const pages = pagesRead(input);
  const look = besidePage(input.file);
  const given = new Set(fieldsFromPage(input.kind).map(({ key }) => key));
  for (const one of input.pointed) {
    const field = bookField(input.kind, one.field);
    // What was pointed at while the paper was taken for another kind.
    if (field === undefined) continue;
    const { typed } = one;
    const read = !given.has(field.key)
      ? NOT_FROM_A_PAGE
      : typed === undefined
        ? readOne(one, field, pages(one.page), input)
        : readTyped(typed, one.page, field, input);
    if (typeof read === 'string')
      inVain.push({ field: field.key, page: one.page, why: read, typed: typed !== undefined });
    // Nothing on the page says how sure what was typed is, so nothing of the page speaks against it.
    else
      figures.set(field.key, typed === undefined ? { ...read, figure: look(read.figure) } : read);
  }
  return { figures: [...figures.values()], inVain };
}

/** What a page has at hand to read a figure on it. */
interface PageRead {
  pieces: readonly PaperPiece[];
  manner: Manner;
  lines: readonly ReadLine[];
  tables: readonly Table[];
  units: ReturnType<typeof unitsOf>;
}

const WORDS: Readonly<Record<PaperKind, Vocabulary>> = {
  capital_account: ACCOUNT_WORDS,
  fund_report: ACCOUNT_WORDS,
  company_report: COMPANY_WORDS,
  capital_call: CALL_WORDS,
  distribution: PAYMENT_WORDS,
};

/** Each page once, and only the ones asked for. */
function pagesRead({
  file,
  paperKind,
}: Pick<PointedInput, 'file' | 'paperKind'>): (page: number) => PageRead {
  const manner = mannerOf(file);
  const label = labelReader(WORDS[paperKind], manner.order);
  const lines = readLines(file, manner, label);
  const read = new Map<number, PageRead>();
  return (page) => {
    const before = read.get(page);
    if (before !== undefined) return before;
    const tables = tablesOf(
      lines.filter(({ line }) => line.page === page),
      label,
    );
    const made: PageRead = {
      pieces: piecesOn(file, page, manner),
      manner,
      lines,
      tables,
      units: unitsOf(lines, tables, manner),
    };
    read.set(page, made);
    return made;
  };
}

/**
 * Where on a page something stands that a person typed for a field without pointing at it: a figure
 * with its digits, whatever its unit, a day however it is written, a name by its words. With no
 * page named, every page is looked at.
 */
export function placesOfTyped(
  input: Pick<PointedInput, 'file' | 'paperKind'>,
  { field, value, page }: { field: BookField; value: string; page: number | null },
): { page: number; place: PaperPlace }[] {
  const read = pagesRead(input);
  const pages =
    page === null ? Array.from({ length: input.file.pages }, (_, at) => at + 1) : [page];
  const isIt = isWorth(field, value);
  return pages.flatMap((on) => {
    const { pieces, manner } = read(on);
    return pieces
      .filter((piece) => takesPiece(field, piece) && isIt(piece.text, manner))
      .map((piece) => ({ page: on, place: placeOf(piece) }));
  });
}

/** Whether something on a page may be a value of a field, by its day, its digits or its words. */
function isWorth(field: BookField, value: string): (text: string, manner: Manner) => boolean {
  const type = typeOf(field);
  if (type === 'date')
    return (text, { order }) =>
      datesIn(text, order).some(({ iso, other }) => iso === value || other === value);
  if (type === 'name' || type === 'term') {
    const words = plainWords(value).join(' ');
    return (text) => plainWords(text).join(' ') === words;
  }
  const digits = digitsOf(value);
  return (text) => digits !== '' && digitsOf(text) === digits;
}
/** The digits of a figure without the noughts around them, which its unit and its cents make. */
const digitsOf = (text: string): string =>
  /[1-9](?:\d*[1-9])?/.exec(text.replace(/\D/g, ''))?.[0] ?? '';

/**
 * The words that may say what something on a page is, the likeliest first: those of its row, those
 * over its column, those in front of it on its line, those on the line above. What stands between
 * them and it is not weighed here: whoever remembers one tries it on the paper itself (remember.ts).
 */
export function labelsBeside(
  { file, paperKind }: Pick<PointedInput, 'file' | 'paperKind'>,
  { page, place }: { page: number; place: PaperPlace },
): string[] {
  const read = pagesRead({ file, paperKind })(page);
  const piece = read.pieces.find((one) => samePlace(one, place));
  if (piece === undefined) return [];
  const spot = spotIn(file, read.pieces, piece);
  const inTables = read.tables.flatMap(({ rows }) =>
    rows.flatMap(({ at, label, figures }) => {
      const figure = figures.find(
        ({ from, end }) => at === piece.at && spot !== null && from < spot.end && end > spot.from,
      );
      return figure === undefined ? [] : [label.text, figure.heading.named, figure.heading.text];
    }),
  );
  const all = [...inTables, wordsBefore(file, piece), wordsAbove(file, piece)];
  const labels = all.map((text) => withoutTail(text.trim()));
  return [...new Set(labels)].filter((text) => labelWords(text) !== '');
}

/** What stands in front of a piece: in its own cell, or in the cell before it. */
function wordsBefore(file: Paper, piece: PaperPiece): string {
  const cells = file.lines[piece.at]?.cells ?? [];
  const own = cells[piece.cell]?.text.slice(0, piece.end - piece.text.length).trim() ?? '';
  return own === '' ? (cells[piece.cell - 1]?.text ?? '') : own;
}

/** The cell over a piece, on the line above it. */
function wordsAbove(file: Paper, { at, page, left, right }: PaperPiece): string {
  const above = file.lines[at - 1];
  if (above?.page !== page) return '';
  return above.cells.find((cell) => cell.left < right && cell.right > left)?.text ?? '';
}

/** What was typed with a page in sight, for a field. An amount is in full. */
function readTyped(
  text: string,
  page: number,
  field: BookField,
  { file, kind, lists, bookCurrency }: PointedInput,
): PointedFigure | string {
  if (page > file.pages) return `The file has no page ${String(page)}.`;
  const { value, why } = answered(kind, field.key, text, { lists, bookCurrency });
  if (value === null) return why;
  const type = typeOf(field);
  const own = { ...gap(), value, page, sure: true, why: null };
  const figure: ReadFigure =
    type === 'money'
      ? { ...own, amount: value, ownUnit: true, sure: false, why: CURRENCY_UNKNOWN }
      : own;
  return { field: field.key, heading: field.label, type, figure, place: null, currency: null };
}

function readOne(
  one: BookPointed,
  field: BookField,
  page: PageRead,
  { file, kind, lists, bookCurrency }: PointedInput,
): PointedFigure | string {
  const pieces: PaperPiece[] = [];
  for (const asked of one.pieces ?? []) {
    const piece = pieceAt(page.pieces, asked);
    if (piece === undefined) return goneFrom(asked.words, one.page);
    pieces.push(piece);
  }
  const [first] = pieces;
  if (first === undefined) return goneFrom('', one.page);
  const type = typeOf(field);
  const text = textOf(file, pieces);
  const place = spanOf(pieces);
  const read = (figure: ReadFigure, currency: string | null = null): PointedFigure => ({
    field: field.key,
    heading: field.label,
    type,
    figure,
    place,
    currency,
  });
  const found = { page: one.page, quote: wordsUpTo(file, pieces) };
  if (type === 'date') {
    const [date] = datesIn(text, page.manner.order);
    if (date === undefined) return isNo(text, NO.date);
    const { value, why } = answered(kind, field.key, date.iso, { lists, bookCurrency });
    if (value === null) return why;
    const open = date.other === null ? null : readBothWays(date.iso, date.other);
    return read({ ...gap(), value, unit: 'DATE', ...found, sure: open === null, why: open });
  }
  if (type === 'name' || type === 'term') {
    const { value, why } = answered(kind, field.key, text, { lists, bookCurrency });
    if (value === null) return why;
    return read({ ...gap(), value, ...found, sure: true, why: null });
  }
  const amount = pieces.length === 1 ? amountOf(text, page.manner.mark) : null;
  if (amount === null) return isNo(text, NO[type]);
  const near = type === 'money' ? unitNear(file, page, first, amount) : null;
  const figure = numberFigure(amount, type, near, field);
  if (figure === null) return isNo(text, NO[type]);
  return read({ ...figure, ...(near?.found ?? found) }, near?.currency ?? null);
}

/* ---- What was pressed ---- */

/** How far a piece may have moved and be the same, in the units of the page. */
const NEAR = 2;

const pieceAt = (
  pieces: readonly PaperPiece[],
  { left, up, words }: NonNullable<BookPointed['pieces']>[number],
): PaperPiece | undefined =>
  pieces.find(
    (piece) =>
      Math.abs(piece.left - left) <= NEAR &&
      Math.abs(piece.up - up) <= NEAR &&
      folded(piece.text) === folded(words),
  );
const folded = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The words of some pieces: of one cell as they stand there, with the signs between them. */
function textOf(file: Paper, pieces: readonly PaperPiece[]): string {
  const [first] = pieces;
  const last = pieces.at(-1);
  if (first === undefined || last === undefined) return '';
  const cell = file.lines[first.at]?.cells[first.cell];
  const isOne = pieces.every(
    ({ at, cell: index, end }, place) =>
      at === first.at && index === first.cell && end > (pieces[place - 1]?.end ?? 0),
  );
  if (!isOne || cell === undefined) return pieces.map(({ text }) => text).join(' ');
  return cell.text.slice(first.end - first.text.length, last.end);
}

/** Where some pieces stand together: from the first to the last of a line, or the first alone. */
function spanOf(pieces: readonly PaperPiece[]): PaperPlace {
  const [first] = pieces;
  if (first === undefined) return { left: 0, right: 0, up: 0, size: 0 };
  const beside = pieces.filter(({ at }) => at === first.at);
  return {
    ...placeOf(first),
    left: Math.min(...beside.map(({ left }) => left)),
    right: Math.max(...beside.map(({ right }) => right)),
  };
}

/** The words of its line up to the last piece, which say what it is. */
function wordsUpTo(file: Paper, pieces: readonly PaperPiece[]): string {
  const last = pieces.at(-1);
  const line = last === undefined ? undefined : file.lines[last.at];
  if (last === undefined || line === undefined) return '';
  const cell = line.cells[last.cell];
  // Two columns are two things: what stands in another cell says nothing of words, only of figures.
  const own = cell === undefined ? last.text : cell.text.slice(0, last.end);
  const before = line.cells.slice(0, last.cell).map(({ text }) => text);
  return shortened(last.kind === 'words' ? own : [...before.slice(0, 1), own].join(' '));
}

/* ---- What it is worth ---- */

const TYPES: Readonly<Partial<Record<BookField['type'], PointedType>>> = {
  name: 'name',
  amount: 'money',
  signed: 'money',
  percent: 'percent',
  multiple: 'multiple',
  quantity: 'count',
  count: 'count',
  year: 'count',
  date: 'date',
  quarter_end: 'date',
};
const typeOf = ({ type }: BookField): PointedType => TYPES[type] ?? 'term';

const NOT_FROM_A_PAGE = 'It is not given from a page.';
const NO: Readonly<Record<FigureKind, string>> = {
  money: 'amount',
  percent: 'percentage',
  multiple: 'multiple',
  count: 'number',
  date: 'date',
};
const isNo = (text: string, what: string): string => `"${text}" is no ${what}.`;
const goneFrom = (words: string, page: number): string =>
  `"${words}" does not stand there on page ${String(page)} any more. Point at it again.`;

/** What moved in a period is given by its size: the record knows which way it went. */
const BY_SIZE = new Set(['contributionsInPeriod', 'distributionsInPeriod', 'feesInPeriod']);

/** Digits as they are printed, for the kind of figure the field takes; null when they are another kind. */
function numberFigure(
  { value, kind }: Amount,
  type: Exclude<FigureKind, 'date'>,
  near: Near | null,
  field: BookField,
): ReadFigure | null {
  if (value === null) return null;
  if (type === 'percent') {
    if (kind === 'multiple') return null;
    const share = kind === 'percent' ? value : D(value).div('100').toFixed();
    return { ...gap(), value: share, unit: 'PCT', sure: true, why: null };
  }
  if (type === 'multiple')
    return kind === 'percent' ? null : { ...gap(), value, sure: true, why: null };
  if (kind !== 'plain') return null;
  if (type === 'count') return { ...gap(), value, unit: 'COUNT', sure: true, why: null };
  const size = field.type === 'amount' || BY_SIZE.has(field.key);
  const printed = size ? value.replace('-', '') : value;
  const scale = near?.scale ?? null;
  const doubts = [
    scale === null ? SCALE_UNKNOWN : null,
    (near?.currency ?? null) === null ? CURRENCY_UNKNOWN : null,
  ].filter((one) => one !== null);
  return {
    ...gap(),
    value: printed,
    sure: doubts.length === 0,
    why: doubts.length === 0 ? null : doubts.join(' '),
    amount: wholeUnits({ value: printed, scale })?.toFixed() ?? null,
    ...(near?.ownUnit === true ? { ownUnit: true } : {}),
  };
}

interface Near extends Pick<Fact, 'scale' | 'currency' | 'ownUnit'> {
  /** The words from the label of its row, where it stands in a table. */
  found: Found | null;
}

/** The unit an amount stands in: of its row and its column in a table, or whole in a sentence. */
function unitNear(file: Paper, page: PageRead, piece: PaperPiece, amount: Amount): Near {
  const line = page.lines[piece.at];
  const spot = spotIn(file, page.pieces, piece);
  for (const [index, table] of page.tables.entries())
    for (const row of table.rows) {
      const figure =
        row.at === piece.at
          ? row.figures.find(({ from, end }) => spot !== null && from < spot.end && end > spot.from)
          : undefined;
      if (figure === undefined) continue;
      const { scale, currency } = page.units.of(index, figure, row);
      const found = foundAt(file.lines, row.parts, row.at, figure);
      return { scale, currency, ownUnit: figure.amount.scale !== null, found };
    }
  const at = { page: piece.page, line: piece.at };
  const { scale, currency } = page.units.loose(amount, at);
  // A sentence prints an amount in full or with its unit, whatever a table is printed in.
  if (line?.prose === true)
    return { scale: amount.scale ?? 'ones', currency, ownUnit: true, found: null };
  return { scale, currency, ownUnit: amount.scale !== null, found: null };
}

/** Where a piece stands in the text of its line. */
function spotIn(
  file: Paper,
  pieces: readonly PaperPiece[],
  piece: PaperPiece,
): { from: number; end: number } | null {
  const text = file.lines[piece.at]?.text ?? '';
  let cursor = 0;
  for (const one of pieces) {
    if (one.at !== piece.at) continue;
    const from = text.indexOf(one.text, cursor);
    if (from === -1) continue;
    cursor = from + one.text.length;
    if (one === piece) return { from, end: cursor };
  }
  return null;
}

/** A value as the record takes it, or why it does not. */
function answered(
  kind: BookKind,
  key: string,
  text: string,
  from: { lists: BookLists; bookCurrency: string },
): { value: string; why: null } | { value: null; why: string } {
  const answer = typedAnswer(kind, key, text, from);
  if (answer !== null && answer.value !== null) return { value: answer.value, why: null };
  const label = inSentence(bookField(kind, key)?.label ?? key);
  return { value: null, why: answer?.why ?? isNo(text, label) };
}
