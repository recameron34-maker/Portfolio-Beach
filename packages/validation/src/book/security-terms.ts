import type { SecurityType } from '@pb/calc';
import type { SecurityTerms } from '@pb/contracts';

/*
 * What a class of shares or notes is, and which of its terms each field of the sheet gives
 * (decision 0041, D21). The checks of a row, the reads and the pages all speak of a class in
 * these words, so they are here and nowhere else.
 */

export const SECURITY_TYPE = {
  common: 'security_type.common',
  preferred: 'security_type.preferred',
  loanNote: 'security_type.shareholder_loan_note',
  convertibleNote: 'security_type.convertible_note',
  safe: 'security_type.safe',
  warrant: 'security_type.warrant',
  option: 'security_type.option',
  profitsInterest: 'security_type.profits_interest',
  other: 'security_type.other',
} as const satisfies Readonly<Record<string, SecurityType>>;

const { common, preferred, loanNote, convertibleNote, safe, warrant, option, profitsInterest } =
  SECURITY_TYPE;

/** What is owed its face amount: the rules count these by that amount, a sheet by the note. */
export const NOTE_TYPES: readonly string[] = [loanNote, convertibleNote, safe];
/** The classes with a claim of their own, paid before common and by their rank (docs/08 rule 15.7). */
export const CLAIM_TYPES: readonly string[] = [preferred, ...NOTE_TYPES];
/** The classes a holder may turn into other shares (rule 15.6). */
export const CONVERTING_TYPES: readonly string[] = [preferred, convertibleNote, safe];
/** The classes over another class: what they give is a right to its shares. */
export const TYPES_OVER_A_CLASS: readonly string[] = [warrant, option, profitsInterest];
/**
 * Whether the last day of such a class has passed: it buys nothing from the day after, and a sale
 * pays nothing for it (docs/08 section 15). No line of a sheet says that the day has come.
 */
export const hasExpired = (
  securityType: string,
  lastDay: string | null | undefined,
  on: string,
): boolean =>
  lastDay !== null &&
  lastDay !== undefined &&
  lastDay < on &&
  TYPES_OVER_A_CLASS.includes(securityType);
/** What is held for itself, and was issued at a price: every class that is not over another. */
export const ISSUED_TYPES: readonly string[] = [common, ...CLAIM_TYPES];
/** The classes that may vote. */
export const VOTING_TYPES: readonly string[] = [common, preferred];

/** The term of a class each field of its sheet gives, by the name the record and the rules have for it. */
export const SECURITY_TERM_OF = {
  issuePrice: 'originalIssuePrice',
  seniorityRank: 'seniorityRank',
  preferenceMultiple: 'preferenceMultiple',
  preferenceBase: 'preferenceBase',
  statedAmount: 'preferenceStatedAmount',
  accruedInPreference: 'accruedInPreference',
  participation: 'participation',
  participationCap: 'participationCapMultiple',
  capCounts: 'participationCapBasis',
  dividendRate: 'dividendRate',
  cumulative: 'dividendCumulative',
  dividendForm: 'dividendForm',
  formUnlessChosen: 'dividendElectionDefault',
  compounding: 'compounding',
  dayCount: 'dayCount',
  accruesFrom: 'accrualStartDate',
  firstCompounding: 'firstCompoundingDate',
  convertible: 'convertible',
  conversionPrice: 'conversionPrice',
  conversionRatio: 'conversionRatioStated',
  convertsInto: 'underlyingClassId',
  accruedOnConversion: 'accruedOnConversion',
  antiDilution: 'antiDilution',
  exercisePrice: 'exercisePrice',
  expiryDate: 'expiryDate',
  maturityDate: 'maturityDate',
  votesPerShare: 'votesPerShare',
  note: 'note',
} as const satisfies Readonly<Record<string, keyof SecurityTerms | 'note'>>;

export type SecurityTermField = keyof typeof SECURITY_TERM_OF;
export const SECURITY_TERM_FIELDS = Object.keys(SECURITY_TERM_OF) as SecurityTermField[];
