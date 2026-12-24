import { D } from '@pb/calc';
import { GAP_FRACTION, groupRuns } from '@pb/pdf';
import type { PdfDocument, PdfPage, PdfRun } from '@pb/pdf';
import { currencyNamed, mergedRanges } from '@pb/validation';
import type { BookCell, BookGrid } from '@pb/validation';
import { cellReference } from '@pb/xlsx';
import { isStrongAmount, opensAmount, seamsOf } from './amounts.js';
import type { RememberedLabel } from './remembered.js';
import { grouped } from './say.js';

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
  /** For a label set around the figures of its row: how many of its words stand below them. */
  below?: number;
  /** "C12": the cell of a sheet it is. */
  cell?: string;
}

export interface PaperLine {
  /** From 1. */
  page: number;
  /** From 1 on its page, counted as the page's own lines are. */
  line: number;
  /** The whole line as the page's text has it: a quote is cut from here. */
  text: string;
  /** What the page's text has instead of `text`, where its letters are set apart for looks. */
  printed?: string;
  cells: PaperCell[];
  /** How high its text stands on the page, and how large it is, in the page's units. A sheet has neither. */
  set?: { up: number; size: number };
}

export interface Paper {
  pages: number;
  lines: PaperLine[];
  /** Pages with no text on them: scans. */
  blankPages: number[];
  /** Pages with amounts in text that runs another way than the rest: no line of the paper. */
  sideways?: number[];
  /** Pages that are pictures with the words a machine recognized in them: a digit may be wrong. */
  recognized?: number[];
  /** Pages with letters or digits that the file does not name. */
  lost?: number[];
  /** What its manager calls lines the lists have under other names, as people pointed them out. */
  remembered?: readonly RememberedLabel[];
  /** It is a sheet of a workbook: what stands on it has a cell, and no place on a page. */
  isSheet?: true;
}

/** A gap wider than this many font sizes parts two cells; a space inside a sentence is about a quarter. */
const CELL_GAP = 0.8;
/** A mark is set smaller than the text it stands on: at most this share of its size. */
const MARK_SIZE = 0.9;
/** And raised or lowered from its line by a share of its size between these. */
const MARK_RISE = { from: 0.1, to: 0.6 };
/** And no further from it than this many font sizes. */
const MARK_GAP = 0.5;

export function paperOfPdf(pdf: PdfDocument): Paper {
  const lines: PaperLine[] = [];
  const blankPages: number[] = [];
  const sideways: number[] = [];
  const recognized: number[] = [];
  const lost: number[] = [];
  for (const page of pdf.pages) {
    const drawn = groupRuns(page.runs);
    const read = linesOfPage(page, drawn);
    if (read.length === 0) blankPages.push(page.number);
    else if (page.recognized) recognized.push(page.number);
    if (drawn.some((line) => line.some(isAcrossAmount))) sideways.push(page.number);
    if (read.some(({ cells }) => cells.some(({ text }) => text.includes(LOST))))
      lost.push(page.number);
    lines.push(...read);
  }
  return {
    pages: pdf.pages.length,
    lines,
    blankPages,
    ...(sideways.length > 0 ? { sideways } : {}),
    ...(recognized.length > 0 ? { recognized } : {}),
    ...(lost.length > 0 ? { lost } : {}),
  };
}

/** A stamp across the page or a note up its margin is no part of the rows it crosses. */
const isAcross = ({ turn }: PdfRun): boolean => turn !== undefined;
const isAcrossAmount = (run: PdfRun): boolean =>
  isAcross(run) && run.text.split(' ').some(isStrongAmount);

/** Holds the place of a word with letters or digits that the file does not name. */
const LOST = '\uFFFD';
/** A sign drawn on its own is no wider than this many font sizes, with the space behind it. */
const SIGN_WIDTH = 1.2;

const touches = (run: PdfRun, next: PdfRun | undefined): boolean =>
  next !== undefined && next.x - (run.x + widthOf(run)) <= run.size * GAP_FRACTION;

/**
 * The runs of a page as they are read. A file may show letters without saying which they are, and
 * a figure must not close up over them: "2,450,000" without its 4 is not 2,50,000. Bullets, ticks
 * and arrows come from fonts of their own, one at a time, and are left out like other decoration.
 */
