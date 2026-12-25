import { currencyNamed } from './currencies.js';
import { wordsOfName } from './names.js';
import { unitNamed } from './values.js';

/*
 * Names that no record has (decision 0041, D51): words that mean all the rows of a list, and
 * phrases that are said of a sum. A name is one of these only when every word of it is, so that a
 * company called "Whole Trial Foods" or "Target Example Holdings" stays one.
 */

const setOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));

/** Words that mean every row of a list, and nothing else. */
const ALL = setOf(
  'all overall everything whole entire portfolio grand both together altogether total totals ' +
    'gesamt insgesamt alle ensemble tous toutes totaal totale totaux',
);
/** Words that can mean it, where the figures bear it out: a company can be called "Combined Holdings". */
const CAN_BE_ALL = setOf(
  'aggregate aggregated combined consolidated sum summe book fund vehicle programme program ' +
    'level our ours own',
);
/** What the rows are, and small words beside it. */
const OF_WHAT = setOf(
  'the of in for as at and a investments investment holdings positions companies funds vehicles ' +
    'programmes programs clients investors sponsors managers gps lps deals opportunities ' +
    'commitments assets names lines rows items co invest invests primaries secondaries private ' +
    'equity credit direct active current live realized unrealized realised unrealised gross net ' +
    'value cost nav first second third fourth date taken added',
);

const MONTH =
  /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/;
/** A year, a quarter or a half: "2026", "q3", "3q26", "fy26". */
const PERIOD = /^(?:(?:19|20)\d\d|(?:q|h|fy|cy)\d{1,4}|[1-4]q\d{0,4})$/;

/** The words of a name without the day, the currency and the unit that can stand beside any. */
function wordsSaid(name: string, isKept: (word: string) => boolean): string[] {
  const words = wordsOfName(name);
  const hasDay = words.some((word) => MONTH.test(word) || PERIOD.test(word));
  return words.filter((word) => {
    if (isKept(word)) return true;
    const isOfDay = MONTH.test(word) || PERIOD.test(word) || (hasDay && /^\d{1,2}$/.test(word));
    return !isOfDay && currencyNamed(word) === null && unitNamed(word) === null;
  });
}

/** Whether each word of a name is of some lists, and one at least of the first. */
function isMadeOf(name: string, ...lists: readonly ReadonlySet<string>[]): boolean {
  const [first] = lists;
  const isOf = (word: string): boolean => lists.some((list) => list.has(word));
  const words = wordsSaid(name, isOf);
  return words.every(isOf) && words.some((word) => first?.has(word) === true);
}

/** Whether a name can mean nothing but all the rows: "All investments", "Overall", "Whole portfolio". */
export const meansAll = (name: string): boolean => isMadeOf(name, ALL, OF_WHAT);

/** A word for a currency that firms are called by as well. */
const OF_FIRMS = 'sterling';
const BESIDE_A_CURRENCY = setOf(
  'denominated equivalent equiv exposure sleeve bucket book sum converted to into',
);
/** The currency that a name is, beside what the rows are: "EUR", "US dollar investments". Null for any other. */
export function currencyAsName(name: string): string | null {
  const beside = [ALL, OF_WHAT, BESIDE_A_CURRENCY];
  const said = wordsOfName(name).filter((word) => !beside.some((list) => list.has(word)));
  return said[0] === OF_FIRMS ? null : (currencyNamed(name) ?? currencyNamed(said.join(' ')));
}

/** The number of a vehicle that has no name beside it: "Fund II". */
const NUMBER_BEHIND = /\s(?:[ivx]{1,4}|\d{1,2})$/i;
/** Whether a name can mean all of them, which its figures have to bear out: "Aggregate", "Fund II". */
export const canMeanAll = (name: string): boolean =>
  isMadeOf(name.trim().replace(NUMBER_BEHIND, ''), CAN_BE_ALL, ALL, OF_WHAT);

/* ---- What is said of a sum ---- */

