import { PdfError, measureText } from '@pb/pdf';
import type { PdfDocument } from '@pb/pdf';
import { amountAt, amountOf } from './amounts.js';
import { datesIn } from './dates.js';
import { mannerOf } from './lines.js';
import type { Manner } from './lines.js';
import { FORMS, wordsOf } from './names.js';
import type { Paper, PaperCell, PaperLine } from './paper.js';

/*
 * A page as a person points at it (decision 0041, D41). A cell of the page can be a label with its
 * figure, or half a sentence with an amount and a day in it, so it is taken apart into what one
 * press can mean: an amount, a date, or words that belong together as a name does. Each piece has
 * its place in the page's own units, from its lower left corner, so that it is found again.
 */

/** Where something stands on a page: its ends along the line, how high the line is, how large its letters are. */
export interface PaperPlace {
  left: number;
  right: number;
  up: number;
  size: number;
}

export interface PaperPiece extends PaperPlace {
  page: number;
  text: string;
  kind: 'amount' | 'date' | 'words';
  /** The place of its line among the paper's lines, and of its cell in the line. */
  at: number;
  cell: number;
  /** Where it ends in the text of its cell. */
  end: number;
  /** The comma or the full stop of the sentence right behind it: drawn, and none of it. */
  sign?: string;
}

/** A page drawn from the pieces of its text. */
export interface DrawnPage {
  page: number;
  width: number;
  height: number;
  /** A picture has nothing on it that can be pointed at; the words of a scan are a machine's reading. */
  state: 'read' | 'recognized' | 'picture';
  pieces: PaperPiece[];
}

/** The pages of a file from one on, at most so many of them. */
export function drawnPages(
  pdf: PdfDocument,
  paper: Paper,
  from: number,
  most: number,
): DrawnPage[] {
  const manner = mannerOf(paper);
  return pdf.pages
    .filter(({ number }) => number >= from && number < from + most)
    .map(({ number, width, height }) => ({
      page: number,
      width: rounded(width),
      height: rounded(height),
      state: paper.blankPages.includes(number)
        ? 'picture'
        : paper.recognized?.includes(number) === true
          ? 'recognized'
          : 'read',
      pieces: piecesOn(paper, number, manner),
    }));
}

/** What can be pointed at on one page, line by line. */
export function piecesOn(
  paper: Paper,
  page: number,
  manner: Pick<Manner, 'mark' | 'order'> = mannerOf(paper),
): PaperPiece[] {
  return paper.lines.flatMap((line, at) =>
    line.page === page ? piecesOfLine(line, at, manner) : [],
  );
}

const piecesOfLine = (
  line: PaperLine,
  at: number,
  manner: Pick<Manner, 'mark' | 'order'>,
): PaperPiece[] =>
  line.cells.flatMap((cell, index) => {
    // A sheet has no page to point at, and what stands in it is found by its cell.
    const set = line.set ?? { up: 0, size: 0 };
    const spread = spreadOf(cell);
    return partsOf(cell.text, manner).map(({ from, end, kind }) => {
      const [sign] = /^[,;.]/.exec(cell.text.slice(end)) ?? [];
      return {
        page: line.page,
        text: cell.text.slice(from, end),
        kind,
        left: rounded(spread(from)),
        right: rounded(spread(end)),
        up: rounded(set.up),
        size: rounded(set.size),
        at,
        cell: index,
        end,
        ...(sign === undefined ? {} : { sign }),
      };
    });
  });

const rounded = (points: number): number => Math.round(points * 10) / 10;

/** Where each letter of a cell stands: its text was drawn from one end to the other. */
function spreadOf({ text, left, right }: PaperCell): (index: number) => number {
  const upTo = [0];
  for (let at = 0; at < text.length; at += 1) upTo.push((upTo[at] ?? 0) + wide(text[at] ?? ''));
  const whole = upTo.at(-1) ?? 0;
  return (index) => (whole === 0 ? left : left + ((right - left) * (upTo[index] ?? whole)) / whole);
}

/** How wide a letter is beside others of its size; one that no standard font has counts as half its height. */
function wide(letter: string): number {
  try {
    return measureText(letter, 'Helvetica', 1);
  } catch (error) {
    if (error instanceof PdfError) return 0.5;
    throw error;
  }
}

/* ---- What one press means ---- */

interface Part {
  from: number;
  end: number;
  kind: PaperPiece['kind'];
}

function partsOf(text: string, { mark, order }: Pick<Manner, 'mark' | 'order'>): Part[] {
  const whole = text.trim();
  // A cell that is one figure is that figure, however plain: "14", "2026", "n/a".
  if (amountOf(whole, mark) !== null) {
    const from = text.indexOf(whole);
    return [{ from, end: from + whole.length, kind: 'amount' }];
  }
  const dates = datesIn(text, order).map(({ from, end }): Part => ({ from, end, kind: 'date' }));
  const amounts: Part[] = [];
  for (const { index } of text.matchAll(/\S+/g)) {
    if ([...dates, ...amounts].some((part) => index >= part.from && index < part.end)) continue;
    const found = amountAt(text, index, mark);
    if (
      found?.amount.strong === true &&
      !dates.some((date) => index < date.end && found.end > date.from)
    )
      amounts.push({ from: index, end: found.end, kind: 'amount' });
  }
  const taken = [...dates, ...amounts].toSorted((a, b) => a.from - b.from);
  const parts: Part[] = [];
  let from = 0;
  for (const part of [...taken, { from: text.length, end: text.length, kind: null }]) {
    parts.push(...phrasesIn(text, from, part.from));
    if (part.kind !== null) parts.push(part);
    from = part.end;
  }
  return parts;
}