function readable(groups: readonly (readonly PdfRun[])[]): PdfRun[][] {
  const lines = groups.map((runs) => runs.filter((run) => !isAcross(run)));
  const text = lines.flatMap((runs) =>
    runs.filter(
      (run, at) =>
        run.undecodable !== true ||
        run.width > run.size * SIGN_WIDTH ||
        (touches(run, runs[at + 1]) && runs[at + 1]?.font === run.font),
    ),
  );
  if (text.every(({ undecodable }) => undecodable)) return lines.map(() => []);
  const fonts = new Set(text.map(({ font }) => font));
  const isFigured = (words: string | undefined): boolean => /\d/.test(words ?? '');
  return lines.map((runs) =>
    runs.flatMap((run, at): PdfRun[] => {
      if (run.undecodable !== true) return [run];
      const [before, next] = [runs[at - 1], runs[at + 1]];
      const isGlued =
        (touches(run, next) && isFigured(next?.text)) ||
        (before !== undefined && touches(before, run) && isFigured(before.text));
      return fonts.has(run.font) || isGlued ? [{ ...run, text: LOST }] : [];
    }),
  );
}

function linesOfPage(page: PdfPage, groups: readonly (readonly PdfRun[])[]): PaperLine[] {
  const drawn = readable(groups);
  const { marks, reach } = marksOf(drawn);
  const words = drawn.map((runs) =>
    wordsOf(
      runs.filter((run) => !marks.has(run)),
      reach,
    ),
  );
  const edges = columnEnds(words);
  const lines = words.flatMap((line, index): SetLine[] => {
    const [first] = line;
    const cells = cellsOf(
      line.flatMap((word) => withoutTouch(word, edges)),
      edges,
      [words[index - 1], words[index + 1]].some((other) => isSetWith(line, other)),
    );
    if (first === undefined || cells.length === 0) return [];
    const said = cells.map((cell) => cell.text).join(' ');
    const own = page.lines[index]?.text.trim() ?? said;
    const printed = LETTERS_APART.test(own) ? { printed: own } : {};
    const text = said.includes(LOST) || printed.printed !== undefined ? said : own;
    return [{ line: index + 1, text, ...printed, cells, up: first.up, size: first.size }];
  });
  return withWrapped(lines).map(({ up, size, ...line }) => ({
    page: page.number,
    ...line,
    set: { up, size },
  }));
}

/** A line with how high it stands on the page. */
interface SetLine extends Omit<PaperLine, 'page'> {
  up: number;
  size: number;
}

/** Two baselines this close, in font sizes, stand in one row: lines of text need more room. */
const HALF_LINE = 0.95;
/** The lines of one label are no further apart than this many font sizes. */
const LINE_PITCH = 1.6;
/** What two distances may differ by and be the same, in font sizes. */
const SAME = 0.15;

/**
 * Browsers and slides set the figures of a row at the middle of its height. A label over two lines
 * then stands around them, half a line up and half a line down, and one over three lines has them
 * on its second. Such a label is put back together in the row of its figures.
 */
function withWrapped(lines: readonly SetLine[]): SetLine[] {
  const out = lines.map((line) => ({ ...line }));
  out.forEach((row, index) => {
    const [above, below] = [out[index - 1], out[index + 1]];
    if (above === undefined || below === undefined || !row.cells.some(isFigure)) return;
    const pitch = above.up - row.up;
    if (Math.abs(pitch - (row.up - below.up)) > row.size * SAME) return;
    const between = pitch <= row.size * HALF_LINE;
    if (!between && pitch > row.size * LINE_PITCH) return;
    const reach = (between ? 2 : 1) * pitch + row.size * SAME;
    const labels = above.cells.flatMap((over) => {
      const under = below.cells.find((cell) => startsWith(cell, over));
      const own = row.cells.filter((cell) => overlaps(cell, over) || overlaps(cell, under ?? over));
      if (under === undefined || isFigure(over) || isFigure(under)) return [];
      if (between ? own.length > 0 : !isMiddle(own, over, under)) return [];
      // A list goes on above or below, where a label ends.
      const more = lines.some(
        ({ up, cells }) =>
          ((up > above.up && up - above.up <= reach) ||
            (up < below.up && below.up - up <= reach)) &&
          cells.some((cell) => overlaps(cell, over) || overlaps(cell, under)),
      );
      return more ? [] : [{ over, own, under }];
    });
    if (labels.length === 0) return;
    const words = [above.text, row.text, below.text].join(' ');
    for (const { over, own, under } of labels) {
      above.cells = above.cells.filter((cell) => cell !== over);
      below.cells = below.cells.filter((cell) => cell !== under);
      const parts = [over, ...own, under];
      const whole = {
        text: parts.map(({ text }) => text).join(' '),
        left: Math.min(...parts.map(({ left }) => left)),
        right: Math.max(...parts.map(({ right }) => right)),
        below: under.text.split(' ').length,
      };
      row.cells = [whole, ...row.cells.filter((cell) => !own.includes(cell))].toSorted(
        (a, b) => a.left - b.left,
      );
    }
    row.text = words;
  });
  return out.filter(({ cells }) => cells.length > 0);
}

