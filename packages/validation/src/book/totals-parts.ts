import { readTotal } from './control-totals.js';
import { currencyNamed } from './currencies.js';
import type { OnlyDay } from './heading-text.js';
import { datesAmong, onlyDay } from './headings.js';
import { FILLER, isAll, isAround, isCount, isFigure, isVerdict, sidesOf } from './totals-text.js';
import type { Side } from './totals-text.js';
import { isGap, numberParts } from './values.js';

/*
 * What a line of a pasted list of totals is made of (totals-list.ts asks what it means): its parts,
 * each with one figure at most and the words beside it, and the figures in a cell. A day is found
 * before a figure is looked for, for "at 30 Sep 2026" and "from 2021 to 2024" hold none.
 */

/** A part of a line of words, "54 rows" or "source: 412m": its figure, and the words beside that. */
export interface Part {
  side: Side | null;
  words: string;
  figure: string | null;
  /** The words stand behind the figure, as what it counts does: "3 holdings". */
  isBefore: boolean;
  /** It stands in brackets. */
  isInside: boolean;
  /** So it does, and gives no figure: it is about what stands before it. */
  isAside: boolean;
  /** Another figure stands beside it, and nothing says what each is: "54 of 55". */
  isOfTwo: boolean;
  /** What joins it to the one before: a stroke, an arrow or a bracket ("54 / 55", "54 (55)"), or less. */
  joint: 'pair' | 'dash' | 'comma' | null;
}

const BRACKETS = /(\([^()]*\))/;
const PART =
  /([():;=>\u2192]|,\s|(?<=[\p{L}\d]{2})\.\s(?=\p{Lu})| {2,}|\s(?:vs\.?|versus|against)\s|\s[-/\u2013\u2014]\s)/iu;
const jointOf = (between = ''): Part['joint'] => {
  if (/[>/\u2192]|vs|versus|against/i.test(between)) return 'pair';
  if (/[\u2013\u2014-]/.test(between)) return 'dash';
  return between.startsWith(',') ? 'comma' : null;
};
/** An amount below zero as an accountant writes it, where a bracket would begin another part. */
const BELOW_ZERO = /([:=]\s?\p{Sc}?)\((\d[\d.,]*)\)/gu;

/* ---- The days in a line ---- */

const YEAR = /^(?:19|20)\d\d$/;
const YEARS = /(?<!\d)(?:19|20)\d\d(?!\d)/g;
/** "September 30, 2026": this comma parts nothing. */
const BEFORE_YEAR = /(\p{L}{3,9}\.? \d{1,2}(?:st|nd|rd|th)?), ?(?=(?:19|20)\d\d(?!\d))/gu;
/** A dash between two years: "2021-2024". */
const YEAR_TO_YEAR = /(?<!\d)((?:19|20)\d\d) ?[-\u2013\u2014] ?(?=(?:19|20)\d\d(?!\d))/g;
const UNTIL = /^(?:to|until|till|through|thru|[-\u2013\u2014])$/i;
/** The most words that a day, or one figure, is written in: "USD 21 000 000 thousand". */
const LONGEST = 6;
/** What a date reads past at its end: "30 September 2026 of". */
const PASSING = /^(?:de|del|of|the)$/i;
/** A day or a time, and not a number that could be a year. */
const isDated = (text: string): boolean => onlyDay(text) !== null && !isFigure(text);

/** From when to when some words say: where they stand, their first day and their last. */
export interface Stretch {
  from: number;
  to: number;
  first: string;
  last: string;
  /** Both are years, and no part of one. */
  isOfYears: boolean;
}

/** The first day of a year, a half, a quarter or a month, by the last one of it. */
function beginOf(text: string, { day, isYear, spans }: OnlyDay): string | null {
  if (day === null || !spans) return day;
  const months = isYear ? 12 : /half|h\W?\d|\dh/i.test(text) ? 6 : /q/i.test(text) ? 3 : 1;
  const month = Number(day.slice(5, 7)) - months + 1;
  return `${day.slice(0, 5)}${String(month).padStart(2, '0')}-01`;
}

