import { D } from '@pb/calc';
import type {
  ClassHeld,
  CompanyClasses,
  HoldingMovementRead,
  PositionSecurities,
  RecordLackingRead,
  SecurityHolding,
  SecurityTerms,
} from '@pb/contracts';
import {
  CLAIM_TYPES,
  CONVERTING_TYPES,
  hasExpired,
  SECURITY_TYPE,
  TYPES_OVER_A_CLASS,
} from '@pb/validation';
import { dayOf } from '../../lib/day.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatPct,
  formatPerShare,
  formatPreference,
  formatRatio,
  formatWholeDollars,
  joinList,
  labelOf,
  lowerFirst,
  MISSING,
} from '../../lib/format.js';
import {
  CAP_ON_ALL,
  CAPPED,
  countText,
  fieldOfTerm,
  FULL,
  gapWords,
  IN_SHARES,
  isByAmount,
  isNote,
  isNothing,
  isOutgrown,
  isSomething,
  ON_ELECTION,
  ON_STATED_AMOUNT,
  paysInShares,
} from './terms.js';

/*
 * What a class of shares or notes gives us, in words (docs/04, decision 0041 D21): what we hold and
 * paid, what a sale of the company brings and what it earns. A sentence says what is on record; a
 * part nobody gave is left out of it and named at the end. Nothing is worked out here: every
 * figure is the API's, written as docs/06 section 3 says.
 */

const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/* ---- What a class is beside the others ---- */

/** The classes that stand in a sale: those with shares outstanding, or with no count yet. */
const standing = (cls: SecurityHolding): boolean => !isNothing(cls.count?.outstanding);

/** What places a class among the others. */
interface Placed {
  shortName: string;
  securityType: string;
  terms: Pick<SecurityTerms, 'seniorityRank'> | null;
}

/** The classes as a sale pays them: the claims by rank, the common, then what is exercised over it. */
export function inOrder<T extends Placed>(classes: readonly T[]): T[] {
  const place = ({ securityType }: Placed): number =>
    CLAIM_TYPES.includes(securityType) ? 0 : TYPES_OVER_A_CLASS.includes(securityType) ? 2 : 1;
  const rank = ({ terms }: Placed): number => terms?.seniorityRank ?? Number.MAX_SAFE_INTEGER;
  return [...classes].sort(
    (a, b) => place(a) - place(b) || rank(a) - rank(b) || a.shortName.localeCompare(b.shortName),
  );
}

/** "Series A Preferred and Common", or "Series A Preferred, Series B Preferred and 4 more". */
function named(classes: readonly SecurityHolding[]): string {
  const names = classes.map((cls) => cls.shortName);
  return joinList(names.length <= 3 ? names : [...names.slice(0, 2), `${names.length - 2} more`]);
}

/** What a class turns into: "common", or its name where there are several classes of it. */
function common(cls: SecurityHolding, all: readonly SecurityHolding[]): string {
  const commons = all.filter((one) => one.securityType === SECURITY_TYPE.common);
  const into = commons.find((one) => one.classId === cls.terms?.underlyingClassId);
  return commons.length > 1 && into !== undefined ? into.shortName : 'common';
}

/* ---- What one of them is called ---- */

type OfType = Pick<SecurityHolding, 'securityType'>;

const ONE: Readonly<Record<string, string>> = {
  [SECURITY_TYPE.warrant]: 'a warrant',
  [SECURITY_TYPE.option]: 'an option',
  [SECURITY_TYPE.profitsInterest]: 'a unit',
};

/** One of a class, as a figure for each is told: "a share", "a note", "a warrant". */
export const oneOf = (cls: OfType): string =>
  isNote(cls) ? 'a note' : (ONE[cls.securityType] ?? 'a share');

/** What a price was paid for: "a share", and "each" for what is no share. */
const priceOf = (cls: OfType): string => (oneOf(cls) === 'a share' ? 'a share' : 'each');

/* ---- What we hold ---- */

function holdingSentence(cls: SecurityHolding): string {
  const { cost, purchases, averageCost } = cls.cost;
  const each = cls.terms?.originalIssuePrice ?? null;
  const count = countText(cls, cls.holding.held);
  const held = isByAmount(cls)
    ? `${count} of the ${cls.shortName}`
    : `${count} ${cls.shortName}${isNote(cls) && each !== null ? ` of ${formatPerShare(each)} each` : ''}`;
  if (cost === null || averageCost === null)
    return `We hold ${held}. What ${isByAmount(cls) ? 'it' : 'they'} cost is not on record.`;
  if (isNothing(cost)) return `We hold ${held}, which cost nothing.`;
  const average = purchases.length > 1 ? ' on average' : '';
  const paid = !isByAmount(cls)
    ? `${formatPerShare(averageCost)} ${priceOf(cls)}`
    : D(averageCost).eq(1)
      ? 'face value'
      : `${formatPct(averageCost, 2)} of face value`;
  return `We hold ${held}, bought at ${paid}${average}.`;
}

