import { countriesOfRegion, placeOf } from './cities.js';
import { countryOf, placeKey } from './countries.js';
import type { Term, TermWords } from './terms.js';

/*
 * The region a city lies in (decision 0041, D51). A list of sponsors gives where each has its
 * office, "New York" and "Munich", and the record keeps the region. The cities everybody knows are
 * written here by their region. Of any other, what stands behind it decides, "Austin, TX" and
 * "Surrey, UK": towns are named after one another, and a small one says nothing for certain. So
 * "Birmingham", "Cambridge" and "Naples" are asked about, as two regions have one each.
 */

/** The value of the list for each region, with its countries and the cities everybody knows. */
const REGIONS: readonly { is: string; countries: string; cities: string }[] = [
  {
    is: 'geography.north_america',
    countries: 'US CA',
    cities:
      'New York|New York City|NYC|Manhattan|Brooklyn|Boston|Chicago|San Francisco|Los Angeles|San Diego|Oakland|Sacramento|Palo Alto|Menlo Park|Mountain View|Newport Beach|Santa Monica|Irvine|Seattle|Portland|Denver|Boulder|Salt Lake City|Phoenix|Scottsdale|Las Vegas|Houston|Dallas|Fort Worth|Austin|San Antonio|Oklahoma City|Tulsa|Omaha|Kansas City|St. Louis|Minneapolis|Milwaukee|Detroit|Cleveland|Columbus|Cincinnati|Indianapolis|Louisville|Nashville|Memphis|New Orleans|Atlanta|Charlotte|Raleigh|Miami|Fort Lauderdale|West Palm Beach|Boca Raton|Tampa|Orlando|Washington|Washington DC|Baltimore|Bethesda|Philadelphia|Pittsburgh|Princeton|Jersey City|Greenwich|Stamford|Hartford|Providence|Toronto|Montreal|Vancouver|Calgary|Ottawa|Edmonton|Winnipeg|Quebec City',
  },
  {
    is: 'geography.europe',
    countries:
      'AD AL AT AX BA BE BG CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS SE SI SK SM UA VA',
    cities:
      'London|Edinburgh|Glasgow|Leeds|Liverpool|Belfast|Cardiff|Dublin|Cork|Paris|Lyon|Marseille|Toulouse|Bordeaux|Lille|Nantes|Nice|Strasbourg|Berlin|Munich|München|Muenchen|Frankfurt|Frankfurt am Main|Hamburg|Cologne|Köln|Koeln|Düsseldorf|Duesseldorf|Stuttgart|Leipzig|Dresden|Nuremberg|Nürnberg|Hannover|Bonn|Dortmund|Mannheim|Vienna|Wien|Graz|Linz|Salzburg|Zurich|Zuerich|Geneva|Genève|Genf|Basel|Bern|Lausanne|Zug|Lugano|Amsterdam|Rotterdam|The Hague|Den Haag|Utrecht|Eindhoven|Brussels|Bruxelles|Brussel|Antwerp|Antwerpen|Ghent|Copenhagen|København|Aarhus|Stockholm|Gothenburg|Göteborg|Malmö|Oslo|Bergen|Stavanger|Helsinki|Espoo|Tampere|Reykjavik|Madrid|Barcelona|Bilbao|Seville|Málaga|Lisbon|Lisboa|Porto|Milan|Milano|Rome|Roma|Turin|Torino|Bologna|Florence|Venice|Verona|Genoa|Warsaw|Kraków|Wrocław|Poznań|Gdańsk|Prague|Praha|Brno|Budapest|Bratislava|Bucharest|Sofia|Zagreb|Ljubljana|Belgrade|Athens|Thessaloniki|Nicosia|Limassol|Valletta|Tallinn|Riga|Vilnius|Kyiv',
  },
  {
    is: 'geography.asia_pacific',
    countries:
      'AU BD BN CN FJ HK ID IN JP KH KR LA LK MM MN MO MY NP NZ PG PH PK SG TH TL TW VN',
    cities:
      'Tokyo|Osaka|Kyoto|Nagoya|Yokohama|Seoul|Busan|Beijing|Shanghai|Shenzhen|Guangzhou|Hangzhou|Chengdu|Nanjing|Taipei|Kuala Lumpur|Jakarta|Bangkok|Manila|Hanoi|Ho Chi Minh City|Mumbai|Delhi|New Delhi|Gurgaon|Gurugram|Noida|Bangalore|Bengaluru|Hyderabad|Chennai|Pune|Kolkata|Ahmedabad|Sydney|Melbourne|Brisbane|Perth|Adelaide|Canberra|Auckland|Wellington|Christchurch',
  },
  {
    is: 'geography.other',
    countries:
      'AE AO AR BH BO BR BW CI CL CM CO CR DO DZ EC EG ET GH GT HN IL JM JO KE KW LB MA MU MX MZ NA NG NI OM PA PE PY QA RW SA SN SV TN TT TZ UG UY VE ZA ZM ZW',
    cities:
      'Mexico City|Monterrey|São Paulo|Rio de Janeiro|Belo Horizonte|Buenos Aires|Santiago|Santiago de Chile|Bogotá|Medellín|Lima|Quito|Montevideo|Dubai|Abu Dhabi|Riyadh|Jeddah|Doha|Kuwait City|Manama|Muscat|Tel Aviv|Jerusalem|Haifa|Herzliya|Beirut|Amman|Cairo|Casablanca|Tunis|Lagos|Accra|Nairobi|Johannesburg|Cape Town|Durban|Pretoria',
  },
];

