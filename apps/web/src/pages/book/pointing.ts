import { BOOK_PAGES_AT_ONCE } from '@pb/contracts';
import type {
  BookChoices,
  BookKind,
  BookPage,
  BookPiece,
  BookPlace,
  BookPointed,
  BookSheet,
} from '@pb/contracts';
import { bookField, mainFields, pageOfRow, samePlace } from '@pb/validation';
import type { BookField, BookFieldType } from '@pb/validation';

/*
 * Pointing at a page of a paper (decision 0041, D41): which piece of it is which, without a word of
 * how that is shown. Pieces go by their place among all of their page, in the order they are read.
 */

/** A paper without a word on it: its figures are typed with its pages beside them. */
export const isPictures = ({ findings }: Pick<BookSheet, 'findings'>): boolean =>
  findings.some(({ code }) => code === 'only_pictures');

/** What leads to the pages of a paper no figure was found in; one that was not opened has none. */
export const wayToFigures = (sheets: readonly Pick<BookSheet, 'findings'>[]): string =>
  sheets.length === 0
    ? 'See how it was read'
    : sheets.some(isPictures)
      ? 'Type its figures'
      : 'Point at its figures';

/** How the way from a field to the page of the paper is offered. */
export const wayToPage = (sheet: Pick<BookSheet, 'findings'>): string =>
  isPictures(sheet) ? 'Type it with the page beside it' : 'Point at it on the page';

/** What is said of a value that a person gave from a page. */
export const givenWords = ({ typed, pieces = [], page }: BookPointed): string =>
  typed === undefined
    ? `You pointed at "${pieces.map(({ words }) => words).join(' ')}" on page ${page}.`
    : `You typed it from page ${page}.`;

const WANTED: Readonly<Partial<Record<BookFieldType, string>>> = {
  amount: 'an amount',
  signed: 'an amount',
  percent: 'a percentage',
  multiple: 'a multiple',
  quantity: 'a number',
  count: 'a number',
  year: 'a year',
  date: 'a date',
  quarter_end: 'a date',
};
/** What a field is given from a page, in words. */
export const wantedBy = ({ type }: Pick<BookField, 'type'>): string => WANTED[type] ?? 'words';

/** The paper of a file that a page belongs to: one with a figure on it, or the last that begins before it. */
export function paperAt(papers: readonly BookSheet[], page: number): BookSheet | undefined {
  const has = papers.find(({ columns }) => columns.some((column) => column.page === page));
  const begun = papers.filter((paper) => firstPageOf(paper) <= page);
  return has ?? begun.at(-1) ?? papers[0];
}

/**
 * The field to go on with, of those that are empty: one the paper has to give and does not, then
 * the figure its kind is about, then the next figure or date, and a name or a note last.
 */
export function fieldAfter(
  kind: BookKind,
  fields: readonly BookField[],
  key: string | null,
  isAsked: (key: string) => boolean,
  isGiven: (key: string) => boolean,
): BookField | null {
  const at = fields.findIndex((field) => field.key === key);
  const order = [...fields.slice(at + 1), ...fields.slice(0, Math.max(at, 0))];
  const open = order.filter((field) => !isGiven(field.key));
  return (
    open.find((field) => isAsked(field.key)) ??
    open.find((field) => mainFields(kind).includes(field.key)) ??
    open.find((field) => wantedBy(field) !== 'words') ??
    open[0] ??
    null
  );
}

/** Pages are drawn a few at a time: the first of those that are asked for to have this one. */
export const firstPageAsked = (page: number): number =>
  Math.floor((page - 1) / BOOK_PAGES_AT_ONCE) * BOOK_PAGES_AT_ONCE + 1;

/** The page most of a paper's figures were read from, and its first where none was. */
export const firstPageOf = ({ kind, columns }: Pick<BookSheet, 'kind' | 'columns'>): number =>
  (kind === null
    ? null
    : pageOfRow(
        kind,
        columns.map(({ field, page }) => [field ?? '', page ?? null] as const),
      )) ?? 1;

const NEAR = 1;
const startsAt = (
  piece: BookPiece,
  { left, up }: NonNullable<BookPointed['pieces']>[number],
): boolean => Math.abs(piece.left - left) < NEAR && Math.abs(piece.up - up) < NEAR;

/**
 * What stands on the page and was read already, by the label of its field. What a person pointed at
 * counts at once: the page does not wait for the file to be read again.
 */