/* ---- What a sale brings ---- */

/** A sentence as far as the record goes, and what it lacks. */
interface Said {
  text: string;
  gaps: string[];
}

function rankWords(cls: SecurityHolding, all: readonly SecurityHolding[], paid: string): string {
  const rank = cls.terms?.seniorityRank ?? null;
  if (rank === null) return `${paid} ahead of the common`;
  const others = all.filter(
    (one) => one.classId !== cls.classId && CLAIM_TYPES.includes(one.securityType) && standing(one),
  );
  const at = (is: (theirs: number) => boolean): SecurityHolding[] =>
    others.filter((one) => {
      const theirs = one.terms?.seniorityRank ?? null;
      return theirs !== null && is(theirs);
    });
  const ahead = at((theirs) => theirs < rank);
  const beside = at((theirs) => theirs === rank);
  const place =
    ahead.length > 0 ? `after ${named(ahead)}` : rank === 1 ? 'first' : `at rank ${rank}`;
  return `${paid} ${place}${beside.length === 0 ? '' : `, side by side with ${named(beside)}`}`;
}

/** What a preferred class is paid ahead of the common: "1.0x of the issue price". */
function preferenceWords({ terms }: SecurityHolding, gaps: string[]): string {
  const multiple = terms?.preferenceMultiple ?? null;
  if (multiple === null) gaps.push('their preference');
  const base = terms?.preferenceBase ?? null;
  if (base === null) gaps.push('what the preference is on');
  if (multiple === null) return '';
  const amount = terms?.preferenceStatedAmount ?? null;
  const of =
    base === null
      ? ''
      : base === ON_STATED_AMOUNT
        ? ` of the stated amount${amount === null ? '' : ` of ${formatPerShare(amount)} a share`}`
        : base === 'preference_base.issue_price_and_accrued'
          ? ' of the issue price and unpaid dividends'
          : ' of the issue price';
  if (base === ON_STATED_AMOUNT && amount === null) gaps.push('the stated amount');
  const accrues =
    terms?.accruedInPreference === true &&
    isSomething(terms.dividendRate) &&
    base !== 'preference_base.issue_price_and_accrued';
  return `, ${formatPreference(multiple)}${of}${accrues ? ' and unpaid dividends' : ''}`;
}

/** What a preferred class takes after its preference, or in place of it. */
function restWords(cls: SecurityHolding, all: readonly SecurityHolding[], gaps: string[]): string {
  const { terms } = cls;
  const { participation = null, convertible = null } = terms ?? {};
  const ratio = cls.conversion?.stated ?? null;
  const into = common(cls, all);
  if (participation === null) gaps.push('whether they share in what is left');
  if (convertible === null) gaps.push('whether they convert');
  else if (convertible && ratio === null) gaps.push('the conversion price or ratio');
  if (participation === FULL || participation === CAPPED) {
    const rate = convertible === true ? ratio : (terms?.conversionRatioStated ?? null);
    const as =
      rate === null
        ? ` with the ${into}`
        : ` as if converted at ${convertible === true ? rate : formatRatio(rate)}`;
    const share = `, and then share in what is left${as}`;
    if (participation === FULL) return share;
    const cap = terms?.participationCapMultiple ?? null;
    const counts = terms?.participationCapBasis ?? null;
    if (cap === null) gaps.push('the cap');
    if (counts === null) gaps.push('what the cap counts');
    const upTo =
      cap === null
        ? ', up to a cap'
        : `, up to ${formatPreference(cap)}${counts === null ? '' : counts === CAP_ON_ALL ? ' in all' : ' more'}`;
    return `${share}${upTo}${convertible === true ? `, or convert into ${into}` : ''}`;
  }
  if (convertible === true)
    return `, or convert into ${into}${ratio === null ? '' : ` at ${ratio}`}`;
  return participation !== null && convertible === false ? ', and nothing more' : '';
}

function preferredSale(cls: SecurityHolding, all: readonly SecurityHolding[]): Said {
  const gaps: string[] = [];
  if ((cls.terms?.seniorityRank ?? null) === null) gaps.push('their rank');
  const place = isNothing(cls.terms?.preferenceMultiple)
    ? 'have no preference'
    : `are ${rankWords(cls, all, 'paid')}${preferenceWords(cls, gaps)}`;
  return { text: `In a sale they ${place}${restWords(cls, all, gaps)}.`, gaps };
}

