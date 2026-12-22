import { D } from '@pb/calc';
import { groupRuns } from '@pb/pdf';
import type { PdfDocument, PdfPage, PdfRun } from '@pb/pdf';
import type { BookCell, BookGrid } from '@pb/validation';
import { isStrongAmount, opensAmount } from './amounts.js';

/*
 * A paper as the reader works on it (decision 0041, D10): lines of cells in reading order, each
 * cell with where it stands, whether it came from a PDF or from a sheet. A PDF says only where
 * pieces of text were drawn, and a printer may split one word into many pieces, so the pieces are
 * joined by position before anything else is asked of them. What is decoration (the dots between
 * a label and its figure, a raised footnote mark, text drawn twice for weight) is left out of the
 * cells; the line keeps its own text, because a quote has to be found again on the page.
 */

/** Cells in reading order with where they stand: what the reader works on, from a PDF or from a sheet. */
export interface PaperCell {
  text: string;
  left: number;
  right: number;
}

export interface PaperLine {
  /** From 1. */
  page: number;
  /** From 1 on its page, counted as the page's own lines are. */
  line: number;
  /** The whole line as the page's text has it: a quote is cut from here. */
  text: string;
  cells: PaperCell[];
}

export interface Paper {
  pages: number;
  lines: PaperLine[];
  /** Pages with no text on them: scans. */
  blankPages: number[];
}

/** A gap wider than this many font sizes parts two cells; a space inside a sentence is about a quarter. */
const CELL_GAP = 0.8;
/** A gap wider than this many font sizes is a space (the rule `@pb/pdf` joins a line's text by). */
const WORD_GAP = 1 / 3;
/** A mark is set at least this much smaller than the text it stands on. */
const MARK_SIZE = 0.8;
/** Two lines closer than this many font sizes are one line and its raised or lowered marks. */
const MARK_RISE = 0.6;

export function paperOfPdf(pdf: PdfDocument): Paper {
  const lines: PaperLine[] = [];
  const blankPages: number[] = [];
  for (const page of pdf.pages) {
    const read = linesOfPage(page);
    if (read.length === 0) blankPages.push(page.number);
    lines.push(...read);
  }
  return { pages: pdf.pages.length, lines, blankPages };
}

function linesOfPage(page: PdfPage): PaperLine[] {
  const drawn = groupRuns(page.runs).map((runs) => runs.filter((run) => !run.undecodable));
  const words = drawn.map(wordsOf);
  const groups = drawn.map((runs) => runs.filter(({ text }) => text.trim() !== ''));
  const edges = columnEnds(words);
  const lines: PaperLine[] = [];
  groups.forEach((runs, index) => {
    if (runs.length === 0) return;
    if (standsOn(runs, groups[index + 1]) || standsOn(runs, groups[index - 1])) return;
    const cells = cellsOf(words[index] ?? [], edges);
    if (cells.length === 0) return;
    const text = page.lines[index]?.text ?? cells.map((cell) => cell.text).join(' ');
    lines.push({ page: page.number, line: index + 1, text, cells });
  });
  return lines;
}

const sizeOf = (runs: readonly PdfRun[]): number => Math.max(...runs.map((run) => run.size));

/** Whether a line holds nothing but the marks of the line beside it (a raised "1", the "th" of a date). */
function standsOn(marks: readonly PdfRun[], line: readonly PdfRun[] | undefined): boolean {
  if (line === undefined || line.length === 0) return false;
  const size = sizeOf(line);
  const rise = Math.abs((marks[0]?.y ?? 0) - (line[0]?.y ?? 0));
  if (rise > size * MARK_RISE || sizeOf(marks) > size) return false;
  return marks.every((run) => isMark(run.text) || ORDINAL.test(run.text.trim()));
}

