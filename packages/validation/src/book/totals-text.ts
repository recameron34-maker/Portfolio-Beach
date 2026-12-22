import { readTotal } from './control-totals.js';
import { currencyNamed } from './currencies.js';
import { csvGrids } from './grids.js';
import { onlyDay } from './headings.js';
import { isGap, numberParts } from './values.js';

/*
 * The text of a pasted list of totals, before anybody asks which sheet it is of (totals-list.ts):
 * its lines of words and its tables, the parts of a line, the figures in a cell, and the words that
 * say no more than how to read a figure.
 */

/** Whose figure one is: what the source says, or what the workbook was filled with. */
export type Side = 'source' | 'workbook';

/** "USD 000" is how large the figures beside it are, and none of them. */
const SCALE = /^\D*000\D*$/;
export const isFigure = (text: string): boolean => !SCALE.test(text) && readTotal(text) !== null;

/* ---- Words that say how to read a figure ---- */

const COUNTED = new Set('count counts entries lines record records row rows'.split(' '));
const BESIDE_COUNTED = new Set(
  'a all by data each filled for in no number of per read sheet the this total with'.split(' '),
);
const NOT_EMPTY = /\bnon-?(?:blank|empty)\b/gi;
/** Whether words ask how many rows there are: "Number of rows", and not "Rows left out". */
export function isCount(words: string): boolean {
  const all =
    words
      .toLowerCase()
      .replace(NOT_EMPTY, '')
      .match(/\p{L}+/gu) ?? [];
  return (
    !/\d/.test(words) &&
    all.some((word) => COUNTED.has(word)) &&
    all.every((word) => COUNTED.has(word) || BESIDE_COUNTED.has(word))
  );
}

const OF_FIGURE = new Set(
  'a amount amounts and answer column control count figure figures number of or result row rows sum sums the total totals value values'.split(
    ' ',
  ),
);
/** Whether the words over some figures say no more than that they are figures: "Sum of the column". */
export const isOfFigures = (words: string): boolean =>
  (words.toLowerCase().match(/[\p{L}\d]+/gu) ?? []).every((word) => OF_FIGURE.has(word));

const OF_ALL = /^(?:grand |in )?(?:totals?|sum|all|overall|every)\b/i;
/** Whether words begin as a total of all there is does: "Total paid in", "All vehicles". */
export const isOfAll = (words: string): boolean => OF_ALL.test(words);
const ALL_WORDS = new Set(
  'all companies currencies dates days every everything file funds grand holdings in investments of overall sheet sheets sum the together total totals vehicles whole workbook years'.split(
    ' ',
  ),
);
/** Whether words say nothing else than that: "Total", "All sheets together". */
export const isAll = (words: string): boolean =>
  isOfAll(words) &&
  (words.toLowerCase().match(/\p{L}+/gu) ?? []).every((one) => ALL_WORDS.has(one));
/** The same of a cell for a day or a vehicle, where an empty one says as much. */
export const isWhole = (cell: string): boolean => isGap(cell) || isAll(cell);

/** What stands around a name in a title or a sentence: "The Holdings sheet has", "Values as of". */
const AROUND = new Set(
  'a add adds an and as at by column columns come comes contain contains date dated end ended ending equal equals field for from had has have hold holds in is its of on only per show shows sheet sum sums tab the to totals up was were with worksheet'.split(
    ' ',
  ),
);
/** How the figures under a title are parted: "Rows by type". */
const PARTED = / (?:by|per) (?:currency|date|day|month|quarter|sheet|type|vehicle|year)$/i;
/**
 * Some words, and each shorter form of them without what stands around a name, the longest first:
 * "the paid in column to" is known by "paid in", and "paid in" is not cut before it was tried.
 */
export function formsOf(text: string): string[] {
  const words = text
    .trim()
    .replace(/\.(?:csv|xlsx?)$/i, '')
    .replace(PARTED, '')
    .split(/\s+/);
  const isAround = (word: string | undefined): boolean => AROUND.has(word?.toLowerCase() ?? '');
  let [from, to] = [0, words.length];
  while (to > 1 && isAround(words[to - 1])) to -= 1;
  while (from < to - 1 && isAround(words[from])) from += 1;
  const forms = [text.trim()];
  for (let end = words.length; end >= to; end -= 1)
    for (let start = 0; start <= from; start += 1) forms.push(words.slice(start, end).join(' '));
  return [...new Set(forms)];
}

/** Words over what explains a list, or tells what is not in it. */
const EXPLAINS =
  /\b(?:diff\w*|variances?|expla[in]\w*|notes?|comments?|remarks?|reasons?|left out|omitted|skipped|excluded|missing|duplicates?|problems?|disagree\w*|unsure|not sure|questions?)\b/i;
