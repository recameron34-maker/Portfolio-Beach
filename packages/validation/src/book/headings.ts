import type { BookKind, BookParty } from '@pb/contracts';
import { editDistance, foldAccents } from '../linking.js';
import { currencyNamed } from './currencies.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import { dateParts, unitNamed } from './values.js';
import type { DateParts, Unit } from './values.js';

/*
 * The words people put over a column, by kind and field (decision 0041, D7). A heading is first
 * taken apart: its unit, its currency, a percent sign, a period and words such as "prior" say
 * how to read the column, and what is left says what the column is. That is then looked up in a
 * written list and nowhere else. A word may stand under two fields of one kind: "Fund" over a
 * list of holdings is our own vehicle, unless another column already is.
 */

/* ---- One form for one meaning ---- */

/** Phrases that mean one thing, made one word before a heading is cut into words. Order matters. */
const PHRASES: readonly (readonly [RegExp, string])[] = [
  [/\b(?:last|trailing) (?:twelve|12) months\b|\bttm\b/g, 'ltm'],
  [/\byear to date\b/g, 'ytd'],
  [/\b(?:in|for|during) (?:the )?(?:period|quarter|qtr)\b/g, 'inperiod'],
  [/\b(?:this|current) (?:period|quarter|qtr)\b|\bquarter to date\b|\bqtd\b/g, 'inperiod'],
  [/\b(?:since inception|inception to date|life to date|to date|itd)\b/g, 'todate'],
  [/\bpaid in\b/g, 'paidin'],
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
  adj: 'adjusted',
  amt: 'amount',
  beg: 'begin',
  beginning: 'begin',
  bop: 'begin',
  ccy: 'currency',
  close: 'closing',
  closed: 'closing',
  co: 'company',
  contrib: 'contribution',
  cum: 'cumulative',
  cvs: 'cv',
  desc: 'description',
  dist: 'distribution',
  dt: 'date',
  ended: 'end',
  ending: 'end',
  eop: 'end',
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
  portco: 'company',
  prev: 'previous',
  qtr: 'quarter',
  rcvd: 'received',
  recd: 'received',
  rev: 'revenue',
  tran: 'transaction',
  trans: 'transaction',
  txn: 'transaction',
  val: 'value',
  yr: 'year',
};

/** Words that carry nothing between two others. One that stands alone is kept: "From", "To". */
const FILLER = new Set(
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
function wordsOf(text: string): string[] {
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

const keyOf = (words: readonly string[]): string => [...new Set(words)].sort().join(' ');

/**
 * The form every way of writing one heading shares: no case, accents, plurals or small words, and
 * the words in one order, so "Capital called", "Called capital" and "CAPITAL-CALLED" are one.
 */
export const headingKey = (text: string): string => keyOf(wordsOf(text));

/** The first word of a name, which a sponsor shares with its funds. */
export const firstWord = (name: string): string => headingKey(name.split(/[\s,]+/)[0] ?? '');

/* ---- What a heading says beside what it names ---- */

/** Why a column of a known figure is still not the figure on record. */
export type HeadingFlag = 'earlier' | 'change' | 'entry' | 'forecast' | 'part year' | 'local';

export interface Heading {
  /** The heading on one line, as the file writes it. */
  text: string;
  /** Every word of it, in the shared form. */
  key: string;
  /** Without its unit, currency, percent sign, period and flags. */
  core: string;
  /** The unit it states; null when it states none. */
  unit: Unit | null;
  /** The currency it names, as `currencyNamed` gives it. */
  currency: string | null;
  percent: boolean;
  multiple: boolean;
  /** The day, or the last day of the period, it names. */
  period: string | null;
  flags: ReadonlySet<HeadingFlag>;
  /** Of a heading two rows deep: what it is without the words above it, tried when the whole is not known. */
  or?: readonly string[];
}

interface Beside {
  unit?: Unit;
  currency?: string;
  percent?: true;
  multiple?: true;
}

const THOUSANDS = /^'?(?:1,?)?000'?s?$/;
const LONG_UNITS = /^(?:k|m|mm|mn|mln|mio|bn|bln|mrd|tsd|thousands?|millions?|billions?)\.?$/i;

/** The unit a word states when it is run together with a currency: "$000s", "USDm", "T\u20ac". */
const attachedUnit = (word: string): Unit | null =>
  THOUSANDS.test(word) ? '1000' : /^t$/i.test(word) ? '1000' : unitNamed(word);

/** What one word of a heading says of the figures under it, or null when it is a word of the heading. */
function besideHeading(word: string): Beside | null {
  if (word === '%' || /^(?:percent|pct)\.?$/i.test(word)) return { percent: true };
  if (/^x$/i.test(word)) return { multiple: true };
  if (THOUSANDS.test(word)) return { unit: '1000' };
  if (LONG_UNITS.test(word)) return { unit: unitNamed(word) ?? '1' };
  const currency = currencyNamed(word);
  if (currency !== null) return { currency };
  for (let cut = 1; cut < word.length; cut += 1) {
    const [left, right] = [word.slice(0, cut), word.slice(cut)];
    const [before, after] = [currencyNamed(left), currencyNamed(right)];
    const unit = before === null ? attachedUnit(left) : attachedUnit(right);
    const named = before ?? after;
    if (named !== null && unit !== null) return { currency: named, unit };
  }
  return null;
}

/** Currencies of more than one word: "US dollars", "pounds sterling". */
const MONEY_IN_WORDS =
  /\b(?:us|u\.s\.|united states|canadian|australian) dollars?\b|\bpounds? sterling\b|\bbritish pounds\b|\bswiss francs?\b|\bjapanese yen\b/gi;

/** Words that only lead up to a unit: "in thousands", "amounts in USD", "whole dollars". */
const LEADS_UP = new Set('in of amount amounts figures all stated shown expressed'.split(' '));
const WHOLE = new Set('whole actual full units ones'.split(' '));

/** The words of a line as written, with whether each stands in brackets. */
export function piecesOf(source: string): { word: string; inside: boolean }[] {
  const pieces: { word: string; inside: boolean }[] = [];
  const line = source.replace(MONEY_IN_WORDS, (words) => currencyNamed(words) ?? words);
  let depth = 0;
  let word = '';
  const end = (): void => {
    if (word !== '') pieces.push({ word, inside: depth > 0 });
    word = '';
  };
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i] ?? '';
    const between = /\d/.test(line[i - 1] ?? '') && /\d/.test(line[i + 1] ?? '');
    if (c === '(' || c === '[') {
      end();
      depth += 1;
    } else if (c === ')' || c === ']') {
      end();
      depth = Math.max(0, depth - 1);
    } else if (/[\s;:|]/.test(c) || (/[,/]/.test(c) && !between)) end();
    else word += c;
  }
  end();
  return pieces;
}

