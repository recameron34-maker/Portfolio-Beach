import type { IsoDate } from '@pb/calc';
import { datesIn, isMonthName, periodIn, withoutDates } from './dates.js';
import type { LabelReader } from './lines.js';
import { YEAR_IN, readPhrase } from './labels.js';
import type { Label, When } from './labels.js';
import { moneyNote, withoutNote } from './scale.js';
import type { MoneyNote } from './scale.js';
import type { Name } from './vocabulary.js';
import { plainWords, together, withPlainQuotes } from './words.js';

/*
 * What stands over the columns. A heading may take two lines ("Inception" over "to date"), or
 * stand once over several columns ("Limited Partner" over a quarter, a year and since inception),
 * so the pieces over a table are first joined downwards into whole headings, and each is then laid
 * on the columns it speaks for: those it stands over, or the group it is centered on.
 */

/** Whose figures a column holds: one investor's, the whole vehicle's, all its limited partners', its general partner's. */
export type Scope = 'ours' | 'fund' | 'partners' | 'gp';

export interface Heading {
  /** All that stands over the column. */
  text: string;
  /** Of that, the words its name is read from. */
  named: string;
  when: When | null;
  /** On a notice: "Before this call", "After this call". */
  call: Label['call'];
  prior: 'period' | 'year' | null;
  asOf: IsoDate | null;
  start: IsoDate | null;
  /** "June 30," of "Three months ended June 30,": a time whose year stands on the next line, or nowhere. */
  open: string | null;
  /** A year alone over a column. */
  year: number | null;
  scope: Scope | null;
  /** The investor it names as the owner of its figures: "Sample Beach Co-Invest I's share". */
  owner: string | null;
  /** A field's own name, in a table that lists accounts or periods down the page. */
  name: Name | null;
  /** What brackets behind that name say of it that is not known: "local currency". */
  aside: string | null;
  note: MoneyNote | null;
  percent: boolean;
  total: boolean;
  /** The column holds something else than what was: a budget, a change, the day of the investment, a rate per unit. */
  basis: Basis | null;
  /** Returns before the fund's fees and carried interest, or after them: "Gross | Net". */
  fees: Fees | null;
  /** The name on the other side of the figure, where either may be its own. */
  rival: string | null;
}
export type Basis = 'plan' | 'change' | 'entry' | 'rate';
export type Fees = 'net' | 'gross';

export const NO_HEADING: Heading = {
  text: '',
  named: '',
  when: null,
  call: null,
  prior: null,
  asOf: null,
  start: null,
  open: null,
  year: null,
  scope: null,
  owner: null,
  name: null,
  aside: null,
  note: null,
  percent: false,
  total: false,
  basis: null,
  fees: null,
  rival: null,
};

/** Something with a place across the page. */
export interface Place {
  left: number;
  right: number;
}
export type Placed = Place & { text: string };

