import { readTotal } from './control-totals.js';
import { csvGrids } from './grids.js';
import { isGap } from './values.js';

/*
 * The text of a pasted list of totals, before anybody asks which sheet it is of (totals-list.ts):
 * its lines of words and its tables, and the words that say no more than how to read a figure. What
 * a line is made of is in totals-parts.ts.
 */

/** Whose figure one is: what the source says, or what the workbook was filled with. */
export type Side = 'source' | 'workbook';

/** "USD 000" is how large the figures beside it are, and none of them. */
const SCALE = /^\D*000\D*$/;
export const isFigure = (text: string): boolean => !SCALE.test(text) && readTotal(text) !== null;

/* ---- Words that say how to read a figure ---- */

const COUNTED = new Set('count counts entries items lines record records row rows'.split(' '));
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
  'a add adds an and are as at between by column columns come comes contain contains date dated end ended ending equal equals field for from had has have hold holds in is its of on only our per show shows sheet sum sums tab the there to totals up was we were with worksheet'.split(
    ' ',
  ),
);
/** Whether words are no more than that, and name nothing. */
export const isAround = (words: string): boolean =>
  !isAll(words) && words.split(/\s+/).every((word) => AROUND.has(word.toLowerCase()));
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
const VERDICT = new Set(
  'agree agrees all and as both checked checks correct each equal everything identical in it match matches matching ok same sides the these they tie tied ties to verified with'.split(
    ' ',
  ),
);
/** Whether words say no more than how two figures compare: "both match". */
export const isVerdict = (words: string): boolean =>
  RESULT.test(words) && words.split(' ').every((word) => VERDICT.has(word.toLowerCase()));
/** The same before the figures: "Everything ties: Holdings 54 rows", "Result", "Check". */
export const isVerdictOver = (words: string): boolean =>
  isVerdict(words) || /^(?:checks?|results?)$/i.test(words);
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
/**
 * Whether a title is over counts and sums both, "Row counts and column totals by sheet": it says of
 * no figure which of the two it is.
 */
export function isOfBoth(title: string): boolean {
  const [counts, others] = [true, false].map((isOne) =>
    title.split(/ (?:and|plus) |[&+/,]/i).filter((words) => isCount(words) === isOne),
  );
  return (counts ?? []).length > 0 && (others ?? []).flatMap(formsOf).some(isOfFigures);
}

/* ---- Whose a figure is ---- */

// "Commitment in source" is said of whose it is; the "in" of "paid in" belongs to the amount.
const OF_SOURCE =
  /\b(?:as )?(?:per |(?<!\bpaid )in |from |by )?(?:the |your |our |my )?(?:(?:sources?|originals?)(?: files?| data| documents?)?|should be|expected)\b|\byour (?:files?|data)\b/gi;
const OF_WORKBOOK =
  /\b(?:(?<!\bpaid )in |from )?(?:the |this |your |our |my )?(?:(?:entry |filled )?workbook|template|output|filled(?: in)?|as read|actual)\b/gi;
/** Words that say no more than whose figure it is. */
export const FILLER = /^(?:sums?|totals?|files?|data|figures?|says?|has|gives?)$/i;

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
/** The number of a name in a list: "1. Holdings", "Sheet 2: Values", "Table 3 - Cash flows". */
const NUMBERING =
  /^(?:\d{1,2}[.)]|(?:item|part|section|sheet|step|tab|table) \d{1,2} ?[:.)\u2013\u2014-])\s+(?=\p{L})/iu;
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

/** A new line within a cell. */
const BREAK = /<br ?\/?>/gi;

/** A line of a page without the marks that make it bold, code or a heading. */
const plain = (line: string): string =>
  line
    .replace(BREAK, '; ')
    .replace(/\*\*|__|`/g, '')
    .replace(QUOTES, '')
    .replace(/\\([$*_#~-])/g, '$1')
    .replace(/_/g, ' ')
    .replace(TICKS, '')
    .replace(/^\s*#{1,6}\s+/, '')
    .trim()
    .replace(NUMBERING, '');
const withoutBullet = (line: string): string =>
  line.replace(BULLET, '').trim().replace(NUMBERING, '');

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