const byCity = new Map(
  REGIONS.flatMap(({ is, cities }) =>
    cities.split('|').map((city): [string, string] => [placeKey(city), is]),
  ),
);
const byCountry = new Map(
  REGIONS.flatMap(({ is, countries }) =>
    countries.split(' ').map((country): [string, string] => [country, is]),
  ),
);

/** A place and what stands behind it: "Austin, TX", "Munich (Germany)", "Boston MA". */
const WITH_MORE = /^([^,()]+)[,(]([^,()]+)\)?$/;
const WITH_CODE = /^([^,()]+) ([A-Z]{2})$/;
/** A code alone says too little: "SE" is Sweden, and the southeast of a list with "NE" and "MW". */
const LONGEST_CODE = 3;
/** Where a state or a province can be a town elsewhere as well: "Victoria". */
const WITH_STATES = ['US', 'CA', 'AU'];

/** The countries a name alone can be, or lie in. */
function countriesOf(name: string): readonly string[] {
  const [itself, states] = [countryOf(name), countriesOfRegion(name)];
  if (placeKey(name).length <= LONGEST_CODE || (itself === null && states.length === 0)) return [];
  const towns = WITH_STATES.filter((country) => placeOf(name, country).is !== 'unknown');
  return itself === null ? [...states, ...towns] : [itself, ...states];
}

/** The countries a city can lie in by the state, the province or the country behind it. */
function countriesBehind(city: string, last: string): readonly string[] {
  const [country, states] = [countryOf(last), countriesOfRegion(last)];
  const inState = states.filter((one) => placeOf(`${city}, ${last}`, one).is !== 'unknown');
  const inCountry = country !== null && placeOf(city, country).is !== 'unknown' ? [country] : [];
  // "CO" is Colombia and Colorado: the one that has the city.
  return [...inCountry, ...inState];
}

/** The regions a place can lie in; null among them for one that is not known. */
function regionsOf(text: string): ReadonlySet<string | null> {
  const known = byCity.get(placeKey(text));
  if (known !== undefined) return new Set([known]);
  const [, first = '', last = ''] = WITH_MORE.exec(text) ?? WITH_CODE.exec(text) ?? [];
  const [city, behind] = [first.trim(), last.trim()];
  const countries = city === '' ? countriesOf(text) : countriesBehind(city, behind);
  // "London, New York" are two cities, and no London in the state of New York.
  const two = [city, behind].map((name) => byCity.get(placeKey(name)));
  const cities = two.includes(undefined) ? [] : two;
  return new Set([
    ...countries.map((country) => byCountry.get(country) ?? null),
    ...cities.map((region) => region ?? null),
  ]);
}

/** The value of the list for the region a place lies in; null where that is not certain. */
export function regionOf(text: string, words: TermWords): Term | null {
  const [region, ...others] = regionsOf(text.trim());
  if (others.length > 0) return null;
  return [...words.values()].find(({ code }) => code === region) ?? null;
}
