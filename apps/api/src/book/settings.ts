import type { TieTolerances } from '@pb/calc';
import type { UnderwritingRevenueBounds } from '@pb/contracts';
import type { AccountingRuleConfig } from '@pb/validation';
import type { SettlementRule } from '@pb/workflows';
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
  /** What a row is in where nothing says otherwise, and what a total over vehicles is in (docs/08 section 19). */
  currency: string;
  maxRows: number;
  /** How far a date may sit from a quarter end and still report for that quarter: the tolerance the pages use. */
  quarterTolerance: number;
  /** How many days apart two flows, or two notices, of one amount may be and still read like one with a slip in it. */
  sameFlowDays: number;
  /** How far apart the balances of a statement may be and still add up: the tolerances of the valuation suggestions. */
  tie: TieTolerances;
  sanity: SanityLimits;
  unusualTerms: UnusualTerms;
  /** From how many times the nearest rate of its currency, up or down, an exchange rate is asked about. */
  askAboveTimes: string;
  /** The revenue the plan of a base case may hold. */
  revenueBounds: UnderwritingRevenueBounds;
  /** How many points of a gross IRR make no difference: the tolerance a position is compared with its base case by. */
  irrTolerance: string;
  /** Which payment on record answers a capital notice. */
  settlement: SettlementRule;
}

export interface BookDefinitions extends UnderwritingDefinitions {
  book?: unknown;
  fx?: { askAboveTimes?: unknown };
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
    askAboveTimes: configDecimal(definitions.fx?.askAboveTimes, 'fx.askAboveTimes').toFixed(),
    revenueBounds: revenueBoundsOf(definitions),
    irrTolerance: tolerancesOf(definitions).irrTolerance.toFixed(),
    settlement: settlementRuleOf(definitions),
    quarterTolerance: configInteger(
      definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    ),
  };
}