/** What a note is repaid ahead of the shares, as its record has it: also where no rule works it out. */
function repaidWords(cls: SecurityHolding, gaps: string[]): string {
  const { terms } = cls;
  const inAll = terms?.saleRepaymentMultiple ?? null;
  if (inAll !== null) {
    const interest = isSomething(terms?.dividendRate) ? ' and unpaid interest' : '';
    return `, ${formatPreference(inAll)} of its face amount${interest}`;
  }
  const times = terms?.preferenceMultiple;
  if (!isSomething(times)) {
    gaps.push('what it is repaid in a sale');
    return '';
  }
  const base = terms?.preferenceBase ?? null;
  if (base === null) {
    gaps.push('what the preference is on');
    return `, ${formatPreference(times)}`;
  }
  if (base !== ON_STATED_AMOUNT)
    return `, ${formatPreference(times)} of its face amount, with unpaid interest on top`;
  const amount = terms?.preferenceStatedAmount ?? null;
  if (amount === null) gaps.push('the stated amount');
  const each = isByAmount(cls) ? 'a dollar of face value' : 'a note';
  return `, ${formatPreference(times)} of ${amount === null ? 'its stated amount' : `the stated amount of ${formatPerShare(amount)} ${each}`}`;
}

function noteSale(cls: SecurityHolding, all: readonly SecurityHolding[]): Said {
  const gaps: string[] = [];
  const { terms } = cls;
  if ((terms?.seniorityRank ?? null) === null) gaps.push('its rank');
  const amount = repaidWords(cls, gaps);
  let converts = '';
  if (CONVERTING_TYPES.includes(cls.securityType)) {
    const price = terms?.saleConversionPrice ?? null;
    if ((terms?.convertible ?? null) === null) gaps.push('whether it converts');
    else if (terms?.convertible === true) {
      if (price === null) gaps.push('the conversion price');
      const at = price === null ? '' : ` at ${formatPerShare(price)} a share`;
      converts = `, or converts into ${common(cls, all)}${at}`;
    }
  }
  return { text: `In a sale it is ${rankWords(cls, all, 'repaid')}${amount}${converts}.`, gaps };
}

function commonSale(cls: SecurityHolding, all: readonly SecurityHolding[]): Said {
  const ahead = all.filter((one) => CLAIM_TYPES.includes(one.securityType) && standing(one));
  const text =
    ahead.length === 0
      ? 'In a sale they share in all of the equity: no class on record is paid before them.'
      : `In a sale they share in what is left once ${named(ahead)} ${ahead.length === 1 ? 'is' : 'are'} paid.`;
  return { text, gaps: [] };
}

/** Of a class whose last day has passed: what it was, and that a sale pays nothing for it. */
const isOverWords = (what: string, { terms }: SecurityHolding): Said => ({
  text: `${what} until ${formatDate(terms?.expiryDate ?? null)}. That day has passed, so a sale pays nothing for them.`,
  gaps: [],
});

/** What a warrant or an option buys and when, and what it is worth then. */
function warrantSale(cls: SecurityHolding, all: readonly SecurityHolding[], asOf: string): Said {
  const gaps: string[] = [];
  const { terms } = cls;
  const buys = all.find((one) => one.classId === terms?.underlyingClassId);
  const price = terms?.exercisePrice ?? null;
  const until = terms?.expiryDate ?? null;
  if (hasExpired(cls.securityType, until, asOf))
    return isOverWords(
      `Each could buy one share${buys === undefined ? '' : ` of ${buys.shortName}`}${price === null ? '' : ` at ${formatPerShare(price)}`}`,
      cls,
    );
  if (buys === undefined) gaps.push('the class it buys');
  if (price === null) gaps.push('the exercise price');
  const what =
    `Each buys one share${buys === undefined ? '' : ` of ${buys.shortName}`}` +
    (price === null ? '' : ` at ${formatPerShare(price)}`) +
    (until === null ? '.' : `, until ${formatDate(until)}.`);
  return {
    text:
      price === null
        ? what
        : `${what} In a sale it is worth what a share of common is paid above that price.`,
    gaps,
  };
}

function profitsSale(cls: SecurityHolding, asOf: string): Said {
  const { terms, securityType } = cls;
  if (hasExpired(securityType, terms?.expiryDate, asOf)) return isOverWords('They took part', cls);
  const above = terms?.participationThreshold ?? null;
  return above === null
    ? { text: '', gaps: ['what a share of common is paid before they take part'] }
    : {
        text: `In a sale each takes what a share of common is paid above ${formatPerShare(above)}.`,
        gaps: [],
      };
}

