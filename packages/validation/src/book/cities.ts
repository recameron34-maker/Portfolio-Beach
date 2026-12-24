import { countryOf, placeKey } from './countries.js';
import { CITIES_LIST } from './cities-list.js';

/*
 * Where the head office of a company is on the map (decision 0041, D22). A city is looked up in the
 * list and never guessed: one the list does not have, and one of several of its name in that
 * country, stands nowhere, and the page says so. "Austin", "Austin, Texas" and "Austin TX" are one
 * city.
 */

export type Place =
  | { is: 'found'; latitude: number; longitude: number }
  /** More than one city has the name: those the list has, each as it can be written. */
  | { is: 'several'; names: readonly string[] }
  | { is: 'unknown' };

interface City {
  name: string;
  region: string | null;
  /** The name alone means this city, because no other of the name comes near its size. */
  alone: boolean;
  latitude: number;
  longitude: number;
}

/** Regions people write after a city, by the code the list keeps them by. */
const REGIONS: Readonly<Record<string, string>> = {
  US: 'AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming',
  CA: 'AB Alberta|BC British Columbia|MB Manitoba|NB New Brunswick|NL Newfoundland and Labrador|NS Nova Scotia|NT Northwest Territories|NU Nunavut|ON Ontario|PE Prince Edward Island|QC Québec|SK Saskatchewan|YT Yukon',
  AU: 'ACT Australian Capital Territory|NSW New South Wales|NT Northern Territory|QLD Queensland|SA South Australia|TAS Tasmania|VIC Victoria|WA Western Australia',
};
/** Every region's code and name: "GA" is Georgia before it is Gabon. */
const isRegion = (text: string): boolean => {
  const key = placeKey(text);
  return Object.keys(REGIONS).some((country) =>
    regionsOf(country).some((words) => words.some((word) => placeKey(word) === key)),
  );
};

/** The most words a region's name has: "New South Wales". */
const LONGEST_REGION = 4;

interface Country {
  cities: ReadonlyMap<string, readonly City[]>;
  /** Its regions by code and by name, for the countries whose regions the list keeps. */
  regions: ReadonlyMap<string, string> | null;
}
const countries = new Map<string, Country>();

/** How a letter with a mark is written where the keyboard has none: "Koeln", "Aarhus". */
const WRITTEN_OUT = new Map([
  ['ä', 'ae'],
  ['ö', 'oe'],
  ['ü', 'ue'],
  ['ø', 'oe'],
  ['å', 'aa'],
]);
const keysOf = (name: string): ReadonlySet<string> =>
  new Set([
    placeKey(name),
    placeKey(name.toLowerCase().replace(/[äöüøå]/g, (letter) => WRITTEN_OUT.get(letter) ?? '')),
  ]);

const regionsOf = (country: string): [string, string][] =>
  (REGIONS[country] ?? '').split('|').flatMap((entry): [string, string][] => {
    const at = entry.indexOf(' ');
    return at < 0 ? [] : [[entry.slice(0, at), entry.slice(at + 1)]];
  });

/** The cities of one country, taken from the list when first asked for and kept. */
function countryAt(country: string): Country {
  const known = countries.get(country);
  if (known !== undefined) return known;
  const regions = regionsOf(country);
  const called = new Map(regions);
  const cities = new Map<string, City[]>();
  for (const line of CITIES_LIST.split('\n')) {
    if (line.slice(0, 2) !== country) continue;
    const [head = '', ...entries] = line.split('|');
    const region = head.length > 2 ? head.slice(3) : null;
    for (const entry of entries) {
      const [names = '', latitude, longitude] = entry.split(',');
      const alone = !names.startsWith('?');
      const [name = '', ...others] = names.slice(alone ? 0 : 1).split('=');
      const city: City = {
        name,
        region: region === null ? null : (called.get(region) ?? region),
        alone,
        latitude: Number(latitude) / 100,
        longitude: Number(longitude) / 100,
      };
      for (const key of [name, ...others].flatMap((word) => [...keysOf(word)]))
        cities.set(key, [...(cities.get(key) ?? []), city]);
    }
  }
  const made: Country = {
    cities,
    regions:
      regions.length === 0
        ? null
        : new Map(regions.flatMap((words) => words.map((word) => [placeKey(word), words[1]]))),
  };
  countries.set(country, made);
  return made;
}

