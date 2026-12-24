import { isCompanyLike, isFundLike, isNumbered, isVehicleLike } from './contents.js';
import { headingKey } from './headings.js';
import { unmarked } from './measures.js';

/*
 * The words beside a name that say what the figures or the rows are, and not whose (decision
 * 0041, D7), in a title, a tab, a file's name or a line over some rows: "Sample Beach Co-Invest I,
 * fair value by quarter", "Sample Beach Co-Invest I - Realized Investments", "Trial Cedar Holdings
 * KPIs". Left in the name they would make a second vehicle, or a second company, of it.
 */

const keysOf = (phrases: string): ReadonlySet<string> =>
  new Set(phrases.split('|').map(headingKey));
/** Two lists of words put together, each of the first with each of the second. */
const pairsOf = (first: string, second: string): string =>
  first
    .split('|')
    .flatMap((one) => second.split('|').map((two) => `${one} ${two}`))
    .join('|');

/** Words that say what a sheet or a file is, not whose it is, in the form headings share. */
export const WHAT_IT_IS = new Set(
  (
    'schedule of investments|investment schedule|schedule|soi|investment|holding|position|portfolio|' +
    'commitment|cash flow|cashflow|transaction|ledger|capital account statement|capital account|' +
    'capital statement|statement|pcap|nav|valuation|mark|financials|track record|summary|report|' +
    'reporting|tracker|book|workbook|list|register|overview|update|detail|data|file|export|' +
    'template|import|pipeline|contact|quarterly|monthly|annual|weekly|performance|activity|figures|' +
    'history|log|record|journal|capital call|capital call and distribution|contribution|distribution|' +
    'contribution and distribution|call|call and distribution|notice|quarterly figures|key figures|' +
    'quarterly financials|' +
    'analysis|model|master|final|draft|copy|confidential|private and confidential|' +
    'strictly private and confidential|unaudited|audited|estimated|preliminary|internal use only|' +
    'for internal use only|all|total|the|our|sheet|tab|table|beteiligung|beteiligungen|portfoliobericht|' +
    'ubersicht|aufstellung|kapitalkonto|participation|portefeuille|releve'
  )
    .split('|')
    .map(headingKey),
);
/** Words that end the names of companies too: "Trial Cedar Holdings" against "Sample Beach Co-Invest I Holdings". */
const ENDS_A_NAME = new Set(['holding', 'investment']);
/** A version, or the number a copy of a file is given. */
export const VERSION = /^(?:v\d+(?:\.\d+)*|\(\d+\)|(?:sheet|tab|table|book|page) ?\d+)$/i;
export const JOINS = /^(?:of|for|by|in|at|and|&)$/i;
/** How far the investments or the deals of a group are, which is said of them elsewhere. */
const HOW_FAR =
  /^(?:(?:(?:fully|partially|partly) )?(?:un)?reali[sz]ed|(?:in)?active|exited|sold|current|former|legacy|live|open|closed|closing|on hold|paused|passed|declined|dead|lost|won|signed|approved|rejected|withdrawn|new|early stage|screening|due diligence|diligence|ic|investment committee|pre-ic|pending|completed|in progress|in process|in diligence|under review|pipeline|prospective|monitoring|written off|write-offs?)(?: (?:investments?|holdings?|positions?|companies|deals|funds|opportunities|projects|portfolio|stage))?$/i;
export const isHowFar = (name: string): boolean => HOW_FAR.test(name);

/** What figures and statements are called, where no company or vehicle ends its name so. */
const OF_FIGURES = keysOf(
  [
    'fair value|fair market value|market value|net asset value|fmv|cost|cost basis|proceeds',
    'moic|irr|tvpi|dpi|rvpi|kpi|kpis|p&l|profit and loss|ebitda|revenue|revenues|net debt|leverage',
    'income statement|balance sheet|statement of operations|statement of financial position',
    'realized|unrealized|portfolio company|capital activity|value creation|roll forward|rollforward',
    'fact sheet|tear sheet|dashboard|snapshot|breakdown|key performance indicators',
    'page|one pager|profile',
    pairsOf('fact|company|investment|position|fund|deal|summary|title|front|cover', 'page|profile'),
    'ltm|ttm|ytd|itd|year to date|inception to date|since inception|historical',
    pairsOf('gross|net', 'return|irr|moic|performance|value|proceeds'),
    pairsOf('realized|unrealized', 'value|gain|return|investment|position|performance|proceeds'),
    pairsOf('key|operating|financial|performance|quarterly', 'metric|result|highlight|indicator'),
    pairsOf('key|operating|financial', 'figure|data|performance'),
    'actual|actuals|budget|forecast|lbo|operating model|model output|per cim|adjusted|fy|full year',
    pairsOf(
      'base|management|sponsor|downside|upside|budget|bank|lender|operating|bull|bear',
      'case',
    ),
    pairsOf('sponsor|management|operating', 'base case|budget|plan|forecast|model'),
    'primary commitment|fund commitment|financial year|quarterly result|current trading',
  ].join('|'),
);
/** Words of figures that can end a name too: "Trial Metrics". Behind a whole name they are none of it. */
const OFTEN_OF_FIGURES = keysOf('return|result|metric|highlight');
/** Ones that say so only where others behind them do: "Trial Deep Value", "Trial Key". */
const BESIDE_OTHERS = keysOf('value|gross|net|key|operating|current|latest|review|exposure');
/** What a vehicle or a fund is called in its name, and in a title beside one: "Fund II Fund Summary". */
const WHAT_ONE_IS = keysOf('fund|vehicle|deal|company|client|investor|co-investment');
/** What figures are laid out by: "by quarter", "by sector and region", "over time". */
const GROUPS = keysOf(
  'quarter|year|month|period|date|time|company|portfolio|investment|position|holding|asset|class|' +
    'vehicle|fund|sector|industry|region|geography|country|strategy|sponsor|manager|gp|client|' +
    'investor|lp|deal|security|instrument|type|vintage|currency|status|stage',
);
const BY = /^(?:by|per|over)$/i;
const AND = /^(?:and|&|\/|vs\.?|versus)$/i;
/** Lists of the largest: "Top 10 Holdings". */
const TOP = /^top \d{1,3} (?:holdings|positions|investments|companies|assets)$/i;
const LONGEST = 4;