function saleOf(cls: SecurityHolding, all: readonly SecurityHolding[], asOf: string): Said {
  if (isNote(cls)) return noteSale(cls, all);
  switch (cls.securityType) {
    case SECURITY_TYPE.common:
      return commonSale(cls, all);
    case SECURITY_TYPE.preferred:
      return preferredSale(cls, all);
    case SECURITY_TYPE.warrant:
    case SECURITY_TYPE.option:
      return warrantSale(cls, all, asOf);
    case SECURITY_TYPE.profitsInterest:
      return profitsSale(cls, asOf);
    default:
      return {
        text: `What they are paid in a sale is ${cls.rights.length === 0 ? 'not on record' : 'in their rights'}.`,
        gaps: [],
      };
  }
}

/* ---- What it earns ---- */

const paidIn = (one: boolean): Readonly<Record<string, string>> => ({
  'dividend_form.cash': ', paid in cash',
  'dividend_form.pik_accrete': `, added to what ${one ? 'is' : 'they are'} owed (PIK)`,
  [IN_SHARES]: one
    ? ', paid in more of the same notes (PIK)'
    : ', paid in more of the same shares (PIK)',
  [ON_ELECTION]: ', in cash or in kind as chosen each time',
});

function earnsOf(cls: SecurityHolding, asOf: string): Said {
  if (!CLAIM_TYPES.includes(cls.securityType)) return { text: '', gaps: [] };
  const rate = cls.terms?.dividendRate ?? null;
  const one = isNote(cls);
  if (rate === null) return { text: '', gaps: [one ? 'its interest rate' : 'their dividend rate'] };
  if (isNothing(rate)) return { text: '', gaps: [] };
  const form = cls.terms?.dividendForm ?? null;
  const owed = cls.preference?.perShare ?? null;
  const then = `${formatPerShare(owed)} a share on ${formatDate(asOf)}`;
  const builtUp =
    cls.unpaidSince !== null
      ? `. No payment of it is on record, so all of it since ${formatDate(cls.unpaidSince)} counts as still owed${owed === null ? '' : `: ${then}`}`
      : !isSomething(cls.preference?.accrued)
        ? ''
        : form === 'dividend_form.pik_accrete'
          ? `: ${then}`
          : `. With what has built up they are owed ${then}`;
  const paid = form === null ? '' : (paidIn(one)[form] ?? '');
  return {
    text: `${one ? 'It earns' : 'They earn'} ${formatPct(rate, 2)} a year${paid}${builtUp}.`,
    gaps: form === null ? [`how the ${one ? 'interest' : 'dividend'} is paid`] : [],
  };
}

/** Of a class whose first terms start after the day looked at. */
export const notYetWords = (asOf: string): string =>
  `Its terms start after ${formatDate(asOf)}, so none of them counts yet.`;

/** What the date of later terms is, beside the day of the ones that stand on the page. */
export const changedOnWords = ({ terms }: Pick<SecurityHolding, 'terms'>): string =>
  terms === null
    ? 'The day they changed.'
    : `The day they changed. Those shown here are from ${formatDate(terms.effectiveFrom)}.`;

/** What we hold of a class and what it gives us, sentence by sentence; what is not on record last. */
export function leadOf(
  cls: SecurityHolding,
  { asOf, classes }: Pick<PositionSecurities, 'asOf' | 'classes'>,
): string[] {
  const held = holdingSentence(cls);
  if (cls.terms === null) return [held, notYetWords(asOf)];
  const parts = [saleOf(cls, classes, asOf), earnsOf(cls, asOf)];
  const gaps = parts.flatMap((part) => part.gaps);
  return [
    held,
    ...parts.map((part) => part.text).filter((text) => text !== ''),
    ...(gaps.length === 0 ? [] : [`Not on record: ${joinList(gaps)}.`]),
  ];
}

/* ---- How it came to us, and what it is worth ---- */

const BOUGHT = 'movement_kind.purchase';
const VIA_VEHICLE = 'held_via.vehicle';

/** What a share, or a dollar of a note, was bought at: "$10.00 a share", "98.00% of face value". */
const priceWords = (cls: SecurityHolding, each: string): string =>
  isByAmount(cls)
    ? `${formatPct(each, 2)} of face value`
    : `${formatPerShare(each)} ${priceOf(cls)}`;

/** One change to what we hold of a class: "Bought 1,250,000 for $12,500,000, $10.00 a share." */
export function movementWords(moved: HoldingMovementRead, cls: SecurityHolding): string {
  const count = countText(cls, moved.shares.replace(/^-/, ''));
  const via = moved.heldVia === VIA_VEHICLE ? ', through a vehicle' : '';
  if (moved.movementKind !== BOUGHT) return `${labelOf(moved.movementKind)}: ${count}${via}.`;
  if (moved.cost === null)
    return `Bought ${count}${via}. What ${isByAmount(cls) ? 'it' : 'they'} cost is not on record.`;
  if (isNothing(moved.cost)) return `Bought ${count} for nothing${via}.`;
  const each = cls.cost.purchases.find((one) => one.key === moved.recordKey)?.pricePaid ?? null;
  return `Bought ${count} for ${formatWholeDollars(moved.cost)}${each === null ? '' : `, ${priceWords(cls, each)}`}${via}.`;
}