/** The two days that something goes from and to, where some words name both. */
export function stretchAmong(words: readonly string[]): Stretch | null {
  for (let at = 1; at < words.length - 1; at += 1) {
    if (!UNTIL.test(words[at] ?? '')) continue;
    const start = Math.max(0, at - LONGEST);
    const before = datesAmong(words.slice(start, at)).at(-1);
    const [after] = datesAmong(words.slice(at + 1, at + 1 + LONGEST));
    if (before === undefined || start + before.at + before.length !== at || after?.at !== 0)
      continue;
    const [one, other] = [onlyDay(before.text), onlyDay(after.text)];
    const first = one === null ? null : beginOf(before.text, one);
    const last = other?.day ?? null;
    if (first === null || last === null) continue;
    const isOfYears = one?.isYear === true && other?.isYear === true;
    return { from: start + before.at, to: at + 1 + after.length, first, last, isOfYears };
  }
  return null;
}

/**
 * A line with its days in one piece each: "September 30 2026" without the comma that would part
 * it, and "2021 to 2024" for a dash or "between 2021 and 2024".
 */
export function withDays(text: string): string {
  const years = text.match(YEARS)?.length ?? 0;
  if (years === 0) return text;
  const whole = text.replace(BEFORE_YEAR, (all, day: string) =>
    onlyDay(`${day} 2000`) === null ? all : `${day} `,
  );
  if (years < 2) return whole;
  const words = whole
    .replace(YEAR_TO_YEAR, '$1 to ')
    .replace(/([:;])(?=\s|$)/g, ' $1')
    .split(' ');
  const isJoint = (at: number): boolean =>
    /^[-\u2013\u2014]$/.test(words[at] ?? '') ||
    (/^and$/i.test(words[at] ?? '') &&
      words.slice(Math.max(0, at - LONGEST), at).some((word) => /^between$/i.test(word)));
  return words
    .map((word, at) => {
      if (!isJoint(at)) return word;
      const around = words.slice(Math.max(0, at - LONGEST), at + 1 + LONGEST);
      const middle = Math.min(at, LONGEST);
      const read = stretchAmong(around.map((one, i) => (i === middle ? 'to' : one)));
      return read !== null && read.from < middle && middle < read.to ? 'to' : word;
    })
    .join(' ');
}

/* ---- The figures among some words ---- */

interface Place {
  from: number;
  to: number;
}
const isYearAt = (words: readonly string[], { from, to }: Place): boolean =>
  to === from + 1 && YEAR.test(words[from] ?? '');