const isFigure = ({ text }: PaperCell): boolean => isStrongAmount(text) || /^\d{1,4}$/.test(text);
const overlaps = (a: PaperCell, b: PaperCell): boolean => a.left < b.right && b.left < a.right;
/** Whether two cells start at one place across the page, as the lines of a label do. */
const startsWith = (a: PaperCell, b: PaperCell): boolean => Math.abs(a.left - b.left) <= 1.5;

/** Whether the row's own cell is the second line of a label, which runs on in small letters. */
function isMiddle(own: readonly PaperCell[], over: PaperCell, under: PaperCell): boolean {
  const [only] = own;
  return (
    only !== undefined &&
    own.length === 1 &&
    startsWith(only, over) &&
    /^[\p{Ll}(&/]/u.test(only.text) &&
    /^[\p{Ll}(&/]/u.test(under.text)
  );
}

const ORDINAL = /^(?:st|nd|rd|th)$/i;
const MARK = /^(?:\d{1,2}|[*†‡§#\uFFFD]{1,3}|[([]?[a-z][)\]]?|[([]\d{1,2}[)\]])$/i;
/** Letters that say how large a figure is are never taken for marks. */
const SCALE_LETTER = /^[kmbx]$/i;
const isMark = (text: string): boolean =>
  ORDINAL.test(text) || (MARK.test(text) && !SCALE_LETTER.test(text));

const widthOf = (run: PdfRun): number =>
  run.width > 0 ? run.width : run.text.length * run.size * 0.5;

interface Marks {
  /** The runs of the raised and lowered marks: a footnote's number, the "th" of a day. */
  marks: ReadonlySet<PdfRun>;
  /** Where the text a mark stands behind ends with it, so that no gap is left in its place. */
  reach: ReadonlyMap<PdfRun, number>;
}

/**
 * The marks on a page, which stand on the line of their text or on one of their own. A printer
 * that sets a page letter by letter draws them so as well, and every word beside them.
 */
function marksOf(lines: readonly (readonly PdfRun[])[]): Marks {
  const marks = new Set<PdfRun>();
  const reach = new Map<PdfRun, number>();
  lines.forEach((line, index) => {
    for (const set of setTogether(line)) {
      const [first] = set;
      if (first === undefined || !isMark(set.map(({ text }) => text.trim()).join(''))) continue;
      const end = Math.max(...set.map((run) => run.x + widthOf(run)));
      const under = lines
        .slice(Math.max(index - 2, 0), index + 3)
        .flatMap((near) => near.filter((run) => carries(run, first, end)));
      const before = under.findLast((run) => run.x < first.x);
      if (before !== undefined) reach.set(before, end);
      if (under.length > 0) for (const run of set) marks.add(run);
    }
  });
  return { marks, reach };
}

/** Whether a mark from one place to another stands on a run: beside it, smaller, and off its line. */
function carries(run: PdfRun, mark: PdfRun, end: number): boolean {
  const rise = Math.abs(run.y - mark.y) / run.size;
  const gap = Math.max(mark.x - (run.x + widthOf(run)), run.x - end) / run.size;
  return (
    run.text.trim() !== '' &&
    mark.size <= run.size * MARK_SIZE &&
    rise >= MARK_RISE.from &&
    rise <= MARK_RISE.to &&
    Math.abs(gap) <= MARK_GAP
  );
}

/** The runs of a line in the sets that are drawn alike and touch: a word, or a mark. */
function setTogether(line: readonly PdfRun[]): PdfRun[][] {
  const sets: PdfRun[][] = [];
  let last: PdfRun | undefined;
  for (const run of line) {
    if (run.text.trim() === '') {
      last = undefined;
      continue;
    }
    const alike = last?.size === run.size && last.y === run.y;
    const near = last !== undefined && run.x - (last.x + widthOf(last)) <= run.size * GAP_FRACTION;
    if (alike && near) sets[sets.length - 1]?.push(run);
    else sets.push([run]);
    last = run;
  }
  return sets;
}

interface Word {
  text: string;
  left: number;
  right: number;
  /** Where it ends with the marks behind it. */
  reach: number;
  up: number;
  size: number;
  /** How many space characters were drawn before it. */
  spaces: number;
  /** It was drawn over the end of the words before it, and so is none of them. */
  apart: boolean;
  /** Where each of its letters stands. */
  letters: { left: number; right: number }[];
  /** Where a printer went on inside it with what begins a word: "ended" and "Twelve", "YTD" and "Twelve". */
  joints: number[];
}

/** A capital behind a small letter, or a capital and a small letter behind anything. */
const beginsWord = (before: string, text: string): boolean =>
  /^\p{Lu}/u.test(text) && (/\p{Ll}$/u.test(before) || /^\p{Lu}\p{Ll}/u.test(text));

/** The words of a line, joined from its runs by position. The runs come left to right. */
function wordsOf(runs: readonly PdfRun[], reach: Marks['reach']): Word[] {
  const words: Word[] = [];
  let growing = false;
  let spaces = 0;
  let end = Number.NEGATIVE_INFINITY;
  let kept: PdfRun | null = null;
  for (const run of runs) {
    if (run.text === '' || (kept !== null && drawnAgain(run, kept))) continue;
    const width = widthOf(run);
    const apart = kept !== null && isLaidOver(run, kept);
    if (apart || run.x - end > Math.max(kept?.size ?? 0, run.size) * GAP_FRACTION) growing = false;
    end = reach.get(run) ?? run.x + width;
    // A printer that sets a line letter by letter draws its spaces like letters.
    if (run.text.trim() === '') {
      growing = false;
      spaces += run.text.length;
      continue;
    }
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
          if (at === 0 && beginsWord(last.text, run.text)) last.joints.push(last.text.length);
          last.text += char;
          last.letters.push({ left: x, right });
          last.right = right;
          last.reach = right;
          last.size = Math.max(last.size, run.size);
        } else {
          words.push({
            text: char,
            left: x,
            right,
            reach: right,
            up: run.y,
            size: run.size,
            spaces,
            apart: apart && at === 0,
            letters: [{ left: x, right }],
            joints: [],
          });
          growing = true;
          spaces = 0;
        }
      }
      x = right;
    });
    const last = words[words.length - 1];
    if (last !== undefined && growing) last.reach = end;
  }
  return closedUp(words).map((word) => (word.text.includes(LOST) ? lostWord(word) : word));
}

