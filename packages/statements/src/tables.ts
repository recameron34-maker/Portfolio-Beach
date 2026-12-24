import type { IsoDate } from '@pb/calc';
import type { Amount } from './amounts.js';
import { saysWhere } from './bank.js';
import { NAME_LINES, linesUnder, namesUnder, withCards } from './cards.js';
import { withoutCharts } from './charts.js';
import { withoutComments } from './comments.js';
import { datesIn, withoutDates } from './dates.js';
import {
  FLUSH,
  NO_HEADING,
  covers,
  feesOf,
  basisOver,
  headingsOver,
  besideCost,
  isInTurns,
  isRemark,
  isSetOver,
  kindsOf,
  overlaid,
  overlap,
  readHeading,
  scopeOf,
} from './headings.js';
import type { Basis, Fees, Heading, Place, Scope } from './headings.js';
import { carriesFigures, isProse } from './lines.js';
import type { LabelReader, Piece, ReadLine } from './lines.js';
import { readPhrase } from './labels.js';
import type { Label, When } from './labels.js';
import type { MoneyNote } from './scale.js';
import type { Name } from './vocabulary.js';
import { goesOn, plainWords, together, unfinished } from './words.js';

/*
 * The tables of a paper, from nothing but where things stand. Figures that stand over one another
 * make a column, the words over a column are its heading, the words left of a figure are its
 * label, and words on lines of their own are either the rest of a label or the heading of the
 * rows below. Two tables side by side are parted first, so a label never takes its neighbour's
 * figure.
 */

export interface Figure {
  amount: Amount;
  text: string;
  /** Where it starts and ends in its line's own text. */
  from: number;
  end: number;
  /** The column it stands in, counted from 0 in its table. */
  column: number;
  heading: Heading;
}

/** Words of a label and the line they stand on. */
export interface LabelPart {
  /** The line's place among the paper's lines. */
  at: number;
  text: string;
  /** Where the words start in the line's own text. */
  from: number;
}

/** The words over a group of rows, taken together. */
export interface Section {
  texts: string[];
  name: Name | null;
  when: When | null;
  prior: 'period' | 'year' | null;
  asOf: IsoDate | null;
  start: IsoDate | null;
  scope: Scope | null;
  fees: Fees | null;
  total: boolean;
  /** "Budget" or "Actual" over the rows, or over the whole table. */
  basis: Basis | 'actual' | null;
  note: MoneyNote | null;
  /** "Account Sample Beach Co-Invest I": whose rows these are, by name. */
  account: string | null;
  /** Its rows stand further in than its own words do. */
  indented: boolean;
}

/** Words of a row in a column of their own, with all that stands over it: "Austin, TX" under "Location". */
export interface Beside {
  heading: string;
  text: string;
  /** Where they start and end in their line's own text. */
  from: number;
  end: number;
}

export interface Row {
  label: Label;
  /** Whom a row of a list is about, where its fields stand across: its words without those of the other columns. */
  who: string | null;
  /** The words of those other columns, left of the figures, between them and right of them. */
  beside: readonly Beside[];
  parts: LabelPart[];
  figures: Figure[];
  section: Section;
  /** The line the figures stand on, among the paper's lines. */
  at: number;
}

export interface Table {
  page: number;
  headings: Heading[];
  /** What stands over the names of its rows: "Portfolio company", "Sector". */
  naming: string | null;
  rows: Row[];
}

/** Where the titles of the paper stand, by the place of their lines. */
export type Titles = ReadonlySet<number>;
const NO_TITLES: Titles = new Set();

export function tablesOf(
  lines: readonly ReadLine[],
  label: LabelReader,
  titles = NO_TITLES,
): Table[] {
  const pages = new Map<number, ReadLine[]>();
  for (const line of lines) {
    const page = pages.get(line.line.page);
    if (page === undefined) pages.set(line.line.page, [line]);
    else page.push(line);
  }
  const tables: Table[] = [];
  let over: Over | null = null;
  for (const page of pages.values())
    for (const stream of streamsOf(withoutCharts(withoutComments(page, label), label), label)) {
      const read = tablesIn(stream, over, label, titles);
      tables.push(...read.tables);
      over = read.over;
    }
  return tables;
}

// Tables side by side.

const isFigure = (piece: Piece | undefined): boolean => (piece?.amount ?? null) !== null;

/** Second labels that start this close to one another across the page start one panel. */
const PANEL_SLACK = 8;

/** The lines of a page as they are read down: tables side by side come one after the other. */
function streamsOf(lines: readonly ReadLine[], label: LabelReader): ReadLine[][] {
  if (lines.length === 0) return [];
  const edge = panelEdge(lines, label);
  if (edge === null) return [[...lines]];
  const parts = (line: ReadLine): boolean => partsCleanly(line, edge.left);
  let { from, to } = edge;
  while (from > 0 && from > edge.from - 6 && parts(at(lines, from - 1))) from -= 1;
  while (to + 1 < lines.length && parts(at(lines, to + 1))) to += 1;
  // Words between the two and a table under them are over that one, wherever they fall in two.
  if (to + 1 < lines.length) while (!at(lines, to).figures) to -= 1;
  const side = (keep: (piece: Piece) => boolean): ReadLine[] =>
    lines.slice(from, to + 1).flatMap((line) => {
      const pieces = line.pieces.filter(keep);
      return pieces.length === 0
        ? []
        : [{ ...line, pieces, figures: carriesFigures(pieces, label) }];
    });
  return [
    lines.slice(0, from),
    side((piece) => piece.left < edge.left),
    ...streamsOf(
      side((piece) => piece.left >= edge.left),
      label,
    ),
    ...streamsOf(lines.slice(to + 1), label),
  ].filter((stream) => stream.length > 0);
}

const at = (lines: readonly ReadLine[], index: number): ReadLine => {
  const line = lines[index];
  if (line === undefined) throw new RangeError('A line outside the page was asked for.');
  return line;
};

/** "Cost | 61.5 | Fair value | 117.9": the known labels of a line that have an answer on both sides. */
const innerLabels = (
  { pieces }: ReadLine,
  label: LabelReader,
  isAnswer: (piece: Piece | undefined) => boolean = isFigure,
): Piece[] =>
  pieces.filter(
    (piece, place) =>
      piece.amount === null &&
      isAnswer(pieces[place - 1]) &&
      isAnswer(pieces[place + 1]) &&
      label(piece.text).name !== null,
  );

/** Where a second table starts across the page: a known label with figures on both sides, twice or more. */
function panelEdge(
  lines: readonly ReadLine[],
  label: LabelReader,
): { left: number; from: number; to: number } | null {
  const inner = lines.flatMap((line, index) =>
    innerLabels(line, label).map(({ left }) => ({ index, left })),
  );
  for (const first of inner) {
    const same = inner.filter((other) => Math.abs(other.left - first.left) <= PANEL_SLACK);
    const [from, second] = same;
    if (from === undefined || second === undefined) continue;
    const left = Math.min(...same.map((other) => other.left)) - 2;
    // The run of lines that part here starts at the first of them and goes on while they do.
    let to = from.index;
    while (to + 1 < lines.length && partsCleanly(at(lines, to + 1), left)) to += 1;
    if (to >= second.index) return { left, from: from.index, to };
  }
  return null;
}

