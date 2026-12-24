import { describe, expect, it } from 'vitest';
import type { CompanyHq } from '@pb/contracts';
import { headOfficeText, whyUnplaced } from './head-office.js';

const nowhere = (
  city: string | null,
  country: string | null,
  unplaced: CompanyHq['unplaced'],
): CompanyHq => ({ city, country, latitude: null, longitude: null, unplaced });

describe('a head office in words', () => {
  it.each<[CompanyHq | null, string, string | null]>([
    [
      { city: 'Austin', country: 'US', latitude: 30.27, longitude: -97.74, unplaced: null },
      'Austin, United States',
      null,
    ],
    [null, 'Not recorded', null],
    [nowhere(null, 'DE', 'no_city'), 'Germany', 'Its city is not recorded.'],
    [nowhere('Leeds', null, 'no_country'), 'Leeds', 'Its country is not recorded.'],
    [
      nowhere('Columbus', 'US', 'several_cities'),
      'Columbus, United States',
      'More than one city there has this name. Record it with its region, such as "Columbus, Ohio".',
    ],
    [
      nowhere('Nowhere Junction', 'US', 'city_not_listed'),
      'Nowhere Junction, United States',
      'It is not on the list of cities the map is drawn from.',
    ],
  ])('%j', (hq, text, why) => {
    expect(headOfficeText(hq)).toBe(text);
    expect(whyUnplaced(hq)).toBe(why);
  });
});