/** What one of ours is worth at the latest approved value, or why it is not known; null for none of ours. */
export function worthWords(cls: SecurityHolding, answer: PositionSecurities): string | null {
  if (!isHeld(cls)) return null;
  const { valuePerShare: each, valueToCost } = cls;
  if (each === null)
    return `What ${oneOf(cls)} is worth is not known. ${whyNot(cls.valueReason, cls.valueMissing, answer)}`;
  const whole = isByAmount(cls);
  const value = formatMoneyM(cls.value);
  const worth = whole
    ? `ours is worth ${formatPct(each, 2)} of its face value, ${value}`
    : `${oneOf(cls)} is worth ${formatPerShare(each)} and ours ${value}`;
  const over =
    valueToCost === null ? '' : `, ${formatMoic(valueToCost)} what ${whole ? 'it' : 'they'} cost`;
  return `At the approved value as of ${formatDate(answer.mark.periodEnd)} ${worth} in all${over}.`;
}

/** Whether any of a class is ours. */
export const isHeld = (cls: SecurityHolding): boolean => isSomething(cls.holding.held);

/** What a position is held as, in one line: "1,250,000 Series B Preferred and 50,000 Common Warrants". */
export function heldAs(classes: readonly ClassHeld[]): string {
  if (classes.length === 0) return 'No class recorded yet';
  const held = inOrder(classes).filter((cls) => !isNothing(cls.held));
  if (held.length === 0) return 'None of the classes on record';
  return joinList(
    held.map((cls) =>
      cls.held === null
        ? cls.shortName
        : `${countText(cls, cls.held)} ${isByAmount(cls) ? 'of the ' : ''}${cls.shortName}`,
    ),
  );
}

/* ---- Why a figure is not there ---- */

type Answer = Pick<PositionSecurities, 'classes' | 'company'>;

const nameIn = ({ classes }: { classes: readonly SecurityHolding[] }, id: string): string =>
  classes.find((cls) => cls.classId === id)?.shortName ?? 'a class no longer on record';

/** Of a class that grew by a dividend in shares since it was counted. */
const outgrownWords = ({ shortName, count }: SecurityHolding): string =>
  `${shortName} was last counted on ${formatDate(count?.countedOn ?? null)}, and more of it was paid to us as a dividend since. How many are outstanding now is not on record.`;

/** What a figure needs of the company as a whole and does not have: a word, or a count. */
function companyWords({ classes, company }: Answer): string {
  const names = (ids: readonly string[]): string =>
    joinList(ids.map((id) => nameIn({ classes }, id)));
  if (company.withoutCount.length > 0) {
    const outgrown = classes.filter((cls) => isOutgrown(cls, company));
    const never = company.withoutCount.filter(
      (id) => !outgrown.some(({ classId }) => classId === id),
    );
    return [
      ...(never.length === 0
        ? []
        : [`The number of shares outstanding is not on record for ${names(never)}.`]),
      ...outgrown.map(outgrownWords),
    ].join(' ');
  }
  if (company.said?.complete !== true)
    return 'Nobody has said yet that these are all the classes of the company.';
  if (company.addedSince.length > 0)
    return `${names(company.addedSince)} ${company.addedSince.length === 1 ? 'was' : 'were'} recorded after someone said that these are all the classes of the company.`;
  return 'The classes on record do not make up the whole company.';
}

/** The terms a figure lacks, class by class: "Not on record for Series B Preferred: the day count." */
function lackingWords(missing: readonly RecordLackingRead[], answer: Answer): string {
  const said = missing.flatMap(({ record, key, terms }) => {
    const cls = record === 'class' ? answer.classes.find((one) => one.classId === key) : undefined;
    if (cls === undefined) return [];
    const gaps = terms.map((term) => fieldOfTerm(term, cls)).filter((field) => field !== undefined);
    return gaps.length === 0
      ? []
      : [`Not on record for ${cls.shortName}: ${joinList([...new Set(gaps)].map(gapWords))}.`];
  });
  return said.length === 0 ? 'A term it needs is not on record.' : said.join(' ');
}

const NONE_HELD = 'We hold none of this class.';
const NO_COST_GIVEN = 'What we paid is not on record.';
const NO_VEHICLE_SHARE = 'Our share of the vehicle that holds them is not on record.';

const REASON_WORDS: Readonly<Record<string, string>> = {
  no_residual_holder: 'No class of common with shares outstanding is on record.',
  no_vehicle_share: NO_VEHICLE_SHARE,
  no_shares_held: NONE_HELD,
  cost_not_recorded: NO_COST_GIVEN,
  no_cost: 'They cost nothing.',
  no_locked_mark: 'No approved value is on record.',
  mark_above_payoff: 'The value on record is more than these shares can be paid at any price.',
  minimum_after_cash: 'A minimum return after a dividend was paid in cash is not worked out here.',
};

