import { datesIn, withoutDates } from './dates.js';
import { isPart } from './headings.js';
import type { Row, Section } from './tables.js';
import { plainWords } from './words.js';

/*
 * What the rows of a list are. A fund's report sets a cost and a value beside its companies, and
 * beside its sectors, its years, its partners and the other funds of its manager as well. The word
 * over the names says which ("Company", "Sector"), or the title does ("Portfolio by industry"), or
 * the names themselves do. A sector taken for a company would be entered as one the fund holds.
 */

const setOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));

/** What companies are called over a list of them. */
const COMPANIES = setOf(
  'company investment coinvestment issuer borrower investee holding security instrument property',
);
/** What else is listed with a cost and a value. */
const OTHER_THINGS = setOf(
  'sector subsector industry geography region country location vintage year quarter period date ' +
    'stage strategy class category type currency status size level fund vehicle partnership partner ' +
    'lp investor client member metric measure item',
);
/** What stands beside those words where they head a list, and are no part of a name. */
const BESIDE_THEM = setOf(
  'name portfolio underlying investee limited main primary asset fiscal initial schedule summary ' +
    'list table detail overview consolidated condensed continued unaudited audited current active ' +
    'existing remaining realized unrealized partially fully exited new follow on direct largest top ' +
    'five ten key significant core platform and or our',
);
const STANDINGS = setOf(
  'realized unrealized partially fully exited current active existing remaining',
);
/** "Investments by sector", "Portfolio diversification": the list is sorted into something. */
const SORTED =
  /\bby (?:[a-z]+ ){0,2}(?:sector|industr|geograph|region|countr|location|vintage|year|quarter|stage|strateg|class|categor|type|currenc|status|size|fund\b|level)|\b(?:diversification|allocation|exposure|breakdown|composition|concentration|mix)\b/i;
const SCHEDULE = /\bschedule of (?:[a-z]+ )?investments?\b/i;

/** What one line over some rows says they are, or null when it does not say. */
function saidBy(text: string): 'companies' | 'others' | 'sorted' | null {
  if (SORTED.test(text)) return 'sorted';
  const words = lettersOf(text);
  const last = words.at(-1) === 'name' ? words.at(-2) : words.at(-1);
  const isOfList = words.every(
    (word) => COMPANIES.has(word) || OTHER_THINGS.has(word) || BESIDE_THEM.has(word),
  );
  // "Realized" and "Current" over some rows part the companies of a fund, and nothing else it lists.
  if (words.length > 0 && words.every((word) => STANDINGS.has(word))) return 'companies';
  if (last !== undefined && isOfList) {
    // "Portfolio funds" are what a fund of funds holds; "Fund" alone lists those of the manager.
    if (OTHER_THINGS.has(last) && !/\b(?:portfolio|underlying|investee) /i.test(text))
      return 'others';
    if (COMPANIES.has(last)) return 'companies';
  }
  return SCHEDULE.test(text) || /\bportfolio\b/i.test(text) ? 'companies' : null;
}

/** Words that make a line of text a company's: the line over the securities held in it. */
const LEGAL =
  /\b(?:inc|llc|l\.l\.c|ltd|limited|l\.?p|corp|corporation|co|company|plc|gmbh|ag|s\.?a|s\.?a\.?s|b\.?v|n\.?v|ab|holdings?|group)\b\.?/i;

/** Words a security is named with: "Class A units", "Senior note, 9.0%, due 2029". */
const SECURITY = setOf(
  'class series unit share stock note loan warrant option bond debenture equity debt interest ' +
    'membership partnership limited llc lp senior junior subordinated secured unsecured term ' +
    'revolving revolver revolvers facility preferred common ordinary convertible first second lien ' +
    'mezzanine unitranche delayed draw pik cash rate fixed floating sofr plus maturing maturity par ' +
    'principal amount voting nonvoting redeemable participating exercisable expiring rollover ' +
    'tranche and or to with due a b c d e f number percent',
);