const FLAG_WORDS: readonly (readonly [HeadingFlag, RegExp])[] = [
  ['earlier', /\b(?:prior|previous|prev|last) (?:quarter|qtr|period|year|month)(?: end)?\b/g],
  ['earlier', /\b(?:prior|previous|prev|py|pq)\b/g],
  ['change', /\b(?:change|delta|variance|difference|qoq|yoy|movement)\b|[\u0394\u03b4\u2206]/g],
  ['entry', /\b(?:at (?:entry|acquisition|close|closing|investment)|entry)\b/g],
  [
    'forecast',
    /\b(?:forecast|budget|budgeted|projected|projection|estimate|estimated|plan|planned)\b/g,
  ],
  ['part year', /\b(?:year to date|ytd|quarterly|monthly|annualized|annualised|run rate)\b/g],
  [
    'local',
    /\b(?:local|fund|deal|foreign|original|native) (?:currency|ccy|curr)\b|\b(?:local|lc|native)\b/g,
  ],
];

/** The most words a date or a period in a heading runs to: "quarter ended 30 September 2026". */
const LONGEST_PERIOD = 5;

/** A date or a period found among words: where it stands and how it can be read. */
export interface DateAmong {
  at: number;
  length: number;
  text: string;
  parts: DateParts;
  /** 2026E and 2026B are what someone expects; 2025A is what happened. */
  forecast: boolean;
}

/** The dates and periods among some words, left to right, each as long as it runs. */
export function datesAmong(words: readonly string[]): DateAmong[] {
  const found: DateAmong[] = [];
  for (let at = 0; at < words.length; at += 1) {
    for (let length = Math.min(LONGEST_PERIOD, words.length - at); length > 0; length -= 1) {
      const text = words.slice(at, at + length).join(' ');
      if (!/\d/.test(text)) break;
      const marked = /^(.*\d)(a|e|b|f|p)$/i.exec(text);
      const parts = dateParts(marked?.[1] ?? text);
      if (parts === null) continue;
      const forecast = marked !== null && !/^a$/i.test(marked[2] ?? '');
      found.push({ at, length, text, parts, forecast });
      at += length - 1;
      break;
    }
  }
  return found;
}

/** The one day a date names, or the last of its period; null when it could be either of two days. */
export function oneDay({ dayFirst, monthFirst, period }: DateParts): string | null {
  if (period !== null) return period;
  if (dayFirst === null || monthFirst === null) return dayFirst ?? monthFirst;
  return dayFirst === monthFirst ? dayFirst : null;
}

/** The date or period a heading names, and its words without it. */
function periodIn(
  words: readonly string[],
): { period: string; forecast: boolean; rest: string[] } | null {
  // The fullest one counts: "2021 NAV at 30 September 2026" is of 2026.
  const dates = datesAmong(words).sort((a, b) => b.length - a.length);
  for (const { at, length, text, parts, forecast } of dates) {
    const period = oneDay(parts);
    if (period === null) continue;
    const rest = [...words.slice(0, at), ...words.slice(at + length)];
    // "Vintage 2021" is a vintage, not the year 2021.
    if (/^\d{4}$/.test(text) && rest.some((word) => /^vintage$/i.test(word))) continue;
    return { period, forecast, rest };
  }
  return null;
}

/** Takes a heading apart. */
export function readHeading(source: string): Heading {
  const text = source.trim().replace(/\s+/g, ' ');
  const pieces = piecesOf(text.replace(/[\u2018\u2019]/g, "'"));
  const beside: Beside = {};
  let left: string[] = [];
  const ledUp: string[] = [];
  const said = pieces.map(({ word }) => besideHeading(word));
  const bare = (word: string): string => word.toLowerCase().replace(/\.$/, '');
  pieces.forEach(({ word, inside }, i) => {
    const says = said[i] ?? null;
    if (says !== null) {
      Object.assign(beside, says);
      return;
    }
    const lower = bare(word);
    const nearUnit = said[i + 1] !== null && said[i + 1] !== undefined;
    if (LEADS_UP.has(lower) && (nearUnit || (inside && said.some((s, j) => s !== null && j > i)))) {
      ledUp.push(lower);
      return;
    }
    if (WHOLE.has(lower) && (inside || nearUnit)) {
      beside.unit = '1';
      return;
    }
    left.push(word);
  });
  // "Amount (USD)" is an amount; only beside another word does it lead up to the unit.
  if (left.length === 0) left = ledUp.filter((word) => /^(?:amount|figure)/.test(word));
  const flags = new Set<HeadingFlag>();
  let period: string | null = null;
  const found = periodIn(left);
  if (found !== null) {
    period = found.period;
    left = found.rest;
    if (found.forecast) flags.add('forecast');
  }
  let rest = foldAccents(left.join(' ')).replace(/[-_]+/g, ' ');
  for (const [flag, words] of FLAG_WORDS) {
    const without = rest.replace(words, ' ');
    if (without === rest) continue;
    flags.add(flag);
    rest = without;
  }
  let core = rest.trim() === '' ? [] : wordsOf(rest);
  if (flags.size > 0 && core.every((word) => FILLER.has(word))) core = [];
  // "Fair value as of" once its date is taken out.
  if (period !== null && core.length > 1) core = core.filter((word) => word !== 'asof');
  return {
    text,
    key: headingKey(text),
    core: keyOf(core),
    unit: beside.unit ?? null,
    currency: beside.currency ?? null,
    percent: beside.percent === true,
    multiple: beside.multiple === true,
    period,
    flags,
  };
}

/** The words of a heading as written, without its date, its unit and what stands in brackets. */
export function wordsBeside({ text, period }: Heading): string {
  const words = piecesOf(text).flatMap(({ word, inside }) =>
    inside || besideHeading(word) !== null ? [] : [word],
  );
  if (period !== null) {
    const [date] = datesAmong(words).sort((a, b) => b.length - a.length);
    if (date !== undefined) words.splice(date.at, date.length);
  }
  return words.filter((word) => /[\p{L}\p{Nd}]/u.test(word)).join(' ');
}

/* ---- The words, by kind and field ---- */

/** The words that name a field for certain, and the ones that only do when nothing better is there. */
type Words = readonly [certain: string, loose?: string];

const COMPANY =
  'company|company name|portfolio company|portfolio company name|portfolio investment|investment|investment name|investment company|holding|holding name|issuer|issuer name|target|target company|asset|asset name|underlying company|underlying investment|investee|investee company|borrower|borrower name|obligor|position|position name|security|security name|name of company|gesellschaft|unternehmen|beteiligung|societe|participation|entreprise|sociedad|empresa';
const VEHICLE =
  'vehicle|vehicle name|investment vehicle|holding vehicle|our fund|our vehicle|investing entity|investing fund|investing vehicle|investment entity|holding entity|legal entity|entity|entity name|fund entity|held by|held through|held via|holding fund|owning entity|owner|spv|investor entity|co invest vehicle|coinvest fund|coinvest vehicle';