/** Words, or a sign, for how two figures compare. */
const RESULT =
  /\b(?:status|checks?|match(?:es)?|agrees?|ties?|ok|results?|delta)\b|^[\u0394\u2206]/i;
/** Words for a figure of some rows that is no sum of them. */
const NO_SUM =
  /\b(?:averages?|avg|blanks?|empty|highest|largest|lowest|max(?:imum)?|means?|medians?|min(?:imum)?|smallest|unique|zero(?:e?s)?)\b/i;
export const isRemark = (words: string): boolean =>
  EXPLAINS.test(words) || RESULT.test(words) || NO_SUM.test(words.replace(NOT_EMPTY, ''));
/** Whether a title stands over remarks, and not over totals with their differences. */
export const isOverRemarks = (title: string): boolean =>
  EXPLAINS.test(title) &&
  (title.search(EXPLAINS) === 0 || !/\b(?:counts?|sums?|totals?)\b/i.test(title));

/** A title of a list of totals, whatever sheet it is of. */
const GENERAL =
  /^(?:by|per) |\b(?:totals?|sums?|amounts?|figures?|check(?:s|ed)?|control|summary|overview|results?|reconcil\w*|proof|lists?|tables?|workbook|(?:all|each|every|per) sheets?)\b/i;
export const isGeneral = (title: string): boolean => GENERAL.test(title);

/* ---- Whose a figure is ---- */

const OF_SOURCE =
  /\b(?:as )?(?:per |in |from |by )?(?:the |your |our |my )?(?:(?:sources?|originals?)(?: files?| data| documents?)?|should be|expected)\b|\byour (?:files?|data)\b/gi;
const OF_WORKBOOK =
  /\b(?:in |from )?(?:the |this |your |our |my )?(?:(?:entry |filled )?workbook|template|output|filled(?: in)?|as read|actual)\b/gi;
/** Words that say no more than whose figure it is. */
const FILLER = /^(?:sums?|totals?|files?|data|figures?|says?|has|gives?)$/i;

/** Whose figures some words speak of, in the order they name them, and the rest of the words. */
export function sidesOf(text: string): { sides: Side[]; rest: string } {
  const named = (
    [
      ['source', text.search(OF_SOURCE)],
      ['workbook', text.search(OF_WORKBOOK)],
    ] as const
  ).filter(([, at]) => at >= 0);
  if (named.length === 0) return { sides: [], rest: text.trim() };
  const rest = text
    .replace(OF_SOURCE, ' ')
    .replace(OF_WORKBOOK, ' ')
    .replace(/\([\s/,|&]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,:/-]+|[,:/]$/g, '')
    .trim();
  const isSaid = /[\p{L}\p{Sc}\d]/u.test(rest) && !FILLER.test(rest);
  return {
    sides: [...named].sort(([, a], [, b]) => a - b).map(([side]) => side),
    rest: isSaid ? rest : '',
  };
}

/* ---- Lines of words and tables ---- */

export interface Line {
  /** Without its marks, its dash and its number. */
  text: string;
  /** How deep it stands: a heading by its hashes, then bold, plain, numbered and dashed lines. */
  level: number;
  /** Whether a blank line stands before it. */
  isApart: boolean;
}
export interface Table {
  /** Each with whether it is the line of headings, as a rule under it says. */
  lines: { cells: string[]; isHead: boolean }[];
}
export type Block = Line | Table;

/** The level of a bold line. What stands above a plain one is marked as a heading. */
export const BOLD = 7;

const RULE = /^[\s|:=+-]+$/;
const IS_BOLD = /^\s*(?:\d{1,2}[.)]\s+)?(?:\*\*|__)[^*]+(?:\*\*|__):?\s*$/;
const IS_NUMBERED = /^\s*\d{1,2}[.)]\s/;
const IS_DASHED = /^\s*[-*+\u2013\u2022\u00b7]\s/;
/** What a line of a list begins with: a dash, a dot or its number. */
const BULLET = /^\s*(?:[-*+\u2013\u2022\u00b7]|\d{1,2}[.)])\s+/;
/** A tick or a cross beside a figure: it says what the figures say. */
const TICKS = /[\u2611\u26a0\u2705\u2713\u2714\u2717\u2718\u274c]|\ufe0f/g;
/** What parts two cells of a line and no two words, nor the thousands of a number. */
const BETWEEN_CELLS = /(?<!\d)[,;](?=\S)|[,;](?=[^\s\d])/g;

