import { describe, expect, it } from 'vitest';
import { CITIES_LIST } from './cities-list.js';
import { countryIn, placeOf } from './cities.js';

/** The cities of the made-up book (tools/synthetic/src/places.ts), as they are drawn there. */
const DRAWN: readonly (readonly [string, string, number, number])[] = [
  ['New York', 'US', 40.7128, -74.006],
  ['Boston', 'US', 42.3601, -71.0589],
  ['Chicago', 'US', 41.8781, -87.6298],
  ['Austin', 'US', 30.2672, -97.7431],
  ['Dallas', 'US', 32.7767, -96.797],
  ['Houston', 'US', 29.7604, -95.3698],
  ['Atlanta', 'US', 33.749, -84.388],
  ['Denver', 'US', 39.7392, -104.9903],
  ['Seattle', 'US', 47.6062, -122.3321],
  ['San Francisco', 'US', 37.7749, -122.4194],
  ['Los Angeles', 'US', 34.0522, -118.2437],
  ['San Diego', 'US', 32.7157, -117.1611],
  ['Minneapolis', 'US', 44.9778, -93.265],
  ['Nashville', 'US', 36.1627, -86.7816],
  ['Charlotte', 'US', 35.2271, -80.8431],
  ['Philadelphia', 'US', 39.9526, -75.1652],
  ['Salt Lake City', 'US', 40.7608, -111.891],
  ['Phoenix', 'US', 33.4484, -112.074],
  ['Toronto', 'CA', 43.6532, -79.3832],
  ['Vancouver', 'CA', 49.2827, -123.1207],
  ['Montreal', 'CA', 45.5019, -73.5674],
  ['London', 'GB', 51.5074, -0.1278],
  ['Manchester', 'GB', 53.4808, -2.2426],
  ['Dublin', 'IE', 53.3498, -6.2603],
  ['Paris', 'FR', 48.8566, 2.3522],
  ['Amsterdam', 'NL', 52.3676, 4.9041],
  ['Frankfurt', 'DE', 50.1109, 8.6821],
  ['Munich', 'DE', 48.1351, 11.582],
  ['Berlin', 'DE', 52.52, 13.405],
  ['Zurich', 'CH', 47.3769, 8.5417],
  ['Milan', 'IT', 45.4642, 9.19],
  ['Madrid', 'ES', 40.4168, -3.7038],
  ['Stockholm', 'SE', 59.3293, 18.0686],
  ['Copenhagen', 'DK', 55.6761, 12.5683],
  ['Oslo', 'NO', 59.9139, 10.7522],
  ['Helsinki', 'FI', 60.1699, 24.9384],
  ['Vienna', 'AT', 48.2082, 16.3738],
  ['Brussels', 'BE', 50.8503, 4.3517],
  ['Warsaw', 'PL', 52.2297, 21.0122],
  ['Sydney', 'AU', -33.8688, 151.2093],
  ['Melbourne', 'AU', -37.8136, 144.9631],
  ['Singapore', 'SG', 1.3521, 103.8198],
  ['Tokyo', 'JP', 35.6762, 139.6503],
  ['Seoul', 'KR', 37.5665, 126.978],
  ['Hong Kong', 'HK', 22.3193, 114.1694],
  ['Auckland', 'NZ', -36.8485, 174.7633],
  ['Mumbai', 'IN', 19.076, 72.8777],
  ['Bengaluru', 'IN', 12.9716, 77.5946],
];

/** Where a city stands, or why it stands nowhere. */
const said = (city: string, country: string): string => {
  const place = placeOf(city, country);
  return place.is === 'found'
    ? `${place.latitude}, ${place.longitude}`
    : place.is === 'several'
      ? `several: ${place.names.join('; ')}`
      : place.is;
};

