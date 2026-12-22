import type { TieTolerances } from '@pb/calc';
import type { AccountingRuleConfig } from '@pb/validation';
import type { SettlementRule } from '@pb/workflows';
import { settlementRuleOf } from '../capital/settlement.js';
import { configError, configInteger, configString } from '../common/definitions.js';
import { intakeSettingsOf } from '../intake/stage.js';
import { suggestionSettingsOf } from '../suggestions/settings.js';

/** From where on a company's figures are more likely written in two units than true: the import's own limits. */
export type SanityLimits = Pick<AccountingRuleConfig, 'ebitdaMarginAbsMax' | 'evToEbitdaMax'>;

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
  tie: TieTolerances;
  sanity: SanityLimits;
  /** Which payment on record answers a capital notice. */
  settlement: SettlementRule;
}

export interface BookDefinitions {
  book?: unknown;
  capitalActivity?: unknown;
  priorYearPeriodEndToleranceDays?: unknown;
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
    settlement: settlementRuleOf(definitions),
    quarterTolerance: configInteger(
      definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    ),
  };
}