/** The words before the number of a row, which counts nothing: "row 12". */
const NUMBERED = /^(?:cell|entry|item|line|no\.?|number|page|record|row|#)$/i;
/** A line on some rows by their numbers: "Row 12 has no date", "Rows 5 and 6 are one payment". */
const ON_ROWS =
  /^(?:the )?(?:(?:cell|entry|item|line|page|record|row) (?:no\.? ?|number |#)?\d|(?:cells|entries|items|lines|pages|records|rows) (?:\d+(?:, ?| ?[-\u2013\u2014] ?))*\d+,? (?:&|and|or|to) \d)/i;
export const isOnRows = (text: string): boolean => ON_ROWS.test(text);

/**
 * Where the figures stand among some words, from left to right, and which of the words are of a
 * day. A year is a figure only where there is no other: "54 rows in 2021" has one.
 */
function lookThrough(words: readonly string[]): { figures: Place[]; days: ReadonlySet<number> } {
  const days = new Set<number>();
  const isWithDigit = (word: string): boolean => /\d/.test(word);
  if (!words.some(isWithDigit)) return { figures: [], days };
  const keep = (from: number, to: number): void => {
    for (let at = from; at < to; at += 1) days.add(at);
  };
  const stretch = stretchAmong(words);
  if (stretch !== null) keep(stretch.from, stretch.to);
  for (const { at, length, text } of datesAmong(words)) {
    let to = at + length;
    while (PASSING.test(words[to - 1] ?? '')) to -= 1;
    if (!YEAR.test(text)) keep(at, to);
  }
  const found: Place[] = [];
  for (let from = 0; from < words.length; from += 1) {
    if (NUMBERED.test(words[from - 1] ?? '')) continue;
    for (let to = Math.min(words.length, from + LONGEST); to > from; to -= 1) {
      const own = words.slice(from, to);
      if (!own.some(isWithDigit)) break;
      if (own.some((_word, i) => days.has(from + i)) || !isFigure(own.join(' '))) continue;
      found.push({ from, to });
      from = to - 1;
      break;
    }
  }
  const others = found.filter((place) => !isYearAt(words, place));
  if (others.length === 0) return { figures: found.slice(-1), days };
  for (const place of found) if (isYearAt(words, place)) days.add(place.from);
  return { figures: others, days };
}

/** The highest number that is more likely one of rows than an amount. */
const MOST_ROWS = 99_999;
/** Whether a figure can be how many there are of something: whole, small, and no money. */
export function isNumber(figure: string): boolean {
  const parts = numberParts(figure);
  if (parts?.currency !== null || parts.unit !== null) return false;
  const value = readTotal(figure)?.value ?? '';
  return /^\d{1,5}$/.test(value) && Number(value) <= MOST_ROWS && !/\.\d/.test(parts.point ?? '');
}

/* ---- Two figures in a few words ---- */

/** What joins a figure to the one before it: "3 rows totalling 12m", "21m across 2 holdings". */
const JOINS = new Set(
  'across adding amounting covering for from over summing totaling totalling which with worth'.split(
    ' ',
  ),
);
const LOOSE = new Set(['in', 'of', 'on']);
/** Words before a figure that only join it to the one before: "adding up to", "with a total of". */
const JOINING = new Set([
  ...JOINS,
  ...LOOSE,
  ...'a an being coming is sum the to total up'.split(' '),
]);
const isJoining = (words: string): boolean =>
  !isAll(words) && words.split(' ').every((word) => JOINING.has(word.toLowerCase()));

/** A few words with one figure at most, and what joins them to those before. */
interface Piece {
  text: string;
  joint: Part['joint'];
  isOfTwo: boolean;
  /** Another piece of the same words stands before it. */
  isNext: boolean;
}

/** How many of the words between two figures are of the first one. */
function ownWords(
  between: readonly { word: string; isDay: boolean }[],
  { isNumbered, isNamed, isRows }: Record<'isNumbered' | 'isNamed' | 'isRows', boolean>,
): number {
  // "from 2021" is when, and parts nothing.
  const joins = (words: ReadonlySet<string>, at: number): boolean =>
    words.has(between[at]?.word.toLowerCase() ?? '') &&
    between[at]?.isDay !== true &&
    between[at + 1]?.isDay !== true;
  const places = between.map((_word, at) => at);
  const join = places.find((at) => joins(JOINS, at));
  if (join !== undefined) return join;
  if (isNumbered) {
    const loose = places.find((at) => at > 0 && joins(LOOSE, at));
    const counted = places.find((at) => isCount(between[at]?.word ?? ''));
    return loose ?? (counted === undefined ? between.length : counted + 1);
  }
  // "21m in 3 rows"
  const last = between.length - 1;
  if (isRows && joins(LOOSE, last)) return last;
  // "commitment 21m paid in 20m" names each before it is given, "21m committed 20m paid in" behind.
  return isNamed ? 0 : between.length;
}

/** Some words in pieces of one figure each. */
function cutUp(text: string): Piece[] {
  let words = text.trim().split(/\s+/);
  const pieces: Piece[] = [];
  let [joint, isOfTwo]: [Part['joint'], boolean] = [null, false];
  for (;;) {
    const { figures, days } = lookThrough(words);
    const [first, second] = figures;
    if (first === undefined || second === undefined) {
      pieces.push({ text: words.join(' '), joint, isOfTwo, isNext: pieces.length > 0 });
      return pieces;
    }
    const [one, other] = [first, second].map(({ from, to }) => words.slice(from, to).join(' '));
    const between = words
      .slice(first.to, second.from)
      .map((word, i) => ({ word, isDay: days.has(first.to + i) }));
    const isRows = !isNumber(one ?? '') && isNumber(other ?? '');
    const isEnd = second.to === words.length;
    const isOf = between.at(-1)?.word.toLowerCase() === 'of';
    // "3 of 3 match", "3 rows of 4"
    if (
      isOf &&
      (between.length === 1 || (between.length === 2 && isEnd && isNumber(other ?? '')))
    ) {
      const isSame = readTotal(one ?? '')?.value === readTotal(other ?? '')?.value;
      words = [...words.slice(0, second.from - 1), ...words.slice(second.to)];
      isOfTwo ||= !isSame;
      continue;
    }
    const isNumbered = isNumber(one ?? '') && between.length > 0;
    const own = first.to + ownWords(between, { isNumbered, isNamed: first.from > 0, isRows });
    pieces.push({
      text: words.slice(0, own).join(' '),
      joint,
      isOfTwo,
      isNext: pieces.length > 0,
    });
    words = words.slice(own);
    [joint, isOfTwo] = [isRows ? 'pair' : null, false];
  }
}

/** The most words that a name or an amount has around it: anything longer is a sentence. */
const MOST_WORDS = 16;
export const isLong = (text: string): boolean =>
  text.split(' ', MOST_WORDS + 1).length > MOST_WORDS;
/** With its figure, whose that is and a few words more. Nothing longer is looked through for one. */
const LONGEST_PIECE = 2 * MOST_WORDS;
const isTooLong = (text: string): boolean =>
  text.split(' ', LONGEST_PIECE + 1).length > LONGEST_PIECE;

/** The pieces of some words, each with what joins it to the one before. */
function piecesOfWords(text: string): Piece[] {
  const cuts = text.split(PART);
  return cuts.flatMap((cut, i) => {
    if (i % 2 === 1) return [];
    const joint = jointOf(cuts[i - 1]);
    // "21m USD and 4m EUR" are two, "Contributions and distributions" is one.
    const halves = cut.split(/\s(?:and|plus|&|\+)\s/i);
    const isApart = halves.length > 1 && halves.every((half) => /\d/.test(half));
    return (isApart ? halves : [cut]).flatMap((half, at): Piece[] => {
      const isFirst = at === 0 && i === 0;
      const own = isTooLong(half)
        ? [{ text: half, joint: null, isOfTwo: false, isNext: false }]
        : cutUp(half);
      return own.map((piece, j) => ({
        ...piece,
        joint: at === 0 && j === 0 ? joint : piece.joint,
        isNext: !isFirst || piece.isNext,
      }));
    });
  });
}

/* ---- The parts of a line ---- */

type OwnPart = Pick<Part, 'side' | 'words' | 'figure' | 'isBefore' | 'isOfTwo'>;

/** The figure among some words, and the words on both sides of it. */
function figureIn(text: string): { before: string; figure: string | null; after: string } {
  const words = text.trim().split(/\s+/);
  const [place] = lookThrough(words).figures;
  const cut = (from: number, to?: number): string => words.slice(from, to).join(' ');
  if (place === undefined) return { before: text, figure: null, after: '' };
  const [before, after] = [cut(0, place.from), cut(place.to)];
  // Words on both sides are a sentence, unless there are few behind it.
  const isSentence = before !== '' && words.length - place.to > LONGEST;
  // "In 2021 contributions": a year with a name around it is what that is of.
  const isWhen = isYearAt(words, place) && before !== '' && after !== '' && !isCount(after);
  if (isSentence || isWhen) return { before: text, figure: null, after: '' };
  return { before, figure: cut(place.from, place.to), after };
}

/** One piece taken apart. The words before its figure are a part of their own where others follow it. */
function partsIn({ text, isOfTwo, isNext }: Piece): OwnPart[] {
  const whole = text
    .trim()
    .replace(/^[.,]\s/, '')
    .replace(/[.,]$/, '');
  if (whole === '') return [];
  const none = { side: null, figure: null, isBefore: false, isOfTwo: false };
  if (isTooLong(whole) || isDated(whole)) return [{ ...none, words: whole }];
  const { sides, rest } = sidesOf(whole);
  const [side = null] = sides;
  const own = (words: string): string => (side !== null && FILLER.test(words) ? '' : words);
  const { before, figure, after: behind } = figureIn(rest);
  const after = isVerdict(behind) ? '' : behind;
  if (figure === null) return [{ ...none, side, words: own(rest) }];
  // A year is what the figure after it is of: "Contributions in 2021: 12m".
  const isLead = before !== '' && (isAround(before) || (isNext && isJoining(before)));
  const lead = isLead ? '' : own(before);
  const part = { side, figure, isOfTwo };
  if (after === '') return [{ ...part, words: lead, isBefore: false }];
  return [
    ...(lead === '' ? [] : [{ ...none, words: lead }]),
    { ...part, words: own(after), isBefore: true },
  ];
}

/** Two figures in one word, "54/55 rows", with the word behind them. */
const SLASH =
  /(?<![\d/])(\p{Sc}?\d[\d.,]*(?:bn|k|mm?)?)\/(\p{Sc}?\d[\d.,]*(?:bn|k|mm?)?)(?![\p{L}\d/])( \p{L}+)?/giu;
/** The same in two, or in one where both are the same. A day stays one: "9/30", "2021/22". */
const withoutSlash = (text: string): string =>
  text.replace(SLASH, (all, one: string, other: string, noun = '') => {
    if (YEAR.test(one) || YEAR.test(other)) return all;
    if (readTotal(one)?.value === readTotal(other)?.value) return `${one}${String(noun)}`;
    const isDay = onlyDay(`${one}/${other}`) !== null && !isCount(String(noun).trim());
    return isDay ? all : `${one}${String(noun)} / ${other}`;
  });

/** An amount that names its currency twice: "$21,000,000 USD". */
const TWICE =
  /(?:\bUS)?\p{Sc} ?(?=\d[\d.,]*(?: ?(?:billion|bn|k|million|mm?|thousand))? ?([A-Z]{3})(?![\p{L}\d]))/gu;
const OUT_OF = /(?<=\d(?: rows?)?) out of (?=\d)/gi;
/** A stroke between a word and an amount: "54 rows/$412m". */
const AT_AMOUNT = /(?<=\p{L})\/(?=\p{Sc})/gu;

/** A line in columns that only spaces part has more than one gap. */
const GAP = /\S {2,}(?=\S)/g;

export function partsOf(text: string): Part[] {
  const isInColumns = (text.match(GAP) ?? []).length > 1;
  const parts = withoutSlash(isInColumns ? text : text.replace(/ {2,}/g, ' '))
    .replace(BELOW_ZERO, '$1-$2')
    .replace(TWICE, (sign, code: string) => (currencyNamed(code) === null ? sign : ''))
    .replace(OUT_OF, ' of ')
    .replace(AT_AMOUNT, ' / ')
    .split(BRACKETS)
    .flatMap((stretch): Part[] => {
      const isInside = BRACKETS.test(stretch);
      const own = piecesOfWords(withDays(isInside ? stretch.slice(1, -1) : stretch)).flatMap(
        (piece) =>
          partsIn(piece).map((part, i) => ({ ...part, joint: i === 0 ? piece.joint : null })),
      );
      const isAside = isInside && own.every(({ figure }) => figure === null);
      return own.map((part) => ({
        ...part,
        joint: part.joint ?? (isInside ? 'pair' : null),
        isInside,
        isAside,
      }));
    });
  const isOther = (part: Part | undefined): boolean =>
    (part?.figure ?? null) !== null && !YEAR.test(part?.figure ?? '');
  return parts.map((part, i): Part => {
    // A year is what the figure after it is of: "Contributions in 2021: 12m", "Values, 2026".
    const { figure, words } = part;
    if (figure === null || !YEAR.test(figure)) return part;
    const isOfRows = isCount(words === '' ? (parts[i - 1]?.words ?? '') : words);
    const isAlone = words === '' && !isOther(parts[i + 1]) && parts.some(isOther);
    if (isOfRows || isAlone) return part;
    const whole = part.isBefore ? [figure, words] : [words, figure];
    return { ...part, words: whole.join(' ').trim(), figure: null };
  });
}

/* ---- The figures in a cell ---- */

export interface CellFigure {
  side: Side | null;
  given: string;
  /** The cell says that it counts rows: "54 rows". */
  isCount: boolean;
  /** The currency the cell names beside it. */
  currency: string;
  isOfTwo: boolean;
}

/**
 * The figures in a cell of a table: one, or "54 / 55" and "54 (source: 55)" with whose each is
 * where the cell says it. A cell of words is none, and a part with words of its own is a remark.
 */
export function figuresOf(cell: string): CellFigure[] {
  if (isGap(cell)) return [];
  const currencyIn = (given: string): string => numberParts(given)?.currency ?? '';
  if (isFigure(cell))
    return [
      { side: null, given: cell, isCount: false, currency: currencyIn(cell), isOfTwo: false },
    ];
  const found: CellFigure[] = [];
  let next: Side | null = null;
  let [counts, isNamed] = [false, false];
  for (const { side, words, figure, isOfTwo, isAside } of partsOf(cell)) {
    const isCounted = words !== '' && isCount(words);
    const currency = currencyNamed(words);
    const last = found.at(-1);
    if (figure === null) {
      // Words before the first figure are what a line is of, and not a figure with a remark.
      if (last === undefined && words !== '' && !isCounted) return [];
      if (last !== undefined && currency !== null) last.currency = currency;
      next = side ?? next;
      counts = isCounted;
      isNamed = words !== '' && !isCounted && !isAside && currency === null;
    } else if (isNamed) return [];
    else if (words === '' || isCounted) {
      const isOfRows = isCounted || counts;
      found.push({
        side: side ?? next,
        given: figure,
        isCount: isOfRows,
        currency: currencyIn(figure),
        isOfTwo,
      });
      next = null;
    } else if (last === undefined) return [];
  }
  return found;
}
