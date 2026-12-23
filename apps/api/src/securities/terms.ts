import { D, daysBetween } from '@pb/calc';
import type { SecuritiesTerm } from '@pb/calc';
import type { SecurityTerms, SettledBy, SettledTerm } from '@pb/contracts';
import type { PositionSecurityRecords, SecurityClassVersionRow } from '@pb/db';
import { CONVERTING_TYPES, NOTE_TYPES, SECURITY_TYPE, TYPES_OVER_A_CLASS } from '@pb/validation';

/*
 * The terms of a class on a date (decision 0041, D21; docs/08 section 15). A record states what
 * its source states and nothing more, so two things happen before a rule reads it, both here and
 * nowhere else:
 *
 * - A version leaves out what did not change: the terms from its day on are what it states and,
 *   for the rest, what the versions before it stated.
 * - A few terms are not on the sheet a person fills because its other words settle them: a
 *   dividend that accrues to the preference is in the preference. Each such rule is written below
 *   by name and travels with the answer, so a page can say why a term is known. A term no rule
 *   settles stays missing and is asked for: never a usual value (D11).
 */

const {
  common: COMMON,
  preferred: PREFERRED,
  loanNote: LOAN_NOTE,
  profitsInterest: PROFITS_INTEREST,
} = SECURITY_TYPE;
const ISSUE_PRICE = 'preference_base.issue_price';
const ISSUE_PRICE_AND_ACCRUED = 'preference_base.issue_price_and_accrued';
const STATED_AMOUNT = 'preference_base.stated_amount';
export const SHARES_IN_WHAT_IS_LEFT: readonly (string | null)[] = [
  'participation.full',
  'participation.capped',
];
const ACCRUES = 'dividend_form.pik_accrete';
/** The forms in which a dividend that does not carry forward leaves nothing owed (rule 15.1). */
const PAID_OR_LOST: readonly (string | null)[] = ['dividend_form.cash', 'dividend_form.pik_shares'];
const CONVERTS_WITH_THE_SHARES = 'accrued_on_conversion.converts';

/** A term a version may state; its date, its name and its currency are always its own. */
export type StatedTerm = Exclude<
  keyof SecurityTerms,
  'effectiveFrom' | 'nameInDocuments' | 'currency'
>;

/** Every term of one version of a class, as the record states it. */
export function termsOf(v: SecurityClassVersionRow): SecurityTerms {
  return {
    effectiveFrom: v.effectiveFrom,
    nameInDocuments: v.nameInDocuments,
    currency: v.currency,
    votesPerShare: v.votesPerShare,
    votesAsConverted: v.votesAsConverted,
    parValue: v.parValue,
    originalIssuePrice: v.originalIssuePrice,
    underlyingClassId: v.underlyingClassId,
    seniorityRank: v.seniorityRank,
    preferenceMultiple: v.preferenceMultiple,
    preferenceBase: v.preferenceBase,
    preferenceStatedAmount: v.preferenceStatedAmount,
    participation: v.participation,
    participationCapMultiple: v.participationCapMultiple,
    participationCapBasis: v.participationCapBasis,
    minimumMultiple: v.minimumMultiple,
    minimumReturnRate: v.minimumReturnRate,
    dividendRate: v.dividendRate,
    dividendCumulative: v.dividendCumulative,
    dividendForm: v.dividendForm,
    dividendElectionDefault: v.dividendElectionDefault,
    compounding: v.compounding,
    dayCount: v.dayCount,
    accrualStartDate: v.accrualStartDate,
    firstCompoundingDate: v.firstCompoundingDate,
    accruedInPreference: v.accruedInPreference,
    pikIssuePrice: v.pikIssuePrice,
    fractionalShareRule: v.fractionalShareRule,
    fractionalPlaces: v.fractionalPlaces,
    convertible: v.convertible,
    conversionPrice: v.conversionPrice,
    conversionRatioStated: v.conversionRatioStated,
    conversionNumerator: v.conversionNumerator,
    accruedOnConversion: v.accruedOnConversion,
    conversionPricePlaces: v.conversionPricePlaces,
    antiDilution: v.antiDilution,
    antiDilutionCountsPreferred: v.antiDilutionCountsPreferred,
    antiDilutionCountsOptions: v.antiDilutionCountsOptions,
    antiDilutionCountsPool: v.antiDilutionCountsPool,
    antiDilutionCountsWarrants: v.antiDilutionCountsWarrants,
    exercisePrice: v.exercisePrice,
    expiryDate: v.expiryDate,
    participationThreshold: v.participationThreshold,
    maturityDate: v.maturityDate,
    saleRepaymentMultiple: v.saleRepaymentMultiple,
    saleConversionPrice: v.saleConversionPrice,
    valuationCap: v.valuationCap,
    discountRate: v.discountRate,
  };
}

