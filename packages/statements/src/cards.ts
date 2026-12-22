import { FLUSH, headingsOver, kindsOf, overlap, readHeading } from './headings.js';
import type { Heading, Place } from './headings.js';
import type { LabelReader, Piece, ReadLine } from './lines.js';
import { canBe } from './vocabulary.js';
import { goesOn, unfinished } from './words.js';

/*
 * A page of highlights prints each figure large with its name small under it: cards, several in a
 * row and row under row. A table has the names of its figures over them, so names between two rows
 * of figures may belong to either. A row takes those under it when nothing over it names it, and
 * when what stands over it is another row's: one of words ("Buyout" over "Strategy"), or one whose
 * figures cannot be read.
 */

/** A name set under its figure takes at most this many lines. */
export const NAME_LINES = 3;

export interface Cards {
  /** The lines without the names of what is no figure, and without the words they name. */
  lines: ReadLine[];
  /** Where a row may have its names on either side: those under each of its figures, by the row's place. */
  rivals: ReadonlyMap<number, readonly string[]>;
}

export function withCards(stream: readonly ReadLine[], label: LabelReader): Cards {
  const lines = [...stream];
  const rivals = new Map<number, readonly string[]>();
  const gone = new Set<number>();
  /** The last line a row has for its names, and the last row whose names are not under it. */
  let used = -1;
  let settled = -1;
  stream.forEach((row, index) => {
    if (index <= settled || !isCard(stream, index, used, label)) return;
    const figures = figuresOf(row);
    const isMixed = figures.length < row.pieces.length;
    const { taken } = namesUnder(linesUnder(stream, index), figures, label);
    const over = linesOver(stream, index, used);
    const isNamed = namesOver(over, figures, label).some(({ name }) => name !== null);
    if (taken === 0 || (!isMixed && !isNamed)) {
      used = Math.max(used, index + taken);
      return;
    }
    const run = runFrom(stream, index, label);
    const last = run[run.length - 1];
    if (last === undefined) return;
    if (isNamed) {
      const side = sideOf(stream, run, over, label);
      if (side !== 'under') settled = last.index;
      if (side === 'over') return;
      if (side === null) {
        for (const { at, names } of run) rivals.set(at, names);
        for (let on = 1; on <= last.taken; on += 1) gone.add(last.index + on);
        return;
      }
      for (const line of othersOf(over, label)) gone.add(stream.indexOf(line));
    }
    used = index + taken;
    // Words among the figures of a card row are its answers too, and what names them names nothing here.
    const words = row.pieces.filter(({ amount }) => amount === null);
    lines[index] = { ...row, pieces: figures };
    for (let at = index + 1; at <= used; at += 1) {
      const line = stream[at];
      if (line === undefined) continue;
      const pieces = line.pieces.filter((piece) => !words.some((word) => overlap(word, piece) > 0));
      lines[at] = { ...line, pieces };
    }
  });
  return {
    lines: lines.filter(({ pieces }, index) => pieces.length > 0 && !gone.has(index)),
    rivals,
  };
}

const figuresOf = ({ pieces }: ReadLine): Piece[] => pieces.filter(({ amount }) => amount !== null);

/** Whether a line can be a row of cards: figures, or words that name none, with words one to one under them. */
function isCard(
  stream: readonly ReadLine[],
  index: number,
  used: number,
  label: LabelReader,
): boolean {
  const [row, names, before] = [stream[index], stream[index + 1], stream[index - 1]];
  if (!row?.figures || row.prose || names === undefined || !isRowOf(names, row)) return false;
  const words = row.pieces.filter(({ amount }) => amount === null);
  if (words.some(({ text }) => label(text).name !== null)) return false;
  // Figures right over a line with words in it make the two rows of a table.
  return words.length === 0 || index - 1 <= used || before?.figures !== true;
}

/** The lines of words under a row, as many as a name may take. */
export function linesUnder(stream: readonly ReadLine[], index: number): Piece[][] {
  const below = stream.slice(index + 1, index + 1 + NAME_LINES);
  const end = below.findIndex((line) => !isWords(line));
  return (end === -1 ? below : below.slice(0, end)).map(({ pieces }) => pieces);
}

/** The names set under figures, and the lines they take: none where nothing there is a name. */
export function namesUnder(
  lines: readonly (readonly Piece[])[],
  figures: readonly Place[],
  label: LabelReader,
): { headings: Heading[]; taken: number } {
  let best = { headings: [] as Heading[], named: 0, taken: 0 };
  for (let taken = 1; taken <= lines.length; taken += 1) {
    const headings = headingsOver(lines.slice(0, taken), figures, label);
    const named = headings.filter(({ name }) => name !== null).length;
    const [over = [], last = []] = [lines[taken - 2], lines[taken - 1]];
    const runsOn = last.every(
      (piece) =>
        goesOn(piece.text) ||
        over.some((upper) => overlap(upper, piece) > 0 && unfinished(upper.text)),
    );
    if (named > best.named || (named === best.named && runsOn)) best = { headings, named, taken };
  }
  return best.named === 0 ? { headings: [], taken: 0 } : best;
}

const isWords = ({ figures, prose }: ReadLine): boolean => !figures && !prose;

