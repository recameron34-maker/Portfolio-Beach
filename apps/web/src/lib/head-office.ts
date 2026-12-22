import type { CompanyHq } from '@pb/contracts';
import { countryNameOf } from '@pb/validation';

/* Where a company has its head office, and why the map cannot show it, in words. */

/** "Austin, United States", or the one of the two that is recorded. */
export const headOfficeText = (hq: Pick<CompanyHq, 'city' | 'country'> | null): string =>
  hq === null
    ? 'Not recorded'
    : [hq.city, hq.country === null ? null : countryNameOf(hq.country)]
        .filter((part) => part !== null)
        .join(', ');

const WHY: Readonly<Record<NonNullable<CompanyHq['unplaced']>, string>> = {
  no_city: 'Its city is not recorded.',
  no_country: 'Its country is not recorded.',
  city_not_listed: 'It is not on the list of cities the map is drawn from.',
  several_cities:
    'More than one city there has this name. Record it with its region, such as "Columbus, Ohio".',
};

/** Why a head office that is recorded is not on the map; null for one that is. */
export function whyUnplaced(hq: CompanyHq | null): string | null {
  const why = hq?.unplaced ?? null;
  return why === null ? null : WHY[why];
}