/** What a team also calls its own vehicle, where nothing beside it is one of these. */
const OUR_VEHICLE =
  'fund|fund name|portfolio|portfolio name|account|account name|investor|investor name';
const SPONSOR =
  'sponsor|sponsor name|gp|gp name|manager|manager name|fund manager|lead sponsor|lead gp|gp sponsor|sponsor gp|investment manager|pe sponsor|private equity sponsor|private equity firm|asset manager|fund sponsor|deal sponsor|gp manager|managing gp|lead manager|lead investor|equity sponsor|financial sponsor';
const SPONSOR_FUND =
  'sponsor fund|sponsor fund name|manager fund|gp fund|gp fund name|underlying fund|underlying fund name|portfolio fund|target fund|investee fund|main fund|flagship fund|lead fund|source fund|partnership|partnership name|fund investment';
const CLIENT =
  'client|client name|investor|investor name|lp|lp name|end client|beneficial owner|client account|account holder|underlying investor|mandate';
const NUMBER =
  'investment number|investment id|investment code|investment ref|investment reference|holding id|holding number|holding code|position id|position number|position code|deal id|deal number|deal code|asset id|asset code|security id|company id|company code|internal id|internal code|portfolio id';
const CURRENCY =
  'currency|currency code|curr|cur|iso currency|local currency|base currency|reporting currency|fund currency|investment currency|deal currency|transaction currency|functional currency|denomination|waehrung|wahrung|devise|moneda|valuta|divisa';
const NOTE =
  'note|comment|remark|commentary|review note|additional comment|observation|memo|other information|anmerkung|bemerkung|commentaire|nota';
const AS_OF =
  'as of|as of date|reporting date|report date|valuation date|period end|period end date|quarter end|quarter end date|statement date|nav date|mark date|measurement date|date of valuation|balance date|position date|effective date|fair value date|fmv date|value as of|data as of|reporting period|reporting quarter|stichtag|date de valorisation';
const SECTOR =
  'sector|sector name|industry|industry sector|industry group|gics sector|gics industry|vertical|primary sector|industry vertical|sektor|branche|secteur|sector economico';
const GEOGRAPHY =
  'geography|region|country|location|geographic region|geographic focus|headquarters country|headquarters region|headquarters location|headquarters|country region|country headquarters|country of operation|geografie|geographie|land|pays|region geographique';
const COMMITTED =
  'commitment|commitment amount|committed|committed capital|capital commitment|capital committed|original commitment|commitment size|our commitment|amount committed|subscription|subscription amount|subscribed|subscribed capital|total capital commitment|zusage|kapitalzusage|engagement';
const PAID_IN =
  'paid in|paid in capital|capital paid in|contribution|contributed|contributed capital|capital contributed|capital contribution|called|called capital|capital called|drawn|drawn capital|capital drawn|drawdown|funded|funded amount|funded commitment|capital funded|funded capital|invested|invested capital|capital invested|amount invested|invested amount|equity invested|invested equity|investment amount|total investment|initial investment|cash invested|pic|eingezahltes kapital|capital appele|capital investi';
const DISTRIBUTED =
  'distribution|distributed|distributed capital|capital distributed|distribution received|proceeds|proceeds received|realized|realized value|realized proceeds|realization|cash distribution|cash received|capital returned|returned capital|gross proceeds|net proceeds|exit proceeds|ausschuettung|ausschuttung|distribution recue';
const UNFUNDED =
  'unfunded|unfunded commitment|unfunded capital|unfunded balance|remaining commitment|remaining capital commitment|commitment remaining|uncalled|uncalled capital|uncalled commitment|undrawn|undrawn capital|undrawn commitment|open commitment|outstanding commitment|available commitment|remaining unfunded|remaining unfunded commitment|remaining to fund|unpaid commitment|offene zusage|engagement non appele';
const VALUE =
  'fair value|value|nav|fmv|fv|market value|mv|carrying value|holding value|investment value|unrealized value|unrealized fair value|unrealized nav|remaining value|residual value|estimated value|estimated nav|adjusted nav|valuation|mark|capital account|capital account balance|capital account value|capital balance|partner capital|closing balance|end balance|end nav|end value|end capital|end capital balance|end capital account|closing nav|closing value|nav balance|zeitwert|marktwert|verkehrswert|nettoinventarwert|juste valeur|valeur|valeur liquidative|valor razonable';
const MULTIPLE =
  'multiple|stated multiple|moic|net moic|gross moic|tvpi|net tvpi|gross tvpi|mom|net mom|gross mom|multiple of invested capital|multiple on invested capital|multiple of cost|multiple of money|money multiple|net multiple|gross multiple|investment multiple|equity multiple|total value multiple|total value to paid in|reported multiple|reported moic|reported tvpi|gp moic|tvm';
const IRR =
  'irr|stated irr|net irr|gross irr|internal rate of return|net internal rate of return|gross internal rate of return|reported irr|investment irr|gp irr|lp irr|net lp irr|irr since inception|net irr since inception|gross irr since inception';
const DEAL_TYPE =
  'deal type|investment type|transaction type|type of investment|type of deal|deal structure|transaction structure|investment structure';
const ENTRY_DATE =
  'investment date|entry date|date of investment|date invested|date of entry|initial investment date|original investment date|acquisition date|date acquired|date of acquisition|purchase date|closing date|deal closing|deal closing date|date closed|initial closing|initial closing date|inception date|funding date|initial funding date|first funding|first funding date|deal date|transaction date|start date|investitionsdatum|einstieg|einstiegsdatum|erwerbsdatum|date d investissement|date d acquisition';
const VINTAGE = 'vintage|vintage year|fund vintage|year of vintage|vy|fund year|jahrgang|millesime';

/** The parties a record is of or with, each known by its name. */
export type NamedParty = Exclude<BookParty, 'investment' | 'commitment'>;
/** Headings over the IDs that stand for the names of others, by whose they are. */
const ID_OF: Readonly<Record<NamedParty, string>> = {
  vehicle:
    'vehicle id|vehicle code|vehicle number|vehicle ref|vehicle identifier|entity id|entity code',
  sponsor: 'sponsor id|sponsor code|gp id|gp code|manager id|manager code|gp number|sponsor number',
  fund: 'sponsor fund id|sponsor fund code|fund id|fund code|fund number|underlying fund id|partnership id',
  company: 'portfolio company id|portfolio company code|company id|company code',
  client: 'client id|client code|client number|investor id|investor code|lp id|lp code',
};
const idKeys = new Map(
  (Object.entries(ID_OF) as [NamedParty, string][]).flatMap(([party, words]) =>
    words.split('|').map((word): [string, NamedParty] => [headingKey(word), party]),
  ),
);
/** Whose IDs stand under a heading such as "Vehicle ID", or null when it is over no IDs of others. */
export const idsUnder = ({ key }: Heading): NamedParty | null => idKeys.get(key) ?? null;