/** What a fund has beside its companies, and what it calls some of them together. */
const NO_COMPANY = setOf(
  'cash equivalent market treasury bill receivable payable asset liability investment realized ' +
    'unrealized other all remaining miscellaneous hedge derivative adjustment reserve escrow ' +
    'subscription borrowing currency',
);
const BESIDE_IT = setOf(
  'bank money deposit restricted temporary short term net due from to accrued prepaid expense ' +
    'income fee tax interest deferred working capital partner member shareholder excess less and or ' +
    'us over hedging forward contract foreign exchange credit facility line loan fund equity ' +
    'debt rounding various small partially fully exited active current former held sold new ' +
    'existing written off portfolio company holding combined aggregate percent',
);

/** The names of sectors, regions and stages. */
const SORTS = setOf(
  'healthcare health care life science pharmaceutical biotechnology medical consumer retail staple ' +
    'discretionary food beverage leisure hospitality technology tech software hardware information ' +
    'internet digital media semiconductor telecommunication telecom communication entertainment ' +
    'industrial manufacturing aerospace defense automotive transportation logistics material ' +
    'chemical metal mining packaging construction building engineering energy power oil gas utility ' +
    'renewable infrastructure environmental financial finance insurance banking real estate business ' +
    'service education agriculture government diversified multi sector specialty distribution ' +
    'commercial professional good product north south east west northern southern eastern western ' +
    'central america american latin europe european asia asian pacific apac emea africa middle ' +
    'australia oceania united state kingdom us usa uk canada germany france italy spain netherland ' +
    'nordic scandinavia switzerland sweden norway denmark finland belgium austria ireland poland ' +
    'japan china india korea singapore brazil mexico israel international domestic global rest world ' +
    'developed emerging early late seed venture stage growth buyout expansion mezzanine distressed ' +
    'secondary primary public private listed unlisted quoted control minority majority mid large cap ' +
    'and other non percent',
);

/** Those of them that are places, and those that say how a fund came by its companies and how large they are. */
const PLACES = setOf(
  'north south east west northern southern eastern western central america american latin europe ' +
    'european asia asian pacific apac emea africa middle australia oceania united state kingdom us ' +
    'usa uk canada germany france italy spain netherland nordic scandinavia switzerland sweden ' +
    'norway denmark finland belgium austria ireland poland japan china india korea singapore ' +
    'brazil mexico israel international domestic global rest world developed emerging and other ' +
    'non percent',
);
const STAGES = setOf(
  'early late seed venture stage growth buyout expansion mezzanine distressed secondary primary ' +
    'public private listed unlisted quoted control minority majority mid large cap diversified ' +
    'multi and other non percent',
);

/** A company's name by its words alone, to find it again where a paper writes it otherwise. */
export const sameName = (company: string): string => plainWords(company).join(' ');

/** The words of a name or a title, without its numbers and dates. */
const lettersOf = (text: string): string[] =>
  plainWords(withoutDates(text, datesIn(text, null))).filter((word) => /[a-z]/.test(word));
const isMadeOf = (text: string, words: ReadonlySet<string>): boolean => {
  const own = lettersOf(text);
  return own.length > 0 && own.every((word) => words.has(word));
};
/** "Cash and cash equivalents", "Other assets less liabilities", "Unrealized investments". */
const isNoCompany = (name: string): boolean =>
  OWNERS_CAPITAL.test(name) ||
  (lettersOf(name).some((word) => NO_COMPANY.has(word)) &&
    lettersOf(name).every((word) => NO_COMPANY.has(word) || BESIDE_IT.has(word)));