/** Words for what a sum is compared with, what is taken off it and what is left of it. */
const OF_A_SUM = setOf(
  'target targets targeted goal cap hardcap softcap limit limits ceiling maximum minimum max min ' +
    'size headroom capacity remaining remainder residual rest left still outstanding available ' +
    'availability reserve reserves reserved buffer uncalled undrawn unfunded uncommitted ' +
    'uninvested unallocated unspent undeployed unused committed called drawn funded invested ' +
    'allocated deployed raised closed signed approved circled pending expected administrator ' +
    'administration admin custodian auditor auditors ledger gl accounting books reported restated ' +
    'prior previous last opening closing beginning ending change changes movement movements ' +
    'increase decrease difference differences variance delta check control budget budgeted plan ' +
    'planned forecast forecasts estimate estimated actual actuals guidance pacing thereof ' +
    'excluding including incl excl before after fee fees expense expenses costs carry carried tax ' +
    'taxes hedge hedges hedging borrowing borrowings borrowed loan loans facility facilities debt ' +
    'needed required raise commit deploy dry powder ask average median weighted count number ' +
    'percentage percent ratio coverage rate fx exchange rounding adjustment adjustments accrued ' +
    'payable receivable distributed distributable recallable recycled recycling free spare ' +
    'surplus shortfall gap deficit excess soft hard',
);
/** Words beside them that name nobody either. */
const BESIDE_A_SUM = setOf(
  'from to by per with without vs versus than plus minus less more not no yet so far until till ' +
    'since into be is are was on this next day week month quarter year years quarters months ytd ' +
    'qoq yoy annual quarterly monthly end ends period periods client investor lp gp sponsor ' +
    'manager deal vehicle commitment capital cash money amount amounts call calls distribution ' +
    'distributions contribution contributions new old other others follow ons management ' +
    'performance incentive operating organizational organization setup legal audit working assets ' +
    'asset liabilities liability values figure figures sheet balance balances us we they their ' +
    'its it line open final close closings share interest income bank system list pipeline',
);
/** Whether each word of a name is one that is said of a sum, or beside one: "Left to commit". */
export const isSaidOfSum = (name: string): boolean =>
  isMadeOf(name, OF_A_SUM, BESIDE_A_SUM, OF_WHAT, ALL, CAN_BE_ALL);
/** The same of words that say so only by their place under a total: "Client commitments". */
export const canBeSaidOfSum = (name: string): boolean =>
  isSaidOfSum(name) || isMadeOf(name, BESIDE_A_SUM, OF_WHAT, ALL, CAN_BE_ALL);

/** What begins with these is a part of a sum or whose sum it is, whatever is named behind: "Of which Trial Fund II". */
const BEGINS_SO =
  /^(?:(?:of which|o\/w|thereof|davon|dont|incl|including|excl|excluding|less|plus)\b|(?:as )?(?:per|reported by|stated by)\s)/i;
export const beginsLikePart = (name: string): boolean => BEGINS_SO.test(name.trim());

/** Small words inside the names of firms and people, which are no sign of a sentence. */
const INSIDE_NAMES = setOf('of and the und et y e de la le les du des di da der den von van zu a');
/** Words that join what a sentence says, and stand in no name. */
const JOINS_WORDS = setOf(
  'for from to by per not yet still at in with without on after before than if when that what ' +
    'which who is are was be been being has have had',
);
/**
 * Whether a name is written as a sentence is, and joins its words like one: "Kept for the next
 * fund". A name goes on with a capital: "Trial Cedar (bought with its managers)".
 */
export function isSentence(name: string): boolean {
  const [, second = '', ...rest] = name.trim().split(/\s+/);
  const isPlain = (word: string): boolean =>
    /^\p{Ll}{3,}/u.test(word) && !INSIDE_NAMES.has(word) && !JOINS_WORDS.has(word);
  const behind = [second, ...rest];
  return (
    /^\p{Ll}/u.test(second) && behind.some(isPlain) && behind.some((word) => JOINS_WORDS.has(word))
  );
}
/** Whether a name has a word in small letters that names of firms are not written with. */
export const hasSmallWord = (name: string): boolean =>
  name
    .trim()
    .split(/\s+/)
    .some((word) => /^\p{Ll}{3,}/u.test(word) && !INSIDE_NAMES.has(word));
