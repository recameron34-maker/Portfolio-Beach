import { currencyNamed } from './currencies.js';
import {
  headingKey,
  isWordOfHeadings,
  knownHeading,
  namesFigure,
  readHeading,
} from './headings.js';
import type { Heading } from './headings.js';
import { wordsOfName } from './names.js';
import { isSeveralNames } from './several-names.js';
import { isSaidOfSum, meansAll } from './total-names.js';
import { dateParts, dayOfNoYear, isGap, letteredPeriod, numberParts, unitNamed } from './values.js';

/*
 * What is the name of nobody (decision 0041, D51). A name goes on record from many places: a
 * column, a line over some rows, the headings of a table, its title, the tab, the file. In each of
 * them other things stand as well: "Opening cash" on a line, "In % of the vehicle" in a column of
 * vehicles, "Operating" under "Account", the labels of a page. Taken for names they become
 * companies and vehicles that nobody knows. So every reader of a name asks here first, and here
 * alone. A word is none only where nothing else can be meant: "Trial Cash Logistics Group" has the
 * word cash in it and is a company, and a deal can be called Target.
 */

const setOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));
/** Whether every word is of some lists. */
const areOf = (words: readonly string[], ...lists: readonly ReadonlySet<string>[]): boolean =>
  words.length > 0 && words.every((word) => lists.some((list) => list.has(word)));

/* ---- A number, a day, a currency ---- */

/** "3M" and "K1" are names as well, and an amount only where the sign of a currency stands with it. */
const LIKE_3M = /^(?:\d{1,2}[A-Z]|[A-Z]\d{1,3})$/;
const isNumber = (name: string): boolean => !LIKE_3M.test(name) && numberParts(name) !== null;

/** How long some figures run, with a day or without one: "LTM", "YTD 2026", "Since inception". */
const RUNS =
  /^(?:ltm|ntm|ytd|qtd|mtd|itd|(?:year|quarter|month|inception)[- ]to[- ]date|to date|since inception|last twelve months|(?:this|last|prior|current|next) (?:quarter|year|month))\b/i;
const isDay = (name: string): boolean =>
  dateParts(name) !== null ||
  dayOfNoYear(name) !== null ||
  letteredPeriod(name) !== null ||
  RUNS.test(name);
const isTime = ({ core, period, yearless }: Heading): boolean =>
  core === '' && (period !== null || yearless !== null);

/** "USD", "EUR/USD", "in $m", "In % of the vehicle": what amounts are written in. */
const isUnit = (name: string, { core, currency, unit, percent }: Heading): boolean =>
  /^in (?:%|percent\b|per cent\b)/i.test(name) ||
  (core === '' && (currency !== null || unit !== null || percent)) ||
  (name.includes('/') && name.split('/').every((part) => currencyNamed(part.trim()) !== null));

/* ---- A total, and several together ---- */