/** The terms of a class from one day on. */
export interface TermsFrom {
  version: SecurityClassVersionRow;
  terms: SecurityTerms;
  /** The version each term that is given was stated in. */
  statedIn: Partial<Record<StatedTerm, string>>;
}

/**
 * The amounts a share. A split, or a new conversion price, changes what one means, so one stated
 * before is not carried past it: the version after it states its own.
 */
const A_SHARE: readonly string[] = [
  'parValue',
  'originalIssuePrice',
  'preferenceStatedAmount',
  'pikIssuePrice',
  'exercisePrice',
  'participationThreshold',
  'conversionPrice',
  'conversionRatioStated',
  'saleConversionPrice',
] satisfies StatedTerm[];

/** The two ways to state one conversion: a version that states one ends the other. */
const OTHER_WAY: Partial<Record<StatedTerm, StatedTerm>> = {
  conversionPrice: 'conversionRatioStated',
  conversionRatioStated: 'conversionPrice',
};

/**
 * The terms of one class from each day they changed, earliest first: each version with what the
 * ones before it stated and it leaves out. `restatedOn` holds the days a split or an adjusted
 * conversion price changed what an amount a share means.
 */
export function termsFromEachDay(
  versions: readonly SecurityClassVersionRow[],
  restatedOn: readonly string[] = [],
): TermsFrom[] {
  const days: TermsFrom[] = [];
  for (const version of versions) {
    const terms = termsOf(version);
    const statedIn: TermsFrom['statedIn'] = {};
    const before = days.at(-1);
    const restated =
      before !== undefined &&
      restatedOn.some((day) => before.terms.effectiveFrom < day && day <= version.effectiveFrom);
    const stated = termsOf(version);
    const take = <T extends StatedTerm>(term: T): void => {
      if (stated[term] !== null) {
        statedIn[term] = version.id;
        return;
      }
      const other = OTHER_WAY[term];
      if (
        before === undefined ||
        before.terms[term] === null ||
        (restated && A_SHARE.includes(term)) ||
        (other !== undefined && stated[other] !== null)
      ) {
        return;
      }
      terms[term] = before.terms[term];
      statedIn[term] = before.statedIn[term];
    };
    for (const term of Object.keys(stated) as (keyof SecurityTerms)[]) {
      if (term !== 'effectiveFrom' && term !== 'nameInDocuments' && term !== 'currency') take(term);
    }
    days.push({ version, terms, statedIn });
  }
  return days;
}

/** The last of the days that has come by a date. */
export const onOrBefore = <T extends { version: { effectiveFrom: string } }>(
  days: readonly T[],
  asOf: string,
): T | null => days.filter((day) => day.version.effectiveFrom <= asOf).at(-1) ?? null;

/** What the other classes of a company say about one of them. */
export interface Beside {
  /** The one class of common on record; null when there is none, or more than one. */
  common: string | null;
  /** The one class with a claim in effect on the date; null when there is none, or more than one. */
  onlyClaim: string | null;
}

/** The terms of a class as the rules read them: what is stated, and what its words settle. */
export interface ReadTerms {
  terms: SecurityTerms;
  settled: SettledTerm[];
}

