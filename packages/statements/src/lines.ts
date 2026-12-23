import { amountOf, decimalMarkOf, loneLead, tailAmount } from './amounts.js';
import type { Amount, DecimalMark } from './amounts.js';
import { asksWhere } from './bank.js';
import { datesIn, dayOrderOf } from './dates.js';
import type { DayOrder } from './dates.js';
import { overlap } from './headings.js';
import { NOTHING_CALLED, readLabel } from './labels.js';
import type { Called, Label } from './labels.js';
import type { Paper, PaperCell, PaperLine } from './paper.js';
import { dollarOf } from './scale.js';
import type { Vocabulary } from './vocabulary.js';

/*
 * The lines of a paper with their figures told from their words. A label and its figure may be one
 * piece of text, a dollar sign or a closing bracket may be a cell of its own, and a year over a
 * column is a heading and no figure. A line of running text is set apart, so a figure inside a
 * sentence never makes a row of a table.
 */

/** How this paper writes: settled once for the whole of it. */
export interface Manner {
  mark: DecimalMark;
  order: DayOrder | null;
  /** The currency a bare "$" stands for. */
  dollar: string;
  /** What this manager calls lines the lists have under other names. */
  called: Called;
}

export function mannerOf(paper: Paper, called = NOTHING_CALLED): Manner {
  const texts = paper.lines.map((line) => line.text);
  return { mark: decimalMarkOf(texts), order: dayOrderOf(texts), dollar: dollarOf(texts), called };
}

/** A label read against one vocabulary, each text once: the same words stand on many pages. */
export type LabelReader = (text: string) => Label;

export function labelReader(
  vocabulary: Vocabulary,
  order: DayOrder | null,
  called = NOTHING_CALLED,
): LabelReader {
  const known = new Map<string, Label>();
  return (text) => {
    const before = known.get(text);
    if (before !== undefined) return before;
    const label = readLabel(text, vocabulary, order, called);
    known.set(text, label);
    return label;
  };
}

export interface Piece {
  text: string;
  left: number;
  right: number;
  /** Set when the piece is a figure. */
  amount: Amount | null;
  /** Where it starts and ends in the line's own text, for a quote. */
  from: number;
  end: number;
}
type Bare = Omit<Piece, 'from' | 'end'> & Pick<PaperCell, 'below'>;

export interface ReadLine {
  /** Where the line stands among the paper's lines. */
  at: number;
  line: PaperLine;
  pieces: Piece[];
  /** It carries figures, and is neither a heading of years nor running text. */
  figures: boolean;
  /** Running text. */
  prose: boolean;
}

/** A sentence is longer than any label: a label wraps before it is this long. */
const PROSE_CHARACTERS = 90;
const PROSE_WORDS = 12;

export function readLines(paper: Paper, manner: Manner, label: LabelReader): ReadLine[] {
  const read = paper.lines.map(({ page, cells }) => ({
    page,
    ...piecesOf(cells, manner, label),
  }));
  const lines = paper.lines.map((line, at): ReadLine => {
    const pieces = placed(line.text, withCodes(read, at, label));
    return { at, line, pieces, prose: isRunning(pieces, label), figures: false };
  });
  for (const lot of passagesIn(lines))
    if (isSentence(lot)) for (const line of lot) line.prose = true;
  for (const line of lines) line.figures = !line.prose && carriesFigures(line.pieces, label);
  return lines;
}

/** Whether a line is running text by its own words. */
function isRunning(pieces: readonly Piece[], label: LabelReader): boolean {
  const [only, second] = pieces;
  // "To fund a new investment, a follow-on investment and ...": a sentence, though it names a part.
  const tells =
    second === undefined &&
    only !== undefined &&
    only.text.length >= PROSE_CHARACTERS &&
    label(only.text).about !== null;
  return tells || pieces.some(({ amount, text }) => amount === null && isProse(text, label));
}

/** The lines of a paper, those together whose words go on from one to the next. */
function passagesIn(lines: readonly ReadLine[]): ReadLine[][] {
  const out: ReadLine[][] = [];
  for (const line of lines) {
    const lot = out.at(-1);
    const above = lot?.at(-1);
    if (lot !== undefined && above !== undefined && goesOn(above, line)) lot.push(line);
    else out.push([line]);
  }
  return out;
}

