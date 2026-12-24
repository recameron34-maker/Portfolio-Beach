import type { Amount } from './amounts.js';
import { datesIn } from './dates.js';
import type { Manner, ReadLine } from './lines.js';
import { amountsIn, paragraphsOf, printed, startsOf } from './prose.js';
import type { Paragraph } from './prose.js';
import { shortened } from './quotes.js';
import type { Found } from './reading.js';

/*
 * A letter that says for each of our vehicles what it pays: "Please wire $500,000 for Sample
 * Beach Co-Invest I, L.P. and $300,000 for Sample Beach Co-Invest II, L.P.". Where amounts and
 * names take turns in a sentence each belongs to the one beside it. Where they do not, nothing
 * is said of any.
 */

/** What a sentence gives one account. */
export interface SaidOf {
  name: string;
  amount: Amount;
  found: Found;
  /** The line its paragraph starts on. */
  at: number;
}

interface Span {
  from: number;
  end: number;
}
type Said = Span & ({ amount: Amount } | { name: string });

/** The accounts the sentences of a paper give an amount each, leaving out the names in `others`. */
export function accountsInSentences(
  lines: readonly ReadLine[],
  manner: Manner,
  isOther: (name: string) => boolean,
): SaidOf[] {
  return paragraphsOf(lines).flatMap((paragraph) => {
    const { text } = paragraph;
    const amounts = amountsIn(text, datesIn(text, manner.order), manner).filter(
      ({ amount }) => amount.kind === 'plain' && amount.value !== null,
    );
    const names = vehiclesIn(text).filter(({ name }) => !isOther(name));
    if (amounts.length === 0 || names.length === 0) return [];
    const starts = startsOf(text);
    return starts.flatMap((from, index) => {
      const end = starts[index + 1] ?? text.length;
      const within = (one: Span): boolean => one.from >= from && one.from < end;
      const said: Said[] = [...amounts.filter(within), ...names.filter(within)];
      return pairsIn(said.sort((a, b) => a.from - b.from)).map((pair) => saidOf(paragraph, pair));
    });
  });
}

/** An amount and a name beside it, in turns from the first to the last of a sentence. */
function pairsIn(said: readonly Said[]): (Span & { name: string; amount: Amount })[] {
  if (said.length % 2 !== 0) return [];
  const pairs = said.flatMap((one, index) => {
    const next = said[index + 1];
    if (index % 2 !== 0 || next === undefined) return [];
    const span = { from: one.from, end: next.end };
    if ('amount' in one) return 'name' in next ? [{ ...span, ...next, ...one, ...span }] : [];
    return 'amount' in next ? [{ ...span, ...one, ...next, ...span }] : [];
  });
  const isFirst = said[0] !== undefined && 'amount' in said[0];
  const inTurns = said.every((one, index) => 'amount' in one === ((index % 2 === 0) === isFirst));
  return pairs.length * 2 === said.length && inTurns ? pairs : [];
}

const saidOf = (
  paragraph: Paragraph,
  { from, end, name, amount }: Span & { name: string; amount: Amount },
): SaidOf => ({
  name,
  amount,
  found: {
    page: paragraph.page,
    quote: shortened(printed(paragraph, from, end)).replace(/[,;:]$/, ''),
  },
  at: paragraph.first,
});

/** The vehicles a text names in full: words with a capital in front, up to "L.P." or "Fund II". */
export function vehiclesIn(text: string): (Span & { name: string })[] {
  const out: (Span & { name: string })[] = [];
  let run: Span[] = [];
  const close = (): void => {
    const named = nameOf(text, run);
    if (named !== null) out.push(named);
    run = [];
  };
  for (const { index, 0: word } of text.matchAll(/\S+/g)) {
    const here = { from: index, end: index + word.length };
    const isJoined = JOINS.has(word.toLowerCase());
    if (!isJoined && !/^["\u201c(]?[\p{Lu}\d&]/u.test(word)) {
      close();
      continue;
    }
    // "..., L.P. and Sample Beach Co-Invest II, L.P.": a name that has ended is followed by the next.
    const before = run.at(-1);
    const hasEnded = before !== undefined && isForm(text.slice(before.from, before.end), word);
    if (hasEnded && !FORM.test(word)) close();
    if (run.length > 0 || !isJoined) run.push(here);
    // "St." and "L.P." go on; any other word with a stop behind it ends its sentence.
    if (/[;:]$/.test(word) || (word.length > 4 && word.endsWith('.') && !FORM.test(word))) close();
  }
  close();
  return out;
}

const JOINS = new Set(['of', 'and', 'the', '&', 'for', '-']);
const FORM =
  /^\(?(?:l\.?p\.?|l\.?l\.?c\.?|l\.?l\.?p\.?|ltd\.?|limited|s\.?c\.?sp\.?|s\.?c\.?a\.?)[),.;:]*$/i;
/** "Limited" ends a name, and not in "All Limited Partners". */
const isForm = (word: string, next: string): boolean =>
  FORM.test(word) && !(/^limited$/i.test(word) && /^partners?\b/i.test(next));
/** What a vehicle that invests is called at the end, where no "L.P." follows. */
const KIND = /^(?:funds?|trust|partners|co-invest(?:ment)?|vehicle|foundation)[),.;:]*$/i;
const NUMBER = /^(?:[ivx]{1,5}|\d{1,2})[),.;:]*$/i;
/** Words that start a sentence and are no part of the name behind them. */
const LEADS = /^(?:the|from|for|to|by|in|on|of|and|accordingly|please|your|our|each|both)$/i;

/** The name in a run of words with capitals, from its first word to the last that may end one. */
function nameOf(text: string, run: readonly Span[]): (Span & { name: string }) | null {
  const words = run.map(({ from, end }) => text.slice(from, end));
  const last = words.findLastIndex((word, index) => {
    const [before = '', next = ''] = [words[index - 1], words[index + 1]];
    return isForm(word, next) || KIND.test(word) || (NUMBER.test(word) && KIND.test(before));
  });
  const first = words.findIndex((word) => !LEADS.test(word));
  const [start, end] = [run[first], run[last]];
  // One word is no name of a vehicle: "Partners", "Fund".
  if (start === undefined || end === undefined || last - first < 1) return null;
  const said = trimmed(text.slice(start.from, end.end));
  // The stop behind "L.P." belongs to it, and the one behind "Fund II" ends the sentence.
  const name = /\.[a-z]$/i.test(said) ? `${said}.` : said;
  return { from: start.from, end: end.end, name };
}

const MARKS = '"\u201c\u201d(),.;:';
/** A name without the marks around it. */
function trimmed(text: string): string {
  let [from, end] = [0, text.length];
  while (from < end && MARKS.includes(text.charAt(from))) from += 1;
  while (end > from && MARKS.includes(text.charAt(end - 1))) end -= 1;
  return text.slice(from, end);
}