/** Why a figure is not there, in a sentence that says what is missing and of which class. */
export function whyNot(
  reason: string | null,
  missing: readonly RecordLackingRead[],
  answer: Answer,
  notModeled: readonly string[] = [],
): string {
  const names = notModeled.map((id) => nameIn(answer, id));
  switch (reason ?? '') {
    case 'stack_incomplete':
      return companyWords(answer);
    case 'term_missing':
      return lackingWords(missing, answer);
    case 'instrument_not_modeled':
      return names.length === 0
        ? 'The record holds a class of a kind this figure is not worked out for.'
        : `${joinList(names)} ${names.length === 1 ? 'is' : 'are'} of a kind this figure is not worked out for.`;
    case 'right_not_modeled':
      return `A right${names.length === 0 ? '' : ` of ${joinList(names)}`} changes who is paid what.`;
    default:
      return REASON_WORDS[reason ?? ''] ?? 'It cannot be worked out from what is on record.';
  }
}

/** What the record says that cannot be right; the figures beside it are worked out all the same. */
export function findingWords({
  ownership,
  classes,
}: Pick<PositionSecurities, 'ownership' | 'classes'>): string[] {
  const said = ownership.findings.map(({ code, classId }) => {
    const name = classId === null ? 'a class' : nameIn({ classes }, classId);
    switch (code) {
      case 'holding_above_outstanding':
        return `By the record we hold more ${name} than there are: check the shares held and the shares outstanding.`;
      case 'holding_below_zero':
        return `By the record more ${name} went out than we had: check what was bought and sold.`;
      case 'class_below_zero':
        return `By the record more ${name} went out than there were: check the shares outstanding.`;
      case 'pool_below_zero':
      case 'split_without_companion':
        return 'A company event on record does not add up with the shares it changed.';
    }
  });
  return [...new Set(said)];
}

/**
 * Of a class that pays its dividend in shares and was counted after what we hold of it was last on
 * record: the count holds what was paid since, and ours may not.
 */
export function behindWords({
  classes,
  movements,
}: Pick<PositionSecurities, 'classes' | 'movements'>): string[] {
  return classes.filter(isHeld).flatMap((cls) => {
    const { countedOn = null } = cls.count ?? {};
    const heldFrom = movements
      .filter(({ classId }) => classId === cls.classId)
      .map(({ movementDate }) => movementDate)
      .sort()
      .at(-1);
    if (countedOn === null || heldFrom === undefined || heldFrom >= countedOn) return [];
    if (!paysInShares(cls)) return [];
    const counted = formatDate(countedOn);
    return [
      `${cls.shortName} pays its dividend in shares and was counted on ${counted}. What we hold of it is on record from ${formatDate(heldFrom)}: if that dividend added to ours too, give what we hold from ${counted} on. Until then our part of a sale comes out too low.`,
    ];
  });
}

/**
 * What our shares cost beside what the position has at cost by its own record, while the two are
 * apart: a sale is set against the first, so a class that is missing makes its multiple wrong.
 */
export function costWords({ costApart }: Pick<PositionSecurities, 'costApart'>): string[] {
  if (costApart === null) return [];
  const { classes, onRecord, statedOn } = costApart;
  const other =
    statedOn === null
      ? `${formatWholeDollars(onRecord)} was paid in for this position`
      : `this position has ${formatWholeDollars(onRecord)} at cost as of ${formatDate(statedOn)}`;
  return [
    `By the classes on record what we hold cost ${formatWholeDollars(classes)}, and ${other}. A class, a purchase or a cost is missing here or wrong. Until it is put right, what we paid and the multiple of a sale are those of the classes alone.`,
  ];
}

/**
 * The classes whose dividend or interest in cash counts as owed for want of a payment on record: a
 * sale pays it again where it was paid, and only the day it accrues from says up to when it was.
 */
export const unpaidWords = ({ classes }: Pick<PositionSecurities, 'classes'>): string[] =>
  inOrder(classes)
    .filter(({ unpaidSince }) => unpaidSince !== null)
    .map(
      (cls) =>
        `No payment of the ${isNote(cls) ? 'interest' : 'dividend'} on ${cls.shortName} is on record, so a sale counts all of it since ${formatDate(cls.unpaidSince)} as still owed. If it was paid up to a later day, correct the day it accrues from.`,
    );

