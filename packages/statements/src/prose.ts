import { amountAt, currencyAt } from './amounts.js';
import type { Amount } from './amounts.js';
import { pastBank, saysWhere } from './bank.js';
import { datesIn } from './dates.js';
import type { FoundDate } from './dates.js';
import { dueBehind, leadsToDue } from './due.js';
import type { Fact } from './facts.js';
import { NO_HEADING } from './headings.js';
import type { Label } from './labels.js';
import { runsOn } from './lines.js';
import type { Manner, ReadLine } from './lines.js';
import { COMMITTED, isPart, meaningOf } from './meaning.js';
import type { Around, Meaning, Reader } from './meaning.js';
import { shortened } from './quotes.js';
import type { Found } from './reading.js';
import { NO_SECTION } from './tables.js';
import type { Concept } from './vocabulary.js';
import { joint } from './words.js';

/*
 * What a letter says in sentences: its amounts, each with the words around it that `meaning.ts`
 * reads, and the day it says money moves.
 */

/** Running text joined over its lines, with a word that the end of a line parts put together again. */
export interface Paragraph {
  page: number;
  text: string;
  /** Where such words were parted, and what stands there on the page. */
  parted: { at: number; by: string }[];
  /** Where the lines are that it was joined from. */
  first: number;
  last: number;
}

/** The running text of a paper: lines of one piece that follow one another. */
export function paragraphsOf(lines: readonly ReadLine[]): Paragraph[] {
  const running = lines.filter((line) => line.prose || line.pieces.length === 1);
  const edges = new Map<number, number>();
  for (const { line, pieces } of running)
    edges.set(line.page, Math.max(edges.get(line.page) ?? 0, pieces.at(-1)?.right ?? 0));
  const out: Paragraph[] = [];
  let last: ReadLine | null = null;
  for (const line of running) {
    const { page, text } = line.line;
    const before = out[out.length - 1];
    const goesOn =
      last !== null &&
      last.at === line.at - 1 &&
      before?.page === page &&
      !endsHere(last, line, edges.get(page) ?? 0);
    const own = text.replace(/\s+/g, ' ');
    if (goesOn && before !== undefined) {
      const { upTo, by } = joint(before.text, own);
      if (by !== '') before.parted.push({ at: upTo.length, by });
      before.text = upTo + own;
      before.last = line.at;
    } else out.push({ page, text: own, parted: [], first: line.at, last: line.at });
    last = line;
  }
  return out;
}

/** A piece of a paragraph as its page has it: what is quoted is found again there. */
export const printed = ({ text, parted }: Paragraph, from: number, end: number): string =>
  parted
    .filter(({ at }) => at > from && at < end)
    .reduceRight(
      (words, { at, by }) => words.slice(0, at - from) + by + words.slice(at - from),
      text.slice(from, end),
    );

/** A line at the head of a letter: what it is about, whom it is to, when it was written. */
const OPENS =
  /^(?:re|ref)\b ?[:.]|^(?:reference|subject|to|from|cc|via|date|attn|attention|investor|limited partner|partner|fund|partnership)\b ?:|^dear\b/i;
const CLOSES =
  /^(?:dear\b.*|(?:yours |very |best |kind |with )*(?:sincerely|faithfully|truly|regards|truly yours)),?$/i;

/** How much of the width of the text a line may leave open and still go on. */
const RAGGED = 0.1;