/** Fields that go by the same words wherever they stand. */
const SHARED: Readonly<Record<string, Words>> = {
  investmentNumber: [NUMBER, 'id|ref|reference|code|number|identifier|unique id'],
  company: [COMPANY, 'name'],
  vehicle: [VEHICLE, OUR_VEHICLE],
  sponsor: [SPONSOR, 'firm|firm name|partner'],
  fund: [SPONSOR_FUND, 'fund|fund name'],
  client: [CLIENT, 'account|plan|plan name'],
  currency: [CURRENCY],
  note: [NOTE, 'description|detail|status note|purpose|reason|use of proceed'],
  asOf: [AS_OF, 'date|quarter|period|snapshot date'],
  sector: [SECTOR],
  geography: [GEOGRAPHY, 'market|city|office'],
  committed: [COMMITTED],
  paidIn: [PAID_IN],
  distributions: [DISTRIBUTED],
  unfunded: [UNFUNDED, 'dry powder|remaining|remaining balance|open|available'],
  value: [VALUE],
  statedMultiple: [MULTIPLE],
  statedIrr: [IRR],
  dealType: [
    DEAL_TYPE,
    'type|structure|strategy|investment strategy|category|asset class|instrument',
  ],
  vintage: [VINTAGE, 'year'],
  recallable: [
    'recallable|recallable distribution|recallable capital|recallable amount|recallable return of capital|recallable proceeds|distribution recallable|of which recallable',
  ],
};

