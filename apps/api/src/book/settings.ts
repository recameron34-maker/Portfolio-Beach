import type { UnderwritingRevenueBounds } from '@pb/contracts';
import type { AccountingRuleConfig } from '@pb/validation';
import type { NoticeCheckSettings, SettlementRule } from '@pb/workflows';
import type { CheckTolerances } from '../against-record/lines.js';
import { noticeCheckSettingsOf } from '../capital/notice-checks.js';
import { settlementRuleOf } from '../capital/settlement.js';
import { configDecimal, configError, configInteger, configString } from '../common/definitions.js';
import { intakeSettingsOf } from '../intake/stage.js';
import { suggestionSettingsOf } from '../suggestions/settings.js';
import { tolerancesOf } from '../underwriting/comparison.js';
import type { UnderwritingDefinitions } from '../underwriting/comparison.js';
import { revenueBoundsOf } from '../underwriting/drafts.js';

/** From where on a company's figures are more likely written in two units than true: the import's own limits. */
export type SanityLimits = Pick<AccountingRuleConfig, 'ebitdaMarginAbsMax' | 'evToEbitdaMax'>;

/** The share above which each term of a fund is asked about: more often a slip, or two columns changed over. */
export type UnusualTerms = Readonly<
  Record<'managementFee' | 'carriedInterest' | 'preferredReturn', string>
>;

/** What config/definitions.json says about the book (decision 0041, rule 9). */
export interface BookSettings {
  /** The one currency the book holds until a later slice: a row in another is a problem that says so. */
  currency: string;
  maxRows: number;
  /** How far a date may sit from a quarter end and still report for that quarter: the tolerance the pages use. */
  quarterTolerance: number;
  /** How many days apart two flows, or two notices, of one amount may be and still read like one with a slip in it. */
  sameFlowDays: number;
  /** How far apart the balances of a statement may be and still add up: the tolerances of the valuation suggestions. */
  tie: CheckTolerances;
  sanity: SanityLimits;
  unusualTerms: UnusualTerms;
  /** The revenue the plan of a base case may hold. */
  revenueBounds: UnderwritingRevenueBounds;
  /** How many points of a gross IRR make no difference: the tolerance a position is compared with its base case by. */
  irrTolerance: string;
  /** Which payment on record answers a capital notice. */
  settlement: SettlementRule;
  /** From where on a notice stands out beside what is on record of our accounts in its fund. */
  noticeChecks: NoticeCheckSettings;
}

export interface BookDefinitions extends UnderwritingDefinitions {
  book?: unknown;
  capitalActivity?: unknown;
  priorYearPeriodEndToleranceDays?: unknown;
  unitSanityBoundsUsd?: { revenueMin?: unknown; revenueMax?: unknown };
}

function unusualTermsOf(value: unknown): UnusualTerms {
  const above = (value ?? {}) as Record<string, unknown>;
  const share = (name: string): string =>
    configDecimal(above[name], `book.askAboutTermsAbove.${name}`).toFixed();
  return {
    managementFee: share('managementFee'),
    carriedInterest: share('carriedInterest'),
    preferredReturn: share('preferredReturn'),
  };
}

export function bookSettingsOf(definitions: BookDefinitions): BookSettings {
  const book = (definitions.book ?? {}) as Record<string, unknown>;
  const currency = configString(book.currency, 'book.currency');
  if (!/^[A-Z]{3}$/.test(currency)) throw configError('book.currency');
  return {
    currency,
    maxRows: configInteger(book.maxRowsPerFile, 'book.maxRowsPerFile'),
    sameFlowDays: configInteger(book.sameFlowDays, 'book.sameFlowDays'),
    tie: suggestionSettingsOf(definitions),
    sanity: intakeSettingsOf(definitions).rules,
    unusualTerms: unusualTermsOf(book.askAboutTermsAbove),
    revenueBounds: revenueBoundsOf(definitions),
    irrTolerance: tolerancesOf(definitions).irrTolerance.toFixed(),
    settlement: settlementRuleOf(definitions),
    noticeChecks: noticeCheckSettingsOf(definitions),
    quarterTolerance: configInteger(
      definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    ),
  };
}