/** Whether a line falls in two at a place: nothing stands across it, and no figure is cut from its row. */
function partsCleanly({ prose, pieces }: ReadLine, left: number): boolean {
  if (prose || pieces.some((piece) => piece.left < left && piece.right > left + 4)) return false;
  const first = pieces.find((piece) => piece.left >= left);
  return !isFigure(first) || first === pieces[0];
}

// One table after another down the page.

interface Stretch {
  /** The first and the last line with figures, by their place in the stream. */
  first: number;
  last: number;
  columns: Place[];
  /** Where "Yes" and "No" stand on its rows: a column too, and none of figures. */
  answers: Place[];
  /** Where each of its amounts stands. */
  set: Place[];
}

function tablesIn(
  all: readonly ReadLine[],
  before: Over | null,
  label: LabelReader,
  titles: Titles,
): { tables: Table[]; over: Over | null } {
  const { lines: stream, rivals } = withCards(all, label);
  const tables: Table[] = [];
  let over = before;
  let open: Stretch | null = null;
  let done = -1;
  const close = (): void => {
    if (open === null) return;
    const [lines, stretch] = ownPart(stream, open, done, label);
    const { table, taken } = tableOf(lines, stretch, { over, label, titles });
    tables.push(withRivals(table, rivals));
    over = { page: table.page, headings: table.headings, columns: open.columns };
    // Names set under their figures are no headings of what stands below them.
    done = open.last + taken;
    open = null;
  };
  stream.forEach((line, index) => {
    if (line.prose) close();
    else if (line.figures) {
      const figures = line.pieces.filter((piece) => piece.amount !== null);
      const grown: Place[] | null =
        open === null ? null : grow(open.columns, figures, open.answers);
      const goesOn =
        open !== null &&
        !startsBelow(stream, open, line, label) &&
        !startsPairs(stream, open, index, label) &&
        !startsMoved(stream, open, line);
      if (open !== null && grown !== null && goesOn) {
        open.columns = grown;
        open.last = index;
      } else {
        close();
        const columns = grow([], figures) ?? figures;
        open = { first: index, last: index, columns, answers: [], set: [] };
      }
      open.answers.push(...line.pieces.filter(({ text }) => YES_OR_NO.test(text)));
      open.set.push(...figures.filter(({ amount }) => amount?.kind === 'plain'));
    } else if (
      open !== null &&
      (isHeadingLine(line, regionOf(open.columns), label) ||
        headsColumns(stream, index) ||
        opensColumns(stream, index, open.columns, label) ||
        setElsewhere(stream, index, open))
    )
      close();
  });
  close();
  return { tables, over };
}

/** A table that another may go on from. */
interface Over {
  page: number;
  headings: Heading[];
  columns: readonly Place[];
}

/** How far a column may stand from the one it goes on from, in distances between two columns. */
const MOVED = 0.6;
/** Whether columns are as many as others, and each is the nearest to its own: a table set anew under another. */
function areMoved(columns: readonly Place[], others: readonly Place[]): boolean {
  const [first, last] = [others[0], others[others.length - 1]];
  if (first === undefined || last === undefined || first === last) return false;
  const reach = (MOVED * (last.right - first.right)) / (others.length - 1);
  return (
    columns.length === others.length &&
    columns.every(({ right }, index) => Math.abs(right - (others[index]?.right ?? 0)) < reach)
  );
}

/** A row with its label in front and a figure in every column. */
const isFull = ({ pieces }: ReadLine, columns: readonly Place[]): boolean =>
  !isFigure(pieces[0]) && pieces.filter(isFigure).length === columns.length;

/**
 * Whether a full row stands beside the columns of the full rows above it: "Commitment" with the
 * fund's and ours under the balances of both, in a table with cells of its own width.
 */
function startsMoved(
  stream: readonly ReadLine[],
  { first, last, columns }: Stretch,
  line: ReadLine,
): boolean {
  const figures = line.pieces.filter(isFigure);
  return (
    figures.some((piece) => columns.every((column) => overlap(column, piece) <= 0)) &&
    areMoved(figures, columns) &&
    [line, ...stream.slice(first, last + 1).filter((row) => row.figures)].every((row) =>
      isFull(row, columns),
    )
  );
}

/** The headings of the table before, for one with rows of its own names that goes on in its columns. */
function headingsBefore(
  over: Over | null,
  stream: readonly ReadLine[],
  { first, columns }: Stretch,
): Heading[] | null {
  const line = at(stream, first);
  if (over === null || isFigure(line.pieces[0])) return null;
  if (over.headings.some(({ name }) => name !== null)) return null;
  if (stream.slice(0, first).some(({ prose }) => prose)) return null;
  const { page } = line.line;
  // On the next page a table goes on where it stood, and what stands elsewhere is another.
  const isOnNext =
    page === over.page + 1 &&
    columns.every(
      ({ right }, index) => Math.abs((over.columns[index]?.right ?? 0) - right) <= FLUSH,
    );
  return (page === over.page || isOnNext) && areMoved(columns, over.columns) ? over.headings : null;
}

/** A heading of the table before with what stands over the column anew. */
const withOwn = (heading: Heading, own = NO_HEADING): Heading =>
  own.text === ''
    ? heading
    : { ...overlaid(own, heading), text: `${heading.text} ${own.text}`.trim() };

/** A table of one row whose names may as well be those under it. */
function withRivals(table: Table, rivals: ReadonlyMap<number, readonly string[]>): Table {
  const [row, second] = table.rows;
  const names = row === undefined ? undefined : rivals.get(row.at);
  if (row === undefined || second !== undefined || names === undefined) return table;
  const figures = row.figures.map((figure, index) => {
    const rival = names[index] ?? '';
    return { ...figure, heading: { ...figure.heading, rival: rival === '' ? null : rival } };
  });
  return { ...table, rows: [{ ...row, figures }] };
}

/** How many lines of names may stand over a line of amounts. */
const NAMES_OVER = 3;

/**
 * "Commitment" and "Contributions" over amounts without a word beside them are a table of their
 * own, and a line with a name in front of its figure is the first of another. A name nobody knows
 * is one too, where its figure stands under none of those amounts.
 */
