import { describe, expect, it } from 'vitest';
import { regionOf } from './city-regions.js';
import { LISTS, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { wordsOfList } from './terms.js';

/*
 * The region a city lies in (decision 0041, D51). Every manager and every company here is made up;
 * the cities are where they are.
 */

const WORDS = wordsOfList({ lists: LISTS, terms: new Map() }, 'geography');
const regionsOf = (places: string): string[] =>
  places.split('|').map((place) => `${place}: ${regionOf(place, WORDS)?.label ?? 'asked'}`);

describe('the region of a place', () => {
  it('is told of the cities everybody knows', () => {
    expect(
      regionsOf('New York|San Francisco|London|Munich|München|Toronto|Dublin|Lyon|Tokyo|Dubai'),
    ).toEqual([
      'New York: North America',
      'San Francisco: North America',
      'London: Europe',
      'Munich: Europe',
      'München: Europe',
      'Toronto: North America',
      'Dublin: Europe',
      'Lyon: Europe',
      'Tokyo: Asia Pacific',
      'Dubai: Other',
    ]);
  });

  it('is told by the state or the country behind a city, and of a state or a country', () => {
    expect(
      regionsOf(
        'Paris, TX|London, ON|Boston MA|Birmingham, UK|Birmingham, AL|Munich, DE|Dover, DE|Bogota, CO|Denver, CO|Perth, WA|Texas|Greece|South Africa',
      ),
    ).toEqual([
      'Paris, TX: North America',
      'London, ON: North America',
      'Boston MA: North America',
      'Birmingham, UK: Europe',
      'Birmingham, AL: North America',
      'Munich, DE: Europe',
      'Dover, DE: North America',
      'Bogota, CO: Other',
      'Denver, CO: North America',
      'Perth, WA: Asia Pacific',
      'Texas: North America',
      'Greece: Europe',
      'South Africa: Other',
    ]);
  });

  it.each([
    // Towns of the name lie in two regions.
    'Birmingham|Cambridge|Naples|Richmond|San Jose|Victoria|Georgia',
    // Two places in two regions.
    'London, New York|London / New York|Europe, US|Global (US)',
    // No place, though some small town is called so.
    'Central|Southeast|Union|Commerce|Global|Non US|Sample City|Surrey|St Albans',
    // A code alone could be another word.
    'SE|NE|DE|CA|IN',
    // People count these to either of two regions.
    'Istanbul|Moscow|Turkey',
  ])('is asked for where it is not certain: %s', (places) => {
    expect(regionsOf(places)).toEqual(places.split('|').map((place) => `${place}: asked`));
  });
});

describe('a list with the cities of managers', () => {
  const LIST = drawnSheet(
    'Coverage',
    `
     GP                      | HQ         | Relationship
     Example Growth Partners | New York   | Core
     Demo Summit Partners    | Munich     | Active
     Mock Ridge Capital      | Birmingham | Watch
     Trial Harbor Partners   | Europe     | New
    `,
  );

  it('gives each its region, says so once, and asks for the one it cannot tell', () => {
    const read = readSheets(LIST);
    expect(read.rows.map(({ values }) => [values.sponsor, values.geography])).toEqual([
      ['Example Growth Partners', 'geography.north_america'],
      ['Demo Summit Partners', 'geography.europe'],
      ['Mock Ridge Capital', null],
      ['Trial Harbor Partners', 'geography.europe'],
    ]);
    expect(saidLines(sheetOf(read, 'Coverage'))).toEqual([
      'note: Column B: The cell names a city, and what is read is the region it lies in. 1 more cell is like it.',
    ]);
    expect(sheetOf(read, 'Coverage').needs.map(({ field }) => field)).toEqual([
      'geography:birmingham',
    ]);
  });

  it('is read as a person says where they said it', () => {
    const read = readSheets(LIST, [
      { sheet: 'Coverage', use: true, fixed: { 'geography:birmingham': 'Europe' } },
    ]);
    expect(read.rows[2]?.values.geography).toBe('geography.europe');
  });
});
