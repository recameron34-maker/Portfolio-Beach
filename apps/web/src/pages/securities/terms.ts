import { D } from '@pb/calc';
import type { SecuritiesTerm } from '@pb/calc';
import type { CompanyClasses, SecurityHolding, SecurityTerms, SettledBy } from '@pb/contracts';
import {
  BOOK_KIND_SPECS,
  bookField,
  CONVERTING_TYPES,
  NOTE_TYPES,
  SECURITY_TERM_OF,
  SECURITY_TYPE,
  TYPES_OVER_A_CLASS,
} from '@pb/validation';
import type { BookField, SecurityTermField } from '@pb/validation';
import {
  formatDate,
  formatPct,
  formatPerShare,
  formatPreference,
  formatRatio,
  formatShares,
  formatWholeDollars,
  labelOf,
  lowerFirst,
  MISSING,
} from '../../lib/format.js';

/*
 * The terms of a class as its page lists them (docs/04, decision 0041 D21): part by part as its
 * form asks for them, a gap where nobody gave one, and beside a term that was not given but
 * follows from the others, why it is known. Pure, as every figure here is the API's.
 */

/** The codes of the lists that decide which other terms mean something. */
export const FULL = 'participation.full';
export const CAPPED = 'participation.capped';
export const CAP_ON_ALL = 'cap_basis.total';
export const IN_SHARES = 'dividend_form.pik_shares';
export const ON_ELECTION = 'dividend_form.election';
export const ON_STATED_AMOUNT = 'preference_base.stated_amount';
const NOT_COMPOUNDED = 'compounding.none';

export const isNote = ({ securityType }: Pick<SecurityHolding, 'securityType'>): boolean =>
  NOTE_TYPES.includes(securityType);

/** A figure that is there, and is nothing. */
export const isNothing = (figure: string | null | undefined): boolean =>
  figure !== null && figure !== undefined && D(figure).isZero();
export const isSomething = (figure: string | null | undefined): figure is string =>
  figure !== null && figure !== undefined && !D(figure).isZero();

/** A class that pays its dividend in more of itself, always or when that is chosen. */
export const paysInShares = ({ terms }: Pick<SecurityHolding, 'terms'>): boolean =>
  isSomething(terms?.dividendRate) &&
  (terms?.dividendForm === IN_SHARES || terms?.dividendForm === ON_ELECTION);

/**
 * A class with more outstanding than its latest count says: some were paid to us as a dividend after
 * that day (docs/08 section 15), so nothing is worked out from the count until a new one is given.
 */
export const isOutgrown = (
  { classId, count }: Pick<SecurityHolding, 'classId' | 'count'>,
  { withoutCount }: Pick<CompanyClasses, 'withoutCount'>,
): boolean => count !== null && withoutCount.includes(classId);

/** A note of a dollar each: the number of them is what is owed. */
export const isByAmount = (
  cls: Pick<SecurityHolding, 'securityType'> & {
    terms: Pick<SecurityTerms, 'originalIssuePrice'> | null;
  },
): boolean => {
  const each = cls.terms?.originalIssuePrice ?? null;
  return isNote(cls) && each !== null && D(each).eq(1);
};

/** How many of a class, as its page counts them: shares, notes, or dollars of face amount. */
export const countText = (cls: Parameters<typeof isByAmount>[0], count: string | null): string =>
  isByAmount(cls) ? formatWholeDollars(count) : formatShares(count);

/** Why a term nobody gave is known, by the rule that settled it (docs/08 section 15). */
const SETTLED_WORDS: Readonly<Record<SettledBy, string>> = {
  accrues_to_the_preference: 'The dividend is added to the preference.',
  preference_holds_accrued: 'The preference is on the issue price and what has accrued.',
  not_cumulative: 'A dividend that is not paid is lost, so none is owed.',
  has_conversion_terms: 'It has a conversion price, a ratio or a class it converts into.',
  one_common_class: 'It is the only class of common on record.',
  ratio_gives_the_price: 'Worked out from the ratio.',
  price_divides_the_issue_price: 'The conversion price divides the issue price.',
  price_divides_the_stated_amount: 'The conversion price divides the stated amount.',
  note_repaid_at_its_preference: 'A note is repaid at its preference.',
  note_converts_at_its_price: 'A note converts at its conversion price.',
  only_claim: 'It is the only class with a claim of its own.',
  threshold_as_exercise_price: 'It is given as the exercise price.',
};