function startsBelow(
  stream: readonly ReadLine[],
  { first, last, columns }: Stretch,
  line: ReadLine,
  label: LabelReader,
): boolean {
  const own = textOf(line.pieces.slice(0, line.pieces.findIndex(isFigure)));
  const { name } = label(own);
  const isApart = line.pieces
    .filter(isFigure)
    .every((piece) => columns.every((column) => overlap(column, piece) <= 0));
  if (name === null ? own === '' || !isApart : name.concept === 'amount') return false;
  const rows = stream.slice(first, last + 1).filter(({ figures }) => figures);
  if (!rows.every(({ pieces }) => pieces.every(isFigure))) return false;
  const amounts = rows[0]?.pieces ?? [];
  const over = stream
    .slice(Math.max(first - NAMES_OVER, 0), first)
    .flatMap(({ pieces }) => pieces)
    .filter((piece) => label(piece.text).name !== null);
  return amounts.filter((amount) => over.some((piece) => overlap(piece, amount) > 0)).length > 1;
}

/** Whether a row with two labels, each with its figure, follows words of its own under rows with one. */
function startsPairs(
  stream: readonly ReadLine[],
  { first, last }: Stretch,
  index: number,
  label: LabelReader,
): boolean {
  const isAnswer = (piece: Piece | undefined): boolean =>
    isFigure(piece) || (piece !== undefined && isDate(piece));
  const isPaired = (line: ReadLine): boolean => innerLabels(line, label, isAnswer).length > 0;
  return (
    index > last + 1 && isPaired(at(stream, index)) && !stream.slice(first, last + 1).some(isPaired)
  );
}

/** Whether a line of words is the heading of columns that begin below it, beside those of the table so far. */
function opensColumns(
  stream: readonly ReadLine[],
  index: number,
  columns: readonly Place[],
  label: LabelReader,
): boolean {
  const below = stream.slice(index + 1, index + 1 + HEADING_LINES);
  const next = below.find((line) => line.figures || line.prose);
  if (next === undefined || next.prose) return false;
  const fresh = next.pieces.filter(
    (piece) => piece.amount !== null && columns.every((column) => overlap(column, piece) <= 0),
  );
  return fresh.length > 0 && isHeadingLine(at(stream, index), regionOf(fresh), label);
}

/**
 * "Amount | Multiple": words that stand each over a figure or a day of the rows below, with nothing
 * beside them, are headings whatever they say.
 */
function headsColumns(stream: readonly ReadLine[], index: number): boolean {
  const { pieces } = at(stream, index);
  if (pieces.length < 2) return false;
  const below = stream.slice(index + 1);
  const first = below.findIndex((line) => line.figures || line.prose);
  if (first === -1 || first >= HEADING_LINES) return false;
  const rows = below.slice(first, first + ROWS_UNDER);
  const end = rows.findIndex((line) => !line.figures || line.prose);
  const figures = (end === -1 ? rows : rows.slice(0, end)).flatMap((row) =>
    row.pieces.filter((piece) => isFigure(piece) || isDate(piece)),
  );
  return pieces.every((piece) =>
    figures.some(
      (figure) => isSetOver(piece, figure) || Math.abs(piece.left - figure.left) <= FLUSH,
    ),
  );
}
/** So many rows are looked at for a figure under every heading: the first may have a gap. */
const ROWS_UNDER = 4;

/** How far apart two edges may stand that a table sets on one line: a bracket hangs out a little. */
const EDGE_SLACK = 5;

/**
 * Whether the first amounts below a line of words stand in columns of their own: they touch those
 * above, and none of them ends or is centered where the figures of its column are.
 */
function setElsewhere(
  stream: readonly ReadLine[],
  index: number,
  { columns, set }: Stretch,
): boolean {
  const next = stream.slice(index + 1, index + 1 + HEADING_LINES).find((line) => line.figures);
  const amounts = next?.pieces.filter(({ amount }) => amount?.kind === 'plain') ?? [];
  return (
    amounts.length > 0 &&
    amounts.every((piece) => {
      const under = columns.find((column) => overlap(column, piece) > 0);
      if (under === undefined) return false;
      return !isAligned(
        piece,
        set.filter((other) => overlap(under, other) > 0),
      );
    })
  );
}

/** Whether a figure stands as the others of its column do: figures end on one line, or are centered, or start on one. */
function isAligned(piece: Place, others: readonly Place[]): boolean {
  const edges: readonly ((place: Place) => number)[] = [
    ({ right }) => right,
    ({ left, right }) => (left + right) / 2,
    ({ left }) => left,
  ];
  const shared = edges.filter((edge) => {
    const all = others.map(edge);
    return Math.max(...all) - Math.min(...all) <= EDGE_SLACK;
  });
  // Figures as wide as one another share every edge, and are taken to end on one line.
  const own = shared.length === edges.length ? shared.slice(0, 2) : shared;
  return (
    own.length === 0 ||
    own.some((edge) => others.some((other) => Math.abs(edge(other) - edge(piece)) <= EDGE_SLACK))
  );
}

const YES_OR_NO = /^(?:yes|no|y|n)$/i;

/** The columns with a line's figures taken in, or null when the line does not stand in them. */
function grow(
  columns: readonly Place[],
  figures: readonly Piece[],
  answers: readonly Place[] = [],
): Place[] | null {
  const out = columns.map((column) => ({ ...column }));
  const taken = new Set<Place>();
  for (const { left, right } of figures) {
    const over = out.filter((column) => overlap(column, { left, right }) > 0);
    const [column] = over;
    if (over.length > 1 || (column !== undefined && taken.has(column))) return null;
    if (column === undefined) {
      if (answers.some((answer) => overlap(answer, { left, right }) > 0)) return null;
      const added = { left, right };
      out.push(added);
      taken.add(added);
    } else {
      column.left = Math.min(column.left, left);
      column.right = Math.max(column.right, right);
      taken.add(column);
    }
  }
  return out.toSorted((a, b) => a.left - b.left);
}

interface Region extends Place {
  columns: readonly Place[];
}
const regionOf = (columns: readonly Place[]): Region => ({
  left: Math.min(...columns.map((column) => column.left)),
  right: Math.max(...columns.map((column) => column.right)),
  columns,
});

/** How far outside the columns the middle of a heading may stand. */
const REGION_SLACK = 12;
const standsOver = (piece: Piece, region: Region): boolean => {
  const middle = (piece.left + piece.right) / 2;
  return (
    (middle > region.left - REGION_SLACK && middle < region.right + REGION_SLACK) ||
    region.columns.some(
      ({ left, right }) =>
        Math.abs(right - piece.right) <= FLUSH || Math.abs(left - piece.left) <= FLUSH,
    )
  );
};

/** Whether some words start left of where a table ends: a title and a label do. */
const startsIn = (piece: Piece, { right }: Region): boolean => piece.left < right + REGION_SLACK;

/**
 * The lines since the table before with only what can be this table's own on them, and so without
 * the words that start right of where its columns end. The line below it is kept, for the rest of
 * a name, and below figures without a word beside them all that may name them.
 */
