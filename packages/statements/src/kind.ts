import { isStrongAmount } from './amounts.js';
import { runsOn, SENTENCE } from './lines.js';
import type { Paper, PaperLine } from './paper.js';
import { besideTimes } from './title-times.js';
import { plainWords, together, withPlainQuotes } from './words.js';

/*
 * What kind of paper it is. Its title says so, and a title is a short line of its own at the top:
 * a phrase inside a sentence never decides, because letters mention calls they are not, and any
 * words can be written into the body of a document. A file may hold several papers one after the
 * other, a quarterly report with our own capital account statement behind it for one, so the
 * titles of all its pages are found, each with where it stands.
 */

export type TitleKind = 'capital_account' | 'capital_call' | 'distribution' | 'report';

export interface Title {
  kind: TitleKind;
  /** Its words as printed. */
  text: string;
  /** Where the phrase that decided starts and ends in those words. */
  phrase: { from: number; end: number };
  page: number;
  /** The line's place among the paper's lines. */
  at: number;
  /** It names a call and a distribution, set off against each other. */
  netted: boolean;
}

/** In this order: a line that names a notice and a report is the title of the notice. */
const PHRASES: readonly { kind: TitleKind; words: RegExp; own: RegExp }[] = [
  {
    kind: 'capital_call',
    words:
      /\bcapital call(?! account)\b|\b(?:notice|advice) of (?:an? |the )?(?:capital call|capital contribution|draw[- ]?down|contribution|funding)\b|\bdraw[- ]?down (?:notice\b|request\b|letter\b|no\b|number\b|#|\d)|\bcapital draw[- ]?down\b|\bcall for (?:capital|funds|funding)\b|\b(?:call|funding|contribution) (?:notice|request)\b|\brequest for capital(?: contributions?)?\b|\bcapital (?:demand|notice)\b/i,
    own: /\bnotice\b|\brequest\b|\bcapital call (?:no|number|#|letter|\d)/i,
  },
  {
    kind: 'distribution',
    words:
      /\bdistribution (?:notice|notification|advice|letter|statement|payment|no\b|number|#|\d)|\b(?:notice|advice) of (?:an? |the )?(?:(?:cash|capital|income|interim|final|special|partnership) )?distribution\b|\b(?:cash|capital|interim|special|partnership|fund|\d{1,3}(?:st|nd|rd|th)) distribution\b|\bdistribution of (?:sale )?proceeds\b|\bproceeds notice\b|\bnotice of proceeds\b|\b(?:dividend|repayment|redemption) notice\b|\b(?:return|refund) of (?:(?:excess|unused|uninvested) )?(?:capital|contributions)\b|^distribution$/i,
    own: /\bnotice\b|\badvice\b|\bdistribution (?:no|number|#|letter|\d)/i,
  },
  {
    kind: 'capital_account',
    words:
      /\bcapital (?:account )?statement\b|\bcapital accounts?\b|\bstatement of (?:the )?(?:(?:limited )?partners?'?s?'?|investors?'?s?'?|members?'?s?'?) accounts?\b|\bstatement of (?:(?:the )?(?:individual )?(?:(?:limited )?partners?'?s?'?|investors?'?s?'?|members?'?s?'?|shareholders?'?s?'?) )?capital(?: accounts?)?\b|\b(?:statement of changes in|schedule of) (?:the )?(?:individual )?(?:(?:limited )?partners?'?s?'?|investors?'?s?'?|members?'?s?'?) (?:capital|equity)\b|\bstatement of changes in net assets\b|\b(?:(?:limited )?partners?'?s?'?|investors?'?s?'?|members?'?s?'?) capital (?:account )?(?:summary|statement|report)\b|\b(?:investor|account|(?:limited )?partner|lp|member|shareholder|unitholder|holding|nav|net asset value) statement\b(?! (?:of|date|no|number|id)\b)|\bstatement of (?:account|holdings?|net asset value|investment)\b|\bpcaps?\b/i,
    own: /\bcapital (?:account )?statement\b|\bstatement of (?:the )?(?:individual )?(?:limited )?(?:partner'?s?|investor'?s?|member'?s?)? ?capital account\b|\b(?:investor|account|limited partner|lp) statement\b|\bstatement of account\b|\bpcaps?\b/i,
  },
  {
    kind: 'report',
    words:
      /\b(?:quarterly|annual|semi-?annual|half-?year(?:ly)?|interim|monthly) (?:(?:investor|financial|fund|performance|portfolio|company|partner|management|business|valuation|investment) )?(?:report|update|review|letter|financials|results|summary)\b|\b(?:fund|investor|investors'?|limited partner|lp|portfolio company|company|portfolio|performance|financial|monitoring|investment|management|trading|board|valuation) (?:report|update|review|letter|performance|summary|overview)\b|\b(?:report|letter) to (?:the |our )?(?:limited partners|investors|partners|shareholders|members)\b|\b(?:q[1-4]|[1-4]q|h[12]|[12]h|(?:first|second) half|(?:first|second|third|fourth) quarter)\b[\w ,'/-]{0,24}\b(?:report|update|review|letter|results|performance|financials|summary)\b|\b(?:schedule|summary|statement|list|overview) of (?:the )?(?:(?:portfolio|partnership|fund|current|active|unrealized|realized) ){0,2}(?:investments|holdings|companies)\b|\b(?:investment|portfolio) (?:schedule|holdings|investments|companies|valuations?)\b|\btrack record\b/i,
    own: /\b(?:report|letter|update|review)\b/i,
  },
];

/** How far down its first page a paper's title may reach, and how far down a later page. */
const TITLE_LINES = 25;
const LATER_LINES = 6;
/** A title with more words than this is a sentence, unless it is the subject of a letter. */
const TITLE_WORDS = 14;
const SUBJECT = /^(?:re|ref|reference|subject)\s?[:.]/i;

/** Every title of the paper, down its pages. */
export function titlesOf(paper: Paper): Title[] {
  const counts = new Map<number, number>();
  return paper.lines.flatMap((line, at) => {
    const place = (counts.get(line.page) ?? 0) + 1;
    counts.set(line.page, place);
    if (place > (line.page === 1 ? TITLE_LINES : LATER_LINES)) return [];
    return titleIn(line, at, paper.lines[at + 1]) ?? [];
  });
}

/** The lines further down a sheet that have its title again, as far as it says what the sheet is. */
export function repeatsOf({ lines }: Paper, title: Title): number[] {
  const words = ({ text, phrase }: Title): string =>
    plainWords(text.slice(0, phrase.end)).join(' ');
  const own = lines[title.at]?.cells[0];
  return lines.flatMap((line, at) => {
    if (at <= title.at || line.cells[0]?.left !== own?.left) return [];
    // "Capital call" beside an amount is the name of a figure.
    if (line.cells.some(({ text }) => isStrongAmount(text))) return [];
    const other = titleIn(line, at, lines[at + 1]);
    return other !== null && words(other) === words(title) ? [at] : [];
  });
}

/** What the name of a sheet or a file says it is: "PCAP_Q2_2026", "Capital call notice 7". */
export const kindInName = (name: string): TitleKind | null =>
  phraseIn(name.replace(/[_-]+/g, ' ').trim())?.kind ?? null;

function titleIn(line: PaperLine, at: number, next: PaperLine | undefined): Title | null {
  // "Capital account statement ........ 12" is a line of a list of contents.
  const last = line.cells[line.cells.length - 1]?.text ?? '';
  if (line.cells.length > 1 && /^\d{1,3}$/.test(last)) return null;
  for (const text of [...line.cells.map((cell) => cell.text), line.text]) {
    const read = isTitle(text) ? phraseIn(text) : null;
    if (read !== null) return { ...read, text, page: line.page, at };
  }
  // A title may break over two lines: "Statement of Partners'" over "Capital Account".
  const [only] = line.cells;
  const [under] = next?.cells ?? [];
  if (only === undefined || under === undefined || next?.page !== line.page) return null;
  if (line.cells.length + next.cells.length > 2) return null;
  if (![only, under].every((cell) => isTitle(cell.text) && isShort(cell.text))) return null;
  const text = together([only.text, under.text]);
  const read = phraseIn(text);
  const breaks =
    read !== null && read.phrase.from < only.text.length && read.phrase.end > only.text.length;
  return breaks ? { ...read, text, page: line.page, at } : null;
}

const isShort = (text: string): boolean => text.split(' ').length <= 6;

/** A title starts with a capital or a digit and does not end as a sentence does. */
function isTitle(text: string): boolean {
  if (SUBJECT.test(text)) return true;
  if (!/^["\u201c(]?[\p{Lu}\d]/u.test(text) || /[.;,:!?]$/.test(text.replace(/\bL\.P\.$/, '')))
    return false;
  const count = (words: string): number =>
    words.split(' ').filter((word) => /[\p{L}\d]/u.test(word)).length;
  const whole = joined(text);
  if (count(whole) <= TITLE_WORDS) return true;
  // The time it is of makes no sentence of a title: "... for the quarter ended September 30, 2026".
  const isSentence = SENTENCE.test(text) || runsOn(text, '');
  return !isSentence && count(besideTimes(whole, null).join(' ')) <= TITLE_WORDS;
}

/** "C A P I T A L  C A L L" set letter by letter, as the words it is. */
function joined(text: string): string {
  const letters = text.split(' ');
  const single = letters.filter((word) => word.length === 1).length;
  return single > 5 && single * 1.25 > letters.length ? letters.join('') : text;
}

const SPACED: readonly [TitleKind, RegExp][] = [
  ['capital_call', /capitalcall|drawdownnotice|callnotice/i],
  ['distribution', /distributionnotice|noticeofdistribution/i],
  [
    'capital_account',
    /capitalaccount|statementofaccount|investorstatement|partners?'?s?'?capital/i,
  ],
  ['report', /quarterly(?:report|update|review|letter)|(?:fund|investor|annual)report/i],
];

function phraseIn(printed: string): Pick<Title, 'kind' | 'phrase' | 'netted'> | null {
  const text = withPlainQuotes(printed);
  if (joined(text) !== text) {
    const spaced = SPACED.find(([, words]) => words.test(joined(text)));
    return spaced === undefined
      ? null
      : { kind: spaced[0], phrase: { from: 0, end: text.length }, netted: false };
  }
  const asked = text.replace(BACK, (words) => ' '.repeat(words.length));
  for (const { kind, words } of PHRASES) {
    const found = words.exec(kind === 'capital_call' ? asked : text);
    if (found === null) continue;
    const phrase = { from: found.index, end: found.index + found[0].length };
    const netted =
      (kind === 'capital_call' && (asked !== text || /\bdistribution\b/i.test(text))) ||
      (kind === 'distribution' && /\bcapital call\b|\bdraw[- ]?down\b/i.test(asked));
    return { kind, phrase, netted };
  }
  return null;
}
/** "Return of Capital Notice", "Refund of Excess Capital Call": money on its way to us, and no call. */
const BACK =
  /\b(?:return|refund) of (?:(?:excess|unused|uninvested) )?(?:capital|contributions)(?: (?:calls?|contributions?))?\b/i;

/** Whether some words are the title of a paper and nothing more: "Capital Account Statement". */
export function isBareTitle(text: string): boolean {
  const read = phraseIn(text);
  if (read === null) return false;
  const { from, end } = read.phrase;
  return plainWords(`${text.slice(0, from)} ${text.slice(end)}`).length === 0;
}

/** One paper of a file: its title and the pages it takes. */
export interface PaperPart {
  title: Title;
  from: number;
  to: number;
}

/**
 * The papers one after another in a file. A later page opens another paper only when its title is
 * one that no report has inside it: every fund's report has a page on its partners' capital, and
 * only a statement is titled "Capital account statement".
 */
export function partsOf(paper: Paper, titles: readonly Title[]): PaperPart[] {
  const first = mainTitle(titles);
  if (first === null) return [];
  const parts: PaperPart[] = [{ title: first, from: 1, to: paper.pages }];
  for (const title of titles) {
    const open = parts[parts.length - 1];
    if (open === undefined || title.page <= open.title.page || title.kind === open.title.kind)
      continue;
    if (!isOwn(title)) continue;
    open.to = title.page - 1;
    parts.push({ title, from: title.page, to: paper.pages });
  }
  return parts;
}

/**
 * The title of the file: one on its first page, or behind a letter or a cover one that no report
 * has inside it. A page headed "Quarterly report" may go on to say which of its papers it is.
 */
function mainTitle(titles: readonly Title[]): Title | null {
  const first = titles.find((title) => title.page === 1 || isOwn(title));
  if (first === undefined) return null;
  if (first.kind !== 'report') return first;
  const nearer = titles.find(
    ({ kind, page, at }) => kind !== 'report' && page === first.page && at - first.at <= NEAR,
  );
  return nearer ?? first;
}
const isOwn = ({ kind, text }: Title): boolean =>
  PHRASES.find((one) => one.kind === kind)?.own.test(withPlainQuotes(text)) === true;
/** How many lines below the head of a page its own title may stand. */
const NEAR = 6;