/** What a gap is called in a sentence, where "the" and its label do not say it. */
const GAP_WORDS: Readonly<Record<string, string>> = {
  sharesOutstanding: 'the number of shares outstanding',
  termsFrom: 'the day its terms start',
  seniorityRank: 'its rank in a sale',
  preferenceBase: 'what the preference is on',
  accruedInPreference: 'whether unpaid dividends are paid with the preference',
  participation: 'whether it shares in what is left',
  capCounts: 'what the participation cap counts',
  cumulative: 'whether a dividend that is not paid stays owed',
  dividendForm: 'how the dividend is paid',
  formUnlessChosen: 'how the dividend is paid when nobody chooses',
  accruesFrom: 'the day it accrues from',
  convertible: 'whether it converts',
  convertsInto: 'the class it converts into',
  accruedOnConversion: 'what happens to what has accrued on conversion',
  antiDilution: 'whether it is protected against dilution',
  votesPerShare: 'how it votes',
};

/** "the day count", "whether it converts": a term by its field, in the middle of a sentence. */
export const gapWords = (field: string): string =>
  GAP_WORDS[field] ?? `the ${lowerFirst(bookField('security', field)?.label ?? field)}`;

export const isTerm = (key: string): key is Exclude<SecurityTermField, 'note'> =>
  key !== 'note' && Object.hasOwn(SECURITY_TERM_OF, key);

/** The field of each term a rule asks for: the sheet's own, and those that another field settles. */
const FIELD_OF: ReadonlyMap<string, string> = new Map([
  ...Object.entries(SECURITY_TERM_OF).map(([field, term]): [string, string] => [term, field]),
  ['terms', 'termsFrom'],
  ['conversionNumerator', 'conversionPrice'],
  ['participationThreshold', 'exercisePrice'],
]);

/** Where a term a figure lacks is given in the form of its class; none for a term of a company event. */
export function fieldOfTerm(
  term: SecuritiesTerm,
  { terms }: Pick<SecurityHolding, 'terms'>,
): string | undefined {
  // What a note is repaid in a sale is its preference: how many times, and of what.
  if (term === 'saleRepaymentMultiple')
    return isSomething(terms?.preferenceMultiple) ? 'preferenceBase' : 'preferenceMultiple';
  return FIELD_OF.get(term);
}

/** Whether a term nobody gave would say something, beside what the others say. */
function isAsked(key: string, securityType: string, terms: SecurityTerms): boolean {
  const earns = isSomething(terms.dividendRate);
  const buildsUp = earns && terms.dividendCumulative !== false;
  const shares = terms.participation === FULL || terms.participation === CAPPED;
  const converts = terms.convertible === true;
  const isOver = TYPES_OVER_A_CLASS.includes(securityType);
  const isProfits = securityType === SECURITY_TYPE.profitsInterest;
  switch (key) {
    // No rule reads what common was first sold for: what ours cost is its own figure.
    case 'issuePrice':
      return securityType !== SECURITY_TYPE.common;
    // Nought of anything is nought, and a note repaid once is repaid that of either.
    case 'preferenceBase':
      return NOTE_TYPES.includes(securityType)
        ? isSomething(terms.preferenceMultiple) && terms.saleRepaymentMultiple === null
        : !isNothing(terms.preferenceMultiple);
    case 'statedAmount':
      return terms.preferenceBase === ON_STATED_AMOUNT;
    case 'accruedInPreference':
      return buildsUp && !NOTE_TYPES.includes(securityType);
    case 'participationCap':
    case 'capCounts':
      return terms.participation === CAPPED;
    case 'cumulative':
    case 'dividendForm':
      return earns;
    case 'formUnlessChosen':
      return earns && terms.dividendForm === ON_ELECTION;
    case 'compounding':
    case 'dayCount':
    case 'accruesFrom':
      return buildsUp;
    case 'firstCompounding':
      return buildsUp && terms.compounding !== null && terms.compounding !== NOT_COMPOUNDED;
    case 'maturityDate':
      return securityType !== SECURITY_TYPE.safe;
    case 'convertible':
      return CONVERTING_TYPES.includes(securityType);
    // A price or a ratio says it: a note states the price, a share the ratio.
    case 'conversionPrice':
      return converts && NOTE_TYPES.includes(securityType) && terms.conversionRatioStated === null;
    case 'conversionRatio':
      return (
        (converts && !NOTE_TYPES.includes(securityType) && terms.conversionPrice === null) ||
        (!converts && terms.convertible === false && shares)
      );
    case 'convertsInto':
      return converts || isOver || (terms.convertible === false && shares);
    case 'accruedOnConversion':
      return converts && buildsUp;
    case 'antiDilution':
      return converts || (isOver && !isProfits);
    case 'expiryDate':
      return !isProfits;
    default:
      return true;
  }
}