/** Four letters in a row that stand alone. */
const LETTERS_APART = /(?:^| )(?:[\p{L}\d&] ){3}[\p{L}\d&](?: |$)/u;
/** Letters set apart for looks stand between so many font sizes from one another. */
const LETTER_GAP = { from: 0.1, to: 0.7 };
/** A space between two words, in font sizes, with some to spare. */
const SPACE = 0.5;
/** A letter or a sign on its own, or with the stop or the comma behind it. */
const isAlone = (text: string): boolean =>
  /^(?:[\p{L}\d&(][.,:;'\u2019)/-]?|[.,:;'\u2019)/-])$/u.test(text);

interface Letter {
  text: string;
  left: number;
  right: number;
  word: Word;
}
const lettersOf = (word: Word): Letter[] =>
  [...word.text].map((text, at) => ({ text, ...(word.letters[at] ?? word), word }));
/** How far each letter stands from the one before it, in font sizes. */
const gapsOf = (letters: readonly Letter[]): number[] =>
  letters.slice(1).map(({ left, word }, at) => (left - (letters[at]?.right ?? left)) / word.size);
/** The gap that most have: kerning sets a comma closer than the letters of its word. */
const usualOf = (gaps: readonly number[]): number =>
  gaps.toSorted((a, b) => a - b)[gaps.length >> 1] ?? 0;