/** The classes a sale on a day leaves out because their terms start after it. */
export const notBegunWords = (
  notBegun: readonly string[],
  classes: readonly SecurityHolding[],
  asOf: string,
): string[] =>
  notBegun.map(
    (id) =>
      `${nameIn({ classes }, id)}: left out, since its terms on record start after ${formatDate(asOf)}. If it was there by then, the day in "Terms from" is too late.`,
  );

/** The classes a sale on a day leaves out because their last day has passed, each with that day. */
export const expiredWords = (classes: readonly SecurityHolding[], asOf: string): string[] =>
  classes
    .filter(({ securityType, terms }) => hasExpired(securityType, terms?.expiryDate, asOf))
    .map(
      ({ shortName, terms }) =>
        `${shortName}: nothing, since they could be exercised until ${formatDate(terms?.expiryDate ?? null)}.`,
    );

/* ---- The table of classes ---- */

/** A cell: its figure, a second line under it, and why there is none where the figure is a gap. */
export interface Cell {
  text: string;
  sub?: string;
  why?: string;
}

export interface ClassRow {
  classId: string;
  name: string;
  type: string;
  held: Cell;
  cost: Cell;
  costPerShare: Cell;
  preference: Cell;
  dividend: Cell;
  conversion: Cell;
  ourPart: Cell;
  ownership: Cell;
}

/** What a class of its kind has none of, which is another thing than a term nobody gave. */
export const NONE: Cell = { text: 'None' };
const gap = (why: string): Cell => ({ text: MISSING, why });
/** A term nobody gave, named by its field: "The liquidation preference is not on record." */
export const unsaidWords = (field: string): string =>
  `${upperFirst(gapWords(field))} is not on record.`;
const unsaid = (field: string): Cell => gap(unsaidWords(field));

function costCells(cls: SecurityHolding): Pick<ClassRow, 'cost' | 'costPerShare'> {
  const { cost, averageCost, reason } = cls.cost;
  if (isNothing(cls.holding.held)) return { cost: { text: '$0' }, costPerShare: gap(NONE_HELD) };
  const why = REASON_WORDS[reason ?? ''] ?? NO_COST_GIVEN;
  return {
    cost: cost === null ? gap(why) : { text: formatWholeDollars(cost) },
    costPerShare:
      averageCost === null
        ? gap(why)
        : isByAmount(cls)
          ? { text: formatPct(averageCost, 2), sub: 'of face value' }
          : { text: formatPerShare(averageCost) },
  };
}

function preferenceCell(cls: SecurityHolding): Cell {
  const multiple = cls.terms?.preferenceMultiple ?? null;
  if (multiple === null)
    return CLAIM_TYPES.includes(cls.securityType) ? unsaid('preferenceMultiple') : NONE;
  const base = preferenceBase(cls);
  return { text: formatPreference(multiple), ...(base === null ? {} : { sub: `of the ${base}` }) };
}

/** What a preference is a multiple of, in the words of its class: "issue price", "face amount". */
function preferenceBase(cls: SecurityHolding): string | null {
  const { terms } = cls;
  const base = terms?.preferenceBase ?? null;
  if (isNote(cls) && (base !== null || (terms?.saleRepaymentMultiple ?? null) !== null))
    return noteBaseWords(terms);
  return base === null ? null : lowerFirst(labelOf(base));
}

/** What a note is repaid a multiple of, in the words of a note. */
function noteBaseWords(terms: SecurityHolding['terms']): string {
  if ((terms?.saleRepaymentMultiple ?? null) !== null)
    return isSomething(terms?.dividendRate) ? 'face amount and interest' : 'face amount';
  return terms?.preferenceBase === ON_STATED_AMOUNT ? 'stated amount' : 'face amount';
}

function dividendCell({ terms, securityType }: SecurityHolding): Cell {
  const rate = terms?.dividendRate ?? null;
  if (rate === null) return CLAIM_TYPES.includes(securityType) ? unsaid('dividendRate') : NONE;
  if (isNothing(rate)) return NONE;
  const form = terms?.dividendForm ?? null;
  return { text: formatPct(rate, 2), ...(form === null ? {} : { sub: labelOf(form) }) };
}

function conversionCell(cls: SecurityHolding, answer: Answer): Cell {
  const { terms, conversion } = cls;
  const exercise = terms?.exercisePrice ?? null;
  if (exercise !== null) return { text: formatPerShare(exercise), sub: 'exercise price' };
  if (!CONVERTING_TYPES.includes(cls.securityType))
    return cls.securityType === SECURITY_TYPE.warrant || cls.securityType === SECURITY_TYPE.option
      ? unsaid('exercisePrice')
      : NONE;
  if (terms?.convertible === false) return NONE;
  if ((terms?.convertible ?? null) === null) return unsaid('convertible');
  const price = terms?.conversionPrice ?? null;
  if (isNote(cls))
    return price === null
      ? unsaid('conversionPrice')
      : { text: formatPerShare(price), sub: 'a share' };
  const stated = conversion?.stated ?? null;
  if (stated === null)
    return gap(whyNot(conversion?.reason ?? 'term_missing', conversion?.missing ?? [], answer));
  return {
    text: stated,
    ...(price === null ? {} : { sub: `at ${formatPerShare(price)} a share` }),
  };
}