/** One term of a class as its page shows it. */
export interface TermRow {
  field: string;
  label: string;
  text: string;
  /** The value of a list, by its code: the list says what it means. */
  code?: string;
  /** Why it is known when nobody gave it, or what else is to be said of it. */
  note?: string;
  isMissing: boolean;
}

export interface TermGroup {
  label: string;
  rows: TermRow[];
}

/** A term as text, by what its field holds; null when nobody gave it. */
export function termText(
  field: BookField,
  value: SecurityTerms[keyof SecurityTerms],
  all: readonly Pick<SecurityHolding, 'classId' | 'shortName'>[],
): string | null {
  if (value === null) return null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const text = String(value);
  if (field.type === 'quantity' && field.counts === 'price') return formatPerShare(text);
  if (field.type === 'quantity' && field.counts === 'ratio') return formatRatio(text);
  if (field.type === 'quantity') return formatShares(text);
  if (field.type === 'percent') return formatPct(text, 2);
  if (field.type === 'multiple') return formatPreference(text);
  if (field.type === 'date') return formatDate(text);
  if (field.type === 'term') return labelOf(text);
  // A class is named by its id: the one a class converts into, or that a warrant buys.
  if (field.type === 'text') return all.find((cls) => cls.classId === text)?.shortName ?? null;
  return text;
}

/** What a field of the class says on the date, with why it is known where nobody gave it. */
function saidIn(
  field: BookField,
  cls: SecurityHolding,
  terms: SecurityTerms,
  all: readonly SecurityHolding[],
): Pick<TermRow, 'note' | 'code'> & { text: string | null } {
  if (field.key === 'termsFrom') return { text: formatDate(terms.effectiveFrom) };
  if (field.key === 'sharesOutstanding')
    return cls.count === null
      ? { text: null }
      : {
          text: countText(cls, cls.count.outstanding),
          note: `Counted on ${formatDate(cls.count.countedOn)}${paysInShares(cls) ? ', with what was paid in shares by then' : ''}.`,
        };
  if (!isTerm(field.key)) return { text: null };
  if (field.key === 'conversionRatio' && terms.conversionPrice !== null && !isNote(cls))
    return {
      text: cls.conversion?.stated ?? null,
      note:
        terms.conversionNumerator === 'conversion_numerator.stated_amount'
          ? 'The stated amount over the conversion price.'
          : 'The issue price over the conversion price.',
    };
  const term = SECURITY_TERM_OF[field.key];
  const value = terms[term];
  const settled = cls.settled.find((one) => one.term === term);
  return {
    text: termText(field, value, all),
    ...(field.type === 'term' && typeof value === 'string' ? { code: value } : {}),
    ...(settled === undefined ? {} : { note: SETTLED_WORDS[settled.by] }),
  };
}

/** Every term of a class that is given or would say something, by the parts of its form. */
export function termGroups(cls: SecurityHolding, all: readonly SecurityHolding[]): TermGroup[] {
  const { terms, securityType } = cls;
  if (terms === null) return [];
  return (BOOK_KIND_SPECS.security.parts ?? []).flatMap(({ label, fields }) => {
    const rows = BOOK_KIND_SPECS.security.fields
      .filter(({ key }) => fields.includes(key))
      .filter(({ key }) => isTerm(key) || key === 'termsFrom' || key === 'sharesOutstanding')
      .flatMap((field): TermRow[] => {
        const { text, ...said } = saidIn(field, cls, terms, all);
        const row = { field: field.key, label: field.label };
        if (text !== null) return [{ ...row, text, ...said, isMissing: false }];
        const isOfType = field.forTypes === undefined || field.forTypes.includes(securityType);
        return isOfType && isAsked(field.key, securityType, terms)
          ? [{ ...row, text: MISSING, isMissing: true }]
          : [];
      });
    return rows.length === 0 ? [] : [{ label, rows }];
  });
}

/** The terms of a class that nobody gave and that would say something, by field. */
export const unsaidTerms = (cls: SecurityHolding, all: readonly SecurityHolding[]): string[] =>
  termGroups(cls, all).flatMap(({ rows }) =>
    rows.filter(({ isMissing }) => isMissing).map(({ field }) => field),
  );