/** "C A P I T A L   C A L L": letters set apart, each as far as the next, are put together to words. */
function closedUp(words: readonly Word[]): Word[] {
  const isSpread = (word: Word | undefined): boolean =>
    word !== undefined &&
    (isAlone(word.text) || usualOf(gapsOf(lettersOf(word))) >= LETTER_GAP.from);
  const sets: Word[][] = [];
  words.forEach((word, at) => {
    if (isSpread(word) && isSpread(words[at - 1])) sets.at(-1)?.push(word);
    else sets.push([word]);
  });
  return sets.flatMap(ofLetters);
}

function ofLetters(words: readonly Word[]): readonly Word[] {
  const letters = words.flatMap(lettersOf);
  if (words.length < 2 || letters.filter(({ text }) => /\p{L}/u.test(text)).length < 4)
    return words;
  const gaps = [0, ...gapsOf(letters)];
  const usual = usualOf(gaps.slice(1));
  const isIn = (gap: number): boolean => gap <= usual + EVEN;
  if (usual > LETTER_GAP.to || gaps.filter(isIn).length * 2 < letters.length) return words;
  const out: Word[] = [];
  letters.forEach(({ text, left, right, word }, at) => {
    const [last, gap] = [out.at(-1), gaps[at] ?? 0];
    if (last !== undefined && isIn(gap)) {
      last.text += text;
      last.letters.push({ left, right });
      last.right = right;
      last.reach = right;
      return;
    }
    // Between two words stand the space and what the letters are set apart, before and behind it.
    const isNear = last !== undefined && gap <= 2 * usual + SPACE;
    if (isNear) last.reach = left;
    const spaces = isNear ? 1 : word.spaces;
    out.push({
      ...word,
      text,
      left,
      right,
      reach: right,
      spaces,
      letters: [{ left, right }],
      joints: [],
    });
  });
  return out;
}

/** A word is lost as a whole: what is left of "2,450,000" without its 4 is no figure of the paper. */
const lostWord = (word: Word): Word => ({
  ...word,
  text: LOST,
  letters: [{ left: word.left, right: word.right }],
  joints: [],
});

/** Words of one cell never overlap: a sheet prints a label too long for its cell under the figure beside it. */
const LAP = 0.3;
const isLaidOver = (run: PdfRun, before: PdfRun): boolean =>
  before.width > 0 &&
  [run, before].every(({ text }) => text.trim().length > 2) &&
  before.x + before.width - run.x > run.size * LAP;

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
/** The end of a name that is written with a stop. */
const SHORTENED = /^(?:(?:inc|ltd|corp|cos?)|\p{L}(?:\.\p{L})+)$/iu;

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
  const add = (text: string, to: number): void => {
    if (text !== '')
      pieces.push({ text, left: word.left + from * share, right: word.left + to * share });
  };
  for (const { index, 0: leader } of word.text.matchAll(LEADERS)) {
    const text = word.text.slice(from, index);
    // "Inc.........$937,500": the first of the dots is the name's own.
    add(SHORTENED.test(text) && leader.startsWith('.') ? `${text}.` : text, index);
    from = index + leader.length;
  }
  add(word.text.slice(from), word.text.length);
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
    return gap > GAP_FRACTION && gap <= CELL_GAP ? [{ word, end: before.right }] : [];
  });
  const typed = words.some((word) => word.spaces > 0);
  const placed = untyped.every(({ end }) => isEdge(end, edges));
  return new Set(typed && placed ? untyped.map(({ word }) => word) : []);
}

/**
 * "Twelve months endedTwelve months ended": two headings that touch where a column of figures
 * ends. And "$1,300.00$1,158.00": amounts too wide for their columns.
 */
function withoutTouch(word: Word, edges: ReadonlySet<number>): Word[] {
  const { text, letters } = word;
  const joint = word.joints.find((at) => isEdge(letters[at - 1]?.right ?? 0, edges));
  const seams = joint === undefined ? seamsOf(text) : [joint];
  if (seams.length === 0) return [word];
  return [0, ...seams].map((from, index) => {
    const end = seams[index] ?? text.length;
    const right = letters[end - 1]?.right ?? word.right;
    return {
      ...word,
      text: text.slice(from, end),
      left: letters[from]?.left ?? word.left,
      right,
      reach: end === text.length ? word.reach : right,
      spaces: from === 0 ? word.spaces : 0,
      apart: from === 0 ? word.apart : true,
      letters: letters.slice(from, end),
      joints: [],
    };
  });
}