export function marksOn(
  { page, pieces }: BookPage,
  { name, kind, columns }: Pick<BookSheet, 'name' | 'kind' | 'columns'>,
  choices: BookChoices,
): ReadonlyMap<number, string> {
  const marks = new Map<number, string>();
  if (kind === null) return marks;
  const said = choices.sheets?.find(({ sheet }) => sheet === name)?.pointed ?? [];
  const labelOf = (field: string): string => bookField(kind, field)?.label ?? field;
  const mark = (is: (piece: BookPiece) => boolean, field: string): void =>
    pieces.forEach((piece, index) => {
      if (is(piece)) marks.set(index, labelOf(field));
    });
  for (const { field, place, page: on, pointed } of columns) {
    const isOther = said.some((one) => one.field === field);
    if (field === null || place === undefined || on !== page || isOther || pointed === true)
      continue;
    mark((piece) => samePlace(piece, place satisfies BookPlace), field);
  }
  for (const { field, page: on, pieces: at } of said)
    if (on === page && at !== undefined)
      mark((piece) => at.some((one) => startsAt(piece, one)), field);
  return marks;
}

/** As many pieces as are read for one field (packages/contracts, bookPointed). */
export const MOST_WORDS_AT_ONCE = 20;

/** A name runs over this many lines at most: what stands further down is another one. */
const LINES_OF_A_NAME = 3;
const LINE = 1.6;

/**
 * The pieces a press on words takes: from the first that was pressed on, up to this one. One that
 * stands before it, or too far below it to be of the same name, begins again.
 */
export function wordsFrom(
  pieces: readonly BookPiece[],
  taken: readonly number[],
  index: number,
): number[] {
  const [first = index] = taken;
  const [from, to] = [pieces[first], pieces[index]];
  if (from === undefined || to === undefined || index < first) return [index];
  if (from.up - to.up > (LINES_OF_A_NAME - 1) * LINE * from.size + NEAR) return [index];
  return pieces
    .slice(first, index + 1)
    .map((_piece, at) => first + at)
    .slice(0, MOST_WORDS_AT_ONCE);
}

/** The pieces of a page that were pointed at for a field. */
export const takenOn = ({ page, pieces }: BookPage, said: BookPointed | null): number[] =>
  said?.page !== page
    ? []
    : pieces.flatMap((piece, index) =>
        (said.pieces ?? []).some((one) => startsAt(piece, one)) ? [index] : [],
      );

/** What is said of a field once some pieces of a page are taken for it. */
export const pointedAt = (
  field: string,
  { page, pieces }: BookPage,
  taken: readonly number[],
): BookPointed => ({
  field,
  page,
  pieces: taken.flatMap((index) => {
    const piece = pieces[index];
    return piece === undefined ? [] : [{ left: piece.left, up: piece.up, words: piece.text }];
  }),
});

const middleOf = ({ left, right }: BookPlace): number => (left + right) / 2;

/** The nearest piece of the next line above or below, or the same one where there is none. */
function besideLine(pieces: readonly BookPiece[], from: number, down: boolean): number {
  const here = pieces[from];
  if (here === undefined) return from;
  const others = pieces.flatMap((piece, index) =>
    (down ? piece.up < here.up - NEAR : piece.up > here.up + NEAR) ? [{ piece, index }] : [],
  );
  const line = others.reduce<number | null>(
    (near, { piece }) =>
      near === null || Math.abs(piece.up - here.up) < Math.abs(near - here.up) ? piece.up : near,
    null,
  );
  if (line === null) return from;
  const [nearest] = others
    .filter(({ piece }) => Math.abs(piece.up - line) < NEAR)
    .toSorted(
      (a, b) =>
        Math.abs(middleOf(a.piece) - middleOf(here)) - Math.abs(middleOf(b.piece) - middleOf(here)),
    );
  return nearest?.index ?? from;
}

/** The piece a key leads to from another one, or null for a key that leads nowhere. */
export function pieceAfterKey(
  pieces: readonly BookPiece[],
  from: number,
  key: string,
): number | null {
  const last = pieces.length - 1;
  switch (key) {
    case 'ArrowRight':
      return Math.min(from + 1, last);
    case 'ArrowLeft':
      return Math.max(from - 1, 0);
    case 'ArrowDown':
      return besideLine(pieces, from, true);
    case 'ArrowUp':
      return besideLine(pieces, from, false);
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
}
