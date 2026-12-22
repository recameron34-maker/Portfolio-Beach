import { amountAt, currencyAt } from './amounts.js';
import type { Amount } from './amounts.js';
import { pastBank } from './bank.js';
import { datesIn } from './dates.js';
import type { FoundDate } from './dates.js';
import type { Fact } from './facts.js';
import { NO_HEADING } from './headings.js';
import type { Label } from './labels.js';
import { runsOn } from './lines.js';
import type { LabelReader, Manner, ReadLine } from './lines.js';
import { shortened } from './quotes.js';
import type { Found } from './reading.js';
import { NO_SECTION } from './tables.js';
import type { Concept, Name } from './vocabulary.js';

/*
 * What a letter says in sentences. "Your portion of the call is $1,750,000. After this notice your
 * unfunded commitment will be $30,000,000": the words just before an amount, back to the amount
 * or the sentence before it, say what it is, whose, and whether this call is in it. The words
 * right behind it count only for the parts of a sum ("of which $200,000 for management fees").
 */

/** Running text joined over its lines. */
export interface Paragraph {
  page: number;
  text: string;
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
    if (goesOn && before !== undefined) {
      before.text = `${before.text} ${text}`;
      before.last = line.at;
    } else out.push({ page, text, first: line.at, last: line.at });
    last = line;
  }
  return out.map((one) => ({ ...one, text: one.text.replace(/\s+/g, ' ') }));
}

const OPENS = /^(?:re|ref|subject|dear|to|from|attn|attention)\b ?[:.]|^dear\b/i;
const CLOSES =
  /^(?:dear\b.*|(?:yours |very |best |kind |with )*(?:sincerely|faithfully|truly|regards|truly yours)),?$/i;

/** How much of the width of the text a line may leave open and still go on. */
const RAGGED = 0.1;