/** What a kind says differently, or only it says. */
const BY_KIND: Readonly<Record<BookKind, Readonly<Record<string, Words>>>> = {
  holding: {
    value: [VALUE, 'balance'],
    cost: [
      'cost|cost basis|investment cost|cost of investment|book cost|remaining cost|remaining cost basis|current cost|current cost basis|unrealized cost|unrealized cost basis|invested cost|net cost|net invested|net invested capital|remaining invested capital|amortized cost|adjusted cost|adjusted cost basis|outstanding cost|carrying cost|at cost|cost value|total cost|total cost basis|original cost|original cost basis|acquisition cost|historical cost|gross cost|anschaffungskosten|kosten|cout|prix de revient|coste',
    ],
    // The whole cost since the start, when another column holds what remains of it.
    paidIn: [
      PAID_IN,
      'total cost|original cost|original cost basis|acquisition cost|historical cost|gross cost|investment|equity',
    ],
    ownership: [
      'ownership|percent ownership|ownership stake|ownership interest|stake|equity stake|percent owned|percent held|equity ownership|percent equity|percent interest|percent of company|share of equity|fully diluted ownership|percent fully diluted|fd ownership|diluted ownership|economic ownership|economic interest|equity interest|shareholding|own|percent stake',
      'interest',
    ],
    entryDate: [ENTRY_DATE, 'closing|entry|date|invested|acquired'],
    exitDate: [
      'exit date|date of exit|date exited|exited|exit|realization date|date realized|realized date|disposition date|sale date|date sold|date of sale|liquidation date|exit closing date|ausstieg|ausstiegsdatum|date de sortie',
    ],
  },
  commitment: {
    fund: [
      `${SPONSOR_FUND}|fund|fund name|commitment name|name of fund|limited partnership|primary fund|fonds|nom du fonds`,
      'investment|investment name|name|holding|asset|asset name',
    ],
    vehicle: [VEHICLE, `${OUR_VEHICLE}|program|programme`],
    value: [VALUE, 'balance'],
    committed: [COMMITTED, 'amount|size'],
    commitmentDate: [
      'commitment date|date of commitment|date committed|subscription date|date of subscription|signing date|date signed|admission date|closing date|initial closing|initial closing date|first closing|first closing date|date closed|closing',
      'date|inception|inception date|effective date|start date|investment date',
    ],
    strategy: [
      'strategy|fund strategy|investment strategy|sub strategy|substrategy|fund type|fund style|style|primary strategy|strategy type|strategie',
      'asset class|sub asset class|type|category|investment type|sector|segment',
    ],
  },
  cash_flow: {
    date: [
      'date|flow date|cash flow date|date of cash flow|transaction date|effective date|value date|settlement date|payment date|date paid|paid date|funding date|posting date|trade date|activity date|wire date|cf date|process date|datum|buchungsdatum|fecha',
      'due date|call date|distribution date|notice date|period|quarter end|month end|as of date',
    ],
    company: [COMPANY, 'name'],
    fund: [`${SPONSOR_FUND}|fund|fund name|fonds`, 'investment|investment name|name|holding|asset'],
    vehicle: [VEHICLE, OUR_VEHICLE],
    flowType: [
      'type|flow type|cash flow type|transaction type|transaction|activity|activity type|category|transaction category|cash flow category|flow category|movement type|type of transaction|type of cash flow|transaction description|event|event type|cf type|nature|entry type|transaction code|art|type de flux',
      'description|detail|sub type|movement|item|comment|note|memo',
    ],
    amount: [
      'amount|cash flow|net cash flow|cash flow amount|net amount|transaction amount|flow|flow amount|net flow|cash amount|cf|total cash flow|net cash|betrag|montant|importe',
      'value|total|gross amount|net',
    ],
    contribution: [
      'contribution|capital contribution|capital call|call|called|capital called|drawdown|drawn|paid in|paid in capital|cash out|outflow|cash outflow|funding|funded|amount called|amount invested|invested|einzahlung|appel de fonds',
      'investment|investment amount|purchase|paid|cost',
    ],
    distribution: [
      'distribution|capital distribution|distributed|proceeds|distribution received|cash in|inflow|cash inflow|cash distribution|realization|realized proceeds|auszahlung|ausschuettung|ausschuttung',
      'received|return of capital|dividend|dividend income|interest|interest income|income|gain|realized gain|capital gain|sale proceeds',
    ],
    fee: ['fee|management fee|fee paid|fee and expense|management fee and expense'],
    expense: [
      'expense|partnership expense|fund expense|organizational expense|other expense|expense paid|cost and expense',
    ],
  },
  quarter: {
    periodEnd: [
      `${AS_OF}|quarter|quarter ended|period|period ended|period ending|fiscal quarter|fiscal period|financial date|financials as of|quartal|trimestre`,
      'date|month|month end|year end|fiscal year',
    ],
    revenueLtm: [
      'ltm revenue|ltm net revenue|ltm sales|ltm net sales|ltm total revenue|ltm turnover',
      'revenue|net revenue|total revenue|sales|net sales|turnover|umsatz|chiffre d affaires|ventes|ingresos',
    ],
    ebitdaLtm: [
      'ltm ebitda|ltm adjusted ebitda|ltm pro forma ebitda|ltm pf ebitda|ltm pf adjusted ebitda|ltm pro forma adjusted ebitda|ltm run rate ebitda',
      'ebitda|adjusted ebitda|pro forma ebitda|pf ebitda|pf adjusted ebitda|pro forma adjusted ebitda',
    ],
    ev: [
      'enterprise value|ev|tev|total enterprise value|firm value|implied ev|implied enterprise value|unternehmenswert|valeur d entreprise',
    ],
    netDebt: [
      'net debt|total net debt|net financial debt|net indebtedness|nettoverschuldung|nettofinanzverbindlichkeiten|dette nette|deuda neta',
    ],
    cash: [
      'cash|cash balance|cash and cash equivalent|cash and equivalent|cash on hand|end cash|cash position|liquide mittel|tresorerie',
    ],
    totalEquity: [
      'total equity value|total equity|equity value|implied equity value|equity value 100 percent|100 percent equity value',
      'equity|equity fair value',
    ],
    commentary: [
      `${NOTE}|highlight|update|quarterly update|management commentary|key development|business update|quarterly commentary|performance commentary|performance update|gp commentary|gp comment|gp update|sponsor commentary|sponsor comment|sponsor update|manager commentary|manager comment|company commentary|company update`,
      'summary|discussion|description|detail',
    ],
    // Beside its label: "At entry" over a group of figures says when they are of, and is no field.
    atEntry: ['is entry|entry flag|entry snapshot'],
  },
  mark: {
    fund: [`${SPONSOR_FUND}|fund|fund name|fonds`, 'investment|investment name|name'],
    vehicle: [VEHICLE, OUR_VEHICLE],
    method: [
      'method|valuation method|methodology|valuation methodology|valuation approach|valuation technique|valuation basis|basis of valuation|mark source|source of value|value source|source of mark|mark type|approach',
      'basis|source|type',
    ],
  },
  statement: {
    fund: [`${SPONSOR_FUND}|fund|fund name|fonds`, 'investment|investment name|name'],
    company: [COMPANY],
    vehicle: [VEHICLE, OUR_VEHICLE],
    asOf: [
      `${AS_OF}|end date|period ended|period ending|quarter ended`,
      'date|to|through|quarter|period',
    ],
    periodStart: [
      'period start|period start date|start of period|period begin|start date|begin date|period from',
      'from|start|begin',
    ],
    opening: [
      'opening balance|opening nav|opening value|opening capital|opening capital balance|begin balance|begin nav|begin value|begin capital|begin capital balance|begin capital account|begin capital account balance|balance begin period|nav begin period|prior balance|prior nav|prior quarter nav|prior quarter balance|prior period balance|start nav|starting balance|starting nav',
      'opening|begin|start',
    ],
    contributionsInPeriod: [
      'contribution|capital contribution|contribution in the period|period contribution|capital call|capital called|capital called in the period|call|quarterly contribution|contribution this period',
      'called|drawdown',
    ],
    distributionsInPeriod: [
      'distribution|capital distribution|distribution in the period|period distribution|quarterly distribution|distribution this period|proceeds',
      'distributed',
    ],
    feesInPeriod: [
      'fee and expense|management fee|management fee and expense|fee|expense|partnership expense|fee in the period|total fee and expense|net fee and expense|fee expense|management fee in the period|fee and expense in the period',
    ],
    gainInPeriod: [
      'net gain|net gain loss|gain loss|net income|net income loss|income loss|net appreciation|appreciation|change in value|unrealized gain loss|net realized and unrealized gain|net realized and unrealized gain loss|realized and unrealized gain loss|net increase|net investment gain|net investment gain loss|investment gain loss|net profit loss|profit loss|valuation change|net appreciation depreciation|change in unrealized|net change in unrealized|change in fair value|net operating result|total gain loss',
      'gain|profit|income',
    ],
    value: [
      `${VALUE}|balance end period|nav end period|balance|end partner capital|end balance period`,
    ],
    paidIn: [
      'paid in|paid in capital|contribution to date|capital contribution to date|total contribution|cumulative contribution|cumulative capital contribution|contributed capital|capital called to date|cumulative capital called|called to date|total capital called|total paid in|total paid in capital|contributed to date|invested to date',
    ],
    distributions: [
      'distribution to date|total distribution|cumulative distribution|cumulative capital distribution|distributed to date|total distributed|capital distribution to date',
    ],
    recallable: [
      'recallable|recallable distribution|recallable distribution to date|cumulative recallable distribution|recallable capital|recallable amount|total recallable',
    ],
  },
  notice: {
    noticeType: [
      'type|notice type|type of notice|call type|call distribution|call or distribution|transaction type|notice category|event type|event|activity',
      'notice|description|category',
    ],
    fund: [`${SPONSOR_FUND}|fund|fund name|fonds`, 'investment|investment name|name'],
    vehicle: [VEHICLE, OUR_VEHICLE],
    issueDate: [
      'notice date|issue date|date issued|issued|date of notice|notice issued|notice received|letter date|announcement date|date received|date of letter',
      'date|received|sent|call date',
    ],
    dueDate: [
      'due date|date due|due|payment date|payment due|payment due date|funding date|funding due date|funding due|pay date|payable date|date payable|value date|settlement date|wire date',
      'effective date',
    ],
    amount: [
      'amount|call amount|amount called|notice amount|amount due|total due|our share|our amount|our portion|net amount|net amount due|total amount|payment amount|amount payable|amount requested|capital call|capital call amount|distribution amount|total call|pro rata amount',
      'call|distribution|net|total|contribution',
    ],
  },
  vehicle: {
    vehicle: [
      `name|${VEHICLE}|fund|fund name|legal name|account name|name of fund|name of vehicle`,
      'account|portfolio|programme|program',
    ],
    vehicleType: [
      'type|vehicle type|fund type|entity type|account type|type of vehicle|structure',
      'strategy|category|kind',
    ],
    finalCloseDate: [
      'final closing|final closing date|date of final closing|final closed',
      'closing date|closing|date closed',
    ],
  },
  sponsor: {
    sponsor: [
      `name|${SPONSOR}|firm|firm name|sponsor firm`,
      'company|company name|organization|organization name|partner',
    ],
    tier: [
      'tier|sponsor tier|relationship tier|coverage tier|relationship|relationship status',
      'status|rating|priority|ranking|category',
    ],
    geography: [`${GEOGRAPHY}|headquarters geography`, 'office|city|market'],
    description: [
      'description|about|overview|background|profile|business description|investment focus',
      `focus|summary|strategy|${NOTE}`,
    ],
  },
  fund: {
    fund: [
      `name|${SPONSOR_FUND}|fund|fund name|legal name|fund legal name|name of fund`,
      'product|vehicle|vehicle name',
    ],
    strategy: [
      'strategy|fund strategy|investment strategy|sub strategy|substrategy|fund type|fund style|style|primary strategy',
      'asset class|type|category|segment',
    ],
    sizeTarget: [
      'target size|target|fund target|target fund size|target amount|target raise|fund size target|size target',
    ],
    sizeHardCap: ['hard cap|fund hard cap|hard cap size|hard cap amount|maximum size', 'cap'],
    sizeFinal: [
      'final size|fund size|size|final fund size|size final|fund size final|final closing size|final closing amount|raised|amount raised|capital raised|total commitment|fund commitment|total fund size',
      'final closing|commitment',
    ],
  },
  company: {
    company: [`name|${COMPANY}|legal name`, 'target name'],
    description: [
      'description|business description|company description|about|overview|business|profile|what it does',
      `summary|activity|${NOTE}`,
    ],
    alsoKnownAs: [
      'aka|alias|former name|formerly|formerly known as|fka|other name|trade name|trading name|dba|short name|alternative name|alternate name|known as|name in files|previous name',
    ],
  },
  client: { client: [`name|${CLIENT}|account name`, 'account|plan|plan name'] },
  client_commitment: {
    vehicle: [`${VEHICLE}|fund|fund name`, 'product|portfolio|account'],
    committed: [COMMITTED, 'amount'],
    commitmentDate: [
      'commitment date|date of commitment|closing date|date closed|subscription date|admission date|date signed|signing date|date committed',
      'date|effective date',
    ],
    closingNumber: ['closing|closing number|closing round|which closing', 'tranche|round'],
    ownership: [
      'share of the vehicle|share|ownership|percent ownership|ownership percent|percent of fund|percent of vehicle|pro rata|pro rata share|percent interest|lp percent|percent of commitment|percent of total commitment|percent commitment|fund ownership|lp share|percent share',
      'percent|interest|allocation|percent allocation',
    ],
  },
  contact: {
    fullName: [
      'name|full name|contact|contact name|contact person|person|person name|individual|name of contact',
    ],
    sponsor: [
      `${SPONSOR}|firm|firm name|organization|organization name|company|company name|employer|institution|affiliation`,
      'account|account name|business|partner',
    ],
    email: ['email|email address|work email|business email|primary email|email 1', 'mail|address'],
    title: [
      'title|job title|role|position|job|designation|job function|position title',
      'function|seniority',
    ],
  },
  deal: {
    name: [
      'deal name|deal|opportunity|opportunity name|project|project name|code name|project code name|transaction|transaction name|name of deal|investment opportunity',
      'name|investment|investment name|prospect',
    ],
    company: [
      'company|company name|target|target company|target name|portfolio company|underlying company|issuer|asset',
      'business',
    ],
    fund: [SPONSOR_FUND, 'fund|fund name'],
    receivedDate: [
      'date received|received|received date|date added|date sourced|sourced date|sourcing date|intro date|date introduced|inbound date|date of receipt|intake date|date in|date logged|log date|first contact|first contact date|first seen|created date|date created|date of introduction',
      'date|created|added|entry date',
    ],
    targetCommitment: [
      'target commitment|proposed commitment|expected commitment|potential commitment|anticipated commitment|indicative commitment|equity check|equity cheque|check size|cheque size|target check|target check size|ticket|ticket size|target investment|proposed investment|coinvest amount|coinvest size|coinvest available|target allocation|commitment|commitment amount|our commitment|proposed amount|target amount|our target|our size|our share|our ticket|our investment|our allocation|our amount|our check|target hold|hold size|target size',
      'amount|size|investment amount|allocation|equity|equity amount',
    ],
    source: [
      'source|deal source|source of deal|lead source|sourced by|sourced from|introduced by|referral|referred by|intermediary|origination|originator|channel|adviser|advisor|placement agent|broker',
    ],
  },
  fund_holding: {
    fund: [`${SPONSOR_FUND}|fund|fund name|held by|holding fund|held by fund`, 'investment'],
    company: [`${COMPANY}|underlying holding|look through company`, 'name'],
  },
};