/** Small words inside a name, never at its end: "Bank of Example", "Trial & Sample". */
const INSIDE = /^(?:of|and|the|de|du|la|van|von|&)$/i;
/** A word a name is made of starts large, or is a number: "Sample Beach 2019 Vintage Fund". */
const OF_A_NAME = /^["\u201c(]?[\p{Lu}\d&]/u;

interface Word {
  text: string;
  from: number;
  end: number;
}

/** The words between two figures, those of a name together and every other one by itself. */
function phrasesIn(text: string, from: number, end: number): Part[] {
  const words = [...text.slice(from, end).matchAll(/\S+/g)].map(({ index, 0: word }): Word => ({
    text: word,
    from: from + index,
    end: from + index + word.length,
  }));
  const lots: Word[][] = [];
  words.forEach((word, at) => {
    const lot = lots.at(-1);
    if (lot !== undefined && goesWith(lot, word, words[at + 1])) lot.push(word);
    else lots.push([word]);
  });
  return lots.flatMap((lot) => {
    const [first, last] = [lot[0], lot.at(-1)];
    if (first === undefined || last === undefined) return [];
    const stop = last.end - loose(last.text);
    return stop <= first.from || !/[\p{L}\d]/u.test(text.slice(first.from, stop))
      ? []
      : [{ from: first.from, end: stop, kind: 'words' as const }];
  });
}

/** Whether a word goes on in the name that some words before it have begun. */
function goesWith(lot: readonly Word[], { text }: Word, next: Word | undefined): boolean {
  const [first, last] = [lot[0]?.text ?? '', lot.at(-1)?.text ?? ''];
  // "to the Sample Fund": the small words before a name are none of it.
  if (!OF_A_NAME.test(first) || /[:;|]$/.test(last)) return false;
  if (last.endsWith(',')) return FORMS.has(wordsOf(text).at(-1) ?? '');
  if (OF_A_NAME.test(text)) return true;
  return INSIDE.test(text) && next !== undefined && OF_A_NAME.test(next.text);
}

/** Signs at the end of words that belong to the sentence: a comma, and a full stop that ends no short form. */
function loose(word: string): number {
  if (/[,;]$/.test(word)) return 1;
  const isShort = /^(?:\p{L}\.)+$/u.test(word) || FORMS.has(wordsOf(word).at(-1) ?? '');
  return word.endsWith('.') && !isShort ? 1 : 0;
}

/* ---- Where a figure that was read stands ---- */

/** What the reader gives of a figure: the page it stands on, and its words. */
interface Quoted {
  page: number | null;
  quote: string | null;
}

/**
 * The piece of a page that is a figure the reader gives: the one its words end with, on the line
 * that has them. Words that begin above are looked for by their last line, which has to be one
 * line alone: a bare amount that stands on two of them says nothing of which it is.
 */
function pieceOfQuote(
  paper: Paper,
  { page, quote }: Quoted,
  pieces: readonly PaperPiece[],
): PaperPiece | null {
  if (page === null || quote === null) return null;
  const words = quote.split(' ');
  for (let from = 0; from < words.length; from += 1) {
    const part = words.slice(from).join(' ');
    const found = paper.lines.flatMap((line, at) => {
      const start = line.page === page ? line.text.indexOf(part) : -1;
      const own = start === -1 ? [] : pieces.filter((piece) => piece.at === at);
      return endingAt(line.text, start + part.length, own) ?? [];
    });
    const [first, ...others] = found;
    if (first !== undefined) return from > 0 && others.length > 0 ? null : first;
  }
  return null;
}

/** The place of a figure on its page. */
export function placeOfQuote(paper: Paper, found: Quoted): PaperPlace | null {
  return placesOn(paper)(found);
}

/** The figures of a paper by their page and their words, each page taken apart once. */
function figuresOn(paper: Paper): (found: Quoted) => PaperPiece | null {
  const manner = mannerOf(paper);
  const pages = new Map<number, PaperPiece[]>();
  return (found) => {
    const { page } = found;
    if (page === null) return null;
    const pieces = pages.get(page) ?? piecesOn(paper, page, manner);
    pages.set(page, pieces);
    return pieceOfQuote(paper, found, pieces);
  };
}

export const pageCell = (page: number): string => `page ${String(page)}`;

/** The places of the figures of a paper on its pages. What stands in a sheet has a cell and no place. */
export function placesOn(paper: Paper): (found: Quoted) => PaperPlace | null {
  if (paper.isSheet === true) return () => null;
  const figureOf = figuresOn(paper);
  return (found) => {
    const piece = figureOf(found);
    return piece === null ? null : placeOf(piece);
  };
}

/** What a figure is found by: "page 3", or "C12" on a sheet that is read as a page. */
export function cellsOn(paper: Paper): (found: Quoted) => string | null {
  if (paper.isSheet !== true) return ({ page }) => (page === null ? null : pageCell(page));
  const figureOf = figuresOn(paper);
  return (found) => {
    const piece = figureOf(found);
    return piece === null ? null : (paper.lines[piece.at]?.cells[piece.cell]?.cell ?? null);
  };
}

/** The piece that ends at a place in the text of its line: the pieces are found there one after another. */
function endingAt(text: string, end: number, pieces: readonly PaperPiece[]): PaperPiece | null {
  let cursor = 0;
  for (const piece of pieces) {
    const from = text.indexOf(piece.text, cursor);
    if (from === -1) continue;
    cursor = from + piece.text.length;
    if (cursor >= end) return from < end ? piece : null;
  }
  return null;
}

export const placeOf = ({ left, right, up, size }: PaperPlace): PaperPlace => ({
  left,
  right,
  up,
  size,
});