const phraseOf = (words: readonly string[]): string => unmarked(words.join(' '), ',:-');
export const isPartyLike = (name: string): boolean =>
  isNumbered(name) || isVehicleLike(name) || isFundLike(name) || isCompanyLike(name);

/** Whether "Holdings" at the end of some words is part of a name, and not what the sheet lists. */
export function endsAName(words: readonly string[]): boolean {
  const last = words.at(-1) ?? '';
  const rest = words.slice(0, -1).join(' ');
  if (rest === '' || !ENDS_A_NAME.has(headingKey(last)) || !/^\p{Lu}/u.test(last)) return false;
  return !isVehicleLike(rest) && !/\s(?:[ivx]{1,5}|\d+)$/i.test(rest);
}

/** How many words at the end say what the figures are laid out by, or 0. */
function layoutBehind(words: readonly string[]): number {
  const at = words.findLastIndex((word) => BY.test(word));
  const groups = words.slice(at + 1).filter((word) => !AND.test(word));
  const isLayout = groups.every((word) => GROUPS.has(headingKey(unmarked(word, ','))));
  return at >= 0 && groups.length > 0 && isLayout ? words.length - at : 0;
}

/** Whether the last word of a title is of its figures, by the name before it and by what was behind it. */
function isOfFiguresHere(name: string, word: string, isBeside: boolean): boolean {
  const key = headingKey(word);
  if (OFTEN_OF_FIGURES.has(key)) return (isBeside && name === '') || isPartyLike(name);
  if (!isBeside) return false;
  if (WHAT_ONE_IS.has(key)) return name === '' || isNumbered(name);
  return BESIDE_OTHERS.has(key) && (name === '' || isPartyLike(name));
}

/** Whether the last `n` words say what the sheet, its figures or its rows are, by themselves. */
function saysBehind(words: readonly string[], n: number): boolean {
  const phrase = phraseOf(words.slice(-n));
  const key = headingKey(phrase);
  if (OF_FIGURES.has(key) || VERSION.test(phrase) || TOP.test(phrase)) return true;
  // One word such as "Active" or "New" can end a name.
  if (isHowFar(phrase) && (n > 1 || n === words.length)) return true;
  return WHAT_IT_IS.has(key) && !(n === 1 && endsAName(words));
}

/**
 * How many words behind a name can be none of it, the most first. `isBeside` once others behind
 * them were taken off.
 */
export function wordsBehind(words: readonly string[], isBeside: boolean): number[] {
  const last = words.at(-1) ?? '';
  if (isBeside && (AND.test(last) || JOINS.test(last))) return [1];
  const layout = layoutBehind(words);
  if (layout > 0) return [layout];
  const lengths = Array.from({ length: Math.min(LONGEST, words.length) }, (_, i) => i + 1);
  const found = lengths.reverse().filter((n) => saysBehind(words, n));
  if (found.length > 0) return found;
  const name = words.slice(0, -1).join(' ');
  return isOfFiguresHere(name, phraseOf([last]), isBeside) ? [1] : [];
}

/** Some words without the ones behind them that say what the figures are. */
export function withoutBehind(words: readonly string[], isBeside: boolean): readonly string[] {
  let [left, isOn] = [words, isBeside];
  while (left.length > 0) {
    const [behind] = wordsBehind(left, isOn);
    if (behind === undefined) break;
    [left, isOn] = [left.slice(0, -behind), true];
  }
  return left;
}

/** Whether some words beside a mark say what the figures or the rows are, and name nobody. */
export const saysWhatRowsAre = (text: string): boolean =>
  isHowFar(text) || withoutBehind(text.split(' '), true).length === 0;

/**
 * How many words before a name are none of it, or 0: "Schedule of investments of", and before a
 * mark or "of" and "for" any others that say what the figures are: "Fair value by quarter, ".
 */
export function wordsBefore(words: readonly string[]): number {
  for (let n = Math.min(LONGEST, words.length); n > 0; n -= 1) {
    const phrase = phraseOf(words.slice(0, n));
    if (WHAT_IT_IS.has(headingKey(phrase)) || VERSION.test(phrase))
      return n + (JOINS.test(words[n] ?? '') ? 1 : 0);
  }
  for (let n = words.length - 2; n > 0; n -= 1) {
    const isMarked = /[,:]$/.test(words[n - 1] ?? '');
    const isJoined = /^(?:of|for)$/i.test(words[n] ?? '');
    if ((isMarked || isJoined) && saysWhatRowsAre(phraseOf(words.slice(0, n))))
      return n + (isJoined ? 1 : 0);
  }
  return 0;
}