/** "Total incl. approved", "Grand total (with SRCI II)": what stands behind says what is in it. */
const TOTAL =
  /^(?:(?:grand|net|gross|portfolio|overall|fund|group|combined|sub)[ -]?)*totals?(?=\s*(?:$|[:(,;*\d-]|\b(?:incl|including|excl|excluding|with|without|before|after|of|for|in|at|as|per|by|and|less|plus|to|from|since)\b))/i;
const ENDS_AS_TOTAL = /\b(?:sub ?-? ?)?totals?\s?:?$/i;
/** Words that mean all of them beside others, and alone can be a name: "Together". */
const ALONE_A_NAME = setOf('grand both together whole entire ensemble');
const isTotalLine = (name: string, words: readonly string[]): boolean =>
  TOTAL.test(name) ||
  ENDS_AS_TOTAL.test(name) ||
  (meansAll(name) && !(words.length === 1 && ALONE_A_NAME.has(words[0] ?? '')));

const WORKED_OUT =
  /^(?:(?:simple |weighted |wtd\.? )?(?:average|avg\.?|mean)|median|min(?:imum)?|max(?:imum)?|count|check|difference|diff|variance|rounding)\s?:?$/i;

/** Who some are together, with no name for any: "Other investors", "Third parties", "Other (4)". */
const SEVERAL =
  /^(?:(?:all )?(?:the )?others?|(?:various|several|multiple|remaining|smaller|minor|sundry|misc(?:ellaneous)?\.?)(?= )|third part(?:y|ies)|external)\b/i;
const OF_WHOM = setOf(
  'all the other others various several multiple remaining smaller minor sundry misc miscellaneous ' +
    'third party parties external small three four five investors investor clients client lps lp ' +
    'limited partners funds fund companies company deals deal positions investments holdings ' +
    'vehicles vehicle sponsors managers gps names lines items assets and co invest invests ' +
    'participants syndicate direct portfolio private equity',
);
const isSeveral = (name: string, words: readonly string[]): boolean =>
  SEVERAL.test(name) && words.every((word) => OF_WHOM.has(word) || /^\d{1,3}$/.test(word));

/* ---- Money in hand, and the accounts it is in ---- */

const BESIDE_CASH = setOf(
  'opening closing beginning ending starting initial final net total available free restricted ' +
    'uninvested idle at in on hand bank banks and equivalents equivalent of the fund vehicle held ' +
    'by with as for from to balance balances position positions start end before after calls ' +
    'distributions money market funds deposit deposits short term other assets liabilities ' +
    'reserve reserves petty needed required surplus shortfall flow flows movement movements cash',
);
const SAYS_CASH =
  /\bcash\b|\bmoney market\b|\b(?:opening|closing|beginning|ending|starting|bank) balances?\b/i;
const isCash = (name: string, words: readonly string[]): boolean =>
  SAYS_CASH.test(name) && areOf(words, BESIDE_CASH);

/** What an account at a bank is for. */
const OF_ACCOUNTS = setOf(
  'account accounts acct operating operations main primary secondary current checking chequing ' +
    'savings sweep escrow reserve collection collections distribution distributions call calls ' +
    'subscription subscriptions redemption redemptions expense expenses fee fees tax payroll ' +
    'clearing settlement custody deposit deposits treasury client clients bank new old the our',
);
const SAYS_ACCOUNT = /\b(?:accounts?|acct|a\/c|operating|escrow|checking|chequing|savings)\b/i;
const SAYS_WHICH = /\b(?:main|primary|current|reserve)\b/i;
/** The one account among a few, by one word. */
const ONE_ACCOUNT = /^(?:the )?(?:main|house)$/i;
function isAccount(name: string): boolean {
  const said = name.replace(/\ba\/c\b/i, 'account').replace(/\bcapital (?=calls?\b)/i, '');
  const words = wordsOfName(said);
  const others = words.filter((word) => currencyNamed(word) === null);
  if (ONE_ACCOUNT.test(said)) return true;
  if (!SAYS_ACCOUNT.test(said) && !(others.length < words.length && SAYS_WHICH.test(said)))
    return false;
  return areOf(
    others.filter((word) => !/^\d{1,4}$/.test(word)),
    OF_ACCOUNTS,
  );
}

/* ---- Figures, and what became of an amount ---- */

/** "% of deal", "Share of each vehicle", "Number of deals". */
const OF_SOME =
  /^(?:in )?(?:%|per ?cent(?:age)?|pct\.?|shares?|number|no\.|#|count|sum|amounts?|part) (?:of|by|per)\b/i;
/** An amount that is nobody's yet, or is kept back. */
const LEFT =
  /^(?:(?:still )?(?:to be|not (?:yet )?)(?: )?(?:allocated|placed|assigned|committed|syndicated)|un(?:allocated|placed|assigned|committed|drawn|funded|called|invested)|remaining|remainder|residual|available|availability|reserves?|reserved|headroom|capacity|excess|shortfall|surplus|buffer)\b/i;
const BESIDE_LEFT = setOf(
  'still to be not yet allocated placed assigned committed syndicated unallocated unplaced ' +
    'unassigned uncommitted undrawn unfunded uncalled uninvested remaining remainder residual ' +
    'available availability reserve reserves reserved headroom capacity excess shortfall surplus ' +
    'buffer amount amounts for of the in our by commitment commitments follow on ons fees expenses ' +
    'and co invest deals investments',
);
/** Money that moves, by the lines of a plan for it: "Calls expected", "Draw from clients". */
const FLOWS = setOf(
  'calls call draw draws drawdown drawdowns contributions contribution distributions distribution ' +
    'fees expenses costs proceeds payments receipts repayments subscriptions redemptions inflows ' +
    'outflows transfers dividends taxes borrowings follow ons',
);
const BESIDE_FLOWS = setOf(
  'expected planned estimated est forecast projected upcoming future new net gross other capital ' +
    'management operating from to by for of in on the paid received due called drawn funded made ' +
    'out back into our clients client investors lps lp funds fund gps sponsors managers vehicles ' +
    'vehicle companies company portfolio deals investments co invest invests and partnership',
);
/** What makes a name of a firm of such a word: "Transfer Capital", "Ledger Asset Management". */
const OF_FIRMS = setOf('capital management asset assets bank equity credit fund partners company');
/** What some lines of a plan are, that no list of headings has. */
const NEW_ONES =
  /^(?:new|existing|expected|planned|approved|future|follow[- ]on) (?:investments?|commitments?|deals?|funds?|co-?\s?invest(?:ment)?s?)$/i;
/** Whether some words are of an amount: "Calls expected", "Unallocated", "NAV 30-Jun-26 ($m)". */
function isFigure(name: string, words: readonly string[], heading: Heading): boolean {
  if (OF_SOME.test(name) || NEW_ONES.test(name)) return true;
  const said = words.filter((word) => !/^(?:\d{1,4}|[qh][1-4])$/.test(word));
  if (LEFT.test(name) && areOf(said, BESIDE_LEFT)) return true;
  const isFlow = said.some((word) => FLOWS.has(word)) && areOf(said, FLOWS, BESIDE_FLOWS);
  if (isFlow && (said.length > 1 || heading.period !== null)) {
    // One flow with the word of a firm behind it is that firm.
    const [first = '', second = ''] = said;
    if (said.length > 2 || !FLOWS.has(first) || !OF_FIRMS.has(second)) return true;
  }
  return knownHeading(heading) === 'certain' && namesFigure(heading);
}

/** What became of an amount, or how far it is. No firm is called so. */
const STATUS = setOf(
  'requested asked offered approved accepted declined rejected withdrawn pending funded unfunded ' +
    'paid unpaid closed signed unsigned circled called drawn wired settled outstanding received ' +
    'sent expected planned estimated confirmed preliminary syndicated invested deployed raised',
);
const BESIDE_STATUS = setOf('not yet but and or by us the ic soft hard to be in part partly fully');
const isStatus = (words: readonly string[]): boolean =>
  words.some((word) => STATUS.has(word)) && areOf(words, STATUS, BESIDE_STATUS);

/** Whether two words or more are said of a sum and make no firm: "Left to commit", "Dry powder". */
const isOfSum = (name: string, words: readonly string[]): boolean =>
  words.length > 1 && isSaidOfSum(name) && !words.some((word) => OF_FIRMS.has(word));

/* ---- The heading of a column ---- */

/** Words that head columns, and that a company or a deal can be called as well. */
const NAMES_TOO = setOf(
  'approach art ask background balance bite branche broker call cap channel direction event exit exposure ' +
    'firm flow focus growth highlight hold horizon instrument land leverage margin mark maturity ' +
    'memo mobile nature opportunity origin pipeline preference priority profile profit project ' +
    'quarter rank region round section seed sequence series source spread stage stake street ' +
    'strike structure style target ticket tier title town tranche unit vertical vintage yield zip',
);
/** Investments that go by a letter or a number instead of their name: "Company A", "Fund II". */
const BY_LETTER =
  /^(?:portfolio )?(?:compan(?:y|ies)|funds?|clients?|sponsors?|managers?|deals?|projects?|vehicles?|investors?|investments?|positions?|assets?|series|gp|lp)\s(?:[A-Z]{1,2}|\d{1,3}|[IVX]{1,5})$/i;
/** Headings that every list has, and none of the records a place for. */
const ON_EVERY_LIST = /^(?:status|results?|comments?|remarks?|notes?)$/i;
/** Whether some words head columns, in a table or on a page: "Sponsor", "First close". */
const isHeading = (name: string, heading: Heading): boolean =>
  !BY_LETTER.test(name) && (knownHeading(heading) === 'certain' || ON_EVERY_LIST.test(name));
const isLabel = (name: string): boolean => isHeading(name, readHeading(name));

/* ---- A word that is of no list ---- */

const OWN_WORDS = [
  ...[ALONE_A_NAME, OF_WHOM, BESIDE_CASH, OF_ACCOUNTS, BESIDE_LEFT, FLOWS, BESIDE_FLOWS],
  ...[STATUS, BESIDE_STATUS],
];
/** Words beside the day, the unit or the state of a heading, which is one all the same. */
const BESIDE_A_HEADING = setOf(
  'dollar dollars million millions thousand thousands billion billions full whole expressed end ' +
    'ended ending quarter year month day date dated today audited unaudited estimate estimates ' +
    'final draft revised actual actuals reforecast reforecasts projection projections figures ' +
    'first second third fourth half calendar fiscal period house new existing expected also known',
);
/** "USDm", "EURk". */
const WITH_UNIT = /^([a-z]{3})(?:m|mm|mn|k|bn)$/;
/** Whether a name has a word that no list here and no heading has: whatever stands beside it, it is a name. */
const hasOwnWord = (words: readonly string[]): boolean =>
  words.some(
    (word) =>
      /^\p{L}{4,}$/u.test(word) &&
      !BESIDE_A_HEADING.has(word) &&
      !OWN_WORDS.some((list) => list.has(word)) &&
      currencyNamed(WITH_UNIT.exec(word)?.[1] ?? word) === null &&
      dayOfNoYear(`1 ${word}`) === null &&
      !headingKey(word).split(' ').some(isWordOfHeadings),
  );

/* ---- Asked by every reader of names ---- */

/** What a text is that names nobody, to follow `"X" is`. */
const WHY = {
  notYet: 'no name yet',
  number: 'a number',
  time: 'a day or a period',
  unit: 'a currency or a unit',
  total: 'a total',
  workedOut: 'worked out from the lines beside it',
  several: 'a word for several together',
  names: 'more than one name',
  cash: 'money in hand',
  account: 'a bank account',
  figure: 'a figure',
  status: 'a status',
  heading: 'the heading of a column',
} as const;
export type WhyNoName = (typeof WHY)[keyof typeof WHY];

/** Words for a name that is not given, with what is known of it behind. */
const NOT_GIVEN =
  /^(?:tb[acd]|n\/?a|unknown|unnamed|undisclosed|confidential|not (?:yet )?(?:named|disclosed|known)|various|several|multiple|sundry|misc(?:ellaneous)?\.?|see (?:below|above|notes?)|as above|ditto)(?:$|\s*[([:,-])/i;

/** What a text is that names nobody; null for one that can be a name. */
export function whyNoName(text: string): WhyNoName | null {
  const name = text.trim();
  if (name === '' || isGap(name) || NOT_GIVEN.test(name)) return WHY.notYet;
  if (BY_LETTER.test(name)) return null;
  if (isSeveralNames(name)) return WHY.names;
  if (isNumber(name)) return WHY.number;
  if (isDay(name)) return WHY.time;
  const words = wordsOfName(name);
  const isAll = isTotalLine(name, words);
  if (!isAll && WORKED_OUT.test(name)) return WHY.workedOut;
  // Most names are known by the first word of their own, and a book has thousands of them.
  if (!isAll && !isSaidOfSum(name) && hasOwnWord(words)) return null;
  const heading = readHeading(name);
  if (isTime(heading)) return WHY.time;
  if (isUnit(name, heading) || unitNamed(name) !== null) return WHY.unit;
  if (isAll) return WHY.total;
  if (isSeveral(name, words)) return WHY.several;
  if (isCash(name, words)) return WHY.cash;
  if (isAccount(name)) return WHY.account;
  const [only = ''] = words;
  if (words.length === 1 && NAMES_TOO.has(only)) return null;
  if (isFigure(name, words, heading)) return WHY.figure;
  if (isStatus(words)) return WHY.status;
  if (isOfSum(name, words)) return WHY.figure;
  return isHeading(name, heading) ? WHY.heading : null;
}

/** Whether a text is the name of nobody. */
export const isNoName = (text: string): boolean => whyNoName(text) !== null;
/** Whether a text says that its line is a total: "Portfolio total", "Total incl. approved". */
export const isTotal = (text: string): boolean => whyNoName(text) === WHY.total;
/** A total and what is worked out are lines of figures of their own, and no record that a total counts. */
export const isOfFigures = (why: WhyNoName): boolean => why === WHY.total || why === WHY.workedOut;
/** What is said of a cell that is none, to follow the text itself. */
export const saidOfNone = (why: WhyNoName, wanted = 'name'): string =>
  `is ${why}${why === WHY.names ? ', and nothing says what is of each' : ` and no ${wanted}`}`;

/** What every list of names has among them: its total, the ones it does not name, what is in the bank. */
const AMONG_NAMES: ReadonlySet<string | null> = new Set([
  WHY.total,
  WHY.workedOut,
  WHY.several,
  WHY.names,
  WHY.notYet,
]);
const OF_A_PLAN =
  /\b(?:opening|closing|beginning|ending|starting|start|end|before|after|needed)\b/i;
const isAmongNames = (name: string): boolean => {
  const why = whyNoName(name);
  return AMONG_NAMES.has(why) || (why === WHY.cash && !OF_A_PLAN.test(name));
};
/** So many names of a list are none before the list is one of something else. */
const SOME = 2;
/**
 * The names that are none, where the list they are on is one of something else: three of four are,
 * or it begins with the label of a page and has another and a quarter of them. A few beside names
 * make no other list of it: the parts of a position stand under its name, and what closes any list,
 * such as its total, says nothing of the rest. Beside another, a word that heads columns is a label
 * even where a deal could be called so.
 */
export function noneAmong(names: Iterable<string>): string[] {
  const all = [...names]
    .filter((name) => !isAmongNames(name))
    .map((name) => ({ name, isLabel: isLabel(name) }));
  const none = all.filter(({ name, isLabel: is }) => is || isNoName(name));
  const labels = none.filter(({ isLabel: is }) => is);
  const isPage =
    all[0]?.isLabel === true && labels.length >= SOME && labels.length * 4 >= all.length;
  const areFew = none.length < SOME || (all.length - none.length) * 3 > none.length;
  return areFew && !isPage ? [] : none.map(({ name }) => name);
}
export const areNoNames = (names: Iterable<string>): boolean => noneAmong(names).length > 0;