/** A line ends its paragraph when the first word of the next one would easily have fitted behind it. */
function endsHere(line: ReadLine, next: ReadLine, edge: number): boolean {
  const { text } = line.line;
  if (OPENS.test(next.line.text) || CLOSES.test(text)) return true;
  if (!/^["\u201c(]?\p{Lu}/u.test(next.line.text)) return false;
  if (runsOn(text, next.line.text)) return false;
  const [first, last] = [line.pieces[0], line.pieces.at(-1)];
  if (first === undefined || last === undefined) return true;
  const letter = (last.right - first.left) / Math.max(text.length, 1);
  const word = (next.line.text.split(' ')[0] ?? '').length + 1;
  return last.right + word * letter < edge - RAGGED * (edge - first.left);
}

/** Something in a text with the words that lead to it. */
interface Clause {
  /** From the end of the sentence or the figure before it, in small letters. */
  before: string;
  /** Of "5% of your commitment, or", all but what stands before it: whose it is, and not what. */
  share: string;
  /** Where those words start. */
  start: number;
  after: string;
  /** It goes on with the sentence the figure before it stood in. */
  goesOn: boolean;
}

/** A sentence ends at a point before a capital letter, unless the point ends a short form. */
const END = /[.;!?] (?=["\u201c(]?[A-Z])/g;
const SHORT = /(?:\b(?:l\.p|s\.a|u\.s|no|nos|inc|ltd|co|corp|mr|mrs|ms|dr|st|vs|approx)|\b[a-z])$/i;
/** "We are pleased to inform you that ...": what follows is not yet about you. */
const TELLING = /\b(?:inform|advise|notify|tell|remind|write to) you (?:that|of)\b/g;
/** Words further back than this say nothing of a figure. */
const REACH = 220;

function clauseAt(text: string, from: number, end: number, last: number): Clause {
  const edge = Math.max(last, from - REACH);
  const ends = [...text.slice(edge, from).matchAll(END)].filter(
    ({ index }) => !SHORT.test(text.slice(0, edge + index).slice(-12)),
  );
  const stop = ends[ends.length - 1];
  const start = stop === undefined ? edge : edge + stop.index + 2;
  return {
    before: text.slice(start, from).toLowerCase().replace(TELLING, ' '),
    share: '',
    start,
    after: text.slice(end, end + 90),
    goesOn: stop === undefined && last > 0 && edge === last,
  };
}

/** "6.25% of commitments, or $50,000,000": the figure is that share of them, given in money. */
const SAME_AS_SHARE =
  /^(?: of [^,;.()]{1,60})?,? ?\(?(?:or|i\.e\.?,?|that is,?|being|equal to|equivalent to|amounting to|which (?:is|equals|amounts to))\b[^,;.()]{0,30}$/i;

/** The words of a figure behind a percentage: those behind it, or those before it where the two are one. */
function clauseOf(
  text: string,
  { from, end }: { from: number; end: number },
  edge: number,
  percent: { from: number; end: number } | null,
): Clause {
  if (percent === null) return clauseAt(text, from, end, edge);
  const share = text.slice(percent.end, from);
  if (!SAME_AS_SHARE.test(share)) return clauseAt(text, from, end, percent.end);
  const { after } = clauseAt(text, from, end, edge);
  return { ...clauseAt(text, percent.from, end, edge), share: share.toLowerCase(), after };
}

/** What an amount in a sentence is. */
interface Meaning {
  concept: Concept;
  scope: Fact['scope'];
  call: Label['call'];
  span: Fact['span'];
}

const OURS =
  /\b(?:you|your|yours|please|the (?:investor|limited partner|undersigned)(?:'s|\u2019s)?)\b/;
const WHOLE =
  /\b(?:the (?:fund|partnership|general partner|company|vehicle)|aggregate|all (?:partners|investors|limited partners)|its (?:partners|investors)|total commitments|in total)\b/;
/** "$400,000 (4% of your commitment)" and "$10,000,000 from all partners": the words right behind it. */
const OURS_BEHIND =
  /^,? ?\(?(?:(?:or|being|representing|equal to|equivalent to|which (?:is|equals|represents)) )?(?:[\d.]{1,8} ?% )?(?:of|from|to|by) (?:you\b(?! and\b)|your [a-z]+(?: commitment)?)/i;
const WHOLE_BEHIND =
  /^,? ?(?:in (?:the )?aggregate |in total )?(?:of|from|to|by) (?:all|its|the) (?:of (?:its|the) )?(?:limited )?(?:partners|investors)\b/i;
const AFTER = /\b(?:after|following|including|will (?:be|have)|would (?:be|have)|as a result)\b/;
const BEFORE = /\b(?:before|prior to|excluding|immediately prior)\b/;
const OPEN = /\b(?:unfunded|undrawn|unpaid|uncalled|remaining)\b/;
const RECALL = /\b(?:recall(?:able|ed)?|recycl(?:ed|able)|reinvest(?:ed|ment)?)\b/;
const PAID_IN =
  /\b(?:have contributed|have funded|have paid in|contributions? to date|(?:cumulative|aggregate|total) (?:capital )?contributions?|called to date|contributed (?:capital )?to date)\b/;
const PAID_OUT =
  /\b(?:have received|have been distributed|distributions? to date|(?:cumulative|aggregate|total) distributions?|distributed to date)\b/;
const CALLED =
  /\b(?:call(?:s|ed|ing)?|draw(?:s|n|ing|down)?|contribut(?:e|es|ion|ions|ing)|wire|remit|fund|pay|payment|payable|due|portion|share|require[sd]?|request(?:s|ed|ing)?)\b/;
const PAID =
  /\b(?:distribut(?:e|es|ed|ion|ions|ing)|receive|proceeds|payment|payable|pay|paid|wired?|portion|share|amount)\b/;

/** Whose an amount is by the words before it, or by those right behind it, which are quoted then. */
function whoseOf({ before, share, after }: Clause): { scope: Fact['scope']; words: string } {
  const [ours, whole] = [OURS_BEHIND.exec(after)?.[0], WHOLE_BEHIND.exec(after)?.[0]];
  if (OURS.test(before + share)) return { scope: 'ours', words: '' };
  if (ours !== undefined) return { scope: 'ours', words: ours };
  if (WHOLE.test(before + share)) return { scope: 'fund', words: '' };
  return whole === undefined ? { scope: null, words: '' } : { scope: 'fund', words: whole };
}

/** What the words before an amount say it is. */
function meant(clause: Clause, last: Meaning | null, payment: boolean): Meaning | null {
  const { before, after, goesOn } = clause;
  const scope = whoseOf(clause).scope ?? (goesOn ? (last?.scope ?? null) : null);
  const call = AFTER.test(before) ? 'after' : BEFORE.test(before) ? 'before' : null;
  const as = (concept: Concept, span: Fact['span'] = null): Meaning => ({
    concept,
    scope,
    call,
    span,
  });
  const behind = after.slice(0, 60).toLowerCase().split(/[.;]/)[0] ?? '';
  if (RECALL.test(before) || (goesOn && RECALL.test(behind))) return as('recallable', 'to_date');
  // The nearest of the words counts: "your contribution of ... leaves an unfunded commitment of".
  const committed = [...before.matchAll(/\bcommitments?\b/g)].at(-1);
  if (committed !== undefined) {
    const tail = before.slice(committed.index + committed[0].length);
    const lead = before.slice(0, committed.index).split(/[,;]/).at(-1) ?? '';
    if (OPEN.test(lead)) return as('unfunded');
    if (!CALLED.test(tail)) return as('commitment');
  }
  // "... and after the contribution is paid will be ...": still of what the figure before was.
  if (goesOn && last?.concept === 'unfunded' && call !== null && !OURS.test(before))
    return { ...last, call };
  if (PAID_OUT.test(before)) return as('distributions', 'to_date');
  if (PAID_IN.test(before)) return as('contributions', 'to_date');
  return (payment ? PAID : CALLED).test(before) ? as('amount') : null;
}

/** What a part of the figure before it is for: "$200,000 for management fees", "$50,000 is income". */
const PART =
  /^ ?(?:is |are |as |of which |represents |representing |constitutes |relates to |relating to )*(?:for |to fund |in respect of |towards? |a |an |the )*(?=[A-Za-z])/;
const PART_END = /[^A-Za-z' -]| (?:and|for|from|in|that|which|to|will)\b/;

function partOf(after: string, label: LabelReader): { name: Name; end: number } | null {
  const lead = PART.exec(after)?.[0].length;
  if (lead === undefined) return null;
  const rest = after.slice(lead);
  const stop = PART_END.exec(rest)?.index ?? rest.length;
  const { name } = label(rest.slice(0, stop));
  return name === null || !PARTS.has(name.concept) ? null : { name, end: lead + stop };
}
const PARTS: ReadonlySet<Concept> = new Set<Concept>([
  'investments',
  'management_fees',
  'partnership_expenses',
  'fees_and_expenses',
  'return_of_capital',
  'realized_gain',
  'income',
  'withheld',
  'carried_interest',
  'other',
]);

/**
 * The words of a figure at `figure`, without the comma or the bracket that parts them from the
 * ones before, and never those that say where to pay.
 */
function quoted(text: string, start: number, figure: number, end: number): string {
  const words = text.slice(start, end);
  return shortened(words.slice(pastBank(words, figure - start)).replace(/^[\s,;:.)]+/, ''));
}

/** The amounts of a letter's sentences, as facts like those of its tables. */
export function proseFacts(
  lines: readonly ReadLine[],
  manner: Manner,
  { label, payment }: { label: LabelReader; payment: boolean },
): Fact[] {
  const facts: Fact[] = [];
  for (const paragraph of paragraphsOf(lines)) {
    const { text } = paragraph;
    const dates = datesIn(text, manner.order);
    let edge = 0;
    let last: Meaning | null = null;
    let percent: { from: number; end: number } | null = null;
    for (const { amount, from, end } of amountsIn(text, dates, manner)) {
      if (amount.kind !== 'plain') {
        percent = { from, end };
        continue;
      }
      const clause = clauseOf(text, { from, end }, edge, percent);
      percent = null;
      edge = end;
      const part = last === null ? null : partOf(clause.after, label);
      let read: Meaning | null;
      if (part === null) {
        read = meant(clause, last, payment);
        last = read ?? last;
      } else {
        read = { concept: part.name.concept, scope: last?.scope ?? null, call: null, span: null };
        edge = end + part.end;
      }
      if (read === null) continue;
      if (read.concept === 'recallable' && !RECALL.test(clause.before)) {
        const behind = RECALL.exec(clause.after.toLowerCase());
        edge = end + (behind === null ? 0 : behind.index + behind[0].length);
      }
      const until = Math.max(edge, end + whoseOf(clause).words.length);
      facts.push(
        factOf(read, amount, {
          found: { page: paragraph.page, quote: quoted(text, clause.start, from, until) },
          at: paragraph.first,
          dollar: manner.dollar,
          label: label(''),
        }),
      );
    }
  }
  return facts;
}

function factOf(
  { concept, scope, call, span }: Meaning,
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
    assumed: null,
    currency: amount.currency === '$' ? place.dollar : amount.currency,
    moment: null,
    span,
    months: null,
    prior: null,
    basis: null,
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
function amountsIn(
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

/** Words that lead to the day money moves: "due on or before", "will be wired on". */
const DUE =
  /\b(?:due|payable|paid|pay|payment|received?|funded|fund|wired?|remit(?:ted)?|contributed?|contribution|distribut(?:e|ed|ion)|credited|settle[sd]?|made|call(?:ed|ing)?)\b/;
const LEADS_TO_DAY =
  /(?:\b(?:on|by|before|than|about|around|until|is|be|of)|[:,)]|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day,?|\b(?:time|noon|a\.?m\.?|p\.?m\.?),?) ?(?:on |the )?$/;
const NOT_DUE =
  /\b(?:dated|agreement|as of|as at|ended|ending|closing (?:date|of)|since|inception|notice (?:is )?dated)\b/;

/** The day a letter says money is due or will be paid. */
export function dueInProse(
  lines: readonly ReadLine[],
  manner: Manner,
): { date: FoundDate; found: Found }[] {
  return paragraphsOf(lines).flatMap(({ text, page }) => {
    let edge = 0;
    return datesIn(text, manner.order).flatMap((date) => {
      const { before, start } = clauseAt(text, date.from, date.end, edge);
      edge = date.end;
      const near = before.slice(-120);
      const due = DUE.test(near) && LEADS_TO_DAY.test(near) && !NOT_DUE.test(near.slice(-40));
      if (!due || !date.exact) return [];
      return [{ date, found: { page, quote: quoted(text, start, date.from, date.end) } }];
    });
  });
}