/* ---- What is known and left out ---- */

export const WORKED_OUT = 'it is worked out from other figures';
export const COUNTS_ROWS = 'it only counts the rows';
const CALCULATED =
  'dpi|rvpi|total value|gain|gain loss|unrealized gain|unrealized gain loss|realized gain|realized gain loss|total gain|total gain loss|net gain|net gain loss|profit|percent of portfolio|percent of nav|percent of total|percent of total nav|percent of fund|percent of net assets|percent of cost|percent of total cost|percent of fair value|percent called|percent of commitment|percent of commitment called|percent funded|percent drawn|percent invested|percent contributed|percent unfunded|portfolio weight|weight|weighting|percent weight|holding period|hold period|years held|holding period years|age|realized multiple|unrealized multiple|value creation|appreciation|unrealized appreciation|unrealized appreciation depreciation|ebitda margin|margin|ev ebitda|ev ltm ebitda|net debt ebitda|net debt ltm ebitda|debt ebitda|total debt ebitda|leverage|net leverage|total leverage|leverage ratio|leverage multiple|valuation multiple|revenue growth|ebitda growth|growth|ev revenue|ev sales|interest coverage|loan to value|ltv|pme|percent gain|percent change|total return|cash yield|yield|running balance|running total|cumulative cash flow|cumulative net cash flow|net position|distributed to paid in|residual value to paid in|fv cost|fair value cost|total';
const LEFT_OUT_EVERYWHERE: readonly (readonly [string, string])[] = [
  [CALCULATED, WORKED_OUT],
  [
    'row|row number|line|line number|item number|serial number|sequence|rank|sr number|s number',
    COUNTS_ROWS,
  ],
  [
    'canonical name|normalized name|search name|sort name|lookup name',
    'it is the name again, in the form a computer compares names by',
  ],
];
const LEFT_OUT: Partial<Record<BookKind, readonly (readonly [string, string])[]>> = {
  deal: [
    [
      'stage|status|deal stage|deal status|pipeline stage|pipeline status|current stage|current status|next step|status next step|probability|likelihood|expected closing|expected closing date|exp closing|exp closing date|target closing|target closing date|estimated closing|est closing|closing date|anticipated closing',
      'a deal\u2019s stage is set in the pipeline, step by step',
    ],
    [
      'deal size|transaction size|enterprise value|ev|total equity|ebitda|revenue',
      'it is the size of the whole deal, not our part of it',
    ],
  ],
  contact: [
    [
      'phone|phone number|telephone|telephone number|tel|tel number|mobile|mobile phone|mobile number|cell|cell phone|cell number|office phone|work phone|direct|direct line|direct dial|switchboard|fax|street|street address|city|state|zip|zip code|postal code|country|linkedin|linkedin url|website',
      'the record keeps no phone numbers or addresses',
    ],
  ],
};