const ORDINAL = /^(?:st|nd|rd|th)$/i;
const MARK = /^(?:\d{1,2}|[*†‡§#]{1,3}|[([]?[a-z][)\]]?|[([]\d{1,2}[)\]])$/i;
/** Letters that say how large a figure is are never taken for marks. */
const SCALE_LETTER = /^[kmbx]$/i;

function isMark(text: string): boolean {
  const trimmed = text.trim();
  return MARK.test(trimmed) && !SCALE_LETTER.test(trimmed);
}

interface Word {
  text: string;
  left: number;
  right: number;
  size: number;
  /** How many space characters were drawn before it. */
  spaces: number;
}

/** The words of a line, joined from its runs by position. The runs come left to right. */
function wordsOf(runs: readonly PdfRun[]): Word[] {
  const words: Word[] = [];
  let growing = false;
  let spaces = 0;
  let end = Number.NEGATIVE_INFINITY;
  let kept: PdfRun | null = null;
  runs.forEach((run, index) => {
    if (kept !== null && drawnAgain(run, kept)) return;
    const width = run.width > 0 ? run.width : run.text.length * run.size * 0.5;
    if (run.x - end > Math.max(kept?.size ?? 0, run.size) * WORD_GAP) growing = false;
    end = run.x + width;
    // A printer that sets a line letter by letter draws its spaces like letters.
    if (run.text.trim() === '') {
      growing = false;
      spaces += run.text.length;
      return;
    }
    const beside = kept ?? runs[index + 1] ?? null;
    if (beside !== null && run.size < beside.size * MARK_SIZE && isMark(run.text)) return;
    kept = run;
    const weights = [...run.text].map((char) => weightOf(char, run.font));
    const unit = width / Math.max(sum(weights), 0.01);
    let x = run.x;
    [...run.text].forEach((char, at) => {
      const right = x + (weights[at] ?? 0) * unit;
      if (/\s/.test(char)) {
        growing = false;
        spaces += 1;
      } else {
        const last = words[words.length - 1];
        if (growing && last !== undefined) {
          last.text += char;
          last.right = right;
          last.size = Math.max(last.size, run.size);
        } else {
          words.push({ text: char, left: x, right, size: run.size, spaces });
          growing = true;
          spaces = 0;
        }
      }
      x = right;
    });
  });
  return words;
}

/** The same words drawn again a hair to the side, which printers do to make text bold. */
function drawnAgain(run: PdfRun, before: PdfRun): boolean {
  return run.text === before.text && Math.abs(run.x - before.x) <= run.size * 0.1;
}

/** How wide a character is beside the others of its run: enough to place a word inside it. */
function weightOf(char: string, font: string): number {
  if (/courier|mono|consol/i.test(font)) return 1;
  if (' .,:;|!\'"()[]-/ijlft'.includes(char)) return 0.3;
  if ('mwMW%@&'.includes(char)) return 0.85;
  if (char >= 'A' && char <= 'Z') return 0.68;
  return 0.55;
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/** Dots, lines and bars that lead the eye across the page: never part of what is written. */
const LEADER = /^(?:[.·…_]+|[-=]{4,}|\|+)$/;
const LEADERS = /[.·…_]{3,}/g;

interface Piece {
  text: string;
  left: number;
  right: number;
}

/** A word without the leaders in it: "Fees......12,500" is two pieces, a row of dots alone is none. */
function piecesOf(word: Word): Piece[] {
  if (LEADER.test(word.text)) return [];
  const share = (word.right - word.left) / word.text.length;
  const pieces: Piece[] = [];
  let from = 0;
  const add = (to: number): void => {
    const text = word.text.slice(from, to);
    if (text !== '')
      pieces.push({ text, left: word.left + from * share, right: word.left + to * share });
  };
  for (const leader of word.text.matchAll(LEADERS)) {
    add(leader.index);
    from = leader.index + leader[0].length;
  }
  add(word.text.length);
  return pieces;
}

/**
 * Headings may be set so close that only a missing space parts them: "This call" ends where the
 * figures under it end, and "Contributions to date" begins a hair later. The words that begin such
 * a heading, when every small untyped gap of the line stands where a column of figures ends.
 */
function closeHeadings(words: readonly Word[], edges: ReadonlySet<number>): ReadonlySet<Word> {
  const untyped = words.flatMap((word, index) => {
    const before = words[index - 1];
    if (before === undefined || word.spaces > 0) return [];
    const gap = (word.left - before.right) / word.size;
    return gap > WORD_GAP && gap <= CELL_GAP ? [{ word, end: before.right }] : [];
  });
  const typed = words.some((word) => word.spaces > 0);
  const placed = untyped.every(({ end }) =>
    [-1, 0, 1].some((off) => edges.has(Math.round(end) + off)),
  );
  return new Set(typed && placed ? untyped.map(({ word }) => word) : []);
}

/** Where columns of figures end on a page: the right edges two or more of them share. */
function columnEnds(lines: readonly (readonly Word[])[]): ReadonlySet<number> {
  const counts = new Map<number, number>();
  for (const { text, right } of lines.flat())
    if (isStrongAmount(text))
      counts.set(Math.round(right), (counts.get(Math.round(right)) ?? 0) + 1);
  return new Set([...counts].flatMap(([edge, count]) => (count > 1 ? [edge] : [])));
}

function cellsOf(words: readonly Word[], edges: ReadonlySet<number>): PaperCell[] {
  const cells: PaperCell[] = [];
  let open = false;
  let end = 0;
  const touching = closeHeadings(words, edges);
  for (const word of words) {
    const gap = word.left - end;
    const edge = touching.has(word);
    end = word.right;
    const pieces = piecesOf(word);
    if (!word.text.startsWith(pieces[0]?.text ?? ' ')) open = false;
    pieces.forEach((piece, index) => {
      const last = cells[cells.length - 1];
      const typed = word.spaces >= 2 && !/[.!?]$/.test(last?.text ?? '');
      const apart =
        !open ||
        index > 0 ||
        gap > word.size * CELL_GAP ||
        edge ||
        typed ||
        beginsColumn(last, piece.text);
      if (apart || last === undefined) cells.push({ ...piece });
      else {
        last.text += ` ${piece.text}`;
        last.right = piece.right;
      }
      open = true;
    });
    if (!word.text.endsWith(pieces[pieces.length - 1]?.text ?? ' ')) open = false;
  }
  return cells;
}

/** Two amounts with only a space between them are two columns set close, never one figure. */
function beginsColumn(last: PaperCell | undefined, next: string): boolean {
  return last !== undefined && isStrongAmount(last.text) && opensAmount(next, last.text);
}

/** A sheet's columns stand this far apart, and a cell fills its column but for a gap. */
const COLUMN = 100;
const COLUMN_WIDTH = 90;

/** A sheet as a paper of one page: a line for each row that holds anything, a cell for each value. */
export function paperOfGrid(grid: BookGrid): Paper {
  const lines: PaperLine[] = [];
  grid.rows.forEach((row, index) => {
    const cells = row.flatMap((cell, column): PaperCell[] => {
      const text = shown(cell);
      const at = column * COLUMN;
      return text === '' ? [] : [{ text, left: at, right: at + COLUMN_WIDTH }];
    });
    if (cells.length === 0) return;
    const text = cells.map((cell) => cell.text).join(' ');
    lines.push({ page: 1, line: index + 1, text, cells });
  });
  return { pages: 1, lines, blankPages: lines.length === 0 ? [1] : [] };
}

/** A cell as a person sees it: a share as a percentage, everything else as the file holds it. */
function shown(cell: BookCell): string {
  const text = cell.text.replace(/\s+/g, ' ').trim();
  if (cell.kind === 'empty' || cell.kind === 'error') return '';
  if (cell.kind !== 'number' || !cell.percent) return text;
  const places = (text.split('.')[1] ?? '').length;
  return `${D(text)
    .times('100')
    .toFixed(Math.max(places - 2, 0))}%`;
}