/** Words that make a sentence, which the label of a figure hardly ever has. */
export const SENTENCE =
  /\b(?:is|are|was|were|will|shall|has|have|had|you|we|please|comprises|consists|represents|equals)\b/i;
const FULL_STOP = /(?:\p{Ll}{4}|[\d)%])\.$/u;
/** Whether lines that go on in one another are running text: one of them is, or together they make a sentence. */
function isSentence(lines: readonly ReadLine[]): boolean {
  if (lines.some(({ prose }) => prose)) return true;
  const texts = lines.map(({ line }) => line.text);
  return (
    texts.length > 1 &&
    (texts.some((text) => SENTENCE.test(text)) || FULL_STOP.test(texts.at(-1) ?? ''))
  );
}

/** The end of a line whose sentence goes on in the next one. */
const OPEN =
  /(?:[,&\u2010\u00ad-]| (?:or|and|of|for|to|in|the|an?|by|at|on|from|with|is|are|be|will|that|which|your|our|its|this|than))$/i;
/** "on or before 20" over "September 2026": a day whose month stands on the next line. */
const DAY_ALONE = /\b\d{1,2}(?:st|nd|rd|th)?$/;
const MONTH_FIRST =
  /^(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/i;
/** Whether a line of running text cannot end where it does, and so goes on in the next one. */
export const runsOn = (text: string, next: string): boolean =>
  OPEN.test(text) || (DAY_ALONE.test(text) && MONTH_FIRST.test(next));
/** How far the lines of one paragraph may start apart: the first one may be set in. */
const SET_IN = 40;
/** "($1,650,000), management fees" and "$1,000,000 is your share": a figure that words follow. */
const FIGURE_FIRST = /^[("]?\W?[\d.,]+\)?,? \p{Ll}/u;
/** "Your unfunded commitment: $12,500,000": a label with its figure, complete in itself. */
const FIELD = /: ?\S{0,5}[\d.,]+\)?$/;

/** Whether a line of words goes on in the next: "in the amount of" over "$1,000,000 by October 15". */
function goesOn(above: ReadLine, { line: { page, cells, text } }: ReadLine): boolean {
  const [first, second] = cells;
  const [start, more] = above.line.cells;
  if (first === undefined || second !== undefined || above.line.page !== page) return false;
  if (start === undefined || (more !== undefined && !above.prose)) return false;
  if (Math.abs(first.left - start.left) > SET_IN) return false;
  if (/[.:;!?]["\u201d)]?$/.test(above.line.text) || FIELD.test(above.line.text)) return false;
  const begins = /^["\u201c(]?\p{Ll}/u.test(text);
  return begins || FIGURE_FIRST.test(text) || runsOn(above.line.text, text);
}

/** Whether pieces hold a figure. Years alone are the heading of a table, unless a known label is beside them. */
export function carriesFigures(
  pieces: readonly Pick<Piece, 'text' | 'amount'>[],
  label: LabelReader,
): boolean {
  const amounts = pieces.filter((piece) => piece.amount !== null);
  if (amounts.length === 0) return false;
  if (amounts.some((piece) => !isYear(piece.text))) return true;
  return pieces.some((piece) => piece.amount === null && label(piece.text).name !== null);
}

/** The pieces with their places in the line's text, found word by word from left to right. */
function placed(text: string, pieces: readonly Bare[]): Piece[] {
  let cursor = 0;
  return pieces.map((piece) => {
    let from = -1;
    const words = piece.text.split(' ');
    for (const word of words.slice(0, words.length - (piece.below ?? 0))) {
      const found = text.indexOf(word, cursor);
      if (found === -1) continue;
      if (from === -1) from = found;
      cursor = found + word.length;
    }
    return { ...piece, from: from === -1 ? cursor : from, end: cursor };
  });
}

/** "... 2026. Your share of": one sentence ends on the line and another begins, which no label does. */
const NEXT_SENTENCE =
  /\b(?!(?:incl|excl|approx|resp|misc)\.)(?:\p{Ll}{3,}|\d[\d.,]{2,}\d)\. \p{Lu}\p{Ll}* (?:\S+ ){3}/u;

/** "$120,229.00 is for management fees, $29,021.00 is for": what is said of a figure is a sentence. */
const SAID_OF_IT = /\d (?:is|are|was|were|will be) \p{Ll}/u;

/** Whether some words are running text, by what they say or by their length alone. */
export function isProse(text: string, label: LabelReader): boolean {
  if (text.length < 40) return false;
  if (NEXT_SENTENCE.test(text) || SAID_OF_IT.test(text)) return true;
  if (label(text).name !== null) return false;
  return text.length >= PROSE_CHARACTERS || text.split(' ').length >= PROSE_WORDS;
}

/** "2026", and "2026B" for the budget of that year, which is no amount in billions. */
const isYear = (text: string): boolean => /^(?:19|20)\d{2} ?B?$/.test(text.trim());

interface Parts {
  /** The words and the figures of a line, left to right. */
  pieces: Bare[];
  /** Its currency signs and codes in cells of their own: "$", "USD". A figure behind one has it. */
  signs: Bare[];
}

/** So many lines may stand between a heading and the first figures under it. */
const LINES_UNDER = 6;

/**
 * The pieces of a line, with the codes on it that say what is under them: "USD | Local currency"
 * over the columns, "EUR | 2026 | 2025" over the labels. A sign behind the label of an amount that
 * is not given says nothing: it stands beside the figures of its column, or among their rows.
 */
function withCodes(
  read: readonly (Parts & { page: number })[],
  at: number,
  label: LabelReader,
): Bare[] {
  const line = read[at];
  if (line === undefined) return [];
  const { page, pieces, signs } = line;
  const [first] = pieces;
  if (first === undefined) return signs;
  const isRow = (other: (typeof read)[number] | undefined): boolean =>
    other?.page === page && carriesFigures(other.pieces, label);
  if (signs.length === 0 || isRow(line)) return pieces;
  const next = read.slice(at + 1, at + 1 + LINES_UNDER).find(isRow)?.pieces ?? [];
  const under = next.filter(({ amount }) => amount !== null);
  const headsAll =
    under.length > 1 && under.every((figure) => signs.some((sign) => overlap(figure, sign) > 0));
  if (isRow(read[at - 1]) && !headsAll) return pieces;
  const codes = signs.filter(
    (sign) => sign.left < first.left || under.some((figure) => overlap(figure, sign) > 0),
  );
  return [...pieces, ...codes].toSorted((a, b) => a.left - b.left);
}

function piecesOf(cells: readonly PaperCell[], manner: Manner, label: LabelReader): Parts {
  const pieces: Bare[] = [];
  const signs: Bare[] = [];
  let lead: ReturnType<typeof loneLead> = null;
  for (const cell of withOwnSigns(cells, manner)) {
    const own = amountOf(cell.text, manner.mark);
    const last = pieces[pieces.length - 1];
    if (own !== null && last?.amount === null && isNumbered(last.text, cell.text, label)) {
      pieces.push({ ...cell, amount: null });
      lead = null;
      continue;
    }
    if (own !== null && !isWholeDate(cell.text, manner)) {
      pieces.push({ ...cell, amount: withLead(own, lead) });
      lead = null;
      continue;
    }
    const sign = loneLead(cell.text);
    if (sign !== null) {
      lead = sign;
      signs.push({ ...cell, amount: null });
      continue;
    }
    if (last?.amount && CLOSER.test(cell.text)) {
      last.amount = closedBy(last.amount, cell.text);
      last.text = `${last.text} ${cell.text}`;
      last.right = cell.right;
      continue;
    }
    lead = null;
    pieces.push(...partsOf(cell, manner, label));
  }
  // "1 | Capital contributions | 2,000,000": the number in front counts the lines.
  const [first, second] = pieces;
  if (first?.amount?.strong === false && second?.amount === null && /^\d{1,2}$/.test(first.text))
    pieces.shift();
  if (first !== undefined && isNamedByYear(pieces)) first.amount = null;
  return { pieces, signs };
}

/** "2025 | 12,900,000 | 2,900,000": the year names its row. An amount of its size has a comma, as the others have. */
function isNamedByYear([first, ...others]: readonly Bare[]): boolean {
  return (
    first !== undefined &&
    isYear(first.text) &&
    others.every(({ amount, text }) => amount !== null && !isYear(text)) &&
    others.some(({ amount }) => amount?.strong === true)
  );
}

/**
 * "$ | 412,600,000 $ | 390,100,000": where every figure has its sign in front, one that stands
 * close behind a figure is that of the next, and no part of the column before.
 */
function withOwnSigns(cells: readonly PaperCell[], manner: Manner): PaperCell[] {
  const out: PaperCell[] = [];
  for (const cell of cells) {
    const at = cell.text.lastIndexOf(' ');
    const [figure, sign] = [cell.text.slice(0, Math.max(at, 0)), cell.text.slice(at + 1)];
    const isLed = loneLead(out[out.length - 1]?.text ?? '') !== null;
    if (!isLed || loneLead(sign) === null || amountOf(figure, manner.mark) === null) {
      out.push(cell);
      continue;
    }
    const share = (cell.right - cell.left) / cell.text.length;
    out.push({ ...cell, text: figure, right: cell.left + at * share });
    out.push({ ...cell, text: sign, left: cell.right - sign.length * share });
  }
  return out;
}

const isWholeDate = (text: string, manner: Manner): boolean => {
  const [date] = datesIn(text, manner.order);
  return date?.from === 0 && date.end === text.length;
};

function withLead(amount: Amount, lead: ReturnType<typeof loneLead>): Amount {
  if (lead === null) return amount;
  const { value } = amount;
  const turned =
    lead.negative && value !== null && !value.startsWith('-') && Number(value) !== 0
      ? `-${value}`
      : value;
  return { ...amount, value: turned, currency: amount.currency ?? lead.currency, strong: true };
}

/** What may stand behind a figure in a cell of its own. */
const CLOSER = /^(?:\)|%|\)\s?%|%\s?\)|x)$/i;

function closedBy(amount: Amount, closer: string): Amount {
  if (closer.includes('%') && amount.kind === 'plain' && amount.value !== null) {
    const share = amountOf(`${amount.value}%`, '.');
    return share === null ? amount : { ...share, currency: amount.currency };
  }
  if (/x/i.test(closer) && amount.kind === 'plain')
    return { ...amount, kind: 'multiple', strong: true };
  return amount;
}

/** "Contributions (1)": the sign of a footnote. */
const FOOTNOTE = /^[([]\d{1,2}[)\]]$/;
/** "Capital Call 7", "Distribution No. 4": which one it is. */
const COUNTED = /\b(?:call|drawdown|distribution|notice|closing|instal{1,2}ment|no\.?|number)$/i;
const isNumberOf = (label: string, figure: string): boolean =>
  /^\d{1,3}$/.test(figure) && COUNTED.test(label);

/** "Distribution number | 4", "Investor ID | 10023", "Account number: 7788": the label itself says that it is no amount. */
const NUMBERED = /(?:\b(?:number|no\.?|id)|#):?$/i;
function isNumbered(words: string, figure: string, label: LabelReader): boolean {
  if (!/^\d+$/.test(figure)) return false;
  if (asksWhere(words)) return label(words).name === null;
  return NUMBERED.test(words) && (figure.length <= 3 || label(words).name === null);
}

/**
 * A cell of words, with the figures that end it taken off: "Net asset value: $1,234". A plain whole
 * number is taken off only behind a label that is known, or behind a colon: "Fund 3" is a name.
 */
function partsOf(cell: PaperCell, manner: Manner, label: LabelReader): Bare[] {
  const figures: Bare[] = [];
  const share = (cell.right - cell.left) / Math.max(cell.text.length, 1);
  let text = cell.text;
  for (;;) {
    const tail = tailAmount(text, manner.mark);
    if (tail === null) break;
    const figure = text.slice(tail.at);
    if (FOOTNOTE.test(figure)) break;
    if (isNumberOf(tail.label, figure) || isNumbered(tail.label, figure, label)) break;
    // "01.04.2026 -" over "30.06.2026": the time goes on in the next line.
    if (tail.amount.value === null && endsInDate(tail.label, manner)) break;
    const sure = tail.amount.strong || /[:=]$/.test(tail.label) || label(tail.label).name !== null;
    if (!sure || endsInDate(text, manner)) break;
    figures.unshift({
      text: figure,
      left: cell.left + tail.at * share,
      right: cell.left + text.length * share,
      amount: tail.amount,
    });
    text = tail.label;
  }
  const words = { ...cell, text, right: cell.left + text.length * share, amount: null };
  return [figures.length > 0 ? { ...words, below: 0 } : words, ...figures];
}

const endsInDate = (text: string, manner: Manner): boolean =>
  datesIn(text, manner.order).some((date) => date.end === text.length);