function ownPart(
  stream: readonly ReadLine[],
  stretch: Stretch,
  done: number,
  label: LabelReader,
): [ReadLine[], Stretch] {
  const region = regionOf(stretch.columns);
  const kept = isBare(stream, stretch) ? NAME_LINES : 1;
  const lines = stream.slice(done + 1, stretch.last + 1 + kept).flatMap((line, index) => {
    // Beside a row and among the headings words may stand in a column right of the figures.
    const all = line.figures || done + 1 + index < stretch.first;
    const pieces = all ? line.pieces : line.pieces.filter((piece) => startsIn(piece, region));
    if (pieces.length === 0) return [];
    // What runs on in a line of its own does so by the lines around it, whatever its length.
    const alone = line.pieces.length === 1;
    const prose =
      line.prose &&
      pieces.some((piece) => startsIn(piece, region) && (alone || isProse(piece.text, label)));
    return [{ ...line, pieces, prose }];
  });
  const at = (index: number): number => lines.findIndex((line) => line.at === stream[index]?.at);
  return [lines, { ...stretch, first: at(stretch.first), last: at(stretch.last) }];
}

/** Words that have a date or a year for their answer: "Vintage 2021" is no heading of a column. */
const ASKS_A_DATE =
  /:$|\b(?:date|as of|as at|period|vintage|year|inception|clos(?:e|ing)|due|dated|formed|formation|since|term|matur|expir)/i;
/** "Year to date" and "Prior period" are times, and wait for no answer. */
const A_TIME =
  /\b(?:to[ -]date|since inception|(?:current|prior|previous|this|last) (?:period|year|quarter))\b/i;
const asksADate = (text: string): boolean =>
  ASKS_A_DATE.test(text) && !A_TIME.test(text) && datesIn(text, null).length === 0;
/** "Opening", "Year to date": a time without a day answers no question, and stands over its column. */
function isTimeAlone(text: string, label: LabelReader): boolean {
  const { name, when, prior, asOf } = label(text);
  return name === null && asOf === null && (when !== null || prior !== null);
}

/** Whether a line without figures stands over the columns and says something about them. */
function isHeadingLine(line: ReadLine, region: Region, label: LabelReader): boolean {
  const over = line.pieces.filter((piece) => standsOver(piece, region));
  const said = over
    .map((piece) => kindsOf(readHeading(piece.text, label)))
    .filter((kinds) => kinds.length > 0);
  if (said.length === 0) return false;
  const beside = line.pieces.filter((piece) => !over.includes(piece));
  if (beside.length === 0 || said.length > 1) return true;
  return (
    over.some((piece) => isTimeAlone(piece.text, label)) ||
    !beside.some((piece) => asksADate(piece.text))
  );
}

/** A heading has at most this many lines, and this many lines of words may stand between it and its rows. */
const HEADING_LINES = 6;
const LINES_BETWEEN = 3;

/**
 * The columns with their cells. Figures are set to the right of a cell, and its heading may stand
 * to the left or in the middle of it, over nothing. A line above with one heading for every column,
 * each between the figures before its own and the end of its own, shows where such a cell begins.
 */
function withCells(
  stream: readonly ReadLine[],
  { first, last, columns }: Stretch,
  isOfTable: (index: number) => boolean,
): readonly Place[] {
  const labels = stream.slice(first, last + 1).flatMap(({ figures, pieces }) => {
    const words = figures ? pieces.slice(0, pieces.findIndex(isFigure)) : [];
    return words.map(({ right }) => right);
  });
  const start = Math.max(0, ...labels);
  for (let index = first - 1; index >= Math.max(first - HEADING_LINES, 0); index -= 1) {
    const { prose, pieces } = at(stream, index);
    if (prose) break;
    const over = pieces.filter(({ left }) => left > start);
    const isPaired = over.every(({ left, right }, place) => {
      const [before, own, behind] = [columns[place - 1], columns[place], columns[place + 1]];
      const isIn = left > (before?.right ?? start) && right < (behind?.left ?? Infinity);
      return isIn && left < (own?.right ?? 0);
    });
    if (pieces.length < 2 || over.length !== columns.length || !isPaired || !isOfTable(index))
      continue;
    return columns.map((column, place) => {
      const heading = over[place];
      if (heading === undefined || covers(heading, column)) return column;
      const [left, right] = [
        Math.min(column.left, heading.left),
        Math.max(column.right, heading.right),
      ];
      return { left, right };
    });
  }
  return columns;
}

function tableOf(
  stream: readonly ReadLine[],
  stretch: Stretch,
  { over: before, label, titles }: { over: Over | null; label: LabelReader; titles: Titles },
): { table: Table; taken: number } {
  const isOfPaper = headOf(stream, stretch, titles, label);
  const columns = withCells(stream, stretch, (index) => isOfPaper(index) === null);
  const region = regionOf(columns);
  const over: number[] = [];
  let apart = 0;
  for (let index = stretch.first - 1; index >= 0 && over.length < HEADING_LINES; index -= 1) {
    const line = at(stream, index);
    // Remarks belong to the figures above them, and so does all that stands higher.
    if (line.prose || line.pieces.every((piece) => isRemark(piece.text))) break;
    if (isOfPaper(index) !== null) continue;
    if (
      line.pieces.every((piece) => standsOver(piece, region)) ||
      isHeadingLine(line, region, label)
    ) {
      over.unshift(index);
      apart = 0;
    } else {
      apart += 1;
      if (apart > (over.length === 0 ? LINES_BETWEEN : 1)) break;
    }
  }
  const placed = (index: number): Piece[] =>
    at(stream, index).pieces.filter((piece) => standsOver(piece, region));
  const own = headingsOver(over.map(placed), columns, label);
  // "EUR | EUR" and no words at all do not say which column is which.
  const areAlike = own.every(({ text, name }) => name === null && text === own[0]?.text);
  const others = areAlike ? headingsBefore(before, stream, stretch) : null;
  const above = others?.map((heading, index) => withOwn(heading, own[index])) ?? own;
  const { headings: read, taken } = above.every((heading) => heading.name === null)
    ? namesBelow(stream, stretch, above, label)
    : { headings: above, taken: 0 };
  const headings = besideCost(read, label);
  const top = Math.max((over[0] ?? stretch.first - LINES_BETWEEN) - 2, 0);
  const words: Loose[] = [];
  for (let index = top; index < stretch.first; index += 1) {
    const line = at(stream, index);
    const beside = line.pieces.filter(
      (piece) => startsIn(piece, region) && !(over.includes(index) && standsOver(piece, region)),
    );
    if (line.prose) continue;
    const head = isOfPaper(index);
    const own = head === null ? beside : line.pieces;
    if (head === 'title') words.push({ ...looseOf(line, index, own), head: true });
    else if (own.length > 0 && !answers(own, label)) words.push(looseOf(line, index, own));
  }
  const heads = over
    .map((index) => at(stream, index).pieces.filter((piece) => !standsOver(piece, region)))
    .findLast((pieces) => pieces.length > 0);
  const worded = wordedColumns(stream, stretch, over);
  const table = {
    page: at(stream, stretch.first).line.page,
    headings,
    naming: namingIn(heads ?? [])?.text ?? null,
    rows: rowsOf(
      stream,
      stretch,
      { top: over[0] ?? 0, headings, heads: heads ?? [], worded },
      words,
      label,
    ),
  };
  return { table, taken };
}