/** Ownership to one decimal, and to two below one percent, where one would show next to nothing. */
const ownershipText = (part: string): string =>
  formatPct(part, isSomething(part) && D(part).abs().lt('0.01') ? 2 : 1);

/** What is exercised over another class, or shares in gains alone, by the many of it. */
const OVER_A_CLASS: Readonly<Record<string, { many: string; adds: string }>> = {
  [SECURITY_TYPE.warrant]: { many: 'warrants', adds: 'until exercised' },
  [SECURITY_TYPE.option]: { many: 'options', adds: 'until exercised' },
  [SECURITY_TYPE.profitsInterest]: { many: 'profits interests', adds: 'not counted' },
};

/** Our part of the company as converted, and what of ours that leaves out (docs/08, rule 15.6). */
export function ownedCell(
  answer: Pick<PositionSecurities, 'classes' | 'company' | 'ownership'>,
): Cell {
  const { asConverted, missing, notModeled } = answer.ownership;
  if (asConverted.ownership === null)
    return gap(whyNot(asConverted.reason, missing, answer, notModeled));
  const left = answer.classes
    .filter(isHeld)
    .map((cls) => OVER_A_CLASS[cls.securityType]?.many)
    .filter((many) => many !== undefined);
  return {
    text: ownershipText(asConverted.ownership),
    ...(left.length === 0 ? {} : { sub: `without our ${joinList([...new Set(left)])}` }),
  };
}

/** One class as a row of the table: every figure on the day, or why there is none. */
export function classRow(cls: SecurityHolding, answer: PositionSecurities): ClassRow {
  const { ownership } = answer;
  const uncounted = unsaidWords('sharesOutstanding');
  const noPart = isOutgrown(cls, answer.company)
    ? outgrownWords(cls)
    : 'No shares of this class are outstanding.';
  const part = cls.ownership?.part ?? null;
  const isOver = hasExpired(cls.securityType, cls.terms?.expiryDate, answer.asOf);
  const over = OVER_A_CLASS[cls.securityType]?.adds;
  const adds = !isHeld(cls) ? undefined : isOver ? 'expired' : over;
  return {
    classId: cls.classId,
    name: cls.shortName,
    type: labelOf(cls.securityType),
    held:
      cls.holding.held === null
        ? gap(NO_VEHICLE_SHARE)
        : { text: countText(cls, cls.holding.held) },
    ...costCells(cls),
    preference: preferenceCell(cls),
    dividend: dividendCell(cls),
    conversion: conversionCell(cls, answer),
    ourPart:
      cls.ourPart !== null
        ? { text: ownershipText(cls.ourPart) }
        : gap(cls.count === null ? uncounted : noPart),
    ownership:
      part !== null
        ? { text: ownershipText(part), ...(adds === undefined ? {} : { sub: adds }) }
        : gap(
            cls.count === null
              ? uncounted
              : whyNot(
                  ownership.asConverted.reason,
                  ownership.missing,
                  answer,
                  ownership.notModeled,
                ),
          ),
  };
}

/* ---- Whether the classes on record are the whole company ---- */

const sinceWords = (
  { addedSince }: CompanyClasses,
  classes: readonly SecurityHolding[],
): string => {
  const names = classes
    .filter(({ classId }) => addedSince.includes(classId))
    .map(({ shortName }) => shortName);
  return `${names.length === 0 ? 'A class' : joinList(names)} ${names.length > 1 ? 'were' : 'was'} recorded since`;
};

/** What stands: somebody's word that nothing is missing, with who and when, or why it does not hold. */
export function wholeWords(company: CompanyClasses, classes: readonly SecurityHolding[]): string {
  const { said } = company;
  if (said?.complete !== true)
    return 'Nobody has said yet that these are all the classes of this company. Our ownership and what a sale brings are worked out once somebody does: a class that is not on record would be left out of both.';
  const who = `${said.by.name} said on ${formatDate(dayOf(said.at))} that these are all the classes of this company.`;
  return company.complete
    ? who
    : `${who} ${sinceWords(company, classes)}, so it has to be said again.`;
}

/** The same as one line of what a figure still needs. */
export const wordNeeded = (company: CompanyClasses, classes: readonly SecurityHolding[]): string =>
  company.said?.complete === true
    ? `Somebody to say again that these are all the classes of this company: ${sinceWords(company, classes)}.`
    : 'Somebody to say that these are all the classes of this company.';
