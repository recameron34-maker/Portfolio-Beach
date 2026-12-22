/**
 * Lines from runs: runs whose baselines lie within `BASELINE_TOLERANCE` page units of the
 * line's top-most run form one line; lines are ordered top to bottom and the runs of a line left to right; a space
 * is put between two runs when the gap between them is more than a fifth of the font size (a
 * word break the writer expressed by positioning rather than by a space character: a space is a
 * quarter of the size in most fonts, and letters moved closer or apart differ by far less).
 * Undecodable runs keep their place for the gaps but add no text. Text that is turned (a note up
 * the margin, a stamp across the page) is no part of the lines it crosses: it makes lines of its
 * own, in the order it is read, after the others. Text that is not drawn is read only when it is
 * most of the page: a scan with the words a machine recognized in it.
 */
import { apply, turnedBack, type TextRun } from './content.js';

export interface TextLine {
  /** The baseline of the line (its left-most run's y), in page units. */
  y: number;
  text: string;
}

export const BASELINE_TOLERANCE = 2;
/** The share of the font size from which a gap between two runs is a space. */
export const GAP_FRACTION = 1 / 5;

export function buildLines(runs: readonly TextRun[]): TextLine[] {
  return placedLines(runs).map(joinRuns);
}

/**
 * The runs of each line, line for line with `buildLines`, each left to right: for a reader that
 * needs where the pieces of a line stand (a table's columns) and quotes the line's own text.
 */
export function groupRuns(runs: readonly TextRun[]): TextRun[][] {
  return placedLines(runs).map((line) => line.map(({ run }) => run));
}

/** How many letters some runs have, spaces not counted. */
export const lettersOf = (runs: readonly TextRun[]): number =>
  runs.reduce((sum, { text }) => sum + text.replace(/\s/g, '').length, 0);

const isDrawn = ({ hidden }: TextRun): boolean => hidden !== true;

/** Whether most of a page's text is not drawn: the page is a picture, and a machine recognized its words. */
export function isRecognized(runs: readonly TextRun[]): boolean {
  return !runs.every(isDrawn) && lettersOf(runs) > 2 * lettersOf(runs.filter(isDrawn));
}

/** A run with where it stands when its text is turned to read left to right. */
interface PlacedRun {
  run: TextRun;
  x: number;
  y: number;
}

function placedLines(runs: readonly TextRun[]): PlacedRun[][] {
  const ways = new Map<number, PlacedRun[]>([[0, []]]);
  for (const run of isRecognized(runs) ? runs : runs.filter(isDrawn)) {
    const { turn = 0, x, y } = run;
    const placed = turn === 0 ? { run, x, y } : { run, ...apply(turnedBack(turn), x, y) };
    const way = ways.get(turn);
    if (way) way.push(placed);
    else ways.set(turn, [placed]);
  }
  return [...ways.values()].flatMap(linesOneWay);
}

/** The lines of text that all runs one way. Sorting is stable: runs at one place keep their drawing order. */
function linesOneWay(runs: readonly PlacedRun[]): PlacedRun[][] {
  const groups: { y: number; runs: PlacedRun[] }[] = [];
  for (const placed of runs.toSorted((a, b) => b.y - a.y)) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(last.y - placed.y) <= BASELINE_TOLERANCE) last.runs.push(placed);
    else groups.push({ y: placed.y, runs: [placed] });
  }
  return groups.map((group) => group.runs.toSorted((a, b) => a.x - b.x));
}

/** One line from its runs, left to right: the baseline of the left-most run and the text. */
function joinRuns(ordered: readonly PlacedRun[]): TextLine {
  let text = '';
  let previous: PlacedRun | null = null;
  for (const placed of ordered) {
    const { run } = placed;
    if (previous && !run.undecodable && run.text !== '') {
      const gap = placed.x - (previous.x + previous.run.width);
      const threshold = Math.max(previous.run.size, run.size) * GAP_FRACTION;
      const boundary = text.endsWith(' ') || run.text.startsWith(' ');
      if (gap > threshold && !boundary && text !== '') text += ' ';
    }
    if (!run.undecodable) text += run.text;
    previous = placed;
  }
  return { y: ordered[0]?.run.y ?? 0, text };
}