describe('where a city is', () => {
  it.each(DRAWN)('%s, %s', (city, country, latitude, longitude) => {
    const place = placeOf(city, country);
    expect(place.is).toBe('found');
    if (place.is !== 'found') return;
    expect(Math.abs(place.latitude - latitude)).toBeLessThan(0.25);
    expect(Math.abs(place.longitude - longitude)).toBeLessThan(0.35);
  });

  it.each([
    ['Alpharetta', 'US', 34.07, -84.27],
    ['King of Prussia', 'US', 40.1, -75.38],
    ['Greenwich', 'US', 41.04, -73.63],
    ['Waltham', 'US', 42.39, -71.24],
    ['Parsippany', 'US', 40.86, -74.42],
    ['The Woodlands', 'US', 30.17, -95.51],
    ['Plano', 'US', 33.05, -96.75],
    ['Mississauga', 'CA', 43.6, -79.65],
    ['Burnaby', 'CA', 49.25, -122.97],
    ['Milton Keynes', 'GB', 52.04, -0.76],
    ['Reading', 'GB', 51.45, -0.98],
    ['Neuilly-sur-Seine', 'FR', 48.89, 2.27],
    ['Ghent', 'BE', 51.05, 3.72],
    ['Espoo', 'FI', 60.2, 24.66],
    ['Walldorf, Baden-Württemberg', 'DE', 49.3, 8.65],
    ['Gurugram', 'IN', 28.45, 77.02],
    ['Vaduz', 'LI', 47.14, 9.52],
  ])('a business town: %s, %s', (city, country, latitude, longitude) => {
    const place = placeOf(city, country);
    expect(place.is, said(city, country)).toBe('found');
    if (place.is !== 'found') return;
    expect(Math.abs(place.latitude - latitude)).toBeLessThan(0.15);
    expect(Math.abs(place.longitude - longitude)).toBeLessThan(0.2);
  });

  it.each([
    ['austin', 'US'],
    ['Austin, Texas', 'US'],
    ['Austin, TX', 'US'],
    ['Austin TX', 'US'],
    ['Austin (Texas)', 'US'],
    ['Austin, TX, USA', 'US'],
    ['AUSTIN,TX', 'US'],
  ])('reads "%s" as Austin, Texas', (city, country) => {
    expect(said(city, country)).toBe(said('Austin', 'US'));
  });

  it.each([
    ['Saint Louis', 'St. Louis', 'US'],
    ['Ft. Worth', 'Fort Worth', 'US'],
    ['New York City', 'New York', 'US'],
    ['New York, NY', 'New York', 'US'],
    ['Washington, D.C.', 'Washington', 'US'],
    ['Washington DC', 'Washington', 'US'],
    ['München', 'Munich', 'DE'],
    ['Frankfurt am Main', 'Frankfurt', 'DE'],
    ['Köln', 'Cologne', 'DE'],
    ['Zürich', 'Zurich', 'CH'],
    ['Montréal', 'Montreal', 'CA'],
    ['Toronto, Ontario', 'Toronto', 'CA'],
    ['Den Haag', 'The Hague', 'NL'],
    ['Aarhus', 'Århus', 'DK'],
    ['Koeln', 'Cologne', 'DE'],
    ['Duesseldorf', 'Düsseldorf', 'DE'],
    ['Port Saint Lucie', 'Port St. Lucie', 'US'],
    ['Hague', 'The Hague', 'NL'],
    ['Göteborg', 'Gothenburg', 'SE'],
    ['Sydney NSW', 'Sydney', 'AU'],
  ])('knows "%s" for %s', (written, usual, country) => {
    expect(said(usual, country)).toMatch(/\d/);
    expect(said(written, country)).toBe(said(usual, country));
  });

  it('never chooses between two cities of one name', () => {
    expect(said('Columbus', 'US')).toBe(
      'several: Columbus, Georgia; Columbus, Indiana; Columbus, Mississippi; Columbus, Nebraska; Columbus, Ohio',
    );
    expect(said('Columbus, Ohio', 'US')).toBe('39.98, -82.99');
    expect(said('Columbus, GA', 'US')).toBe('32.47, -84.98');
    expect(said('Portland', 'US')).toBe(
      'several: Portland, Maine; Portland, Oregon; Portland, Tennessee; Portland, Texas',
    );
    expect(said('Newport', 'GB')).toBe('several: Newport, Isle of Wight; Newport, Wales');
    // A region that is none of theirs chooses neither.
    expect(said('Newport, Shropshire', 'GB')).toBe(
      'several: Newport, Isle of Wight; Newport, Wales',
    );
    expect(said('Newport, Isle of Wight', 'GB')).toBe('50.7, -1.29');
  });

  it('takes a name alone for its city where the others of the name are a tenth of it at most', () => {
    // Austin, Minnesota, is on the list too, and has a fortieth of the people.
    expect(said('Austin, Minnesota', 'US')).toBe('43.67, -92.98');
    expect(said('Austin', 'US')).toBe('30.27, -97.74');
  });

  it.each([
    ['Nowhere Junction', 'US'],
    ['Austin', 'DE'],
    ['Austin, Ohio', 'US'],
    ['Austin, Bavaria', 'US'],
    ['Munich', 'ZZ'],
    ['', 'US'],
    ['...', 'US'],
  ])('does not know "%s" in %s, and says so', (city, country) => {
    expect(said(city, country)).toBe('unknown');
  });
});

