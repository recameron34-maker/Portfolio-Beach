import type { BookKind } from '@pb/contracts';
import { headingKey, readHeading } from './headings.js';
import { OF_ITS_EXIT } from './in-pipeline.js';
import { BOOK_KIND_SPECS } from './kinds.js';
import type { LineOver } from './line-over.js';
import { isHowItDoes } from './on-plan.js';

/*
 * The words people have for figures nobody has yet, and for the ones that came true (decision
 * 0041, D7): "Projected cash flows", "2027 budget", "Base case", "Actual". A text is taken for one
 * of them only as a whole, because the same words stand in names: "Sample Retirement Plan".
 */

/** What is a plan itself: the case an investment was made on, and what a vehicle means to commit. */
const PLANS: ReadonlySet<BookKind> = new Set(['base_case', 'base_case_year', 'commitment_plan']);
/** What nobody plans, however the sheet calls it: a rate is what a bank or a custodian published. */
const NEVER_PLANNED: ReadonlySet<BookKind> = new Set(['notice', 'exchange_rate']);
export const isOfPlans = (kind: BookKind): boolean => PLANS.has(kind);

/**
 * Whether the rows of a kind are figures that can be planned instead. A deal and a notice are on
 * record as such, and so is a plan.
 */
export const canBePlanned = (kind: BookKind): boolean =>
  BOOK_KIND_SPECS[kind].figures && !NEVER_PLANNED.has(kind) && !isOfPlans(kind);

/** What is said of a row that some words call planned, behind the words. */
export const NOT_ON_RECORD = 'and what is planned or expected is not on record.';

/** A base case is one of several: "Downside case", "Upside", "Low". The name of a fund can have such a word in it. */
const ITS_CASE =
  /\b(?:downside|upside|bear|bull|stress(?:ed)?|best|worst|low|high|lender|bank)[- ](?:case|scenario)s?\b/i;
const CALLED_SHORT =
  /^(?:downside|upside|bear|bull|stress(?:ed)?|best|worst|low|high|lender|bank)$/i;
const BASE = /\bbase\b/i;
/** Whether some words name the base case, among others or by itself. */
export const isBaseCase = (text: string): boolean => BASE.test(text);
/** Whether some words name another case and not that one. */
export const isOtherCase = (text: string): boolean =>
  !isBaseCase(text) && (ITS_CASE.test(text) || CALLED_SHORT.test(text.trim()));
/** Whether some texts are the cases of one plan and nothing else: "Downside", "Base", "Upside". */
export const areCases = (texts: ReadonlySet<string>): boolean =>
  texts.size > 1 &&
  [...texts].some(isBaseCase) &&
  [...texts].every((text) => isBaseCase(text) || isOtherCase(text));

/** Words the way headings have them, so that the plural of one is the same word. */
export const wordSet = (words: string): ReadonlySet<string> =>
  new Set(words.split(' ').map(headingKey));

/** Words for what is planned, beside the ones that every heading is read by ("budget", "forecast"). */
const PLANNED = wordSet(
  'expected expect expectation anticipated upcoming future outlook planning guidance tentative',
);
/** Words that say so only beside others that say "actual". */
const LOOSELY = wordSet('estimated model modelled modeled assumed assumption target');
/** Words for something that is named and has not happened, and what can still be missing for it. */
interface Awaited {
  words: ReadonlySet<string>;
  /** "Not yet paid", "awaiting signature". */
  missing: ReadonlySet<string>;
}
const PLEDGED: Awaited = {
  words: wordSet('pending proposed prospective pipeline unsigned indicative verbal soft circled'),
  missing: new Set(
    'closed signed confirmed approved accepted closing signature confirmation approval'.split(' '),
  ),
};
/** By the kind of row: a payment not yet made is none, and a commitment not yet called is one. */
const AWAITED: Partial<Record<BookKind, Awaited>> = {
  cash_flow: {
    words: wordSet('pending proposed scheduled prospective pipeline unpaid unsettled indicative'),
    missing: new Set(
      (
        'paid settled received made sent wired funded called drawn closed confirmed payment ' +
        'settlement receipt funds funding confirmation approval'
      ).split(' '),
    ),
  },
  commitment: PLEDGED,
  client_commitment: PLEDGED,
  holding: {
    words: wordSet('proposed prospective pipeline'),
    missing: new Set('closed signed approved closing signature approval'.split(' ')),
  },
};
const NOT_YET =
  /^(?:not (?:yet )?(?:been )?|(?:yet )?to be |awaiting |waiting for |subject to )([a-z]+)$/i;