/** What the words of a record settle, by rule (docs/08 section 15). A stated term is never touched. */
export function settled(
  cls: { id: string; securityType: string },
  stated: SecurityTerms,
  beside: Beside,
): ReadTerms {
  const terms = { ...stated };
  const why: SettledTerm[] = [];
  const say = <T extends StatedTerm>(term: T, value: SecurityTerms[T], by: SettledBy): void => {
    if (terms[term] !== null || value === null) return;
    terms[term] = value;
    why.push({ term, by });
  };
  const kind = cls.securityType;

  if (kind === PREFERRED) {
    if (terms.dividendCumulative === false && PAID_OR_LOST.includes(terms.dividendForm)) {
      say('accruedInPreference', false, 'not_cumulative');
      say('accruedOnConversion', 'accrued_on_conversion.forfeited', 'not_cumulative');
    }
    if (terms.dividendForm === ACCRUES) {
      say('accruedInPreference', true, 'accrues_to_the_preference');
    }
    if (terms.preferenceBase === ISSUE_PRICE_AND_ACCRUED) {
      say('accruedInPreference', true, 'preference_holds_accrued');
    }
  }
  if (CONVERTING_TYPES.includes(kind)) {
    const { conversionPrice, conversionRatioStated, underlyingClassId } = terms;
    if (conversionPrice !== null || conversionRatioStated !== null || underlyingClassId !== null) {
      say('convertible', true, 'has_conversion_terms');
    }
  }
  if (kind === PREFERRED && terms.accruedOnConversion === CONVERTS_WITH_THE_SHARES) {
    const { conversionRatioStated: ratio, preferenceBase: base } = terms;
    const divided =
      base === STATED_AMOUNT ? terms.preferenceStatedAmount : terms.originalIssuePrice;
    if (ratio !== null && divided !== null) {
      say('conversionPrice', D(divided).div(ratio).toFixed(), 'ratio_gives_the_price');
    }
  }
  if (kind === PREFERRED && terms.conversionPrice !== null) {
    if (terms.preferenceBase === STATED_AMOUNT) {
      const value = 'conversion_numerator.stated_amount';
      say('conversionNumerator', value, 'price_divides_the_stated_amount');
    } else {
      const value = 'conversion_numerator.issue_price';
      say('conversionNumerator', value, 'price_divides_the_issue_price');
    }
  }
  if (
    TYPES_OVER_A_CLASS.includes(kind) ||
    (CONVERTING_TYPES.includes(kind) &&
      (terms.convertible === true || SHARES_IN_WHAT_IS_LEFT.includes(terms.participation)))
  ) {
    say('underlyingClassId', beside.common, 'one_common_class');
  }
  if (kind === PROFITS_INTEREST) {
    say('participationThreshold', terms.exercisePrice, 'threshold_as_exercise_price');
  }
  if (NOTE_TYPES.includes(kind)) {
    const { preferenceMultiple: multiple, preferenceBase: base, dividendRate: rate } = terms;
    // What a note is owed is its face amount and its interest, so a multiple on both is what it is
    // repaid. One on the face amount, or on nobody said what, is the same when it is one or when
    // there is no interest. A note repaid nought times is none: that says nothing.
    const isSame =
      multiple !== null &&
      (base === null || base === ISSUE_PRICE) &&
      (D(multiple).eq(1) || (rate !== null && D(rate).isZero()));
    if (
      multiple !== null &&
      !D(multiple).isZero() &&
      (base === ISSUE_PRICE_AND_ACCRUED || isSame)
    ) {
      say('saleRepaymentMultiple', multiple, 'note_repaid_at_its_preference');
    }
    const {
      conversionPrice: price,
      conversionRatioStated: ratio,
      originalIssuePrice: face,
    } = terms;
    if (kind !== LOAN_NOTE && price !== null) {
      say('saleConversionPrice', price, 'note_converts_at_its_price');
    } else if (kind !== LOAN_NOTE && ratio !== null && face !== null) {
      const value = D(face).div(ratio).toFixed();
      say('saleConversionPrice', value, 'note_converts_at_its_price');
    }
  }
  if (beside.onlyClaim === cls.id) say('seniorityRank', 1, 'only_claim');
  return { terms, settled: why };
}

/** The one of them, or null when there is none or more than one. */
const theOne = (ids: readonly string[]): string | null => (ids.length === 1 ? ids[0]! : null);

/** The terms of every class of a position on a date, and what the rules read from each day on. */
export interface ClassTerms {
  id: string;
  securityType: string;
  /** What the rules read from each day the terms changed, earliest first. */
  days: (TermsFrom & ReadTerms)[];
  /** The one in effect on the date; null when none is. */
  now: (TermsFrom & ReadTerms) | null;
}

const RESTATES = ['capital_event_kind.split', 'capital_event_kind.anti_dilution_adjustment'];

/** Every class on record with its terms, as of a date. */
export function termsOnDate(records: PositionSecurityRecords, asOf: string): ClassTerms[] {
  const restatedOn = records.events
    .filter((event) => RESTATES.includes(event.eventKind))
    .map((event) => event.eventDate);
  const stated = records.classes.map((cls) => ({
    id: cls.id,
    securityType: cls.securityType,
    days: termsFromEachDay(
      records.versions.filter((version) => version.classId === cls.id),
      restatedOn,
    ),
  }));
  const beside: Beside = {
    common: theOne(
      stated.filter((c) => c.securityType === COMMON && c.days.length > 0).map((c) => c.id),
    ),
    onlyClaim: theOne(
      stated
        .filter((c) => c.securityType === PREFERRED || NOTE_TYPES.includes(c.securityType))
        .filter((c) => onOrBefore(c.days, asOf) !== null)
        .map((c) => c.id),
    ),
  };
  return stated.map((cls) => {
    const days = cls.days.map((day) => ({ ...day, ...settled(cls, day.terms, beside) }));
    return { ...cls, days, now: onOrBefore(days, asOf) };
  });
}