/** A line ends its paragraph when the first word of the next one would easily have fitted behind it. */
function endsHere(line: ReadLine, next: ReadLine, edge: number): boolean {
  const { text } = line.line;
  if (OPENS.test(next.line.text) || CLOSES.test(text)) return true;
  if (runsOn(text, next.line.text)) return false;
  // "To: Sample Beach Co-Invest I, L.P." says nothing of the figure that opens the line under it.
  if (OPENS.test(text) && !/^["\u201c(]?\p{Ll}/u.test(next.line.text)) return true;
  if (!/^["\u201c(]?\p{Lu}/u.test(next.line.text)) return false;
  const [first, last] = [line.pieces[0], line.pieces.at(-1)];
  if (first === undefined || last === undefined) return true;
  const letter = (last.right - first.left) / Math.max(text.length, 1);
  const word = (next.line.text.split(' ')[0] ?? '').length + 1;
  return last.right + word * letter < edge - RAGGED * (edge - first.left);
}

/** A sentence ends at a point before a capital letter, unless the point ends a short form. */
const END = /[.;!?] (?=["\u201c(]?[A-Z])/g;
const SHORT = /(?:\b(?:l\.p|s\.a|u\.s|no|nos|inc|ltd|co|corp|mr|mrs|ms|dr|st|vs|approx)|\b[a-z])$/i;
/** Where the sentences of a text start. */
export const startsOf = (text: string): number[] => [
  0,
  ...[...text.matchAll(END)].flatMap(({ index }) =>
    SHORT.test(text.slice(Math.max(index - 12, 0), index)) ? [] : [index + 2],
  ),
];
/** Words further back than this say nothing of a figure. */
const REACH = 220;

/** A text in small letters, each of them where it stands in the text. */
const small = (text: string): string => text.replace(/\u0130/g, 'I').toLowerCase();

/** "6.25% of commitments, or $50,000,000": the figure is that share of them, given in money. */
const SAME_AS_SHARE =
  /^(?: of [^,;.()]{1,60})?(?: \(|,? ?\(?(?:i\.e\.?,? |namely |(?:or|that is|being|equal to|equivalent to|amounting to|which (?:in your case )?(?:is|equals|amounts to|comes to))\b)[^;.()]{0,30})$/;
/** "Your 5.0% share of this comes to $1,000,000": the number stands inside the words that count. */
const OWN_PERCENT =
  /^ (?:(?:pro rata|proportionate) )?(?:share|portion|part|allocation|interest)\b/;
/** "$15,500,000 of your $25,000,000 commitment will have been called": the end is said of the first. */
const OF_COMMITMENT = /^ (?:of|out of) (?:your|the|its)(?: (?:total|capital|aggregate))* $/;

interface Place {
  from: number;
  end: number;
}
/** An amount with the words around it and where they stand. */
interface Clause {
  around: Around;
  /** Where the words before it start. */
  start: number;
  /** Where in the text a number of the letters behind it end. */
  until: (letters: number) => number;
  /** It is a part of the commitment printed next, whose words speak of both. */
  ofNext: boolean;
}

function clauseOf(
  text: string,
  { from, end }: Place,
  {
    starts,
    edge,
    percent,
    next,
  }: { starts: readonly number[]; edge: number; percent: Place | null; next: readonly Place[] },
): Clause {
  const sentence = starts.findLast((start) => start <= from) ?? 0;
  const limit = (starts.find((start) => start > from) ?? text.length + 2) - 2;
  const goesOn = edge > sentence && from - edge <= REACH;
  const share = percent === null ? '' : text.slice(percent.end, from);
  // Behind a percentage the words start anew, unless the two are one: then those before both count.
  const isSame = share !== '' && SAME_AS_SHARE.test(share);
  const isOwn = !isSame && OWN_PERCENT.test(share);
  const start = Math.max(sentence, edge, from - REACH, isSame || isOwn ? 0 : (percent?.end ?? 0));
  const lead = text.slice(start, isSame || isOwn ? (percent?.from ?? from) : from);
  const [one, two] = next;
  const gap = text.slice(end, Math.min(one?.from ?? limit, limit));
  const rest = one === undefined ? '' : text.slice(one.end, Math.min(two?.from ?? limit, limit));
  const ofNext = OF_COMMITMENT.test(gap) && COMMITTED.test(rest);
  const near = ofNext ? gap.trimEnd() : gap;
  const skipped = ofNext ? (one?.end ?? end) - end - near.length : 0;
  return {
    around: {
      before: isOwn ? lead + share.trimStart() : lead,
      share: isSame ? share : '',
      behind: ofNext ? near + rest : near,
      goesOn,
      leads: one !== undefined && one.from < limit,
    },
    start,
    until: (letters) => end + letters + (letters > near.length ? skipped : 0),
    ofNext,
  };
}

/**
 * The words of a figure and as many behind it as say what it is, without the comma or the bracket
 * that parts them from the ones before, and never those that say where to pay.
 */
function quoted(paragraph: Paragraph, start: number, { from, end }: Place, until: number): string {
  const { text } = paragraph;
  const last = saysWhere(text.slice(end, until)) ? end : until;
  const first = start + pastBank(text.slice(start, last), from - start);
  return shortened(printed(paragraph, first, last).replace(/^[\s,;:.)]+/, ''));
}

/** The amounts of a letter's sentences, as facts like those of its tables. */
export function proseFacts(
  lines: readonly ReadLine[],
  manner: Manner,
  { label, payment, investor = null }: Pick<Reader, 'label' | 'payment'> & Partial<Reader>,
): Fact[] {
  const reader = { label, payment, investor: investor === null ? null : small(investor) };
  const facts: Fact[] = [];
  for (const paragraph of paragraphsOf(lines)) {
    const { text, page, first } = paragraph;
    const said = amountsIn(text, datesIn(text, manner.order), manner);
    const [words, starts] = [small(text), startsOf(text)];
    let edge = 0;
    let beside: Meaning | null = null;
    let last: Meaning | null = null;
    let given = false;
    let percent: Place | null = null;
    said.forEach((one, index) => {
      if (one.amount.kind !== 'plain') {
        percent = one;
        return;
      }
      const next = said.slice(index + 1).filter(({ amount }) => amount.kind === 'plain');
      const clause = clauseOf(words, one, { starts, edge, percent, next });
      const read = meaningOf(clause.around, { beside, last, given }, reader);
      percent = null;
      edge = clause.ofNext ? one.end : clause.until(read.used);
      beside = read;
      if (!isPart(read)) last = read;
      const { concept } = read;
      given ||= concept === 'amount' && read.scope === 'ours';
      if (concept === null) return;
      const quote = quoted(paragraph, clause.start, one, clause.until(read.quoted));
      facts.push(
        factOf({ ...read, concept }, one.amount, {
          found: { page, quote },
          at: first,
          dollar: manner.dollar,
          label: label(''),
        }),
      );
    });
  }
  return facts;
}

function factOf(
  { concept, scope, call, span }: Meaning & { concept: Concept },
  amount: Amount,
  place: { found: Found; at: number; dollar: string; label: Label },
): Fact {
  return {
    name: { concept, loss: false, bare: false },
    under: null,
    across: false,
    value: amount.value,
    kind: 'plain',
    places: amount.places,
    scale: amount.scale ?? 'ones',
    // A sentence prints an amount in full or with its unit, whatever a table is printed in.
    ownUnit: true,
    assumed: null,
    currency: amount.currency === '$' ? place.dollar : amount.currency,
    moment: null,
    span,
    months: null,
    prior: null,
    ownYear: null,
    basis: null,
    aside: null,
    scope,
    fees: null,
    account: null,
    total: false,
    single: false,
    label: {
      ...place.label,
      text: place.found.quote,
      call,
      scope: scope === 'ours' ? 'ours' : null,
    },
    heading: NO_HEADING,
    section: NO_SECTION,
    table: -1,
    row: 0,
    column: 0,
    at: place.at,
    found: place.found,
  };
}

/** The amounts a text names with their currency, and the percentages, left to right. */
export function amountsIn(
  text: string,
  dates: readonly FoundDate[],
  { mark }: Manner,
): { amount: Amount; from: number; end: number }[] {
  const out: { amount: Amount; from: number; end: number }[] = [];
  let at = 0;
  while (at < text.length) {
    const date = dates.find(({ from, end }) => at >= from && at < end);
    if (date !== undefined) {
      at = date.end;
      continue;
    }
    const starts = currencyAt(text, at) !== null || (isDigit(text[at]) && !isWord(text[at - 1]));
    const found = starts ? amountAt(text, at, mark) : null;
    if (found === null) {
      at += 1;
      continue;
    }
    const { amount, end } = found;
    if (amount.currency !== null || amount.kind === 'percent') out.push({ amount, from: at, end });
    at = Math.max(end, at + 1);
  }
  return out;
}
const isDigit = (char: string | undefined): boolean => char !== undefined && /\d/.test(char);
const isWord = (char: string | undefined): boolean => char !== undefined && /[\w.,-]/.test(char);

/** Between two days that the same money is due on, and what ends the second. */
const NEXT_DAY = /^,? and (?:(?:on|by) )?$/;
const ENDS = /^ ?(?:[.;,)]|$)/;

/** The day a letter says money is due or will be paid. */
export function dueInProse(
  lines: readonly ReadLine[],
  manner: Manner,
): { date: FoundDate; found: Found }[] {
  return paragraphsOf(lines).flatMap((paragraph) => {
    const { text, page } = paragraph;
    const [words, starts, dates] = [small(text), startsOf(text), datesIn(text, manner.order)];
    let edge = 0;
    let isDue = false;
    return dates.flatMap((date, index) => {
      const sentence = starts.findLast((start) => start <= date.from) ?? 0;
      const limit = starts.find((start) => start > date.from) ?? text.length;
      const start = Math.max(sentence, edge, date.from - REACH);
      edge = date.end;
      const [wasDue, before] = [isDue, words.slice(start, date.from)];
      isDue = false;
      if (!date.exact) return [];
      const behind = words.slice(date.end, Math.min(limit, dates[index + 1]?.from ?? limit));
      // "On October 15, 2026 and on November 16, 2026": the money comes in parts.
      const isNext = wasDue && NEXT_DAY.test(before) && ENDS.test(behind);
      const more = isNext || leadsToDue(before) ? 0 : dueBehind(before, behind);
      if (more === null) return [];
      isDue = true;
      return [{ date, found: { page, quote: quoted(paragraph, start, date, date.end + more) } }];
    });
  });
}
