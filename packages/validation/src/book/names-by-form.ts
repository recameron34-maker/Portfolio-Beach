import { isClientLike } from './client-names.js';
import { isCompanyLike, isSponsorsFund, mostAre } from './contents.js';

/*
 * Whose some names are where no heading says so (decision 0041, D51). The first column of a list
 * often has nothing over it, because everybody knows what it holds, and "Investment" can be over
 * companies and over funds. The form of the names tells: a pension plan is a client, "Buyout IV" the
 * fund of a sponsor, "Holdings" a company. Names that have none of these forms can be anybody's.
 */

export type ByForm = 'client' | 'fund' | 'company';

/** Whose most of some names are by their form, or null where it does not say. */
export function formOf(names: ReadonlySet<string>): ByForm | null {
  if (mostAre(names, isClientLike)) return 'client';
  if (mostAre(names, isSponsorsFund)) return 'fund';
  return mostAre(names, isCompanyLike) ? 'company' : null;
}
