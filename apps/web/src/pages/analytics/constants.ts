import { KEPT_IN_COLUMN } from '@pb/contracts';
import type { AnalyticsSummary } from '@pb/contracts';
import type { InvestmentFilters } from '../../app/queries.js';

/** The bucket lists of the exposures; vehicleByDealType is the stacked breakdown, not a dimension. */
export type DimensionKey = Exclude<keyof AnalyticsSummary['exposures'], 'vehicleByDealType'>;

/** The exposure dimensions the API buckets, in the order the selector lists them. */
const DIMENSION_KEYS: readonly DimensionKey[] = [
  'sector',
  'geography',
  'dealType',
  'vehicle',
  'sponsor',
  'vintage',
  'currency',
];

/** The same for one answer: by currency is a cut only where a position is kept in another than the book's. */
export const dimensionsOf = (exposures: AnalyticsSummary['exposures']): readonly DimensionKey[] =>
  DIMENSION_KEYS.filter((key) => exposures[key] !== undefined);

export const DIMENSION_LABELS: Record<DimensionKey, string> = {
  sector: 'Sector',
  geography: 'Geography',
  dealType: 'Deal type',
  vehicle: 'Vehicle',
  sponsor: 'Sponsor',
  vintage: 'Vintage',
  currency: 'Currency',
};

/**
 * What stands over the names of the buckets. Under "Currency" a table has the currency of its
 * amounts, and these are all in one: a bucket is of the positions that are kept in it.
 */
export const bucketHeading = (key: DimensionKey): string =>
  key === 'currency' ? KEPT_IN_COLUMN : DIMENSION_LABELS[key];

/* Investment list filters, exactly as the preview recorder expects their query keys. */
export const CREDIT_POSITIONS: InvestmentFilters = {
  dealType: 'deal_type.private_credit',
  limit: 100,
};
export const REALIZED_POSITIONS: InvestmentFilters = { active: 'false', limit: 100 };