/** A column of words in a table, by all that stands over it. */
type Worded = Place & { text: string };

/** How many lines of a heading may stand over those that name a figure: "Date of" over "initial". */
const OVER_THEM = 2;

/**
 * The columns of words of a table, from the lowest line of its headings up: "Date of initial" over
 * "investment" is one heading. What stands over several columns says nothing of one of them, and
 * a line with one piece alone is a title unless it is set as the heading under it is.
 */
function wordedColumns(
  stream: readonly ReadLine[],
  { columns }: Stretch,
  over: readonly number[],
): Worded[] {
  const [top, bottom] = [over[0], over[over.length - 1]];
  if (top === undefined || bottom === undefined) return [];
  const under = at(stream, bottom).pieces;
  const isOfFigures = (piece: Piece): boolean =>
    columns.some((column) => overlap(column, piece) > 0);
  const made: Worded[] = under
    .filter((piece) => !isOfFigures(piece))
    .map(({ left, right, text }) => ({ left, right, text }));
  for (let index = bottom - 1; index >= Math.max(top - OVER_THEM, 0); index -= 1) {
    const { prose, figures, pieces } = at(stream, index);
    if (prose || figures) break;
    const isHeading = over.includes(index);
    for (const piece of pieces) {
      const own = made.filter((column) => overlap(column, piece) > 0);
      const [column] = own;
      const isWide = under.filter((other) => overlap(other, piece) > 0).length > 1;
      if (isWide || own.length > 1 || isOfFigures(piece)) continue;
      if (column === undefined) {
        if (isHeading) made.push({ left: piece.left, right: piece.right, text: piece.text });
      } else if (pieces.length > 1 || isHeading || isSetAs(piece, column)) {
        column.text = together([piece.text, column.text]);
        column.left = Math.min(column.left, piece.left);
        column.right = Math.max(column.right, piece.right);
      }
    }
  }
  return made;
}
/** Whether two lines of one heading start, end or are centered at one place. */
const isSetAs = (piece: Place, column: Place): boolean =>
  Math.abs(piece.left - column.left) <= FLUSH || isSetOver(piece, column);

/** The column of words that a piece stands in. */
function columnOf(piece: Piece, worded: readonly Worded[]): Worded | null {
  const [own] = worded.toSorted((a, b) => overlap(b, piece) - overlap(a, piece));
  return own === undefined || overlap(own, piece) <= 0 ? null : own;
}

/**
 * The words of a row that stand in columns of their own, without those that say whom it is about,
 * and how many of the lines under it are the rest of them: "Business" over "Services".
 */
function besideRow(
  stream: readonly ReadLine[],
  index: number,
  worded: readonly Worded[],
  who: readonly Piece[],
): { beside: Beside[]; below: number } {
  const cells = at(stream, index).pieces.flatMap((piece) => {
    const column = piece.amount !== null || who.includes(piece) ? null : columnOf(piece, worded);
    return column === null ? [] : [{ column, piece, text: piece.text }];
  });
  const naming = worded.find((column) => who.some((piece) => overlap(column, piece) > 0));
  const next = stream.slice(index + 1).find((line) => line.figures || line.prose);
  let below = 0;
  for (let on = 1; on <= LINES_UNDER && cells.length > 0; on += 1) {
    const line = stream[index + on];
    if (line === undefined || line.figures || line.prose) break;
    const rest = line.pieces.map((piece) => {
      const column = columnOf(piece, worded);
      // Over a row without words in that column they are the first of its own.
      const isNext = next?.figures === true && !next.pieces.some((own) => isIn(own, column));
      const cell = cells.find((one) => one.column === column);
      return column === naming || isNext || cell === undefined ? null : { cell, text: piece.text };
    });
    if (rest.includes(null)) break;
    for (const more of rest)
      if (more !== null) more.cell.text = together([more.cell.text, more.text]);
    below = on;
  }
  const beside = cells.map(({ column, piece: { from, end }, text }) => ({
    heading: column.text,
    text,
    from,
    end,
  }));
  return { beside, below };
}
const isIn = (piece: Piece, column: Place | null): boolean =>
  column !== null && overlap(column, piece) > 0;
/** On so many lines under a row its words may go on. */
const LINES_UNDER = 2;

/**
 * The lines over a table that are the head of the paper: its title with all above it, and below it
 * the time the paper is for on a line of its own, and its fields ("Investor | Sample Beach I").
 * They stand over the columns of the first table and say nothing of one of them, unless they are
 * set over it alone.
 */
function headOf(
  stream: readonly ReadLine[],
  { first, columns }: Stretch,
  titles: Titles,
  label: LabelReader,
): (index: number) => 'title' | 'field' | null {
  const title = stream
    .slice(0, first)
    .findLastIndex((line) => titles.has(line.at) && line.pieces.length === 1);
  const [name] = stream[title]?.pieces ?? [];
  // What is set as the title is stands under the title, whatever column it happens to end with.
  const isUnder = (piece: Piece): boolean =>
    name !== undefined &&
    (Math.abs(name.left - piece.left) <= FLUSH ||
      Math.abs(name.left + name.right - piece.left - piece.right) <= 2 * FLUSH);
  const isPlaced = (piece: Piece): boolean =>
    !isUnder(piece) && columns.some((column) => isSetOver(piece, column));
  // "General Partner | Sample Beach Co-Invest I, L.P." over "Quarter | Year" twice: whose they are.
  const headsTurns = (index: number, turns: number): boolean =>
    isInTurns(
      (stream[index + 1]?.pieces ?? [])
        .filter((piece) => columns.some((column) => overlap(piece, column) > 0))
        .map(({ text }) => text),
      turns,
    );
  return (index) => {
    if (index <= title) return 'title';
    const { pieces } = at(stream, index);
    const [only, second] = pieces;
    if (title === -1 || only === undefined || pieces.every(isPlaced)) return null;
    // "Company | Country | Year | capital | proceeds | Fair value": words over several columns of
    // figures head them, though the first of them asks for a name and the third for a date.
    const isOverThem = pieces.filter(isPlaced).length > 2;
    if (isOverThem && pieces.every(({ text }) => !/[\d:]/.test(text))) return null;
    if (second !== undefined)
      return isField(pieces, label) && !headsTurns(index, pieces.length) ? 'field' : null;
    const text = withoutDates(only.text, datesIn(only.text, null));
    const timed = plainWords(text).length === 0 || saysOnly(text);
    if (timed && label(only.text).asOf !== null) return 'title';
    return isUnder(only) && ANSWERED.test(only.text) ? 'field' : null;
  };
}
/** "Payment date: October 15, 2026": a word that asks and its answer, in one piece. */
const ANSWERED = /^[^:]{2,40}: ?\S/;
const saysOnly = (text: string): boolean => readPhrase(text) !== null;