describe('the list of cities', () => {
  const lines = CITIES_LIST.trim().split('\n');
  const cities = lines.flatMap((line) => line.split('|').slice(1));

  it('is small enough for the browser: under 200 KB as text', () => {
    expect(new TextEncoder().encode(CITIES_LIST).length).toBeLessThan(200_000);
    expect(cities.length).toBeGreaterThan(5_000);
  });

  it('holds a name, a latitude and a longitude for every city, all on the globe', () => {
    for (const city of cities) {
      const [name, latitude, longitude, ...more] = city.split(',');
      expect(name, city).toMatch(/^\??\p{L}|^'/u);
      expect(more, city).toEqual([]);
      expect(Math.abs(Number(latitude)), city).toBeLessThanOrEqual(9_000);
      expect(Math.abs(Number(longitude)), city).toBeLessThanOrEqual(18_000);
    }
  });

  it('has each country, or each region of one, on one line', () => {
    const heads = lines.map((line) => line.split('|')[0] ?? '');
    expect(new Set(heads).size).toBe(heads.length);
    for (const head of heads) expect(head).toMatch(/^[A-Z]{2}(?:-.+)?$/);
  });
});

describe('the country of a place', () => {
  it.each([
    ['Germany', 'DE'],
    ['Munich, Germany', 'DE'],
    ['Paris (France)', 'FR'],
    ['London, UK', 'GB'],
    ['Austin, TX', 'US'],
    ['Austin TX', 'US'],
    ['Austin, Texas, USA', 'US'],
    ['Texas', 'US'],
    ['New York', 'US'],
    ['Toronto, ON', 'CA'],
    ['Sydney, New South Wales', 'AU'],
  ])('is what it says: %s', (place, country) => {
    expect(countryIn(place)).toBe(country);
  });

  it('is told by its city where a state is a country as well, or a state of two countries', () => {
    expect(countryIn('Atlanta, Georgia')).toBe('US');
    expect(countryIn('Tbilisi, Georgia')).toBe('GE');
    expect(countryIn('Wilmington, DE')).toBe('US');
    expect(countryIn('Berlin, DE')).toBe('DE');
    expect(countryIn('Seattle, WA')).toBe('US');
    expect(countryIn('Perth, WA')).toBe('AU');
  });

  it.each(['Georgia', 'GA', 'London', 'Trial Springs, GA', '', ',', '('.repeat(5000)])(
    'is left open where nothing decides it: %s',
    (place) => {
      expect(countryIn(place)).toBeNull();
    },
  );
});