/** What says that figures are the ones that came true. */
const ACTUAL = wordSet('actual historical historic reported');
/** What a plan can be a plan of, and what it can be besides. */
const NEUTRAL = wordSet(
  'cash flow figure value amount number capital call contribution distribution drawdown funding ' +
    'commitment investment transaction activity payment proceeds inflow outflow receipt exit ' +
    'closing realization sale fee valuation nav result data period financial performance metric ' +
    'kpi quarter year month annual quarterly monthly full next remaining only draft final ' +
    'approved unapproved revised latest updated original initial management sponsor gp board our ' +
    'the of for and or in only case scenario version v1 v2 v3 v4 what we liquidity',
);
const A_CASE =
  /^(?:(?:base|upside|downside|management|sponsor|gp|underwriting|lender|bank|stress|best|worst|low|high|mid|bear|bull) case|(?:scenario|case) [a-z\d]{1,2})$/i;
/** A plan by itself can be a client's. */
const PLAN_ALONE = /^(?:the )?plans?$/i;
const LONGEST_SAID = 60;
/** Most texts of a file are none of these, and a heading takes longer to read than this. */
const COULD_SAY =
  /forecast|fcst|budget|proj|plan|expect|anticipat|upcoming|future|outlook|guidance|tentative|case|scenario|est|model|assum|target|underwrit|\d\d ?[befp]\b/i;
const COULD_AWAIT =
  /pending|propos|schedul|prospect|pipeline|unpaid|unsettled|unsigned|indicativ|verbal|soft|^(?:not|to be|yet|awaiting|waiting|subject) /i;

/**
 * Whether some words say that figures are planned, and nothing else: "Projected cash flows", "2027
 * budget". With the kind of the rows they can also say that one is still awaited: "Pending".
 */
export function isPlanned(text: string, isLoose = false, kind?: BookKind): boolean {
  const plain = text.trim();
  if (plain === '' || plain.length > LONGEST_SAID || isHowItDoes(kind, plain)) return false;
  const awaited = kind === undefined || !COULD_AWAIT.test(plain) ? undefined : AWAITED[kind];
  const missing = NOT_YET.exec(plain)?.[1]?.toLowerCase() ?? '';
  if (awaited?.missing.has(missing) === true) return true;
  if (awaited === undefined && !COULD_SAY.test(plain)) return false;
  if (A_CASE.test(plain)) return true;
  if (!isLoose && PLAN_ALONE.test(plain)) return false;
  const { core, flags } = readHeading(plain);
  const said = (word: string): boolean =>
    PLANNED.has(word) || awaited?.words.has(word) === true || (isLoose && LOOSELY.has(word));
  const words = core.split(' ').filter((word) => word !== '' && !NEUTRAL.has(word));
  const isSaid = flags.has('forecast') || (isLoose && flags.has('estimate')) || words.some(said);
  return isSaid && words.every(said);
}

/** Whether some words say that figures are the ones that came true, and nothing else. */
export function isActual(text: string): boolean {
  const plain = text.trim();
  if (plain === '' || plain.length > LONGEST_SAID || !/actual|histor|reported/i.test(plain))
    return false;
  const words = readHeading(plain).core.split(' ');
  return (
    words.some((word) => ACTUAL.has(word)) &&
    words.every((word) => ACTUAL.has(word) || NEUTRAL.has(word))
  );
}

/** What a label over some rows is called whose value says which figures they are: "Scenario: Budget". */
const OF_FIGURES = /^(?:scenario|case|version|basis|status|type|figures?|data)$/i;

/** "Base case", "Base": a line over the rows of the base case. A company can have the word in its name. */
const THE_BASE = /^(?:the )?base(?:[- ](?:case|scenario))?s?$/i;

/**
 * What a line alone over some rows says of whether they came true; null when it says nothing of
 * it. Over the rows of a plan the base case is what is on record, and another case is not.
 */
export function planOf(
  { whole, label }: LineOver,
  kind: BookKind,
  isLoose: boolean,
): 'planned' | 'actual' | null {
  if (label !== null && !OF_FIGURES.test(label.trim())) return null;
  if (isOfPlans(kind))
    return THE_BASE.test(whole.trim()) ? 'actual' : isOtherCase(whole) ? 'planned' : null;
  if (isActual(whole)) return 'actual';
  // "Planned exits" stands over what is still held.
  if (kind === 'holding' && OF_ITS_EXIT.test(whole)) return null;
  return isPlanned(whole, isLoose || label !== null, kind) ? 'planned' : null;
}
