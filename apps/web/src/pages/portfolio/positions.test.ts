import { describe, expect, it } from 'vitest';
import { investmentFixture, openPositions } from '../../test/fixtures.js';
import {
  grouped,
  inOrder,
  isGroup,
  ofStatus,
  optionsOf,
  positionsUnder,
  underPlaces,
} from './positions.js';

const VEHICLES = {
  one: '00000000-0000-4000-8000-0000000000b1',
  two: '00000000-0000-4000-8000-0000000000b2',
} as const;

const cedar = investmentFixture({
  id: '00000000-0000-4000-8000-000000000011',
  investmentNumber: 'INV-0011',
  companyName: 'Trial Cedar Holdings',
  vehicleId: VEHICLES.two,
  vehicleName: 'Sample Beach Co-Invest II',
  sector: 'sector.healthcare',
  vintage: 2021,
  entryDate: '2021-06-30',
  nav: '9000000.00',
  grossIrr: '0.15',
});
const birch = investmentFixture({
  id: '00000000-0000-4000-8000-000000000012',
  investmentNumber: 'INV-0012',
  companyName: 'trial Birch Tools',
  sector: null,
  nav: '12000000.00',
  // Held for a few months: the page says that this rate means nothing.
  grossIrr: '4.2',
  irrFlag: 'short_period',
});
const sold = investmentFixture({
  id: '00000000-0000-4000-8000-000000000013',
  investmentNumber: 'INV-0013',
  companyName: 'Trial Alder Foods',
  isActive: false,
  exitDate: '2024-03-31',
  nav: '0',
  grossIrr: '-0.02',
});
const [valueAlone, , neverValued] = openPositions();
const ALL = [birch, sold, cedar, valueAlone!, neverValued!];
const numbers = (rows: readonly { investmentNumber: string }[]): string[] =>
  rows.map((p) => p.investmentNumber);

describe('the list of positions', () => {
  it('holds the active ones unless the address asks for the others', () => {
    expect(numbers(ofStatus(ALL, undefined))).not.toContain('INV-0013');
    expect(numbers(ofStatus(ALL, 'realized'))).toEqual(['INV-0013']);
    expect(ofStatus(ALL, 'all')).toHaveLength(ALL.length);
  });

  it('offers each value its positions hold once, and leaves those of the one picked', () => {
    expect(optionsOf(ALL, 'vehicle').map(({ label }) => label)).toEqual([
      'Beach Co-Invest Fund I',
      'Sample Beach Co-Invest II',
    ]);
    expect(numbers(underPlaces(ALL, { vehicle: VEHICLES.two }))).toEqual(['INV-0011']);
    expect(underPlaces(ALL, { vehicle: VEHICLES.two, sector: 'sector.software' })).toEqual([]);
    // The newest first; the year of a day nobody gave is no vintage.
    expect(optionsOf(ALL, 'vintage').map(({ label }) => label)).toEqual(['2021', '2018']);
    expect(numbers(underPlaces([valueAlone!], { vintage: String(valueAlone!.vintage) }))).toEqual(
      [],
    );
  });

  it('is by number, and by any column either way with what is open last', () => {
    expect(numbers(inOrder(ALL, undefined))).toEqual([
      'INV-0011',
      'INV-0012',
      'INV-0013',
      'INV-0021',
      'INV-0023',
    ]);
    expect(numbers(inOrder(ALL, 'company'))).toEqual([
      'INV-0013',
      'INV-0012',
      'INV-0011',
      'INV-0021',
      'INV-0023',
    ]);
    // 9.0M comes before 12.0M, which as text it would not, and no value is no zero.
    expect(numbers(inOrder([cedar, birch, neverValued!, sold], 'nav'))).toEqual([
      'INV-0013',
      'INV-0011',
      'INV-0012',
      'INV-0023',
    ]);
    expect(numbers(inOrder([cedar, birch, neverValued!, sold], '-nav'))).toEqual([
      'INV-0012',
      'INV-0011',
      'INV-0013',
      'INV-0023',
    ]);
    // A rate the page calls not meaningful leads nothing, and neither does a day nobody gave.
    expect(numbers(inOrder([birch, sold, cedar], '-irr'))).toEqual([
      'INV-0011',
      'INV-0013',
      'INV-0012',
    ]);
    for (const sort of ['entry', '-entry'] as const)
      expect(numbers(inOrder(ALL, sort)).at(-1), sort).toBe('INV-0021');
  });

  it('stands under a line for each group, in the same order within it, what has none last', () => {
    const lines = grouped(inOrder(ALL, '-company'), 'sector');
    expect(lines.map((line) => (isGroup(line) ? line : line.investmentNumber))).toEqual([
      { group: 'Healthcare', count: 1 },
      'INV-0011',
      { group: 'Software', count: 3 },
      'INV-0023',
      'INV-0021',
      'INV-0013',
      { group: 'No sector on record', count: 1 },
      'INV-0012',
    ]);
    expect(grouped(ALL, 'vintage').filter(isGroup)).toEqual([
      { group: '2021', count: 1 },
      { group: '2018', count: 3 },
      { group: 'No investment date on record', count: 1 },
    ]);
    expect(grouped(ALL, undefined)).toEqual(ALL);
  });

  it('says in words what a file of it was narrowed by, the status it opens on included', () => {
    expect(positionsUnder({}, ALL)).toEqual({ filters: {}, narrowed: [['Status', 'Active']] });
    const address = {
      q: 'trial',
      status: 'all',
      vehicle: VEHICLES.two,
      sort: '-nav',
      group: 'dealType',
    } as const;
    expect(positionsUnder(address, ALL)).toEqual({
      filters: address,
      narrowed: [
        ['Search', 'trial'],
        ['Status', 'Active and realized'],
        ['Vehicle', 'Sample Beach Co-Invest II'],
        ['Sorted by', 'NAV, descending'],
        ['Grouped by', 'Deal type'],
      ],
    });
  });
});