function levelOf(line: string): number {
  const hashes = /^\s*(#{1,6})\s/.exec(line)?.[1];
  if (hashes !== undefined) return hashes.length;
  if (IS_BOLD.test(line)) return BOLD;
  const indent = line.replace(/\t/g, '    ').search(/\S/);
  const own = IS_DASHED.test(line) ? 3 : IS_NUMBERED.test(line) ? 2 : 1;
  return BOLD + own + indent;
}

/** Marks around a name: "Paid in" in quotes, and the brackets of a program. */
const QUOTES = /["{}[\]\u201c-\u201e]|(?<![\p{L}\d])['\u2018]|['\u2019](?![\p{L}\d])/gu;

/** A line of a page without the marks that make it bold, code or a heading. */
const plain = (line: string): string =>
  line
    .replace(/\*\*|__|`/g, '')
    .replace(QUOTES, '')
    .replace(/\\([$*_#~-])/g, '$1')
    .replace(/_/g, ' ')
    .replace(TICKS, '')
    .replace(/^\s*#{1,6}\s+/, '')
    .trim();
const withoutBullet = (line: string): string => line.replace(BULLET, '').trim();

/** The lines of a pasted list in their order, those of one table together. */
export function blocksOf(text: string): Block[] {
  const lines = text.split(/\r\n|\r|\n/);
  // A list set in with tabs is no table.
  const isCut = (line: string, mark: string): boolean =>
    mark === '|' ? line.includes(mark) : line.trim().includes(mark) || /^\t+[^\s*-]/.test(line);
  const mark = ['|', '\t'].find((one) => lines.some((line) => isCut(line, one)));
  const blocks: Block[] = [];
  const addLine = (cells: string[], isHead: boolean): void => {
    const last = blocks.at(-1);
    if (last !== undefined && 'lines' in last) last.lines.push({ cells, isHead });
    else blocks.push({ lines: [{ cells, isHead }] });
  };
  if (mark === undefined && lines.some((line) => (line.match(BETWEEN_CELLS) ?? []).length > 1)) {
    for (const row of csvGrids(text, '').flatMap(({ rows }) => rows)) {
      const cells = row.map((cell) => plain(cell.text));
      const [only = '', another] = cells.filter((cell) => cell !== '');
      if (another !== undefined) addLine(cells, false);
      else if (only !== '') blocks.push({ text: only, level: BOLD + 1, isApart: false });
    }
    return blocks;
  }
  lines.forEach((line, i) => {
    if (line.trim() === '' || RULE.test(line)) return;
    const cells = mark === undefined || !isCut(line, mark) ? [line] : line.split(mark);
    if (mark === '|' && cells.length > 1) {
      if (cells[0]?.trim() === '') cells.shift();
      if (cells.at(-1)?.trim() === '') cells.pop();
    }
    const [before = '', after = ''] = [lines[i - 1], lines[i + 1]];
    if (cells.length > 1) {
      addLine(cells.map(plain), after.includes('-') && RULE.test(after));
      return;
    }
    const [own = ''] = cells;
    const said = withoutBullet(plain(own));
    if (said !== '')
      blocks.push({ text: said, level: levelOf(own), isApart: before.trim() === '' });
  });
  return blocks;
}

/* ---- The parts of a line of words ---- */

/** A part of a line of words, "54 rows" or "source: 412m": its figure, and the words beside that. */
export interface Part {
  side: Side | null;
  words: string;
  figure: string | null;
  /** It stands in brackets and gives no figure, so it is about what stands before it. */
  isAside: boolean;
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
const YEAR = /^(?:19|20)\d\d$/;
/** A day or a time, and not a number that could be a year. */
const isDated = (text: string): boolean => onlyDay(text) !== null && !isFigure(text);

/** The most words that one figure is written in: "USD 21 000 000 thousand". */
const LONGEST_FIGURE = 6;

/** The figure among some words, and the other words. */
function figureIn(text: string): { words: string; figure: string | null } {
  const words = text.trim().split(/\s+/);
  const cut = (from: number, to?: number): string => words.slice(from, to).join(' ');
  for (let at = Math.max(0, words.length - LONGEST_FIGURE); at < words.length; at += 1)
    if (isFigure(cut(at))) return { words: cut(0, at), figure: cut(at) };
  for (let at = Math.min(words.length - 1, LONGEST_FIGURE); at > 0; at -= 1)
    if (isFigure(cut(0, at))) return { words: cut(at), figure: cut(0, at) };
  // What a figure counts, or its currency, can stand behind it: "Holdings has 54 rows".
  for (let at = 1; at < words.length; at += 1)
    for (let to = Math.min(words.length - 1, at + LONGEST_FIGURE); to > at; to -= 1) {
      const after = cut(to);
      if ((isCount(after) || currencyNamed(after) !== null) && isFigure(cut(at, to)))
        return { words: `${cut(0, at)} ${after}`, figure: cut(at, to) };
    }
  return { words: text, figure: null };
}

/** The pieces of some words, each with what joins it to the one before. */
function piecesOfWords(text: string): { piece: string; joint: Part['joint'] }[] {
  const pieces = text.split(PART);
  return pieces.flatMap((piece, i) => {
    if (i % 2 === 1) return [];
    const joint = jointOf(pieces[i - 1]);
    // "21m USD and 4m EUR" are two, "Contributions and distributions" is one.
    const halves = piece.split(/\s(?:and|plus|&)\s/i);
    const isTwo = halves.length > 1 && halves.every((half) => /\d/.test(half));
    return isTwo
      ? halves.map((half, at) => ({ piece: half, joint: at === 0 ? joint : null }))
      : [{ piece, joint }];
  });
}

/** The most words that a name or an amount has around it: anything longer is a sentence. */
const MOST_WORDS = 16;
export const isLong = (text: string): boolean =>
  text.split(' ', MOST_WORDS + 1).length > MOST_WORDS;
/** With its figure, whose that is and a few words more. Nothing longer is looked through for one. */
const LONGEST_PIECE = 2 * MOST_WORDS;

/** One piece taken apart. `whole` is all of its words, with its figure and whose that is. */
function partOf(
  piece: string,
): (Pick<Part, 'side' | 'words' | 'figure'> & { whole: string }) | null {
  const whole = piece
    .trim()
    .replace(/^[.,]\s/, '')
    .replace(/[.,]$/, '');
  if (whole === '') return null;
  const isTooLong = whole.split(' ', LONGEST_PIECE + 1).length > LONGEST_PIECE;
  if (isTooLong || isDated(whole)) return { side: null, words: whole, figure: null, whole };
  const { sides, rest } = sidesOf(whole);
  const { words, figure } = figureIn(rest);
  const [side = null] = sides;
  return { side, words: side !== null && FILLER.test(words) ? '' : words, figure, whole };
}

/** A line in columns that only spaces part has more than one gap. */
const GAP = /\S {2,}(?=\S)/g;

export function partsOf(text: string): Part[] {
  const isInColumns = (text.match(GAP) ?? []).length > 1;
  const parts = (isInColumns ? text : text.replace(/ {2,}/g, ' '))
    .replace(BELOW_ZERO, '$1-$2')
    .split(BRACKETS)
    .flatMap((stretch) => {
      const isInside = BRACKETS.test(stretch);
      const own = piecesOfWords(stretch).flatMap(({ piece, joint }) => {
        const part = partOf(piece);
        return part === null ? [] : [{ ...part, joint: joint ?? (isInside ? 'pair' : null) }];
      });
      const isAside = isInside && own.every(({ figure }) => figure === null);
      return own.map((part) => ({ ...part, isAside }));
    });
  const isNumber = (part: Part | undefined): boolean =>
    (part?.figure ?? null) !== null && !YEAR.test(part?.figure ?? '');
  return parts.map(({ whole, ...part }, i): Part => {
    // A year is what the figure after it is of: "Contributions in 2021: 12m", "Values, 2026".
    const { figure, words } = part;
    if (figure === null || !YEAR.test(figure)) return part;
    const isOfRows = isCount(words === '' ? (parts[i - 1]?.words ?? '') : words);
    const isAlone = words === '' && !isNumber(parts[i + 1]) && parts.some(isNumber);
    return isOfRows || isAlone ? part : { ...part, words: whole, figure: null };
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
}

const ONE_SLASH = /^([^/]*\d)\/(\d[^/]*)$/;

/**
 * The figures in a cell of a table: one, or "54 / 55" and "54 (source: 55)" with whose each is
 * where the cell says it. A cell of words is none, and a part with words of its own is a remark.
 */
export function figuresOf(cell: string): CellFigure[] {
  if (isGap(cell)) return [];
  const currencyIn = (given: string): string => numberParts(given)?.currency ?? '';
  if (isFigure(cell))
    return [{ side: null, given: cell, isCount: false, currency: currencyIn(cell) }];
  const found: CellFigure[] = [];
  let next: Side | null = null;
  let counts = false;
  for (const { side, words, figure } of partsOf(cell.replace(ONE_SLASH, '$1 / $2'))) {
    const isCounted = words !== '' && isCount(words);
    const currency = currencyNamed(words);
    const last = found.at(-1);
    if (figure === null) {
      // Words before the first figure are what a line is of, and not a figure with a remark.
      if (last === undefined && words !== '' && !isCounted) return [];
      if (last !== undefined && currency !== null) last.currency = currency;
      next = side ?? next;
      counts = isCounted;
    } else if (words === '' || isCounted) {
      const isOfRows = isCounted || counts;
      found.push({
        side: side ?? next,
        given: figure,
        isCount: isOfRows,
        currency: currencyIn(figure),
      });
      next = null;
    } else if (last === undefined) return [];
  }
  return found;
}
