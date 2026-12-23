/*
 * A label as it is compared. "Net increase/(decrease) in Partners' Capital" and "Net Increase in
 * partner's capital" are one name written twice, so a label is brought to plain words before it is
 * looked up: lower case, one spelling, singular, without marks and the small words between. The
 * written list of names goes through the same steps, so the two always meet.
 */

/** Small words that never tell two names apart. "To" and "from" do: money due to us is not due from us. */
const SMALL = new Set(['the', 'a', 'an', 'of', 'in', 'for', 'during', 'at', 'on', 'as', 'is']);

const SPELLINGS: Readonly<Record<string, string>> = {
  realised: 'realized',
  unrealised: 'unrealized',
  capitalised: 'capitalized',
  organisational: 'organizational',
  organisation: 'organization',
  equalisation: 'equalization',
  amortisation: 'amortization',
  normalised: 'normalized',
  yr: 'year',
  yrs: 'year',
  qtr: 'quarter',
  qtrly: 'quarterly',
  mgmt: 'management',
  mgt: 'management',
  mgmnt: 'management',
  contrib: 'contribution',
  contribs: 'contribution',
  contr: 'contribution',
  dist: 'distribution',
  dists: 'distribution',
  distr: 'distribution',
  distrib: 'distribution',
  distribs: 'distribution',
  exp: 'expense',
  exps: 'expense',
  cum: 'cumulative',
  beg: 'beginning',
  bal: 'balance',
  acct: 'account',
  amt: 'amount',
  adj: 'adjusted',
  incl: 'including',
  excl: 'excluding',
  pct: 'percent',
  percentage: 'percent',
  irrs: 'irr',
  ptrs: 'partner',
};

/** Words read as one, wherever the paper puts the space or the hyphen. */
const JOINED: readonly (readonly [RegExp, string])[] = [
  [/\bto[\s-]+date\b/g, 'todate'],
  [/\bb\/f(?:wd)?\b/g, 'bf'],
  [/\bc\/f(?:wd)?\b/g, 'cf'],
  [/\bpaid[\s-]+in\b/g, 'paidin'],
  [/\bdraw(n)?[\s-]+downs?\b/g, 'draw$1down'],
  [/\bpro[\s-]+forma\b|\bproforma\b|\bpf\b/g, 'proforma'],
  [/\bnon[\s-]+/g, 'non'],
  [/\bre[\s-]+callable\b/g, 'recallable'],
  [/\bun[\s-]+(funded|drawn|called|realized|realised)\b/g, 'un$1'],
  [/\bl\.?\s?p\.?(?=\W|$)/g, 'lp'],
  [/\bg\.?\s?p\.?(?=\W|$)/g, 'gp'],
  [/\bper\s+cent\b/g, 'percent'],
  [/\bf\/x\b/g, 'fx'],
  [/\bp\s+and\s+l\b/g, 'profit and loss'],
  [/\b(capital|amount) previously\b/g, 'previously $1'],
  [/\b(called|contributed|funded|drawn) previously\b/g, 'previously $1'],
  [/\bco[\s-]+invest/g, 'coinvest'],
];

/** A footnote reference in brackets, and "see note 4". "(s)" goes with them: "Contribution(s)". */
const REFERENCES = /[([]\s?\S{1,3}\s?[)\]]|\b(?:see )?note \d{1,2}\b/g;
const REFERENCE = /^[([]\s?(?:\d{1,2}|[a-z]|[ivx]{2,3})\s?[)\]]$|^(?:see )?note/;
/** "(A+B+C)": how the paper adds a line up, by its own letters. */
const FORMULA = /\([a-z](?: ?[-+/] ?[a-z]){1,5}\)/g;
/** The signs of a footnote: stars, daggers, section marks and raised figures. */
const MARKS = /[*\u2020\u2021\u00a7\u00b9\u00b2\u00b3\u2070\u2074-\u2079]/g;

const GAINS = new Set(['gain', 'income', 'profit', 'increase', 'appreciation', 'earning']);
const LOSSES = new Set(['loss', 'decrease', 'depreciation', 'expense', 'reduction', 'deficit']);

function singular(word: string): string {
  if (word.length <= 3 || /(?:ss|us|is)$/.test(word) || !word.endsWith('s')) return word;
  if (word.endsWith('sses')) return word.slice(0, -2);
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  return word.slice(0, -1);
}