/** Whether the words of a line stand one under each piece of a row, all on one side or on the middle. */
function isRowOf(names: ReadLine, { pieces }: ReadLine): boolean {
  if (!isWords(names) || names.pieces.length !== pieces.length) return false;
  const edges: readonly ((place: Place) => number)[] = [
    ({ left }) => left,
    ({ left, right }) => (left + right) / 2,
    ({ right }) => right,
  ];
  return edges.some((edge) =>
    names.pieces.every((name, index) => {
      const own = pieces[index];
      return own !== undefined && Math.abs(edge(name) - edge(own)) <= FLUSH;
    }),
  );
}

/** The lines of words right over a row that no row before it has for its names. */
function linesOver(stream: readonly ReadLine[], index: number, used: number): ReadLine[] {
  const over: ReadLine[] = [];
  for (let up = index - 1; up > used && over.length < NAME_LINES; up -= 1) {
    const line = stream[up];
    if (line === undefined || !isWords(line)) break;
    over.unshift(line);
  }
  return over;
}

const namesOver = (
  over: readonly ReadLine[],
  figures: readonly Place[],
  label: LabelReader,
): Heading[] =>
  headingsOver(
    over.map(({ pieces }) => pieces),
    figures,
    label,
  );

interface Card {
  index: number;
  /** The row's place among the paper's lines. */
  at: number;
  /** The words under each of its figures, and the lines they take. */
  names: string[];
  taken: number;
}

/**
 * The rows of the cards that begin with one, each with words under it. None when figures follow
 * the last of those words, as those of a table do its headings. A table with a line of headings
 * of its own ends the cards.
 */
function runFrom(stream: readonly ReadLine[], index: number, label: LabelReader): Card[] {
  const run: Card[] = [];
  for (let row = index; ;) {
    const [own, names] = [stream[row], stream[row + 1]];
    if (own === undefined || names === undefined || !isRowOf(names, own)) return [];
    const under = namesUnder(linesUnder(stream, row), figuresOf(own), label);
    const named = under.headings.map((heading) => heading.named);
    run.push({ index: row, at: own.at, names: named, taken: under.taken });
    const end = row + Math.max(under.taken, 1);
    const next = stream.findIndex((line, place) => place > end && !isWords(line));
    const [below, head] = [stream[next], stream[next - 1]];
    if (below === undefined || below.prose || next > row + 1 + NAME_LINES) return run;
    if (next > end + 1 && head !== undefined && isHeadedBy(below, head)) return run;
    row = next;
  }
}

const isHeadedBy = (row: ReadLine, { pieces }: ReadLine): boolean =>
  figuresOf(row).every((figure) => pieces.some((piece) => overlap(piece, figure) > 0));

/** The side on which the rows of a run have their names, as far as their figures or their first line tell. */
function sideOf(
  stream: readonly ReadLine[],
  run: readonly Card[],
  over: readonly ReadLine[],
  label: LabelReader,
): 'over' | 'under' | null {
  const fit = run.reduce((sum, { index }, place) => {
    const row = stream[index];
    if (row === undefined) return sum;
    const figures = figuresOf(row);
    const above = place === 0 ? over : linesOver(stream, index, run[place - 1]?.index ?? index);
    const under = namesUnder(linesUnder(stream, index), figures, label);
    return sum + fitOf(under.headings, figures) - fitOf(namesOver(above, figures, label), figures);
  }, 0);
  if (fit !== 0) return fit > 0 ? 'under' : 'over';
  return unnamedOver(over, label) === null ? null : 'under';
}

/** How many of some figures can be what their names say, less those that cannot. */
const fitOf = (names: readonly Heading[], figures: readonly Piece[]): number =>
  names.reduce((sum, { name }, index) => {
    const amount = figures[index]?.amount;
    if (name === null || !amount?.value) return sum;
    return sum + (canBe(name.concept, amount) ? 1 : -1);
  }, 0);

/**
 * The line whose names stand under it and over a row: it says nothing by itself, such as "Buyout"
 * over "Strategy". The first half of a longer name makes a name with the words under it.
 */
function unnamedOver(over: readonly ReadLine[], label: LabelReader): ReadLine | null {
  return (
    over.find((line, index) => {
      const names = over[index + 1];
      return (
        names !== undefined &&
        line.pieces.length > 1 &&
        isRowOf(names, line) &&
        line.pieces.every(({ text }, place) => {
          const both = `${text} ${names.pieces[place]?.text ?? ''}`;
          return saysNothing(text, label) && label(both).name === null;
        })
      );
    }) ?? null
  );
}

/** The lines over a row that are another row's: its names, and the words they name. */
function othersOf(over: readonly ReadLine[], label: LabelReader): readonly ReadLine[] {
  const unnamed = unnamedOver(over, label);
  if (unnamed !== null) return over.slice(over.indexOf(unnamed));
  const from = over.findIndex(({ pieces }) => pieces.some(({ text }) => label(text).name !== null));
  return over.slice(from === -1 ? -1 : from);
}

const saysNothing = (text: string, label: LabelReader): boolean =>
  label(text).name === null &&
  kindsOf(readHeading(text, label)).every((kind) => kind === 'note' || kind === 'percent');
