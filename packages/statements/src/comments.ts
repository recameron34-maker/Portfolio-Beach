import { datesIn, withoutDates } from './dates.js';
import { kindsOf, readHeading } from './headings.js';
import { readPhrase } from './labels.js';
import { carriesFigures, isProse } from './lines.js';
import type { LabelReader, Piece, ReadLine } from './lines.js';

/*
 * Comments beside a table. A report sets running text next to its figures, between their lines and
 * on them. Read with the table it would end the table, stand over the rows below it or give a row
 * a figure that is not its own, so it is taken out of the lines before the tables are read. Who
 * reads sentences reads the whole lines, and still has it.
 */

/** Comments that share a side of the page start this close to one another: bullets, and points under points. */
const INDENT = 40;
/** What stands over comments, or marks them, starts this close to them. */
const ALIGNED = 16;
/** This many lines of the table alone may stand between two lines of its comments. */
const LINES_BETWEEN = 3;
/** Words nearer to the edge than this may still be a table's own. */
const NEAR = 2;
/** Comments longer than this are taken out a stretch at a time. */
const STRETCH = 40;

/** One page's lines without the comments that stand beside its tables. */
export function withoutComments(lines: readonly ReadLine[], label: LabelReader): ReadLine[] {
  let out = [...lines];
  for (const side of [RIGHT, LEFT]) {
    const running = runningIn(out, side, label);
    if (running.size === 0) continue;
    for (let at = 0; at < out.length; at += 1) {
      const seeds = out[at]?.pieces.filter((piece) => running.has(piece)) ?? [];
      for (const seed of seeds) {
        const block = blockOf({ lines: out, running, side, label }, at, seed);
        if (block !== null) out = without(out, block, side, label);
      }
    }
  }
  return out;
}

/** The lines without what stands on one side of an edge, those with nothing else on them left out. */
function without(
  lines: readonly ReadLine[],
  { first, last, edge }: Block,
  side: Side,
  label: LabelReader,
): ReadLine[] {
  return lines.flatMap((line, index) => {
    if (index < first || index > last) return [line];
    const pieces = line.pieces.filter((piece) => !side.holds(piece, edge));
    if (pieces.length === line.pieces.length) return [line];
    if (pieces.length === 0) return [];
    const prose = pieces.some((piece) => piece.amount === null && isProse(piece.text, label));
    return [{ ...line, pieces, prose, figures: !prose && carriesFigures(pieces, label) }];
  });
}

// Which words are running text.

/**
 * The pieces on one side of all tables that are a sentence or a part of one, alone or with the line
 * that goes on from them. A paragraph across the page is on neither side, and is passed over early.
 */
function runningIn(lines: readonly ReadLine[], side: Side, label: LabelReader): Set<Piece> {
  const out = new Set<Piece>();
  const clear = side.clearOf(lines, label);
  lines.forEach(({ pieces }, index) => {
    for (const piece of pieces) {
      if (piece.amount !== null || !clear(piece)) continue;
      const next = lines
        .slice(index + 1, index + 1 + LINES_BETWEEN)
        .flatMap((line) => line.pieces)
        .find(({ left, amount }) => amount === null && Math.abs(left - piece.left) <= NEAR);
      const on = next !== undefined && /^\p{Ll}/u.test(next.text);
      if (isRunning(piece.text, label) || (on && isRunning(`${piece.text} ${next.text}`, label)))
        out.add(piece);
    }
  });
  return out;
}

/** Whether some words are a sentence or a part of one, and neither a known label nor a time over a column. */
function isRunning(text: string, label: LabelReader): boolean {
  const words = text.split(' ').filter((word) => /\p{L}{2}/u.test(word));
  const small = words.filter((word) => /^\p{Ll}/u.test(word)).length;
  if (words.length < 5 || small < 3 || small * 2 < words.length) return false;
  const { name, note } = label(text);
  if (name !== null || (note !== null && text.startsWith('('))) return false;
  return readPhrase(withoutDates(text, datesIn(text, null))) === null;
}

// The two sides comments stand on.

interface Side {
  /** Whether a piece stands clear of at least one row of figures on this side. */
  clearOf(lines: readonly ReadLine[], label: LabelReader): (piece: Piece) => boolean;
  /** Whether a piece is of the comments that reach to an edge. */
  holds(piece: Piece, edge: number): boolean;
  /** Whether a piece stands on both sides of an edge. */
  crosses(piece: Piece, edge: number): boolean;
  /** Where comments reach to, from their running text and the lines around them. */
  edgeOf(running: readonly Piece[], lines: readonly ReadLine[], label: LabelReader): number | null;
  /** Whether a line has a row of a table on the other side. */
  isRow(line: ReadLine, edge: number, label: LabelReader): boolean;
  /** How many rows have to stand beside comments: words left of a single row may be its own. */
  rows: number;
}

const RIGHT: Side = {
  clearOf: (lines) => {
    const ends = lines.flatMap((line) =>
      line.pieces.filter((piece) => isOwnFigure(line, piece)).map(({ right }) => right),
    );
    const first = Math.min(...ends);
    return ({ left }) => left >= first;
  },
  holds: (piece, edge) => piece.left >= edge - (piece.amount === null ? ALIGNED : NEAR),
  crosses: (piece, edge) => piece.left < edge - ALIGNED && piece.right > edge - NEAR,
  edgeOf: (running) => Math.min(...running.map(({ left }) => left)),
  isRow: (line, edge) =>
    line.pieces.some((piece) => isOwnFigure(line, piece) && piece.right <= edge - NEAR),
  rows: 1,
};