const OWNERS_CAPITAL =
  /^(?:partners|members|shareholders|unitholders)['\u2019]? (?:capital|equity|deficit)\b/i;
/** "Healthcare", "Class A", "2021", "Q3 2026". */
const isSort = (name: string): boolean =>
  isMadeOf(name, SORTS) || isPart(name) || lettersOf(name).length === 0;

/** Whether some words over companies say that they are sold or still held, or null when they say neither. */
export function isSold(text: string): boolean | null {
  const words = lettersOf(text);
  if (!words.some((word) => SOLD.has(word) || HELD.has(word))) return null;
  if (
    !words.every(
      (word) => SOLD.has(word) || HELD.has(word) || BESIDE_THEM.has(word) || COMPANIES.has(word),
    )
  )
    return null;
  // "Realized and unrealized investments", "Partially realized": some of it is held.
  return !words.some((word) => HELD.has(word));
}
const SOLD = setOf('realized exited sold former disposed divested prior');
const HELD = setOf('unrealized partially partly current active existing remaining held');

/** "Net assets", "Partners' capital", "Cash": a total of what a fund has beside its companies. */
export const isOfElse = (text: string): boolean =>
  OWNERS_CAPITAL.test(text) || /\b(?:assets?|liabilit\w*|cash|capital|receivables?)\b/i.test(text);

/** What the words over some companies sort them by, and those words alone: "Healthcare (continued)". */
export function sortedBy(text: string): { by: 'place' | 'sector'; text: string } | null {
  const own = text.replace(GOES_ON, ' ').replace(SHARE, ' ').replace(/ {2,}/g, ' ').trim();
  if (!isMadeOf(own, SORTS) || isMadeOf(own, STAGES)) return null;
  return { by: isMadeOf(own, PLACES) ? 'place' : 'sector', text: own };
}
const GOES_ON = /[(,-]? ?\b(?:continued|cont['\u2019.]?d?)\b\.?\)?/i;
/** "Healthcare (18.6%)": how much of the fund they are. */
const SHARE = /[(,-]? ?\d{1,3}(?:\.\d{1,4})? ?%(?: of [a-z' \u2019]{3,40})?\)?/i;

const NUMERAL = /^(?:[ivx]{1,5}|\d{1,3})$/;

/** Whether some words are a short form of the fund's name: "Fund IV" of "Sample Oak Buyout Fund IV, L.P.". */
export function isShortOf(text: string, fund: string | null): boolean {
  const [own, words] = [plainWords(text), plainWords(fund ?? '')];
  return (
    own.length > 0 &&
    own.every((word) => words.includes(word)) &&
    words.every((word) => !NUMERAL.test(word) || own.includes(word))
  );
}

/** Whether some words have the whole of the fund's name in them, as a title does. */
export function isNamedIn(text: string, fund: string | null): boolean {
  const [own, words] = [plainWords(text), plainWords(fund ?? '')];
  return words.length > 0 && words.every((word) => own.includes(word));
}

/** "Fund III" beside "Fund IV", alone or in the title of its schedule: another fund of the same manager. */
export function isSisterOf(text: string, fund: string | null): boolean {
  const words = plainWords(fund ?? '');
  const own = plainWords(withoutDates(text, datesIn(text, null))).filter(
    (word) => words.includes(word) || !IN_TITLES.has(word),
  );
  const numbers = words.filter((word) => NUMERAL.test(word));
  return (
    /\b(?:fund|partners|l\.?p)\b/i.test(text) &&
    own.some((word) => NUMERAL.test(word) && !words.includes(word)) &&
    own.every((word) => NUMERAL.test(word) || words.includes(word)) &&
    // "Funds III and IV" is of both.
    (numbers.length === 0 || !numbers.every((word) => own.includes(word)))
  );
}
const IN_TITLES = setOf(
  'schedule investment portfolio summary statement report quarterly annual condensed consolidated ' +
    'unaudited audited continued company holding',
);

const TOTAL = /^(?:grand |sub-? ?)?totals?\b|\btotals?$/i;
/** A row that sums the rows above it: it says so, has no words, or is named after the fund itself. */
export const isTotal = (name: string, fund: string | null): boolean =>
  name === '' || TOTAL.test(name) || isShortOf(name, fund);

/** The rows of a table by what the lines over them say they are: "Portfolio by sector" begins a new list. */
export function listsIn(rows: readonly Row[]): Row[][] {
  const lists: Row[][] = [];
  rows.forEach((row, index) => {
    const last = lists.at(-1);
    const isNext = rows[index - 1]?.section.texts !== row.section.texts;
    if (last === undefined || (isNext && row.section.texts.some((text) => saidBy(text) !== null)))
      lists.push([row]);
    else last.push(row);
  });
  return lists;
}

export interface ListInput {
  rows: readonly Row[];
  /** What stands over it and over its names, the nearest last. */
  over: readonly string[];
  /** Whom they are about: companies, if that is what the list is of. */
  names: readonly string[];
  fund: string | null;
  /** It is the next page of a list of companies, whose words it may leave out. */
  goesOn: boolean;
}

/**
 * What the rows of a list are: companies, something else, both, or left open by the paper. No name
 * is taken for a company's on no word at all.
 */
export function kindOfList({
  rows,
  over,
  names,
  fund,
  goesOn,
}: ListInput): 'companies' | 'others' | 'both' | 'open' {
  const said = over.map(saidBy).findLast((one) => one !== null);
  if (names.length === 0 || isFamily(rows, names, fund)) return 'others';
  // A fund of funds lists funds under "Schedule of Investments", and a sector is none of them.
  if (said === 'others')
    return over.some((text) => SCHEDULE.test(text)) && !names.some(isSort) ? 'open' : 'others';
  const isNamed = names.some(hasLegalForm);
  if (said === 'sorted')
    return isNamed || new Set(rows.map(({ section }) => section.texts)).size > 1
      ? 'companies'
      : 'others';
  if (2 * names.filter(isSort).length >= names.length)
    return isNamed ? 'both' : said === 'companies' ? 'open' : 'others';
  return said === 'companies' || isNamed || goesOn ? 'companies' : 'open';
}

/**
 * Whether the rows are the funds of one manager, this one among them. Under the last of its
 * companies the fund's own name is that of their total.
 */
function isFamily(rows: readonly Row[], names: readonly string[], fund: string | null): boolean {
  const own = rows.findIndex(({ label }) => isShortOf(label.text, fund));
  const isMore = ({ label: { text } }: Row): boolean => !isTotal(text, fund) && !isNoCompany(text);
  return (
    names.some((name) => isSisterOf(name, fund)) || (own !== -1 && rows.slice(own + 1).some(isMore))
  );
}

/** Whether some words have the legal form of a company in them. */
export const hasLegalForm = (text: string): boolean => LEGAL.test(text);

/** A company, or a security of one. */
export interface Held {
  company: string;
  security: string | null;
}
/** The company of the row before, and the words that row stands under. */
export interface Before {
  company: string;
  section: Section;
}
/** Nobody for cash and what else a fund has; unnamed for a security of nobody the paper names. */
export type Holder = Held | 'nobody' | 'unnamed';

/** "Trial Cedar Holdings, Inc. (1)(a)*": the marks of its footnotes are no part of a name. */
const MARK = /(?:\((?:\d{1,2}|[a-z]|i{2,3}|iv)\)|[*\u2020\u2021\u00a7\u00b9\u00b2\u00b3])$/;
function withoutMarks(name: string): string {
  let own = name.trim();
  while (MARK.test(own)) own = own.replace(MARK, '').trim();
  return own;
}
/** "(in thousands of U.S. dollars)", "Unaudited": a remark on the figures, and nobody's name. */
const REMARK = /\b(?:thousands?|millions?|billions?|dollars?|euros?|usd|eur|gbp|(?:un)?audited)\b/i;

/**
 * Whom a row is about. A company with several securities is named once, on the first of their rows
 * or on a line over them, and the rows below carry the security alone.
 */
export function heldIn(
  { label, who, section }: Row,
  before: Before | null,
  fund: string | null,
): Holder {
  const text = label.text.trim();
  if (isNoCompany(who ?? text)) return 'nobody';
  if (who !== null && !isMadeOf(who, SECURITY)) {
    const rest = text.startsWith(who) ? text.slice(who.length).trim() : '';
    return {
      company: withoutMarks(who),
      security: isMadeOf(rest, SECURITY) ? rest : null,
    };
  }
  const of = (company: string | undefined): Holder =>
    company === undefined ? 'unnamed' : { company: withoutMarks(company), security: text };
  if (before?.section.texts === section.texts) return of(before.company);
  const over = section.texts.filter(
    (words) =>
      saidBy(words) === null &&
      lettersOf(words).length > 0 &&
      !REMARK.test(words) &&
      !isShortOf(words, fund),
  );
  // Nothing new is named over them: they go on from the page before.
  if (over.length === 0) return of(before?.company);
  const names = over.filter((words) => !isSort(words));
  return of(names.findLast((words) => LEGAL.test(words)) ?? names.at(-1));
}