const PARTY_FIELD =
  /^(?:(?:name of )?(?:fund|partnership|vehicle|investor|limited partner|partner|member|shareholder|client|account|general partner|manager|company)(?: name)?|(?:statement )?prepared for|currency):?$/i;

/** "Fund | Example Growth Partners III, L.P." and "Statement date | June 30, 2026": a word that asks, and its answer. */
function isField(pieces: readonly Piece[], label: LabelReader): boolean {
  const [first, second, third] = pieces;
  if (first === undefined || second === undefined) return false;
  // "Company | Head office | Entry date | Stake | Cost": what names several figures heads a table.
  if (pieces.filter(({ text }) => label(text).name !== null).length > 1) return false;
  if (answers(pieces, label)) return true;
  const isNext = third === undefined || PARTY_FIELD.test(third.text) || asksADate(third.text);
  return (
    isNext && PARTY_FIELD.test(first.text) && kindsOf(readHeading(second.text, label)).length === 0
  );
}

/** Whether a table is one line of figures without a word beside them. */
const isBare = (stream: readonly ReadLine[], { first, last }: Stretch): boolean =>
  first === last && at(stream, first).pieces.every(isFigure);

/** The names set under a row of bare figures, each with what its heading over them says beside it. */
function namesBelow(
  stream: readonly ReadLine[],
  stretch: Stretch,
  headings: Heading[],
  label: LabelReader,
): { headings: Heading[]; taken: number } {
  const under = isBare(stream, stretch)
    ? namesUnder(linesUnder(stream, stretch.last), stretch.columns, label)
    : { headings: [], taken: 0 };
  return {
    headings: headings.map((heading, index) => {
      const own = under.headings[index];
      return own === undefined ? heading : overlaid(own, heading);
    }),
    taken: under.taken,
  };
}

// The rows.

/** A line of words with no figure on it: the rest of a label, or the heading of the rows below. */
interface Loose extends LabelPart {
  index: number;
  left: number;
  /** The name behind "Investor", when that is what the line gives. */
  account: string | null;
  /** A line of the head of the paper: its day holds for the rows below, and its other words do not. */
  head: boolean;
}

const ACCOUNT =
  /^(?:account|investor|limited partner|partner|vehicle|entity|client|member)(?: name)?(?: ?[:-])? +(\S.*)$/i;