/** "gain (loss)" and "(decrease)/increase" name one line that may go either way: the first word stands for both. */
function oneOfPair(words: readonly string[]): string[] {
  const out: string[] = [];
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at] ?? '';
    const linked = words[at + 1] === 'and' || words[at + 1] === 'or' ? 2 : 1;
    const next = words[at + linked] ?? '';
    if (GAINS.has(word) && LOSSES.has(next)) {
      out.push(word);
      at += linked;
    } else if (LOSSES.has(word) && word !== 'expense' && GAINS.has(next)) {
      out.push(next);
      at += linked;
    } else out.push(word);
  }
  return out;
}

/**
 * A text with every single quote as a keyboard types it. A word processor turns the one it opens a
 * word with, in "(EUR '000)" and "Q2 '26" too. One letter stands for one, so places stay.
 */
export const withPlainQuotes = (text: string): string =>
  text.replace(/[\u2018\u2019\u201b\u2032`\u00b4]/g, "'");

/** The plain words of a label, in order. */
export function plainWords(text: string): string[] {
  let out = withPlainQuotes(text)
    .replace(MARKS, ' ')
    .normalize('NFKD')
    .replace(/[\p{M}\u00ad]/gu, '')
    .toLowerCase()
    .replace(/'/g, '')
    .replace(REFERENCES, (part) => (REFERENCE.test(part) ? ' ' : part))
    .replace(FORMULA, ' ')
    .replace(/&/g, ' and ')
    .replace(/%/g, ' percent ')
    .replace(/^\s*#/, 'number ')
    .replace(/u\.\s?s\./g, 'us');
  for (const [pattern, whole] of JOINED) out = out.replace(pattern, whole);
  const words = out
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '')
    .map((word) => singular(SPELLINGS[word] ?? word))
    .filter((word) => !SMALL.has(word));
  // A number or a letter in front counts the lines ("1.", "b)", "iv."), and names nothing. The one
  // in "3 months ended" says how long the time is.
  while (
    words.length > 1 &&
    words[1] !== 'month' &&
    /^(?:\d{1,2}|[a-z]|i{2,3}|iv|vi{1,3}|ix)$/.test(words[0] ?? '')
  )
    words.shift();
  return oneOfPair(words);
}

/** What ends a line inside a word, "re-" over "maining": as it is typed, or set by the printer. */
const HYPHENS = ['-', '\u2010', '\u00ad'];
/** What has a hyphen wherever it stands. */
const HYPHENED =
  /^(?:paid-in|(?:follow|add)-ons?|(?:true|catch|start|set)-ups?|in-kind|pro-rata|year-(?:end|to)|(?:year-to|inception-to|to)-date|half-year(?:ly)?|semi-annual(?:ly)?|(?:short|long)-term|non-.+)$/i;

/**
 * The end of a line that goes on in the next one, as it is read before it: with a space, or with
 * neither space nor hyphen where the two stand in one word. `by` is what the page has there more.
 */
export function joint(above: string, below: string): { upTo: string; by: string } {
  const hyphen = HYPHENS.find((sign) => above.endsWith(sign));
  const rest = /^\p{L}+/u.exec(below)?.[0] ?? '';
  // "pre- and post-money": the word ends with its hyphen.
  if (hyphen === undefined || !/\p{L}.$/u.test(above) || /^(?:and|or|)$/.test(rest))
    return { upTo: `${above} `, by: '' };
  const word = above.slice(above.lastIndexOf(' ') + 1) + rest;
  const isOwn = hyphen === '-' && (/^\p{Lu}/u.test(rest) || HYPHENED.test(word));
  return isOwn ? { upTo: above, by: ' ' } : { upTo: above.slice(0, -1), by: `${hyphen} ` };
}

/** The lines of one text as it is read. */
export const together = ([first = '', ...more]: readonly string[]): string =>
  more.reduce((above, below) => joint(above, below).upTo + below, first);

/** Whether words go on from the line above: they start small, or with a bracket or a joining word. */
export const goesOn = (text: string): boolean =>
  /^(?:[a-z(&/]|And\b|Or\b|Of\b|From\b|In\b|To\b)/.test(text);
/** Whether words ask for the next line: "Fair value of", or "Adjusted" over "EBITDA". */
export const unfinished = (text: string): boolean =>
  /(?:[,/&(\u2010\u00ad-]|\b(?:and|or|of|on|in|from|to|for|the|adjusted|(?:un)?reali[sz]ed|remaining|carried|incentive|enterprise|management|partnership))$/i.test(
    text,
  );

/** Where the last of some words stands in a text, or -1. The expression has to be a global one. */
export const lastOf = (text: string, words: RegExp): number =>
  [...text.matchAll(words)].at(-1)?.index ?? -1;
