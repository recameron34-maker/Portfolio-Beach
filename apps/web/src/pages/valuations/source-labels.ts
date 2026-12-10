import type { SuggestionBasis } from '@pb/contracts';

/*
 * The words of a valuation suggestion's source (docs/08 section 12), kept in one place: the
 * valuations pages name a suggestion's source by them, and the data dictionary says the configured
 * order of the sources in them. Display only.
 */

export const SOURCE_LABEL: Readonly<Record<SuggestionBasis, string>> = {
  capital_account_balance: 'Capital account statement',
  sponsor_equity_value: 'Sponsor report',
  held_multiple: 'Sponsor report, multiple held',
};

/** Whether a name is one of the sources; any other name has no label here. */
export const isSuggestionBasis = (value: unknown): value is SuggestionBasis =>
  typeof value === 'string' && Object.hasOwn(SOURCE_LABEL, value);