const isEdge = (place: number, edges: ReadonlySet<number>): boolean =>
  [-1, 0, 1].some((off) => edges.has(Math.round(place) + off));

/** Where columns of figures end on a page: the right edges two or more of them share, give or take a point. */
function columnEnds(lines: readonly (readonly Word[])[]): ReadonlySet<number> {
  const rights = lines
    .flat()
    .flatMap(({ text, right }) => (isStrongAmount(text) ? [right] : []))
    .toSorted((a, b) => a - b);
  return new Set(
    rights.flatMap((right, index) => {
      const next = rights[index + 1];
      return next !== undefined && next - right <= 1 ? [Math.round(right), Math.round(next)] : [];
    }),
  );
}

/** Small words that hold a sentence together: no heading and no label stands on one alone. */
const JOINING: ReadonlySet<string> = new Set(
  (
    'a an and are as at be been by for from has have in is it its not of on or our that the ' +
    'their this to was we were which will with you your'
  ).split(' '),
);
/** The gaps of one line may differ by this many font sizes and be the same: letters are set closer in pairs. */
const EVEN = 0.1;

/**
 * A letter set to both margins spreads the words of a line, each as far as the next, and in a narrow
 * column that is wider than what parts two cells. The words that go on in a line so spread: it has
 * a small word in it, or stands with a line that has one.
 */
function spreadWords(words: readonly Word[], isInText: boolean): ReadonlySet<Word> {
  const gaps = words.map((word, at) => (word.left - (words[at - 1]?.reach ?? 0)) / word.size);
  const spread = new Set<Word>();
  let from = 0;
  words.forEach((_, at) => {
    const next = gaps[at + 1];
    if (at > from && next !== undefined && Math.abs(next - (gaps[at] ?? 0)) <= EVEN) return;
    const even = words.slice(from, at + 1);
    const isText = isRunning(even) || (isInText && even.length === words.length);
    if (even.length > 2 && isText) for (const word of even.slice(1)) spread.add(word);
    if (at > from) from = at;
  });
  return spread;
}

const isRunning = (words: readonly Word[]): boolean => words.some(({ text }) => JOINING.has(text));

/** Whether a line stands right over or under a line of text and fills the same width. */
function isSetWith(line: readonly Word[], other: readonly Word[] = []): boolean {
  const [first, last] = [line[0], line.at(-1)];
  const [start, end] = [other[0], other.at(-1)];
  if (first === undefined || last === undefined || start === undefined || end === undefined)
    return false;
  return (
    isRunning(other) &&
    Math.abs(first.left - start.left) <= 1 &&
    Math.abs(last.right - end.right) <= 1 &&
    Math.abs(first.up - start.up) <= first.size * LINE_PITCH
  );
}

function cellsOf(
  words: readonly Word[],
  edges: ReadonlySet<number>,
  isInText: boolean,
): PaperCell[] {
  const cells: PaperCell[] = [];
  let open = false;
  let end = 0;
  const touching = closeHeadings(words, edges);
  const spread = spreadWords(words, isInText);
  words.forEach((word, at) => {
    const gap = word.left - end;
    const edge = touching.has(word);
    end = word.reach;
    const pieces = piecesOf(word);
    if (!word.text.startsWith(pieces[0]?.text ?? ' ')) open = false;
    pieces.forEach((piece, index) => {
      const last = cells[cells.length - 1];
      const typed = word.spaces >= 2 && !/[.!?]$/.test(last?.text ?? '');
      const apart =
        !open ||
        index > 0 ||
        word.apart ||
        (gap > word.size * CELL_GAP && !spread.has(word)) ||
        edge ||
        typed ||
        beginsColumn(last, piece.text, words[at + 1]?.text ?? '');
      if (apart || last === undefined) cells.push({ ...piece });
      else {
        last.text += ` ${piece.text}`;
        last.right = piece.right;
      }
      open = true;
    });
    if (!word.text.endsWith(pieces[pieces.length - 1]?.text ?? ' ')) open = false;
  });
  return cells;
}

/** "$1,000,000 (2.5% of $40,000,000)": what goes on in words is said of the amount before it. */
const isAside = (word: string, next: string): boolean =>
  /^\([^)]*$/.test(word) && /^\p{Ll}/u.test(next);