const CASH = 'dividend_form.cash';
const AS_CHOSEN = 'dividend_form.election';
/** What becomes of what has built up when a class converts, where the holder still gets it. */
const KEPT_ON_CONVERSION: readonly (string | null | undefined)[] = [
  'accrued_on_conversion.paid',
  CONVERTS_WITH_THE_SHARES,
];
/** The days after which a payment of it is late: a quarter, the usual time between two, and a little. */
const A_PAYMENT_LATE = 100;

/** The terms that say what a dividend or an interest leaves owed, from the day they hold. */
export type OwedBy = Pick<SecurityTerms, 'effectiveFrom'> & {
  [
    term in
      | 'dividendRate'
      | 'dividendForm'
      | 'dividendElectionDefault'
      | 'dividendCumulative'
      | 'accrualStartDate'
      | 'preferenceBase'
      | 'accruedInPreference'
      | 'convertible'
      | 'accruedOnConversion'
  ]?: SecurityTerms[term] | undefined;
};

/** Whether a sale counts what has built up: always of a note, of a preferred class where its terms say so. */
const countsWhatBuiltUp = (kind: string, terms: OwedBy): boolean =>
  NOTE_TYPES.includes(kind) ||
  terms.accruedInPreference === true ||
  terms.preferenceBase === ISSUE_PRICE_AND_ACCRUED ||
  (terms.convertible === true && KEPT_ON_CONVERSION.includes(terms.accruedOnConversion));

/**
 * The day since which a dividend or an interest that is paid in cash, and stays owed until it is,
 * counts as owed in full. The rules take what was paid off what is owed (docs/08 rule 15.1), and
 * the sheet has no line for a payment: with none on record a sale pays all of it since that day,
 * the paid part a second time. Null where nothing of it is owed, and while none is late yet.
 */
export function owedInCashSince(
  kind: string,
  days: readonly OwedBy[],
  asOf: string,
): string | null {
  const inEffect = days.filter(({ effectiveFrom }) => effectiveFrom <= asOf);
  const earning = inEffect.filter(({ dividendRate }) => !D(dividendRate ?? '0').isZero());
  const inCash = earning.find(
    ({ dividendForm: form, dividendElectionDefault: unlessChosen, dividendCumulative: stays }) =>
      stays === true && (form === CASH || (form === AS_CHOSEN && unlessChosen === CASH)),
  );
  const start = earning[0]?.accrualStartDate ?? null;
  const now = inEffect.at(-1);
  if (start === null || inCash === undefined || now === undefined) return null;
  if (!countsWhatBuiltUp(kind, now)) return null;
  const isLater = inCash !== earning[0] && inCash.effectiveFrom > start;
  const since = isLater ? inCash.effectiveFrom : start;
  return daysBetween(since, asOf) > A_PAYMENT_LATE ? since : null;
}

/**
 * What a note lacks that no rule of the library asks it for: the face amount of one note, which
 * turns a count of notes into what they are owed, and whether interest converts with it. The rules
 * read a note by its face amount and convert its interest with it, so both are asked for here
 * rather than read as if they had been said.
 */
export function noteLacks(kind: string, terms: SecurityTerms): SecuritiesTerm[] {
  if (!NOTE_TYPES.includes(kind)) return [];
  const lacks: SecuritiesTerm[] = [];
  if (terms.originalIssuePrice === null) lacks.push('originalIssuePrice');
  if (interestConverts(kind, terms) === null) lacks.push('accruedOnConversion');
  return lacks;
}

/**
 * Whether the record says what a note is repaid in a sale, and says what no rule works out: a multiple
 * of its face amount alone with its interest on top, or of an amount of its own.
 */
export function repaidByNoRule(kind: string, terms: SecurityTerms): boolean {
  const { preferenceMultiple: multiple, preferenceBase: base } = terms;
  if (!NOTE_TYPES.includes(kind) || terms.saleRepaymentMultiple !== null) return false;
  return multiple !== null && !D(multiple).isZero() && base !== null;
}

/**
 * Whether the interest of a note converts with it: null when it may have some and nobody said, true
 * when it has none. A note whose interest is given up or paid in cash is one no rule models.
 */
export function interestConverts(kind: string, terms: SecurityTerms): boolean | null {
  if (kind === LOAN_NOTE || terms.convertible !== true) return true;
  if (terms.dividendRate !== null && D(terms.dividendRate).isZero()) return true;
  if (terms.accruedOnConversion === null) return null;
  return terms.accruedOnConversion === CONVERTS_WITH_THE_SHARES;
}