/** Why a figure under such a heading is not the one on record, to follow a colon. */
export const FLAG_REASONS: Readonly<Record<Exclude<HeadingFlag, 'local'>, string>> = {
  earlier: 'it is of an earlier date',
  change: 'it is a change, worked out from other figures',
  entry: 'it is what it was at entry',
  forecast: 'it is a forecast, not a figure on record',
  'part year': 'it covers part of a year, and the record keeps the last twelve months',
};

/** Words that only fill a heading out. A statement's "total" and "to date" say something, so they stay there. */
const IGNORABLE = new Set(
  'total amount name cumulative todate current latest inperiod reported figure curr'.split(' '),
);
const IGNORABLE_ON_STATEMENTS = new Set('amount name reported figure curr'.split(' '));

export interface HeadingMatch {
  /** The field; null for a column that is known and left out. */
  field: string | null;
  /** strong: a word of the list. weak: a word that means it when nothing better does. near: a slip of the pen away. */
  strength: 'strong' | 'weak' | 'near';
  /** Why it is left out, to follow "is not taken in: ". */
  reason?: string;
}

type Dictionary = ReadonlyMap<string, readonly HeadingMatch[]>;
const dictionaries = new Map<BookKind, Dictionary>();
/** The words of a dictionary by their first letter and length, each with its first match and its place. */
type ByStart = ReadonlyMap<string, readonly { key: string; first: HeadingMatch; place: number }[]>;
const starts = new WeakMap<Dictionary, ByStart>();

/** The words of one kind by their shared form. Built when first asked for, and kept. */
function dictionaryOf(kind: BookKind): Dictionary {
  const known = dictionaries.get(kind);
  if (known !== undefined) return known;
  const strong = new Map<string, HeadingMatch[]>();
  const weak = new Map<string, HeadingMatch[]>();
  const add = (words: string, match: HeadingMatch, into: Map<string, HeadingMatch[]>): void => {
    for (const word of words.split('|')) {
      const key = headingKey(word);
      const here = into.get(key);
      if (here === undefined) into.set(key, [match]);
      else if (!here.some(({ field }) => field === match.field)) here.push(match);
    }
  };
  const { fields } = BOOK_KIND_SPECS[kind];
  // The label a form and the blank workbook use comes first, before any word of the lists.
  for (const { key, label } of fields) add(label, { field: key, strength: 'strong' }, strong);
  for (const { key } of fields) {
    const [certain, loose] = BY_KIND[kind][key] ?? SHARED[key] ?? [];
    if (certain !== undefined) add(certain, { field: key, strength: 'strong' }, strong);
    if (loose !== undefined) add(loose, { field: key, strength: 'weak' }, weak);
    const party = bookField(kind, key)?.party;
    if (party !== undefined && party in ID_OF)
      add(ID_OF[party as NamedParty], { field: key, strength: 'weak' }, weak);
  }
  const words = new Map<string, HeadingMatch[]>(strong);
  for (const [key, matches] of weak) {
    const here = words.get(key) ?? [];
    words.set(key, [
      ...here,
      ...matches.filter((m) => !here.some(({ field }) => field === m.field)),
    ]);
  }
  for (const [text, reason] of [...(LEFT_OUT[kind] ?? []), ...LEFT_OUT_EVERYWHERE]) {
    for (const word of text.split('|')) {
      const key = headingKey(word);
      if (!words.has(key)) words.set(key, [{ field: null, strength: 'strong', reason }]);
    }
  }
  dictionaries.set(kind, words);
  return words;
}

/** The shortest words a slip of the pen is looked for in, and those long enough for two. */
const LONG_ENOUGH = 6;
const VERY_LONG = 10;

const startOf = (word: string, length: number): string => `${word.charAt(0)}${length}`;

/** The words of a dictionary by how they begin and how long they are. A large file has many to look for. */
function byStart(words: Dictionary): ByStart {
  const known = starts.get(words);
  if (known !== undefined) return known;
  const sorted = new Map<string, { key: string; first: HeadingMatch; place: number }[]>();
  let place = 0;
  for (const [key, [first]] of words) {
    place += 1;
    if (first === undefined) continue;
    const start = startOf(key, key.length);
    const here = sorted.get(start);
    if (here === undefined) sorted.set(start, [{ key, first, place }]);
    else here.push({ key, first, place });
  }
  starts.set(words, sorted);
  return sorted;
}

/** The entry one or two letters away from a word, when all such entries mean one field. */
function nearMatch(core: string, words: Dictionary): HeadingMatch | null {
  if (core.length < LONG_ENOUGH) return null;
  const allowed = core.length >= VERY_LONG ? 2 : 1;
  let found: { first: HeadingMatch; place: number } | null = null;
  for (let length = core.length - allowed; length <= core.length + allowed; length += 1) {
    // The first letter must agree, so "realized" is never taken for a slip in "unrealized".
    for (const { key, first, place } of byStart(words).get(startOf(core, length)) ?? []) {
      if (editDistance(key, core, allowed) > allowed) continue;
      if (found !== null && found.first.field !== first.field) return null;
      if (found === null || found.place < place) found = { first, place };
    }
  }
  return found === null ? null : { ...found.first, strength: 'near' };
}

/** A heading's core without the words that only fill it out. */
const shorterCore = (core: string, ignorable: ReadonlySet<string>): string =>
  keyOf(core.split(' ').filter((word) => !ignorable.has(word)));

/** "Fund sponsor" and "Sponsor fund" are the same words, and the last one says which it is. */
function byLastWord(matches: readonly HeadingMatch[], { text }: Heading): readonly HeadingMatch[] {
  const isEither = ['fund', 'sponsor'].every((key) => matches.some(({ field }) => field === key));
  if (!isEither) return matches;
  const last = wordsOf(text).findLast((word) => word !== 'name');
  return matches.filter(({ field }) => (field === 'fund') === (last === 'fund'));
}

/** Every field a heading can mean in a kind, the likeliest first; empty when it is not known there. */
export const fieldsOfHeading = (kind: BookKind, heading: Heading): readonly HeadingMatch[] =>
  byLastWord(matchesOf(kind, heading), heading);

function matchesOf(kind: BookKind, heading: Heading): readonly HeadingMatch[] {
  const words = dictionaryOf(kind);
  const whole = heading.key === '' ? undefined : words.get(heading.key);
  if (whole !== undefined) return whole;
  const ignorable = kind === 'statement' ? IGNORABLE_ON_STATEMENTS : IGNORABLE;
  const cores = [heading.core, ...(heading.or ?? [])].filter((core) => core !== '');
  const known = cores
    .map((core) => words.get(core) ?? words.get(shorterCore(core, ignorable)))
    .filter((matches) => matches !== undefined);
  // A heading some other kind knows is no slip of the pen: "Fair value" is not "Firm value".
  const near = (): readonly HeadingMatch[] =>
    (knownHeading(heading) === null ? cores : [])
      .map((core) => nearMatch(core, words))
      .filter((match) => match !== null)
      .slice(0, 1);
  // Of a heading two rows deep, the reading that names a field for certain goes first.
  const found = known.find(([first]) => first?.strength === 'strong') ?? known[0] ?? near();
  // "Prior quarter" or "Change" alone is of the figure in the columns beside it.
  if (found.length === 0 && heading.core === '' && heading.period === null) {
    const says = (['change', 'earlier'] as const).find((flag) => heading.flags.has(flag));
    return says === undefined ? [] : [leftOut(FLAG_REASONS[says])];
  }
  for (const flag of heading.flags) {
    // A known figure of another date, or a forecast of one, is not the figure on record.
    if (flag !== 'local' && found.length > 0) return [leftOut(FLAG_REASONS[flag])];
  }
  return found;
}
const leftOut = (reason: string): HeadingMatch => ({ field: null, strength: 'strong', reason });