/** Two amounts with only a space between them are two columns set close, never one figure. */
function beginsColumn(last: PaperCell | undefined, text: string, next: string): boolean {
  return (
    last !== undefined &&
    isStrongAmount(last.text) &&
    opensAmount(text, last.text) &&
    !isAside(text, next)
  );
}

/** A sheet's columns stand this far apart, and a cell fills its column but for a gap. */
const COLUMN = 100;
const COLUMN_WIDTH = 90;

/**
 * A sheet as a paper of one page: a line for each row that holds anything, a cell for each value
 * as a person sees it. Words merged over several columns stand over all of them, but for a title
 * that is merged over the sheet from its first column on: that heads no column. The words of a cell
 * that is alone in its row, a title with an address under it, are as many lines as they show.
 */
export function paperOfGrid(grid: BookGrid): Paper {
  const lines: PaperLine[] = [];
  const isFilled = (cell: BookCell): boolean => shown(cell).length > 0;
  const starts = grid.rows.map((row) => row.findIndex(isFilled)).filter((column) => column >= 0);
  const first = Math.min(...starts);
  const ends = new Map(
    mergedRanges(grid)
      .filter(({ left }) => left > first)
      .map(({ top, left, right }) => [`${top} ${left}`, right] as const),
  );
  grid.rows.forEach((row, index) => {
    const filled = row.flatMap((cell, column) => {
      const texts = shown(cell);
      if (texts.length === 0) return [];
      const left = column * COLUMN;
      const right = (ends.get(`${index} ${column}`) ?? column) * COLUMN + COLUMN_WIDTH;
      return [{ texts, left, right, cell: cellReference({ row: index, column }) }];
    });
    const [only, ...others] = filled;
    if (only === undefined) return;
    const set = (cells: PaperCell[]): void => {
      const text = cells.map((cell) => cell.text).join(' ');
      lines.push({ page: 1, line: index + 1, text, cells });
    };
    if (others.length === 0) for (const text of only.texts) set([{ ...placed(only), text }]);
    else set(filled.map((one) => ({ ...placed(one), text: one.texts.join(' ') })));
  });
  return { pages: 1, lines, blankPages: lines.length === 0 ? [1] : [], isSheet: true };
}

const placed = ({ left, right, cell }: Required<Omit<PaperCell, 'text' | 'below'>>) => ({
  left,
  right,
  cell,
});

const MONTHS =
  'January February March April May June July August September October November December'.split(
    ' ',
  );
/** What stands beside a number that a format shows in part. */
const UNITS = { '1000': 'thousand', '1000000': 'million', '1000000000': 'billion' } as const;

/**
 * What a person sees in a cell, line by line: a share as a percentage, a number with its thousands
 * parted and the currency its format gives it, and a day that is shown by its month alone as that
 * month. A number that a format shows in thousands or millions says so itself, because the cell
 * holds all of it whatever stands over it.
 */
function shown({ text, kind, percent, shown: format }: BookCell): string[] {
  if (kind === 'empty' || kind === 'error') return [];
  if (kind === 'text')
    return text
      .split(/[\r\n]+/)
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter((line) => line !== '');
  if (kind === 'date') {
    const [year = '', month = '', day = ''] = text.split('-');
    const isMonth = format?.monthOnly === true && day === '01';
    return [isMonth ? `${MONTHS[Number(month) - 1] ?? ''} ${year}` : text];
  }
  if (kind !== 'number') return [text];
  if (percent) {
    const places = (text.split('.')[1] ?? '').length;
    return [
      `${D(text)
        .times('100')
        .toFixed(Math.max(places - 2, 0))}%`,
    ];
  }
  const { currency, dividedBy } = format ?? {};
  const sign = currency === undefined || currencyNamed(currency) === null ? '' : `${currency} `;
  const number = dividedBy === undefined ? text : D(text).div(dividedBy).toFixed();
  const unit = dividedBy === undefined ? '' : ` ${UNITS[dividedBy]}`;
  // A year is a number too, and nobody parts its thousands.
  const isYear = sign === '' && unit === '' && /^(?:19|20)\d\d$/.test(text);
  return [`${sign}${isYear ? number : grouped(number)}${unit}`];
}
