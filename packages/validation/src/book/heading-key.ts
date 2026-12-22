import { foldAccents } from '../linking.js';

/*
 * One form for one meaning (decision 0041, D7): what "Capital called", "Called capital" and
 * "CAPITAL-CALLED" share, so that the written lists hold each heading once.
 */

/** Phrases that mean one thing, made one word before a heading is cut into words. Order matters. */
const PHRASES: readonly (readonly [RegExp, string])[] = [
  [/\b(?:last|trailing|rolling) (?:twelve|12) months?\b|\bttm\b|\b[lt]12m\b/g, 'ltm'],
  [/\byear to date\b/g, 'ytd'],
  [/\b(?:in|for|during) (?:the )?(?:period|quarter|qtr)\b/g, 'inperiod'],
  [/\b(?:this|current) (?:period|quarter|qtr)\b|\bquarter to date\b|\bqtd\b/g, 'inperiod'],
  [/\b(?:since inception|inception to date|life to date|to date|itd)\b/g, 'todate'],
  // "Ltd" behind a name is a company; before a figure it is short for "life to date".
  [
    /\bltd (?=(?:net |gross )?(?:irr|contrib|distrib|capital|calls?\b|paid|called|funded))/g,
    'todate ',
  ],
  [/\b(?:beginning|start) of (?:the )?(?:period|quarter|qtr|year|month)\b/g, 'begin'],
  [/\bend of (?:the )?(?:period|quarter|qtr|year|month)\b/g, 'end'],
  [/\bperiod from\b/g, 'period begin'],
  [/\bperiod to\b(?! date)/g, 'period end'],
  [/\bdr[ao]wn? ?downs?\b/g, 'drawdown'],
  [/\bcap(?:ital)? calls?\b/g, 'capital call'],
  [/\bcap acct\b/g, 'capital account'],
  [/\bpro ?forma\b/g, 'pf'],
  [/\bus gaap\b/g, 'gaap'],
  [/\bp and l\b|\bpnl\b/g, 'profit loss'],
  [/\bb s (?=cash)/g, 'balance sheet '],
  [/\bport co\b/g, 'portco'],
  [/\bpaid in\b/g, 'paidin'],
  // What moved in kind beside the cash is all that moved.
  [/\bcash (?:and )?non ?cash (?=flows?\b)/g, 'cash '],
  [/\bcash (?:and )?non ?cash\b/g, ' '],
  [/\bcash in\b/g, 'cashin'],
  [/\bcash out\b/g, 'cashout'],
  [/\bas (?:of|at)\b/g, 'asof'],
  [/\bco ?invest(?:ments?)?\b/g, 'coinvest'],
  [/\be ?mails?\b/g, 'email'],
  [/\bhard ?caps?\b/g, 'hardcap'],
  [/\bnet asset values?\b/g, 'nav'],
  [/\bfair market values?\b/g, 'fmv'],
  [/\bgeneral partners?\b/g, 'gp'],
  [/\blimited partners?\b/g, 'lp'],
  [/\balso known as\b/g, 'aka'],
  [/\brec d\b/g, 'received'],
];

/** Short forms, and forms of one word, by the word the lists below are written with. */
const SAME_WORD: Readonly<Record<string, string>> = {
  acct: 'account',
  acq: 'acquisition',
  addl: 'additional',
  adj: 'adjusted',
  amt: 'amount',
  bal: 'balance',
  beg: 'begin',
  beginning: 'begin',
  bop: 'begin',
  boq: 'begin',
  boy: 'begin',
  ccy: 'currency',
  close: 'closing',
  closed: 'closing',
  co: 'company',
  commit: 'commitment',
  contrib: 'contribution',
  cum: 'cumulative',
  cvs: 'cv',
  desc: 'description',
  dist: 'distribution',
  distrib: 'distribution',
  dt: 'date',
  ended: 'end',
  ending: 'end',
  eop: 'end',
  eoq: 'end',
  eoy: 'end',
  est: 'estimated',
  geo: 'geography',
  gps: 'gp',
  datum: 'date',
  fonds: 'fund',
  hq: 'headquarter',
  inv: 'investment',
  invt: 'investment',
  lps: 'lp',
  mgmt: 'management',
  mgr: 'manager',
  mkt: 'market',
  mult: 'multiple',
  no: 'number',
  nr: 'number',
  num: 'number',
  orig: 'original',
  pct: 'percent',
  percentage: 'percent',
  pmt: 'payment',
  portco: 'company',
  prev: 'previous',
  qtr: 'quarter',
  rcvd: 'received',
  recd: 'received',
  rev: 'revenue',
  rlzd: 'realized',
  settle: 'settlement',
  settled: 'settlement',
  tran: 'transaction',
  trans: 'transaction',
  txn: 'transaction',
  unreal: 'unrealized',
  unrlzd: 'unrealized',
  val: 'value',
  vint: 'vintage',
  yr: 'year',
};

/** Words that carry nothing between two others. One that stands alone is kept: "From", "To". */
export const FILLER = new Set(
  'of the a an and to in for per by on at with or from is vs versus'.split(' '),
);

/** A word without its plural and with one spelling for -ise and -ize. */
function stem(word: string): string {
  const same = Object.hasOwn(SAME_WORD, word) ? SAME_WORD[word] : undefined;
  if (same !== undefined) return same;
  let plain = word;
  if (plain.length > 4 && plain.endsWith('ies')) plain = `${plain.slice(0, -3)}y`;
  else if (plain.length > 3 && plain.endsWith('s') && !/(?:ss|us|is)$/.test(plain))
    plain = plain.slice(0, -1);
  if (plain.length > 6) plain = plain.replace(/is(e|ed|ing|ation)$/, 'iz$1');
  return Object.hasOwn(SAME_WORD, plain) ? (SAME_WORD[plain] ?? plain) : plain;
}

/** A heading's words, folded and cut, in the order they stand. */
export function wordsOf(text: string): string[] {
  let plain = foldAccents(text)
    .replace(/%/g, ' percent ')
    .replace(/#/g, ' number ')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{Nd}]+/gu, ' ')
    .trim();
  for (const [phrase, word] of PHRASES) plain = plain.replace(phrase, word);
  const words = plain.split(' ').filter((word) => word !== '');
  const kept = words.filter((word) => !FILLER.has(word));
  return (kept.length > 0 ? kept : words).map(stem);
}

/** Some words in the one order every heading of them has. */
export const keyOf = (words: readonly string[]): string => [...new Set(words)].sort().join(' ');

/**
 * The form every way of writing one heading shares: no case, accents, plurals or small words, and
 * the words in one order, so "Capital called", "Called capital" and "CAPITAL-CALLED" are one.
 */
export const headingKey = (text: string): string => keyOf(wordsOf(text));

/** The first word of a name, which a sponsor shares with its funds. */
export const firstWord = (name: string): string => headingKey(name.split(/[\s,]+/)[0] ?? '');