const foundAt = ({ latitude, longitude }: City): Place => ({ is: 'found', latitude, longitude });
const NOWHERE: Place = { is: 'unknown' };

/** What a name alone means. */
function byName(cities: readonly City[]): Place {
  const alone = cities.find((city) => city.alone);
  if (alone !== undefined) return foundAt(alone);
  const names = cities.map(({ name, region }) => (region === null ? name : `${name}, ${region}`));
  return names.length === 0 ? NOWHERE : { is: 'several', names: names.sort() };
}

/** What a name means with a region beside it. */
function inRegion(at: Country, name: string, region: string): Place {
  const cities = at.cities.get(placeKey(name)) ?? [];
  // A region the list keeps decides: "Austin, Ohio" is no Austin it knows.
  const said = at.regions === null ? placeKey(region) : (at.regions.get(placeKey(region)) ?? null);
  const inside = cities.find(
    (city) => city.region !== null && placeKey(city.region) === placeKey(said ?? ''),
  );
  if (inside !== undefined) return foundAt(inside);
  return at.regions === null ? byName(cities) : NOWHERE;
}

/**
 * "Paris, France" and "Austin, TX (USA)" in one cell, taken apart; null where no country stands
 * behind the city, or where it could be a state as well: "Atlanta, Georgia".
 */
export function cityAndCountry(text: string): { city: string; country: string } | null {
  const at = Math.max(text.lastIndexOf(','), text.lastIndexOf('('));
  const [city, last] = [text.slice(0, Math.max(at, 0)).trim(), text.slice(at + 1)];
  const country = at < 1 || isRegion(last) ? null : countryOf(last);
  return country === null || placeKey(city) === '' ? null : { city, country };
}

/** The countries that a region is one of, by its code or its name: "WA" is one of two. */
const countriesOf = (region: string): string[] =>
  Object.keys(REGIONS).filter((country) => {
    const key = placeKey(region);
    return regionsOf(country).some((words) => words.some((word) => placeKey(word) === key));
  });

/** "Paris (France)" and "Austin TX" as "Paris, France" and "Austin, TX". */
const withComma = (place: string): string =>
  place
    .trim()
    .replace(/ ?\(([^()]*)\)$/, ', $1')
    .replace(/([^\s,]) ([A-Z]{2})$/, '$1, $2');

/**
 * The country of a place as a report writes it: "Germany", "Munich, Germany", "Austin, TX". Where
 * the last word is a region of two countries, or a country as well ("Atlanta, Georgia"), the
 * list of cities decides. What it cannot decide, and a city alone, gives none.
 */
export function countryIn(place: string): string | null {
  const text = withComma(place);
  const at = text.lastIndexOf(',');
  const last = text.slice(at + 1);
  const said = countryOf(last);
  const could = [...new Set([...countriesOf(last), ...(said === null ? [] : [said])])];
  const [only, ...others] = could;
  if (only !== undefined && others.length === 0) return only;
  const city = text.slice(0, Math.max(at, 0));
  if (placeKey(city) === '') return null;
  const found = could.filter(
    (country) => placeOf(country === said ? city : text, country).is === 'found',
  );
  return found.length === 1 ? (found[0] ?? null) : null;
}

/** Where a city is, or why it stands nowhere: its country is a two-letter code. */
export function placeOf(city: string, country: string): Place {
  const at = countryAt(country);
  const whole = at.cities.get(placeKey(city));
  if (whole !== undefined) return byName(whole);
  // "Austin, TX, USA" and "Austin (Texas)": the country again says nothing more.
  const parts = city.split(/[,;()]/).filter((part) => placeKey(part) !== '');
  if (parts.length > 1 && countryOf(parts.at(-1) ?? '') === country) parts.pop();
  if (parts.length > 1) return inRegion(at, parts.slice(0, -1).join(' '), parts.at(-1) ?? '');
  const words = (parts[0] ?? '').trim().split(/\s+/);
  const alone = at.cities.get(placeKey(words.join(' ')));
  if (alone !== undefined) return byName(alone);
  if (at.regions === null) return NOWHERE;
  // "Austin TX", with no comma between the two.
  for (let last = Math.min(LONGEST_REGION, words.length - 1); last > 0; last -= 1) {
    const region = words.slice(-last).join(' ');
    if (at.regions.has(placeKey(region)))
      return inRegion(at, words.slice(0, -last).join(' '), region);
  }
  return NOWHERE;
}