const YEAR = /^(?:19|20)\d{2}$/;
/** A day, a month, a quarter or a half at the end of a heading, with no year behind it. */
const OPEN_DATES: readonly RegExp[] = [
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?,?$/i,
  /\b\d{1,2}(?:st|nd|rd|th)?[- ](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?$/i,
  /\b(?:q[1-4]|[1-4]q|h[12]|[12]h|fy|(?:first|second) half|(?:first|second|third|fourth|1st|2nd|3rd|4th) quarter),?$/i,
  /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)$/i,
  /\b(?:jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.?$/i,
];

/** Words a phrase about whose figures these are is made of. A name ("Sample Partners LP") has others. */
const WHOSE_WORDS = new Set(
  (
    'you your our the a of in to and all as whole level total fund partnership vehicle limited ' +
    'general partner partners lp lps gp investor investors member members shareholder shareholders ' +
    'client share allocation portion interest percentage pro rata incl including excl excluding ' +
    'account summary position information details activity investment capital holding data ' +
    'quarter quarterly year month period date since inception current prior previous this last ' +
    'qtd ytd itd mtd cumulative aggregate only s'
  ).split(' '),
);

/** "Sample Beach Co-Invest I, L.P.'s Allocation of Total Fund": what is somebody's, by name. */
const OWNED =
  /^(\p{Lu}[^'\u2019]{2,90})['\u2019]s? (?:[Pp]ro [Rr]ata )?(?:[Ss]hare|[Aa]llocation|[Pp]ortion|[Ii]nterest|(?:[Cc]apital )?[Aa]ccount)\b/u;

/** The name of the investor a heading says its figures belong to. */
export function ownerIn(text: string): string | null {
  const name = OWNED.exec(text)?.[1] ?? null;
  const words = name?.toLowerCase().match(/[a-z]+/g) ?? [];
  return words.every((word) => WHOSE_WORDS.has(word)) ? null : name;
}

/** What an account is held in parts of. */
const PARTS = new Set(
  (
    'class classes series tranche tranches sleeve pool compartment main master feeder parallel ' +
    'aiv aivs blocker onshore offshore alternative'
  ).split(' '),
);
const BESIDE_PARTS = new Set(
  'fund vehicle entity partnership investment unit units share shares interest interests'.split(
    ' ',
  ),
);
/** "A", "B-1", "II", "2021". */
const PART_MARK = /^(?:[a-z]\d?|\d{1,4}[a-z]?|[ivx]{1,5})$/;

/** "Class A", "AIV II", "Parallel Fund": a part of an account, and nobody's name. */
export function isPart(text: string): boolean {
  const words: readonly string[] = text.toLowerCase().match(/[a-z\d]+/g) ?? [];
  return (
    words.some((word) => PARTS.has(word)) &&
    words.every((word) => PARTS.has(word) || BESIDE_PARTS.has(word) || PART_MARK.test(word))
  );
}

/** Whose figures a heading says these are, or null when it does not say. */
export function scopeOf(text: string): Scope | null {
  const owner = ownerIn(text);
  if (owner !== null) return /\b(?:gp|general partner)\b/i.test(owner) ? 'gp' : 'ours';
  // "Partnership (gross)" is the partnership's: which of its returns are meant is said apart.
  const small = withPlainQuotes(text)
    .toLowerCase()
    .replace(/[ ,(-]{1,3}(?:net|gross)\)?$/, '');
  const words = small.match(/[a-z]+/g) ?? [];
  if (words.length === 0 || words.some((word) => !WHOSE_WORDS.has(word))) return null;
  if (/\b(?:you|your|our)\b/.test(small)) return 'ours';
  // "LP's allocation of total fund (incl. GP)": what is shared out does not say whose it is.
  const whose = small
    .replace(/\b(?:share|allocation|portion|interest|percentage) (?:of|in) .*$/, '')
    .replace(/\b(?:incl|including|excl|excluding)\b.*$/, '');
  if (/\b(?:gp|general partner)(?:'?s)?\b/.test(whose)) return 'gp';
  // "Total LP" is what all of them come to together.
  if (/\btotal (?:lp|limited partner)(?![\w'])/.test(whose)) return 'partners';
  if (
    /\b(?:limited partners|lps|all investors|investors|members|all partners)(?! ?')\b/.test(whose)
  )
    return /\ball partners\b/.test(whose) ? 'fund' : 'partners';
  if (
    // "Partners' capital" is on the statement of one partner and on the account of all of them.
    /\b(?:lp|limited partner|investor|partner|member|shareholder|client)(?:'s)?(?![\w'])/.test(
      whose,
    )
  )
    return 'ours';
  if (/\b(?:fund|partnership|vehicle)\b/.test(whose)) return 'fund';
  return null;
}

const FEE_WORDS = new Set(
  (
    'net gross return returns performance result results to the limited partner partners lp lps ' +
    'investor investors of fee fees and carry carried interest expense expenses level fund since ' +
    'partnership vehicle your our account inception basis'
  ).split(' '),
);

/** "IRR (gross)": which of the two a return's own name says it is, whatever stands wide over it. */
export function feesNamed(name: string): Fees | null {
  const words = plainWords(name);
  const [net, gross] = [words.includes('net'), words.includes('gross')];
  return !words.includes('irr') || net === gross ? null : net ? 'net' : 'gross';
}

/** Whether some words say that returns are before the fund's costs or after them, and nothing else. */
export function feesOf(text: string): Fees | null {
  const words: readonly string[] = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.some((word) => !FEE_WORDS.has(word))) return null;
  const [net, gross] = [words.includes('net'), words.includes('gross')];
  return net === gross ? null : net ? 'net' : 'gross';
}

/** Words that make a column one of plans, of changes, or of the day a deal was closed. */
const BASES: readonly (readonly [RegExp, Basis])[] = [
  [
    /\b(?:budget(?:ed)?|plan(?:ned)?|(?:re-?)?forecast(?:ed)?|project(?:ed|ions?)|estimate[ds]?|outlook|target|guidance)\b/gi,
    'plan',
  ],
  [/\b(?:bud|fcst|f['\u2019]?cast|proj|est|aop)\b\.?/gi, 'plan'],
  [
    /\b(?:base|upside|downside|management|sponsor|lender|bank|investment|deal) case\b|\bunderwrit(?:ing|ten)(?: case)?\b/gi,
    'plan',
  ],
  // "Latest estimate" and "underwriting" by their first letters.
  [/\b(?:LE|UW)\b/g, 'plan'],
  [
    /\b(?:variance|var|change|chg|growth|difference|diff|delta|yoy|qoq|versus|vs)\b\.?|\u0394|% of (?:revenue|sales|total)\b/gi,
    'change',
  ],
  [
    /\b(?:better|b|fav(?:ou?rable)?|f|increase|inc) ?\/ ?\((?:worse|w|unfav(?:ou?rable)?|u|decrease|dec)\)/gi,
    'change',
  ],
  [
    /^(?:at|on) (?:clos(?:ing|e)|investment|entry|acquisition)\b|^(?:entry|acquisition)$/gi,
    'entry',
  ],
  [
    /\bper (?:(?:lp|limited partner(?:ship)?|class [a-z]|fund|partnership|common|ordinary) )?(?:unit|share|interest)\b/gi,
    'rate',
  ],
];
const ACTUAL = /\bactuals?\b/gi;
export const saysActual = (text: string): boolean => text.search(ACTUAL) !== -1;
/** "2025A", "Q2-26E", "Q2-26 B": a letter behind the year says whether it was or is hoped for. */
const LETTERED =
  /\b((?:FY|Q[1-4]|H[12]|[A-Z][a-z]{2})?[-' ]?(?:20)?\d{2}|(?:Q[1-4][-' ]?(?:20)?|20)\d{2} )([AEFPB])\b/;

/** Of those words, the ones that names are made with: "Sample Growth Equity II", "Example Pension Plan". */
const IN_NAMES = /\b(?:plan|growth|change|target)\b/gi;
/** Words that stand beside them where they are none. */
const BESIDE = new Set(
  (
    'ltm ttm fy py cy pq months three six nine twelve ended ending first second third fourth half ' +
    'same over by run rate pro forma organic adjusted reported actual audited unaudited vs versus ' +
    'preliminary draft final approved board original revised initial management sponsor lender ' +
    'base case underwriting operating annual full latest revenue sales ebitda percent amount net ' +
    'gross cost value fair market gain loss number tax basis local constant currency restated'
  ).split(' '),
);
const MONTH = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/;
const ENTITY =
  /\b(?:l\.?p\b|llc|llp|ltd|inc|corp|plc|funds?|partners|capital|equity|pension|retirement|trust|holdings?|[ivx]{2,4}\b)/i;

/** Whether what is left of a heading is the name of somebody. */
export function isName(rest: string): boolean {
  const words = rest.toLowerCase().match(/[a-z]{3,}/g) ?? [];
  const others = words.filter(
    (word) => !WHOSE_WORDS.has(word) && !BESIDE.has(word) && !MONTH.test(word),
  );
  return others.length > 1 || (others.length === 1 && ENTITY.test(rest));
}

/** A heading without the words that say it holds a plan or a change, and which it is. */
function basisIn(text: string): { rest: string; basis: Basis | null } {
  const lettered = LETTERED.exec(text);
  const letter = lettered?.[2] ?? 'A';
  let rest = lettered === null ? text : text.replace(LETTERED, '$1');
  if (isName(rest.replace(IN_NAMES, ' '))) rest = rest.replace(IN_NAMES, ' ');
  let basis: Basis | null = letter === 'A' ? null : 'plan';
  for (const [words, kind] of BASES) {
    const without = rest.replace(words, ' ');
    if (without === rest) continue;
    basis ??= kind;
    rest = without;
  }
  return { rest: rest.replace(ACTUAL, ' ').replace(/\s+/g, ' ').trim(), basis };
}

/**
 * What a title or the words over a group of rows say their figures are of, where they say nothing
 * else: "2026 Budget", "Actual". "Change in partners' capital" is the name of what stands there.
 */
export function basisOver(text: string): Basis | 'actual' | null {
  const { rest, basis } = basisIn(text);
  const words =
    undated(rest)
      .toLowerCase()
      .match(/[a-z]+/g) ?? [];
  if (words.some((word) => !BESIDE.has(word) && !isMonthName(word))) return null;
  return basis ?? (rest === text ? null : 'actual');
}
const undated = (text: string): string =>
  withoutDates(text, datesIn(text, null)).replace(YEAR_IN, ' ');

/** Words over a column that tell nothing of it: what pages call their tables, for the most part. */
const PLAIN = new Set(
  (
    'actual actuals adjusted consolidated group company preliminary final key selected financial ' +
    'financials operating operational trading performance result results highlight highlights ' +
    'metric metrics kpi kpis statistics snapshot dashboard overview profile review update report ' +
    'statement statements income earnings profit loss sheet cash flow flows valuation leverage ' +
    'capitalization capitalisation comparison comparative history historical trend trends latest ' +
    'trailing rolling twelve nine six three months fiscal annual monthly half first second third ' +
    'fourth ended ending by per with as at on for or vs us gaap ifrs thousands millions billions mm'
  ).split(' '),
);
const isKnown = (word: string): boolean =>
  [PLAIN, WHOSE_WORDS, FEE_WORDS, NOBODY, PARTS, BESIDE_PARTS].some((words) => words.has(word)) ||
  PART_MARK.test(word) ||
  isMonthName(word) ||
  readPhrase(word) !== null;

/** The words over a column that are not known here: "Covenant" in "LTM Dec-26 Covenant". */
export function strangersIn(text: string): string[] {
  const { rest, basis } = basisIn(unitIn(withPlainQuotes(text)).rest);
  const said = undated(rest);
  // A phrase is known as a whole: "period to date" is, and "basis" in "Tax Basis" is not.
  if (basis !== null || readPhrase(said) !== null) return [];
  const words: readonly string[] = said.toLowerCase().match(/[a-z]{2,}/g) ?? [];
  return words.filter((word) => !isKnown(word));
}

/** "+13.4% YoY", "19.6% margin", "vs. 3.1x at close": words on the figure above them. "100% basis" is none. */
const REMARK =
  /^(?:(?:vs\.?|versus|up|down|from|against|of) )?(?:[~+\-\u2212(]{0,2}(?!100%)\d[\d.,]*(?:%|x\b)|\+[$\u20ac\u00a3]?\d[\d.,]*)\)? ?[^\s)]/i;
export const isRemark = (text: string): boolean => REMARK.test(text);

/** A currency alone, with its scale or without: "USD", "US$ m", "\u20ac'000". */
const UNIT = /^(?:[A-Z]{3}|[A-Z]{0,2}[$\u20ac\u00a3])(?: ?(?:'?000'?s?|[Mm]{1,2}|mn|bn|k))?$/;
const tidy = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[,:] ?/, '')
    .replace(/ ?[,:]$/, '');

/** What a heading says and the unit beside it: "Total Fund (USD)", "Investor, US$", "\u20ac m Investor". */
function unitIn(text: string): { rest: string; note: MoneyNote | null } {
  const { rest, note } = withoutNote(text);
  if (note !== null) return { rest: tidy(rest), note };
  const words = text.trim().split(/\s+/);
  for (const count of [2, 1])
    for (const [unit, others] of [
      [words.slice(-count), words.slice(0, -count)],
      [words.slice(0, count), words.slice(count)],
    ] as const) {
      const printed = tidy(unit.join(' '));
      const own = others.length > 0 && UNIT.test(printed) ? moneyNote(printed) : null;
      if (own !== null) return { rest: tidy(others.join(' ')), note: own };
    }
  return { rest: text, note };
}

export function readHeading(text: string, label: LabelReader): Heading {
  const { rest, note } = unitIn(text);
  return note === null ? readSaid(text, label) : { ...readSaid(rest, label), text, note };
}

function readSaid(text: string, label: LabelReader): Heading {
  if (isRemark(text)) return { ...NO_HEADING, text };
  const whole = readWords(text, label);
  if (whole.name !== null) return whole;
  const { rest, basis } = basisIn(text);
  const year = YEAR_IN.exec(rest);
  if (year !== null && !DATED.test(rest) && datesIn(rest, null).length === 0) {
    const other = readWords(rest.replace(YEAR_IN, ' ').trim(), label);
    if (other.asOf === null) return { ...other, text, year: Number(year[0]), basis };
  }
  return { ...(rest === text ? whole : readWords(rest, label)), text, basis };
}

/** A year with its month, quarter or day beside it is a date and no year alone. */
const DATED =
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\bq[1-4]\b|\b[1-4]q|\bh[12]\b|\bquarter\b|\bfy/i;

function readWords(text: string, label: LabelReader): Heading {
  if (YEAR.test(text.trim())) return { ...NO_HEADING, text, year: Number(text) };
  const open = OPEN_DATES.flatMap((date) => date.exec(text)?.[0] ?? [])[0] ?? null;
  const read = label(open === null ? text : text.slice(0, -open.length));
  // "2025 Q3": its year stands in front of it.
  const time =
    open === null || read.year === null ? null : periodIn(`${open} ${String(read.year)}`, null);
  // "Partners' capital" names a figure, and the partners in it do not say whose column it is;
  // "Your share" over a column says whose, and names no figure.
  const whose = scopeOf(text);
  const name = read.name?.bare === true && whose !== null ? null : read.name;
  // "Aggregate, all partners" is of all of them, and since no day.
  const summed = name === null && whose !== null && AGGREGATE.test(text);
  return {
    ...NO_HEADING,
    text,
    when: summed && read.when === 'to_date' && !SINCE.test(text) ? null : read.when,
    call: read.call,
    prior: read.prior,
    asOf: time?.end ?? read.asOf,
    start: time?.start ?? read.start,
    open: time === null ? open : null,
    scope: name === null ? whose : read.scope,
    owner: whose === 'ours' ? ownerIn(text) : null,
    name,
    aside: name === null ? null : read.aside,
    note: read.note,
    percent: read.percent || (name === null && /%|\bper ?cent/i.test(text)),
    total: read.total,
    fees: feesOf(text),
  };
}

const AGGREGATE = /\baggregate\b/i;
/** "Aggregate" and nothing else that says whose or since when. */
const SUMMED = /^(?:total )?aggregate(?: (?:amount|total))?$/i;
const SINCE = /\b(?:to[ -]date|inception|cumulative|itd)\b/i;

/** The kinds of thing a heading says. Each is laid on the columns apart from the others. */
const KINDS = {
  time: (heading: Heading): boolean =>
    heading.when !== null ||
    heading.prior !== null ||
    heading.asOf !== null ||
    heading.open !== null,
  call: (heading: Heading): boolean => heading.call !== null,
  year: (heading: Heading): boolean => heading.year !== null,
  scope: (heading: Heading): boolean => heading.scope !== null,
  name: (heading: Heading): boolean => heading.name !== null,
  note: (heading: Heading): boolean => heading.note !== null,
  percent: (heading: Heading): boolean => heading.percent,
  total: (heading: Heading): boolean => heading.total,
  basis: (heading: Heading): boolean => heading.basis !== null,
  fees: (heading: Heading): boolean => heading.fees !== null,
} as const;
type Kind = keyof typeof KINDS;
const ALL_KINDS = Object.keys(KINDS) as Kind[];
/** A field, a percent sign and a total stand over their own column only. */
const OWN_COLUMN: ReadonlySet<Kind> = new Set(['percent', 'total', 'name', 'year']);

export const kindsOf = (heading: Heading): Kind[] =>
  ALL_KINDS.filter((kind) => KINDS[kind](heading));

interface Block extends Placed {
  /** The lines it was joined from: 0 is the highest. */
  top: number;
  bottom: number;
  heading: Heading;
}

export const overlap = (a: Place, b: Place): number =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left);
/** How much of the narrower of two one has to cover to stand over the other, and not to hang over its edge. */
const COVERS = 0.4;
const coverOf = (text: Place, column: Place): number =>
  overlap(text, column) / Math.min(text.right - text.left, column.right - column.left);
export const covers = (text: Place, column: Place): boolean => coverOf(text, column) >= COVERS;
/** The columns a heading stands over: those it covers well, or else the one it touches most. */
function columnsUnder(text: Place, columns: readonly Place[]): Place[] {
  const touched = columns.filter((column) => overlap(text, column) > 0);
  const covered = touched.filter((column) => covers(text, column));
  const most = touched.toSorted((a, b) => coverOf(text, b) - coverOf(text, a));
  return covered.length > 0 ? covered : most.slice(0, 1);
}
const middle = (place: Place): number => (place.left + place.right) / 2;
/**
 * A heading set to the right ends where the figures under it do, however far to the left it
 * starts, and one set to the left starts where they do.
 */
export const FLUSH = 2;
/** Whether words end where a column does, or stand on its middle. */
export const isSetOver = (words: Place, column: Place): boolean =>
  Math.abs(words.right - column.right) <= FLUSH ||
  Math.abs(middle(words) - middle(column)) <= FLUSH;

/** "Three months ended", "LTM": a stretch of time that a day below it ends. */
const isSpan = ({ when, prior, asOf, open, year, name }: Heading): boolean =>
  when !== null &&
  !NO_SPANS.has(when) &&
  [prior, asOf, open, year, name].every((one) => one === null);
const NO_SPANS: ReadonlySet<When> = new Set<When>(['opening', 'closing', 'to_date']);
/** "June 30, 2026", "Jun-26", "Q2 2026": what such a stretch may end with. */
const isEnd = ({ when, asOf, name }: Heading): boolean =>
  asOf !== null && when === null && name === null;

/** Whether words come back in as many turns as there are headings over them: "QTD, YTD, QTD, YTD" under two. */
export function isInTurns(texts: readonly string[], turns: number): boolean {
  const size = texts.length / turns;
  if (turns < 2 || size < 2 || !Number.isInteger(size)) return false;
  const first = texts.slice(0, size);
  return (
    !first.includes('') &&
    new Set(first).size === size &&
    texts.every((text, index) => text === first[index % size])
  );
}

/** Whether each of some headings is over one turn of those below, and no first half of one of them. */
const areOverTurns = (pieces: readonly Placed[], below: readonly Block[]): boolean =>
  new Set(pieces.map(({ text }) => text)).size === pieces.length &&
  isInTurns(
    below.toSorted((a, b) => middle(a) - middle(b)).map(({ text }) => text),
    pieces.length,
  );

/** The pieces of the lines over a table joined downwards into whole headings. */
function blocksOf(lines: readonly (readonly Placed[])[], label: LabelReader): Block[] {
  const blocks: Block[] = [];
  for (let row = lines.length - 1; row >= 0; row -= 1) {
    const pieces = lines[row] ?? [];
    const below = blocks.filter((block) => block.top === row + 1);
    // "Three months ended" over two days is the time of both, whichever of them it touches.
    const spans = pieces.filter(({ text }) => isSpan(readHeading(text, label)));
    const shared = below.filter(({ heading }) => isEnd(heading)).length > spans.length;
    const wide = areOverTurns(pieces, below);
    const pairs = pieces.map((piece) => {
      const under = below.filter((block) => overlap(piece, block) > 0);
      const [only] = under;
      const alone =
        only !== undefined &&
        under.length === 1 &&
        !wide &&
        pieces.filter((other) => overlap(other, only) > 0).length === 1 &&
        !(shared && isSpan(readHeading(piece.text, label)));
      if (!alone) return { piece, only: undefined, joined: null };
      return { piece, only, joined: joinedHeading(piece, only, label) };
    });
    // Beside "Capital" over "called", "Total LP" over "commitments" is the first half of a name.
    const halves = pairs.some(({ joined }) => joined !== null && joined.name !== null);
    for (const { piece, only, joined: own } of pairs) {
      const joined = own ?? (halves && only !== undefined ? wholeName(piece, only, label) : null);
      if (only !== undefined && joined !== null) {
        only.heading = joined;
        only.text = joined.text;
        only.left = Math.min(only.left, piece.left);
        only.right = Math.max(only.right, piece.right);
        only.top = row;
      } else {
        const { text, left, right } = piece;
        const heading = readHeading(text, label);
        blocks.push({ text, left, right, top: row, bottom: row, heading });
      }
    }
  }
  return blocks;
}

const FIELD = /: ?\S/;

/** The heading two lines make together, or null when each is a heading of its own. */
function joinedHeading(upper: Placed, lower: Block, label: LabelReader): Heading | null {
  // "Partner: Sample Beach Co-Invest I" is a field of the paper, whatever stands under it.
  if (FIELD.test(upper.text)) return null;
  const first = readHeading(upper.text, label);
  const joined = readHeading(together([upper.text, lower.text]), label);
  const [above, under, both] = [first, lower.heading, joined].map(kindsOf);
  if (above === undefined || under === undefined || both === undefined) return null;
  if (under.includes('year')) return first.open === null ? null : joined;
  // "Before" over "this call": the two say it together, and "this call" alone names the amount.
  if (joined.call !== null && ![first.call, lower.heading.call].includes(joined.call))
    return joined;
  if (above.length === 0 && under.length === 0) return joined;
  // "Net IRR since" over "inception": neither is a name, and the two are one.
  const made = joined.name?.bare === false && first.name === null && lower.heading.name === null;
  if (made && first.scope === null) return joined;
  // One of the two says nothing alone: "Remaining" over "commitment", "As of" over a date.
  if (above.length === 0 || under.length === 0) {
    const richer = [...above, ...under].every((kind) => both.includes(kind));
    return richer && !lost(first, lower.heading, joined) ? joined : null;
  }
  const same = above.some((kind) => under.includes(kind));
  return same && both.length > 0 && !lost(first, lower.heading, joined) ? joined : null;
}

/** The name that whose it is and what it is make together, or null when they make none. */
function wholeName(upper: Placed, lower: Block, label: LabelReader): Heading | null {
  if (lower.heading.name === null || scopeOf(upper.text) === null) return null;
  const joined = readHeading(together([upper.text, lower.text]), label);
  return joined.name === null ? null : joined;
}

/** Whether joining two headings took away what one of them said. */
function lost(first: Heading, second: Heading, joined: Heading): boolean {
  return [first, second].some(
    (heading) =>
      (heading.name !== null && joined.name === null) ||
      (heading.when !== null && joined.when === null) ||
      (heading.asOf !== null && joined.asOf === null),
  );
}

const HELD: Name = { concept: 'fund_fair_value', loss: false, bare: true };
/** What came back from a company, by the words over a column. */
export const CAME_BACK = /^(?:total |cumulative )?reali[sz]ed(?: (?:value|proceeds|amount))?$/i;
const STILL_HELD = /^un-?reali[sz]ed$/i;

/**
 * "Invested | Realized | Unrealized | Total value": beside what a fund put into its companies and
 * what came back from them, what is not realized is what it still holds, and the total of the two
 * is not. Under "Gain" it is neither.
 */
export function besideCost(headings: readonly Heading[], label: LabelReader): Heading[] {
  if (!headings.some(({ name }) => name?.concept === 'fund_cost')) return [...headings];
  const isBeside = headings.some(({ text }) => CAME_BACK.test(text));
  return headings.map((heading) => {
    const { name, text } = heading;
    if (name === null)
      return isBeside && STILL_HELD.test(text) ? { ...heading, name: HELD, named: text } : heading;
    const whole = heading.total ? label(text).name : null;
    return whole?.concept === 'total_value' ? { ...heading, name: whole, named: text } : heading;
  });
}

/** What each column's headings say, for the lines over a table and its columns, both left to right. */
export function headingsOver(
  lines: readonly (readonly Placed[])[],
  columns: readonly Place[],
  label: LabelReader,
): Heading[] {
  const blocks = blocksOf(lines, label);
  const out: Heading[] = columns.map(() => ({ ...NO_HEADING }));
  const saying = (kind: Kind): Block[] => blocks.filter((block) => KINDS[kind](block.heading));
  const fields = saying('name');
  const under = new Map(blocks.map((block) => [block, new Set(columnsUnder(block, columns))]));
  const isOver = (block: Block, column: Place): boolean => under.get(block)?.has(column) === true;
  const groups = groupsOver(blocks, columns, isOver);
  const grouped = new Set(groups.flat());
  const laid = new Map<Kind, (Block | null)[]>(
    ALL_KINDS.map((kind) => [
      kind,
      layOn(
        saying(kind).filter((block) => !grouped.has(block)),
        { columns, all: blocks, fields, kind, isOver },
      ),
    ]),
  );
  /** What says a thing of a column, from the figures upwards. */
  const over = (kind: Kind, index: number): Block[] =>
    [laid.get(kind), ...groups]
      .flatMap((owners) => owners?.[index] ?? [])
      .filter((block) => KINDS[kind](block.heading))
      .toSorted((a, b) => b.bottom - a.bottom);
  const spans = spansOver(
    blocks,
    columns,
    columns.map((_column, index) => over('time', index)[0] ?? null),
  );
  columns.forEach((column, index) => {
    const heading = out[index];
    if (heading === undefined) return;
    const of = (kind: Kind): Heading | null => over(kind, index)[0]?.heading ?? null;
    const year = of('year');
    const time = timeOver(
      over('time', index).map((block) => block.heading),
      { year, span: spans[index]?.heading ?? null, label },
    );
    heading.when = time?.when ?? null;
    heading.call = of('call')?.call ?? null;
    heading.prior = time?.prior ?? null;
    heading.asOf = time?.asOf ?? null;
    heading.start = time?.start ?? null;
    heading.open = time?.open ?? null;
    heading.year = time?.asOf === null || time === null ? (year?.year ?? null) : null;
    heading.scope = of('scope')?.scope ?? null;
    heading.owner = of('scope')?.owner ?? null;
    heading.name = of('name')?.name ?? null;
    heading.named = of('name')?.text ?? '';
    heading.aside = of('name')?.aside ?? null;
    heading.note = of('note')?.note ?? null;
    heading.percent = of('percent') !== null;
    heading.total = of('total') !== null;
    heading.basis = of('basis')?.basis ?? null;
    heading.fees = of('fees')?.fees ?? null;
    heading.text = blocks
      .filter((block) =>
        grouped.has(block)
          ? groups.some((owners) => owners[index] === block)
          : isOver(block, column),
      )
      .sort((a, b) => a.top - b.top)
      .map((block) => block.text)
      .join(' ');
  });
  return summedOver(out);
}

/** The time of a column from all that says one over it, the nearest to the figures first. */
function timeOver(
  [near, ...higher]: readonly Heading[],
  { year, span, label }: { year: Heading | null; span: Heading | null; label: LabelReader },
): Heading | null {
  if (near === undefined) return null;
  if (year !== null && near.open !== null)
    return readHeading(together([near.text, year.text]), label);
  if (span !== null) return readHeading(together([span.text, near.text]), label);
  // "Prior year" under "LTM" or over it: the two say it together, and the day over it is not its.
  const { when, prior } = near;
  const dated = near.asOf !== null || near.open !== null || prior !== null || year !== null;
  const day = dated ? near : (higher.find(({ asOf, open }) => (asOf ?? open) !== null) ?? near);
  return {
    ...near,
    when:
      when ?? (near.asOf === null ? higher.find((one) => one.when !== null)?.when : null) ?? null,
    prior: prior ?? higher.find((one) => one.prior !== null)?.prior ?? null,
    asOf: day.asOf,
    start: day === near ? near.start : null,
    open: day.open,
  };
}

/** A heading with a name of its own set nearer to the figures: what the name says goes first. */
export function overlaid(own: Heading, heading: Heading): Heading {
  const dated = own.asOf !== null || own.open !== null || own.year !== null;
  const { asOf, start, open, year } = dated ? own : heading;
  return {
    text: heading.text,
    named: own.named,
    name: own.name,
    aside: own.aside,
    when: own.when ?? heading.when,
    call: own.call ?? heading.call,
    prior: own.prior ?? heading.prior,
    asOf,
    start,
    open,
    year,
    scope: own.scope ?? heading.scope,
    owner: own.owner ?? heading.owner,
    note: own.note ?? heading.note,
    percent: own.percent || heading.percent,
    total: own.total || heading.total,
    basis: own.basis ?? heading.basis,
    fees: own.fees ?? heading.fees,
    rival: own.rival ?? heading.rival,
  };
}

/**
 * The stretch of time over each column that has only the day it ends on: "Three months ended" and
 * "Nine months ended" over "June 30, 2026" and "June 30, 2025" twice, or once over several days.
 */
function spansOver(
  blocks: readonly Block[],
  columns: readonly Place[],
  times: readonly (Block | null)[],
): (Block | null)[] {
  const all = blocks
    .filter(({ heading, text }) => isSpan(heading) || AS_OF.test(text))
    .toSorted((a, b) => middle(a) - middle(b));
  const ends = columns.flatMap((column, index) => {
    const block = times[index] ?? null;
    if (block === null || !isEnd(block.heading) || AS_OF.test(block.text)) return [];
    return all.some(({ bottom }) => bottom < block.top) ? [{ column, index, block }] : [];
  });
  // "Q2 2026" is a stretch of its own, and beside a day "Twelve months ended" is about the day.
  const days = ends.filter(({ block }) => isDay(block.heading));
  const meant = days.length > 0 ? days : ends;
  const lowest = meant.map(({ block }) => block);
  const places = meant.map(({ column }) => column);
  const out: (Block | null)[] = columns.map(() => null);
  const spread =
    eachOver(all, lowest) ??
    byTurns(all, places, lowest) ??
    shareOut(all, places, pitchOf(places)) ??
    [];
  meant.forEach(({ index }, place) => {
    const block = spread[place] ?? null;
    out[index] = block !== null && isSpan(block.heading) ? block : null;
  });
  return out;
}
/** "As of" over days says that what stands under them is of the day itself. */
const AS_OF = /^as (?:of|at)\b/i;
/** A day alone, or a month that stands for its last one. */
const isDay = ({ start, asOf }: Heading): boolean =>
  asOf !== null && (start === null || start.slice(0, 7) === asOf.slice(0, 7));

/** One heading over each of several others that are times by themselves: "LTM" over the last "Q2 2026" of three. */
function eachOver(blocks: readonly Block[], lowest: readonly Block[]): (Block | null)[] | null {
  if (lowest.some(({ heading }) => isDay(heading))) return null;
  const own = blocks.map((block) => lowest.filter((other) => isSetOver(block, other)));
  if (own.length === 0 || own.some(({ length }) => length !== 1)) return null;
  return lowest.map((other) => blocks.find((_block, index) => own[index]?.[0] === other) ?? null);
}

/** Text over a column that names nobody. */
const NOBODY = new Set(
  (
    'amount amounts value values total totals balance balances figure figures actual actuals ' +
    'audited unaudited note notes percent purpose description item items details'
  ).split(' '),
);

/** All that stands over a column but the unit of its figures. */
export const wordsOver = ({ text }: Heading): string => unitIn(text).rest.trim();

/** "Sample Beach Co-Invest I, L.P." over "Amount": the one is a name, the other is what each column has. */
const BESIDE_NAME = /^(?:amounts?|actuals?) | (?:amounts?|actuals?|balances?|figures?)$/gi;

/** The name over a column that says nothing else: "Sample Beach Co-Invest I". */
export function nameIn(heading: Heading): string | null {
  if (kindsOf(heading).some((kind) => kind !== 'note')) return null;
  const text = wordsOver(heading).replace(BESIDE_NAME, '');
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length === 0 || words.every((word) => NOBODY.has(word))) return null;
  return isPart(text) ? null : text;
}

/**
 * "Aggregate" is since inception beside a quarter and a year. Beside a column that is ours it is
 * of all partners together, and beside those of several accounts it is their total.
 */
function summedOver(headings: Heading[]): Heading[] {
  const names = headings.filter((heading) => nameIn(heading) !== null);
  const ours = headings.some(({ scope }) => scope === 'ours');
  if (names.length === 0 && !ours) return headings;
  return headings.map((heading): Heading => {
    if (!SUMMED.test(heading.text) || heading.when !== 'to_date') return heading;
    return names.length > 1
      ? { ...heading, when: null, total: true }
      : { ...heading, when: null, scope: 'fund' };
  });
}

/**
 * Headings side by side over those of the columns: "Quarter" and "LTM" over "Actual" and "Budget"
 * twice, or "All investors" beside the name of one. Each column is under one of them and has all
 * it says, so what one says is never said of the columns of the next. For every such line, the
 * heading that each column is under.
 */
function groupsOver(
  blocks: readonly Block[],
  columns: readonly Place[],
  isOver: IsOver,
): (Block | null)[][] {
  const [first, last] = [columns[0], columns[columns.length - 1]];
  if (first === undefined || last === undefined) return [];
  const pitch = pitchOf(columns);
  const lowest = columns.map((column) => directlyOver(blocks, column, pitch, isOver));
  const rows = [...new Set(blocks.map(({ bottom }) => bottom))];
  return rows.flatMap((row) => {
    const line = blocks
      .filter(
        (block) =>
          block.top <= row &&
          block.bottom >= row &&
          overlap(block, { left: first.left, right: last.right }) > 0,
      )
      .toSorted((a, b) => middle(a) - middle(b));
    if (line.length < 2 || line.length >= columns.length) return [];
    // "Investor: Sample Beach Co-Invest I" is a field of the paper and heads no columns.
    if (line.some(({ text }) => FIELD.test(text))) return [];
    const turns = byTurns(line, columns, lowest);
    const shared = turns ?? shareOut(line, columns, pitch) ?? [];
    const owners = columns.map((column, index) => {
      const [owner, own] = [shared[index] ?? null, lowest[index] ?? null];
      if (owner === null || isOver(owner, column)) return owner;
      if (turns === null && beginsName(owner, lowest)) return null;
      return own !== null && own.top > owner.bottom ? owner : null;
    });
    const isGroup = (block: Block): boolean => owners.filter((owner) => owner === block).length > 1;
    return line.some(isGroup) ? [owners] : [];
  });
}

/** Whether words are set over the name of one column, as "Beginning" is over "Capital": the first of its lines. */
function beginsName(block: Block, lowest: readonly (Block | null)[]): boolean {
  const under = new Set(
    lowest.flatMap((own) =>
      own !== null && own.top > block.bottom && overlap(own, block) > 0 ? [own] : [],
    ),
  );
  const [only] = under;
  return (
    only !== undefined &&
    under.size === 1 &&
    only.heading.name !== null &&
    (isSetOver(block, only) || Math.abs(block.left - only.left) <= FLUSH)
  );
}

interface Over {
  columns: readonly Place[];
  /** Every block over the table, whatever it says. */
  all: readonly Block[];
  /** Those that name a figure. */
  fields: readonly Block[];
  kind: Kind;
  isOver: IsOver;
}
type IsOver = (block: Block, column: Place) => boolean;

/** "Beginning" and "Ending": the day of one balance. */
const isMoment = ({ when }: Heading): boolean => when === 'opening' || when === 'closing';

/** The block that speaks for each column. */
function layOn(
  blocks: readonly Block[],
  { columns, all, fields, kind, isOver }: Over,
): (Block | null)[] {
  if (blocks.length === 0) return columns.map(() => null);
  const pitch = pitchOf(columns);
  const over = columns.map((column) => directlyOver(blocks, column, pitch, isOver));
  // "2026" over "Q1" and "Q2" is the year of both.
  const shared =
    kind === 'year' &&
    all.some(({ top, heading }) => heading.open !== null && blocks.some((one) => one.bottom < top));
  if ((OWN_COLUMN.has(kind) && !shared) || over.every((block) => block !== null)) return over;
  // A heading higher up that stands over others of its kind is a title of theirs, not one more,
  // and what is said in a field's name ("Contributions to date") or under it is said of that field.
  // So is "Beginning" over "Capital": what moved between two balances is of neither day.
  const rows = blocks.filter(
    (block) =>
      block.heading.name === null &&
      !blocks.some((other) => other.top > block.bottom && overlap(other, block) > 0) &&
      !fields.some(
        (field) =>
          (field.bottom < block.top || isMoment(block.heading)) && overlap(field, block) > 0,
      ),
  );
  // "For the quarter ended June 30, 2026" across the page gives the time of every column.
  const [title] = rows;
  if (kind === 'time' && title !== undefined && rows.length === 1 && isTitle(title, over, all))
    return over.map((block) => block ?? title);
  const inOrder = rows.toSorted((a, b) => middle(a) - middle(b));
  const lowest = columns.map((column) => directlyOver(all, column, pitch, isOver));
  const spread = byTurns(inOrder, columns, lowest) ?? shareOut(inOrder, columns, pitch);
  return over.map((block, index) => {
    const wide = spread?.[index] ?? null;
    if (block !== null || wide === null) return block;
    // Where the column has words of its own on the same line, the heading beside them is not its.
    const own = lowest[index];
    const beside = own && own !== wide && own.top <= wide.bottom && own.bottom >= wide.top;
    return beside === true ? null : wide;
  });
}

/** Whether a heading stands alone on its lines and over several columns, as the title of a page does. */
const isTitle = (block: Block, over: readonly (Block | null)[], all: readonly Block[]): boolean =>
  over.filter((one) => one === block).length > 1 &&
  all.every((other) => other === block || other.bottom < block.top || other.top > block.bottom);

/**
 * "QTD, YTD, ITD, QTD, YTD, ITD" under "Investor" and "Fund": where the lowest headings repeat in
 * as many turns as there are headings over them, each of those has one turn, wherever over its
 * columns it was set.
 */
function byTurns(
  blocks: readonly Block[],
  columns: readonly Place[],
  lowest: readonly (Block | null)[],
): Block[] | null {
  const size = columns.length / blocks.length;
  const texts = lowest.map((block) => (block === null || blocks.includes(block) ? '' : block.text));
  if (!isInTurns(texts, blocks.length)) return null;
  const owners = columns.flatMap((_column, index) => blocks[Math.floor(index / size)] ?? []);
  const near = blocks.every((block, turn) => {
    const [start, end] = [columns[turn * size], columns[(turn + 1) * size - 1]];
    return (
      start !== undefined &&
      end !== undefined &&
      overlap(block, { left: start.left, right: end.right }) > 0
    );
  });
  return near ? owners : null;
}

/** How far apart the columns stand, middle to middle. */
function pitchOf(columns: readonly Place[]): number {
  const [first] = columns;
  const last = columns[columns.length - 1];
  if (first === undefined || last === undefined || columns.length < 2) return 80;
  return Math.max((middle(last) - middle(first)) / (columns.length - 1), 1);
}

/** The lowest heading that stands over a column, and of two on one line the nearer. */
function directlyOver(
  blocks: readonly Block[],
  column: Place,
  pitch: number,
  isOver: IsOver,
): Block | null {
  const away = (block: Block): number => Math.abs(middle(block) - middle(column));
  const near = blocks.filter((block) => isOver(block, column) || away(block) < pitch * 0.35);
  return near.toSorted((a, b) => b.bottom - a.bottom || away(a) - away(b))[0] ?? null;
}

/** Above this many columns or headings a table is not laid out by trying every way. */
const MOST = 14;
/** What a column left without a heading costs, in distances between two columns. */
const WITHOUT = 0.25;

/**
 * Headings that stand once over a group of columns: every way of parting the columns into
 * neighbouring groups is tried, and the one whose headings stand nearest the middle of their
 * groups (or start where the groups start, as in a sheet) is taken. A column may be left without,
 * and one that stands under a single heading is not given to another for a better middle.
 */
function shareOut(
  blocks: readonly Block[],
  columns: readonly Place[],
  pitch: number,
): (Block | null)[] | null {
  if (blocks.length > columns.length || columns.length > MOST) return null;
  // Figures set to the right leave their cells half empty: a cell starts where the one before ends.
  const cells = columns.map((column, index) => columns[index - 1]?.right ?? column.right - pitch);
  const lone = columns.map((column) => {
    const [only, ...others] = blocks.filter((block) => overlap(block, column) > 0);
    const covers = only !== undefined && only.left <= column.left && only.right >= column.right;
    return covers && others.length === 0 ? only : null;
  });
  let best: { cost: number; owners: (Block | null)[] } | null = null;
  const owners: (Block | null)[] = columns.map(() => null);
  const place = (block: number, from: number, cost: number): void => {
    if (best !== null && cost >= best.cost) return;
    const heading = blocks[block];
    if (heading === undefined) {
      const left = (columns.length - from) * pitch * WITHOUT;
      if (best === null || cost + left < best.cost)
        best = { cost: cost + left, owners: [...owners] };
      return;
    }
    for (let first = from; first < columns.length; first += 1) {
      const skipped = (first - from) * pitch * WITHOUT;
      let taken = 0;
      for (let last = first; last < columns.length; last += 1) {
        if ((lone[last] ?? heading) !== heading) taken += pitch;
        const [start, end, cell] = [columns[first], columns[last], cells[first]];
        if (start === undefined || end === undefined || cell === undefined) continue;
        const level = Math.abs(heading.left - start.left) <= 1;
        const [figures, boxes] = [start.left, cell].map((from) =>
          Math.abs(middle(heading) - (from + end.right) / 2),
        );
        // Of two ways that fit as well, the one whose headings start with their groups is meant.
        const off = level ? 0 : Math.min(figures ?? pitch, boxes ?? pitch) + 1;
        if (off > pitch) continue;
        owners.fill(heading, first, last + 1);
        place(block + 1, last + 1, cost + skipped + taken + off);
        owners.fill(null, first, last + 1);
      }
    }
  };
  place(0, 0, 0);
  return (best as { owners: (Block | null)[] } | null)?.owners ?? null;
}
