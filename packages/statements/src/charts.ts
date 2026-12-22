import { overlap } from './headings.js';
import type { Place } from './headings.js';
import { carriesFigures } from './lines.js';
import type { LabelReader, Piece, ReadLine } from './lines.js';

/*
 * A chart beside a table. The numbers over its bars and along its axis stand at any height, on the
 * lines of the table and between them, so they would add figures to its rows and make a row of its
 * headings. What gives them away is that they stand right of the table's own figures, in columns
 * that hold next to nothing, and more than one of them on a line with nothing else.
 */

/** A chart has at least this many places with a number of its own. */
const COLUMNS = 3;
/** And this many lines on which nothing else stands. */
const ALONE = 2;
/** This many lines may stand between two numbers of one chart. */
const LINES_BETWEEN = 4;

/** One page's lines without the numbers of the charts beside its tables, and the names under their bars. */
export function withoutCharts(lines: readonly ReadLine[], label: LabelReader): ReadLine[] {
  let out = [...lines];
  for (let chart = chartIn(out); chart !== null; chart = chartIn(out))
    out = without(out, chart, label);
  return out;
}

interface Chart {
  first: number;
  last: number;
  /** Where it starts across the page. */
  edge: number;
}

function without(
  lines: readonly ReadLine[],
  { first, last, edge }: Chart,
  label: LabelReader,
): ReadLine[] {
  return lines.flatMap((line, index) => {
    if (index < first || index > last) return [line];
    const pieces = line.pieces.filter(({ left }) => left < edge);
    if (pieces.length === 0) return [];
    return [{ ...line, pieces, figures: !line.prose && carriesFigures(pieces, label) }];
  });
}

const isFigure = (piece: Piece): boolean => piece.amount !== null;
/** What a line has from an edge on. */
const beyondIn = (line: ReadLine | undefined, edge: number): Piece[] =>
  line?.pieces.filter(({ left }) => left >= edge) ?? [];

function chartIn(lines: readonly ReadLine[]): Chart | null {
  const alone = lines.flatMap(({ pieces }, index) =>
    pieces[0] !== undefined && pieces.every(isFigure) ? [{ index, left: pieces[0].left }] : [],
  );
  if (alone.length < ALONE) return null;
  // From the left: the axis of a chart, where its numbers are printed, is part of it.
  for (const { index, left } of alone.toSorted((a, b) => a.left - b.left)) {
    const chart = chartFrom(lines, index, left - 1);
    if (chart !== null) return chart;
  }
  return null;
}

/** The chart that starts at a place across the page, around one of its numbers. */
function chartFrom(lines: readonly ReadLine[], at: number, edge: number): Chart | null {
  const beyond = (index: number): Piece[] => beyondIn(lines[index], edge);
  const reach = (step: 1 | -1): number => {
    let last = at;
    for (let index = at + step; Math.abs(index - last) <= LINES_BETWEEN; index += step) {
      const pieces = beyond(index);
      const across = lines[index]?.pieces.some((one) => one.left < edge && one.right > edge);
      if (across !== false || !pieces.every(isFigure)) break;
      if (pieces.length > 0) last = index;
    }
    return last;
  };
  const chart = measured(lines, { first: reach(-1), last: reach(1), edge });
  return chart === null ? null : { ...chart, edge: underTitle(lines, chart) };
}

/** Whether what starts at an edge is a chart, and the line its names stand on when they do under its bars. */
function measured(lines: readonly ReadLine[], { first, last, edge }: Chart): Chart | null {
  const beyond = (index: number): Piece[] => beyondIn(lines[index], edge);
  const within = lines.slice(first, last + 1);
  const alone = within.filter(({ pieces }) => pieces.every((piece) => piece.left >= edge));
  const beside = within.filter(
    ({ pieces: [start, ...others] }) =>
      start?.amount === null && others.some((piece) => isFigure(piece) && piece.right < edge),
  );
  const columns = columnsOf(within.flatMap((_line, index) => beyond(first + index)));
  if (alone.length < ALONE || beside.length === 0 || columns.length < COLUMNS) return null;
  // The names under the bars: "Q1'26 | Q2'26", each in the place of a bar.
  const under = [last + 1, last + 2, last + 3, last + 4].find((index) => {
    const names = beyond(index);
    const inPlace = names.filter((name) => columns.some((column) => overlap(column, name) > 0));
    return names.length >= COLUMNS && !names.some(isFigure) && inPlace.length * 2 >= names.length;
  });
  return { first, last: under ?? last, edge };
}

/** A number of the axis may stand on a row and nowhere alone: the title over the chart starts left of it. */
function underTitle(lines: readonly ReadLine[], { first, last, edge }: Chart): number {
  const own = lines
    .slice(first, last + 1)
    .flatMap(({ pieces }) => pieces.filter((piece) => isFigure(piece) && piece.left < edge));
  const columns = columnsOf(own).map((column) => ({
    ...column,
    count: own.filter((piece) => overlap(column, piece) > 0).length,
  }));
  const most = Math.max(...columns.map(({ count }) => count));
  const end = Math.max(
    ...columns.filter(({ count }) => count * 2 > most).map(({ right }) => right),
  );
  const title = lines
    .slice(Math.max(first - LINES_BETWEEN, 0), first)
    .flatMap(({ pieces }) => pieces)
    .findLast(({ amount, left }) => amount === null && left > end);
  return title === undefined ? edge : Math.min(edge, title.left - 1);
}

/** The places across the page at which some figures stand. */
function columnsOf(figures: readonly Piece[]): Place[] {
  const out: Place[] = [];
  for (const { left, right } of figures.toSorted((a, b) => a.left - b.left)) {
    const last = out[out.length - 1];
    if (last !== undefined && left < last.right) last.right = Math.max(last.right, right);
    else out.push({ left, right });
  }
  return out;
}