const LEFT: Side = {
  clearOf: (lines, label) => {
    const starts = lines.flatMap((line) =>
      line.pieces.filter((piece) => isRowLabel(line, piece, label)).map(({ left }) => left),
    );
    const last = Math.max(...starts);
    return ({ right }) => right <= last;
  },
  holds: (piece, edge) => piece.right <= edge,
  crosses: (piece, edge) => piece.left < edge - NEAR && piece.right > edge,
  // They end before the labels of the table start, wherever their own longest line ends.
  edgeOf: (running, lines, label) => {
    const end = Math.max(...running.map(({ right }) => right));
    const labels = lines.flatMap((line) =>
      line.pieces.filter((piece) => piece.left > end && isRowLabel(line, piece, label)),
    );
    return labels.length === 0 ? null : Math.min(...labels.map(({ left }) => left)) - 1;
  },
  isRow: (line, edge, label) =>
    line.pieces.some((piece) => piece.left > edge && isRowLabel(line, piece, label)),
  rows: 2,
};

/** A figure in a cell of its own, and not one that ends a sentence. */
function isOwnFigure({ line, pieces }: ReadLine, piece: Piece): boolean {
  if (piece.amount === null) return false;
  const cell = line.cells.find(({ left, right }) => left <= piece.left + 1 && right >= piece.left);
  if (cell === undefined) return true;
  return !pieces.some(
    ({ amount, left, right }) =>
      amount === null && left >= cell.left - 1 && right <= cell.right + 1,
  );
}

function isRowLabel(line: ReadLine, piece: Piece, label: LabelReader): boolean {
  const next = line.pieces[line.pieces.indexOf(piece) + 1];
  return next !== undefined && isOwnFigure(line, next) && label(piece.text).name !== null;
}

// The lines some comments take.

interface Page {
  lines: readonly ReadLine[];
  running: ReadonlySet<Piece>;
  side: Side;
  label: LabelReader;
}
interface Block {
  first: number;
  last: number;
  /** Where they start across the page, or end when they stand left of their table. */
  edge: number;
}

/** The comments a piece of running text is of, when a table stands beside them and all lines part there. */
function blockOf(page: Page, at: number, seed: Piece): Block | null {
  const { lines, running, side, label } = page;
  const near = lines
    .slice(at, at + STRETCH)
    .flatMap(({ pieces }) => pieces.filter((piece) => running.has(piece)))
    .filter(({ left }) => Math.abs(left - seed.left) <= INDENT);
  const around = lines.slice(Math.max(at - LINES_BETWEEN, 0), at + STRETCH);
  const edge = side.edgeOf([seed, ...near], around, label);
  const line = lines[at];
  if (edge === null || line === undefined || !parts(line, edge, side)) return null;
  const first = reach(page, { at, seed, edge, step: -1 });
  const last = reach(page, { at, seed, edge, step: 1 });
  const isRow = (index: number): boolean => {
    const row = lines[index];
    return row !== undefined && parts(row, edge, side) && side.isRow(row, edge, label);
  };
  const rows = lines.slice(first, last + 1).filter((_row, index) => isRow(first + index)).length;
  const beside = rows >= side.rows || (isRow(first - 1) && isRow(last + 1));
  const block = { first, last, edge };
  return beside && !isTitle(page, block) ? block : null;
}

/** Whether a line falls in two at an edge, with words alone on the side of the comments. */
const parts = (line: ReadLine, edge: number, side: Side): boolean =>
  line.pieces.every(
    (piece) => !side.crosses(piece, edge) && !(side.holds(piece, edge) && isOwnFigure(line, piece)),
  );

/** How far up or down the comments go from a line. */
function reach(
  { lines, running, side, label }: Page,
  { at, seed, edge, step }: { at: number; seed: Piece; edge: number; step: 1 | -1 },
): number {
  const of = (index: number): Piece | undefined =>
    lines[index]?.pieces.find((piece) => side.holds(piece, edge));
  let last = at;
  for (let index = at + step; Math.abs(index - last) <= LINES_BETWEEN + 1; index += step) {
    const line = lines[index];
    if (line === undefined || !parts(line, edge, side)) break;
    const piece = of(index);
    if (piece === undefined) continue;
    if (Math.abs(piece.left - seed.left) > (step === 1 ? INDENT : ALIGNED)) break;
    // "June 30, 2026" ends the sentence above it, or stands over the figures below.
    const open = step === 1 && !/[.!?:]$/.test(of(last)?.text ?? '.');
    const heads =
      label(piece.text).name !== null || kindsOf(readHeading(piece.text, label)).length > 0;
    if (heads && !open && !running.has(piece)) break;
    last = index;
  }
  return last;
}

/** One or two lines with figures of their own under them are the heading of another table. */
function isTitle({ lines, running, side, label }: Page, { first, last, edge }: Block): boolean {
  const own = lines
    .slice(first, last + 1)
    .flatMap(({ pieces }) => pieces.filter((piece) => side.holds(piece, edge)));
  if (own.some((piece) => piece.amount === null && isProse(piece.text, label))) return false;
  if (own.filter((piece) => running.has(piece)).length > 2) return false;
  return lines
    .slice(last + 1, last + 1 + LINES_BETWEEN)
    .some((line) =>
      line.pieces.some((piece) => side.holds(piece, edge) && isOwnFigure(line, piece)),
    );
}