/** "Partner Capital Statement" and "Account summary" are titles and give nobody's name. */
const NO_ACCOUNT =
  /^(?:capital|statements?|summary|activity|balances?|details?|information|data|number|no\b|id\b|#|type|class|value|name|letter|report(?:ing)?|relations|services|notices?|commitments?|contributions?|distributions?|share|allocation|interest|level|of|as|for|and|&|on|in|the|\d)/i;

/** "Investor | Sample Beach Co-Invest I | Due date | July 7, 2026": the piece beside the word is the name. */
function accountOn([first, second]: readonly Piece[]): string | null {
  if (first === undefined) return null;
  const behind = (text: string): string | null => {
    const name = ACCOUNT.exec(text)?.[1];
    return name === undefined || NO_ACCOUNT.test(name) ? null : name;
  };
  return (
    behind(first.text) ?? (second === undefined ? null : behind(`${first.text} ${second.text}`))
  );
}

function looseOf(line: ReadLine, index: number, pieces: readonly Piece[]): Loose {
  const account = accountOn(pieces);
  // "Investor: | X | Statement date: | August 14, 2026": the next field is about the paper.
  const next =
    account === null ? -1 : pieces.findIndex(({ text }, place) => place > 0 && asksADate(text));
  return {
    index,
    at: line.at,
    text: textOf(next === -1 ? pieces : pieces.slice(0, next)),
    from: pieces[0]?.from ?? 0,
    left: pieces[0]?.left ?? 0,
    account,
    head: false,
  };
}

/**
 * "Commitment date: March 1, 2021" answers its own label and says nothing about the rows below.
 * "Investment date | Investment cost" are two headings: the name of a figure answers nothing.
 */
function answers(pieces: readonly Piece[], label: LabelReader): boolean {
  const [first, second] = pieces;
  const text = textOf(pieces);
  if (first === undefined || ACCOUNT.test(text)) return false;
  if (second === undefined) return /^[^:]{2,40}: \S/.test(text);
  return (
    asksADate(first.text) && label(second.text).name === null && !isTimeAlone(second.text, label)
  );
}

export const NO_SECTION: Section = {
  texts: [],
  name: null,
  when: null,
  prior: null,
  asOf: null,
  start: null,
  scope: null,
  fees: null,
  total: false,
  basis: null,
  note: null,
  account: null,
  indented: false,
};

/** The heading of the column that says whom a row is about, among those of a date, a place or a kind. */
const NAMING =
  /\b(?:company|companies|investments?|investee|issuer|borrower|investors?|partners?|members?|name|funds?|partnership|entity|vehicle|account|security|securities|description)\b/i;
const NOT_NAMING =
  /\b(?:date|type|no|number|id|class|location|country|region|sector|industry|currency|stage|status|vintage|geography)\b/i;

/** A date and nothing else: the day of an investment, in a column of its own. */
function isDate({ text }: Piece): boolean {
  const dates = datesIn(text, null);
  return MONTH.test(text) || (dates.length > 0 && !plainWords(withoutDates(text, dates)).length);
}
/** "03/2022", "Mar-22", "March 2022", "Q1 2022". */
const MONTH =
  /^(?:\d{1,2}[/.]|q[1-4][ -]|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[ -])'?\d{2,4}$/i;

/** "Initial investment | Cost | Fair value" over one row: the date in it is the day of the deal, and no row's name. */
const isOneDeal = ({ first, last }: Stretch, heads: readonly Piece[]): boolean =>
  first === last && heads.length === 1 && DAY_OF_DEAL.test(heads[0]?.text ?? '');
const DAY_OF_DEAL =
  /\b(?:invest(?:ment|ed)|acqui(?:sition|red)|clos(?:e|ed|ing)|entry|purchased?)\b/i;

const namingIn = (heads: readonly Piece[]): Piece | undefined =>
  heads.find(({ text }) => NAMING.test(text) && !NOT_NAMING.test(text)) ?? heads[0];

/** The words that say whom a row is about: those under the heading of names, or the first of them. */
function whoIn(words: readonly Piece[], heads: readonly Piece[]): readonly Piece[] {
  const naming = namingIn(heads);
  const near = (piece: Piece): Piece | undefined =>
    heads.toSorted((a, b) => overlap(b, piece) - overlap(a, piece))[0];
  return naming === undefined || heads.length < 2
    ? words.slice(0, 1)
    : words.filter((piece) => near(piece) === naming);
}

/**
 * A name over two lines of a list: "Sample Beach Private Equity Fund" with "of Funds II, L.P."
 * under it, or its two halves above and below the figures. Null where a name has a line to itself.
 */
function wholeWho(
  own: string | null,
  { above, below }: Around,
): { name: string; above: number; below: number } | null {
  const [over, under] = [above[above.length - 1]?.text, below[0]?.text];
  const goesUnder = (text: string): boolean =>
    under !== undefined && (isRest(under) || OPEN_NAME.test(text));
  if (own === null || own === '') {
    if (over === undefined || under === undefined) return null;
    const isOne = goesUnder(over) || (!ENDS_WITH_FORM.test(over) && ENDS_WITH_FORM.test(under));
    return isOne ? { name: together([over, under]), above: 1, below: 1 } : null;
  }
  if (over !== undefined && (isRest(own) || OPEN_NAME.test(over)))
    return { name: together([over, own]), above: 1, below: 0 };
  return under !== undefined && goesUnder(own)
    ? { name: together([own, under]), above: 0, below: 1 }
    : null;
}
/** "of Funds II, L.P.", "II, L.P." and "L.P.": the end of a name, and nobody's by itself. */
const isRest = (text: string): boolean => goesOn(text) || NUMBER_OR_FORM.test(text);
/** "Fund II, L.P." under figures that stand between the two lines of a name. */
const ENDS_WITH_FORM = /^.{2,40}\b(?:l\.? ?p|l\.? ?l\.? ?c|ltd|limited|inc|s\.?c\.?sp)\.?$/i;
/** "Sample Beach Private Equity Fund of": more of the name is to come. */
const OPEN_NAME = /(?:[&,-]| (?:of|and|for|the))$/i;
const NUMBER_OR_FORM =
  /^(?:[IVX]{1,5}\b|\(|(?:l\.? ?p|l\.? ?l\.? ?c|l\.? ?l\.? ?p|ltd|limited|inc|s\.?c\.?sp|s\.? ?[ac]\.?)\b)/i;

interface Heads {
  /** The line of the highest of them. */
  top: number;
  headings: readonly Heading[];
  /** The headings of the columns of words, left of the figures. */
  heads: readonly Piece[];
  /** Every column of words with its whole heading. */
  worded: readonly Worded[];
}

function rowsOf(
  stream: readonly ReadLine[],
  stretch: Stretch,
  { top, headings, heads, worded }: Heads,
  before: readonly Loose[],
  label: LabelReader,
): Row[] {
  const across = headings.filter(({ name }) => name !== null).length > 1;
  const rows: Row[] = [];
  let waiting: Loose[] = [...before];
  // "2026 Budget" over the headings, or over the words of the first group, is said of every group.
  const { basis } = sectionOf(
    before.filter(({ index }, place) => index < top || place < before.length - 1),
    label,
  );
  let section: Section = { ...NO_SECTION, basis };
  let edge = 0;
  let spent = -1;
  for (let index = stretch.first; index <= stretch.last; index += 1) {
    const line = at(stream, index);
    if (index <= spent) continue;
    if (!line.figures) {
      if (!answers(line.pieces, label)) waiting.push(looseOf(line, index, line.pieces));
      continue;
    }
    const groups = groupsOf(line, label);
    const recall = recallOn(line, heads);
    for (const { words: all, figures } of groups) {
      // In a list the day of an investment stands in a column of its own, and dates no figure.
      const undated = across ? all.filter((piece) => !isDate(piece)) : all;
      const words = undated.length === 0 && !isOneDeal(stretch, heads) ? all : undated;
      // "Net asset value" over "Beginning of period" and "End of period" is the name of both.
      const listed = saysWhen(line, label) && saysWhen(stream[index + 1], label);
      const around =
        groups.length === 1 && !listed ? linesAround(stream, index, waiting) : NOTHING_AROUND;
      const own = nameRow({ at: line.at, words }, around, label);
      const names = whoIn(words, heads);
      const called = names.length === 0 ? null : textOf(names);
      const who = own.label.name === null && across ? wholeWho(called, around) : null;
      const named = who === null ? own : { ...own, above: who.above, below: who.below };
      waiting = waiting.slice(0, waiting.length - named.above);
      const { beside, below } =
        across && names.length > 0
          ? besideRow(stream, index, worded, names)
          : { beside: [], below: 0 };
      spent = index + Math.max(named.below, below);
      const start = words[0]?.left ?? line.pieces[0]?.left ?? 0;
      if (waiting.length > 0) {
        edge = waiting[waiting.length - 1]?.left ?? 0;
        const next = sectionOf(waiting, label);
        // "Cash flows" further down the account of an investor is still about that investor.
        const others = next.total || (next.scope !== null && next.scope !== 'ours');
        const account = next.account ?? (others ? null : section.account);
        section = { ...next, basis: next.basis ?? basis, account, indented: start > edge + 2 };
        waiting = [];
      } else if (section.indented && start <= edge + 2) {
        // A row that stands as far out as the section's own words is no longer under them.
        section = { ...section, name: null, indented: false };
      }
      rows.push({
        label: recall === null ? named.label : { ...named.label, recall },
        who: who?.name ?? called,
        beside,
        parts: named.parts,
        figures: figures.map((piece) => figureOf(piece, stretch.columns, headings)),
        section,
        at: line.at,
      });
    }
  }
  return rows;
}

/** Whether a row says only when or whose its figures are, and leaves what they are to the words above. */
function saysWhen(line: ReadLine | undefined, label: LabelReader): boolean {
  if (line?.figures !== true) return false;
  const words = textOf(line.pieces.filter((piece) => piece.amount === null));
  const read = label(words);
  return words !== '' && read.name === null && (read.asOf !== null || readPhrase(words) !== null);
}

/** The lines of words that touch a row: up to two above it, and up to two below. */
interface Around {
  above: Loose[];
  below: Loose[];
}
const NOTHING_AROUND: Around = { above: [], below: [] };

function linesAround(
  stream: readonly ReadLine[],
  index: number,
  waiting: readonly Loose[],
): Around {
  const above: Loose[] = [];
  for (let back = 1; back <= 2; back += 1) {
    const line = waiting[waiting.length - back];
    if (line?.index !== index - back || line.head) break;
    above.unshift(line);
  }
  const below: Loose[] = [];
  for (let on = 1; on <= 2; on += 1) {
    const next = stream[index + on];
    if (next === undefined || next.figures || next.prose) break;
    below.push(looseOf(next, index + on, next.pieces));
  }
  return { above, below };
}

function figureOf(piece: Piece, columns: readonly Place[], headings: readonly Heading[]): Figure {
  const column = columns.findIndex((place) => overlap(place, piece) > 0);
  const heading = headings[column];
  if (piece.amount === null || heading === undefined)
    throw new Error('A figure stands outside the columns of its own table.');
  const { amount, text, from, end } = piece;
  return { amount, text, from, end, column, heading };
}

/** The labels of a line, each with the figures after it. Words behind the last figure are a remark. */
function groupsOf(line: ReadLine, label: LabelReader): { words: Piece[]; figures: Piece[] }[] {
  const groups: { words: Piece[]; figures: Piece[] }[] = [];
  let words: Piece[] = [];
  const [first, second] = line.pieces;
  if (first !== undefined && second?.amount === null && isNumberOf(first)) {
    groups.push({ words: [], figures: [first] });
    const rest = groupsOf({ ...line, pieces: line.pieces.slice(1) }, label);
    return rest.length === 0 ? groups : [...groups, ...rest];
  }
  for (const piece of line.pieces) {
    const last = groups[groups.length - 1];
    if (piece.amount === null) words.push(piece);
    else if (last !== undefined && isAside(textOf(words), label)) {
      last.figures.push(piece);
      words = [];
    } else {
      groups.push({ words, figures: [piece] });
      words = [];
    }
  }
  return groups;
}

/** "1001 | Sample Beach Co-Invest I, L.P. | 500,000": the number of an account, or of a line of a list. */
const isNumberOf = ({ amount, text }: Piece): boolean => amount !== null && /^\d{1,8}$/.test(text);

/** "Yes" or "No" under the heading "Recallable" says it of the line it stands on. */
function recallOn({ pieces }: ReadLine, heads: readonly Piece[]): Label['recall'] {
  const over = heads.find(({ text }) => /^(?:recallable|subject to recall)\??$/i.test(text));
  if (over === undefined) return null;
  const answer = pieces.find((piece) => piece.amount === null && overlap(piece, over) > 0);
  if (/^y(?:es)?$/i.test(answer?.text ?? '')) return 'with';
  return /^no?$/i.test(answer?.text ?? '') ? 'without' : null;
}

/** Words between two figures of one row. A number behind "Account number" is not of the row before it. */
const isAside = (words: string, label: LabelReader): boolean =>
  words === '' || (label(words).name === null && !saysWhere(words));

const textOf = (pieces: readonly { text: string }[]): string =>
  together(pieces.map((piece) => piece.text));

/** Whether small words under a label belong to it, and do not start a list of its parts: "of which:". */
const addsTo = (rest: string, text: string): boolean =>
  /^\p{Lu}/u.test(text) &&
  /^\p{Ll}/u.test(rest) &&
  !/^(?:of which|thereof|including)\b|:$/.test(rest);

interface Named {
  label: Label;
  parts: LabelPart[];
  /** How many of the lines above are part of the label, and how many of those below. */
  above: number;
  below: number;
}

/** The label of a row whose words may have started above or go on below. */
function nameRow(
  line: { at: number; words: readonly Piece[] },
  around: Around,
  label: LabelReader,
): Named {
  const { label: own, from } = ownLabel(line.words, label);
  const here: LabelPart[] = own.text === '' ? [] : [{ at: line.at, text: own.text, from }];
  const alone: Named = { label: own, parts: here, above: 0, below: 0 };
  const withLines = (above: number, below: number): Named => {
    const parts = [
      ...around.above.slice(around.above.length - above),
      ...here,
      ...around.below.slice(0, below),
    ].map(({ at: place, text, from: start }) => ({ at: place, text, from: start }));
    return { label: label(textOf(parts)), parts, above, below };
  };
  // How many of the lines below go on with the words, and those tried from the most to one.
  const texts = [own.text, ...around.below.map(({ text }) => text)];
  const stop = around.below.findIndex(
    ({ text }, index) => !goesOn(text) && !unfinished(texts[index] ?? ''),
  );
  const deep = stop === -1 ? around.below.length : stop;
  const depths = Array.from({ length: deep }, (_one, index) => deep - index);
  const tries = [
    ...depths.map((below) => withLines(0, below)),
    ...around.above.map((_line, index) => withLines(index + 1, 0)),
    ...depths.flatMap((below) => around.above.map((_line, index) => withLines(index + 1, below))),
  ].filter((one) => one.label.name !== null);
  if (own.name === null || goesOn(own.text)) {
    // "appreciation (depreciation)" over "on investments" goes on from a line above it too.
    const whole = tries.find(({ parts }) => !goesOn(parts[0]?.text ?? ''));
    return whole ?? tries[0] ?? alone;
  }
  const downward = tries.find((one) => one.above === 0);
  if (downward !== undefined) return downward;
  // "Net asset value" over "per unit" is no net asset value.
  if (deep > 0 && addsTo(texts[1] ?? '', own.text)) return withLines(0, deep);
  // "Unfunded" over "Commitment": the line above changes what the label names.
  const over = tries.find((one) => one.above === 1);
  const upper = around.above[around.above.length - 1];
  if (over === undefined || upper === undefined || own.name.bare) return alone;
  const part = label(upper.text).name;
  const changes = over.label.name?.concept !== own.name.concept;
  return changes && (part === null || part.concept === over.label.name?.concept) ? over : alone;
}

/**
 * The label the words of a line make, and where it starts: all of them, or as many from one end
 * as make a known name. What stands before that name on the line is no part of its quote.
 */
function ownLabel(words: readonly Piece[], label: LabelReader): { label: Label; from: number } {
  const whole = { label: label(textOf(words)), from: words[0]?.from ?? 0 };
  if (whole.label.name !== null || words.length < 2) return whole;
  for (let count = words.length - 1; count > 0; count -= 1) {
    for (const some of [words.slice(0, count), words.slice(-count)]) {
      const read = label(textOf(some));
      if (read.name !== null) {
        const rest = label(textOf(words.filter((word) => !some.includes(word))));
        const all = { ...read, asOf: read.asOf ?? rest.asOf, note: read.note ?? rest.note };
        return { label: all, from: some[0]?.from ?? 0 };
      }
    }
  }
  return whole;
}

/** The heading of a list of investors says who is listed, not whose the figures are. */
const PARTY =
  /^(?:investor|limited partner|partner|lp|member|client|account|vehicle|fund)s?(?: name)?:?$/i;

/** What the lines of words over a group of rows say together, the nearest counting most. */
function sectionOf(waiting: readonly Loose[], label: LabelReader): Section {
  const section: Section = { ...NO_SECTION, texts: waiting.map(({ text }) => text) };
  for (const { text, account, head } of waiting) {
    const read = label(text);
    section.asOf = read.asOf ?? section.asOf;
    section.note = read.note ?? section.note;
    if (head) continue;
    const whose = PARTY.test(text) ? null : read.name === null ? scopeOf(text) : read.scope;
    section.name = read.name ?? section.name;
    section.when = read.when ?? section.when;
    section.prior = read.prior ?? section.prior;
    section.start = read.asOf === null ? section.start : read.start;
    section.scope = whose ?? section.scope;
    section.fees = feesOf(text) ?? section.fees;
    section.total = read.total || section.total;
    section.basis = (read.name === null ? basisOver(text) : null) ?? section.basis;
    if (account !== null && read.name === null && whose === null) section.account = account;
  }
  return section;
}