let everyWord: ReadonlyMap<string, 'certain' | 'loose'> | undefined;

/** Whether a heading is one any kind knows: for certain, loosely, or not at all. */
export function knownHeading(heading: Heading): 'certain' | 'loose' | null {
  if (everyWord === undefined) {
    const all = new Map<string, 'certain' | 'loose'>();
    for (const kind of Object.keys(BOOK_KIND_SPECS) as BookKind[])
      for (const [key, [first]] of dictionaryOf(kind))
        if (first?.strength === 'strong') all.set(key, 'certain');
        else if (!all.has(key)) all.set(key, 'loose');
    everyWord = all;
  }
  let best: 'loose' | null = null;
  for (const core of [heading.key, heading.core, ...(heading.or ?? [])]) {
    if (core === '') continue;
    const known = everyWord.get(core) ?? everyWord.get(shorterCore(core, IGNORABLE));
    if (known === 'certain') return known;
    best = known ?? best;
  }
  return best;
}

/** A heading two rows deep: the words of a merged group over the words of its column. */
export function headingUnder(group: string, own: string): Heading {
  if (group.trim() === '') return readHeading(own);
  if (own.trim() === '') return readHeading(group);
  const [over, under] = [readHeading(group), readHeading(own)];
  const whole = readHeading(`${over.text} ${under.text}`);
  return {
    ...whole,
    unit: under.unit ?? over.unit,
    currency: under.currency ?? over.currency,
    period: under.period ?? over.period,
    flags: new Set([...over.flags, ...under.flags]),
    or: under.core === '' ? [over.core] : [under.core],
  };
}

/** The likeliest field a heading means in a kind, or null when it is not known there. */
export const fieldOfHeading = (kind: BookKind, heading: Heading): HeadingMatch | null =>
  fieldsOfHeading(kind, heading)[0] ?? null;

/* ---- What a sheet is called ---- */

const SHEET_NAMES: Readonly<Record<BookKind, string>> = {
  holding:
    'holding|schedule of investments|investment schedule|soi|portfolio|position|investment|co investment|portfolio holding|investment summary|active investment|direct investment|current investment|investment detail|portfolio detail|track record|portfolio summary|portfolio schedule|beteiligungen|bestand',
  commitment:
    'fund commitment|commitment|fund investment|primary|primary fund|primary investment|fund portfolio|commitment tracker|commitment schedule|partnership investment|fund schedule|fund position',
  cash_flow:
    'cash flow|cashflow|flow|transaction|ledger|cash ledger|cash flow ledger|capital activity|activity|contribution and distribution|transaction history|cf|transaction ledger|historical cash flow',
  quarter:
    'company quarter|financials|quarterly financials|company financials|portfolio company financials|operating metrics|operating data|kpi|company performance|quarterly performance|financial performance|company figures|quarterly figures|quarterly data|financial data',
  mark: 'value|valuation|mark|nav|nav history|valuation history|fair value|quarterly value|quarterly valuation|nav by quarter|fair value history',
  statement:
    'capital account statement|capital account|pcap|capital statement|roll forward|rollforward|nav roll forward|nav rollforward|partner capital|partners capital account|capital account roll forward',
  notice:
    'capital notice|notice|capital call|capital call and distribution|call notice|distribution notice|call and distribution|upcoming call|capital call notice',
  vehicle: 'vehicle|our fund|our vehicle|entity|our entity|investment vehicle|account',
  sponsor: 'sponsor|manager|gp|gp list|manager list|sponsor list|general partner',
  fund: 'sponsor fund|fund|fund list|manager fund|gp fund|fund universe',
  company: 'company|portfolio company|company list|portfolio company list|company detail',
  client: 'client|investor|lp|client list|investor list|limited partner',
  client_commitment:
    'client commitment|lp commitment|investor commitment|subscription|closing|commitment by client|commitment by investor|investor register',
  contact:
    'contact|contact list|people|gp contact|sponsor contact|manager contact|address book|directory',
  deal: 'deal|pipeline|deal pipeline|deal log|deal flow|dealflow|opportunity|active deal|screening|deal list|deal tracker|pipeline tracker',
  fund_holding:
    'fund holding|look through|underlying holding|underlying company|fund portfolio company|fund company|underlying investment',
};
let sheetNames: ReadonlyMap<string, BookKind> | undefined;

/** Words of a sheet's name that say nothing of what it holds. */
const PASSING =
  /^(?:q[1-4]|fy|ytd|final|draft|copy|v\d+|new|old|current|latest|updated|master|data|sheet|tab|list|table|\d+)$/;

/**
 * What a sheet's name says it holds, or null. The whole name counts first, then the last words of
 * each part of it: "Trial Fund II - Holdings", "Holdings by sector", "Deal pipeline Q3".
 */
export function kindOfSheetName(name: string): BookKind | null {
  sheetNames ??= new Map(
    (Object.entries(SHEET_NAMES) as [BookKind, string][]).flatMap(([kind, words]) =>
      words.split('|').map((word): [string, BookKind] => [headingKey(word), kind]),
    ),
  );
  const names = sheetNames;
  const look = (words: readonly string[]): BookKind | null => names.get(keyOf(words)) ?? null;
  const cut = (text: string): string[] => {
    const words = piecesOf(text).map(({ word }) => word);
    return wordsOf((periodIn(words)?.rest ?? words).join(' ')).filter(
      (word) => !PASSING.test(word),
    );
  };
  const whole = look(cut(name));
  if (whole !== null) return whole;
  for (const part of name.split(/ - |[:(|_]| (?:by|for|in|of|at|as) /i)) {
    const words = cut(part);
    for (let at = 0; at < words.length; at += 1) {
      const kind = look(words.slice(at));
      if (kind !== null) return kind;
    }
  }
  return null;
}

/** Headings that name an investment of either sort: a company, or a sponsor's fund. */
export const EITHER_INVESTMENT: ReadonlySet<string> = new Set(
  'investment|investment name|name|holding|asset|position|description'.split('|').map(headingKey),
);
