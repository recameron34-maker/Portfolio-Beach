import { describe, expect, it } from 'vitest';
import { isCompanyLike, isFundLike, isOneVehicle, isOurs, isVehicleLike } from './contents.js';

/* What a name is by its form alone, where no list says so. */

describe('the name of one of our own vehicles', () => {
  it.each([
    'Sample Beach Co-Invest I, L.P.',
    'Sample Beach Primary Program II',
    'Sample Beach Primaries III',
    'Sample Harbor Fund of Funds V',
    'Trial Cedar CV, L.P.',
  ])('is known by its form: %s', (name) => {
    expect({ ours: isOurs(name), like: isVehicleLike(name), one: isOneVehicle(name) }).toEqual({
      ours: true,
      like: true,
      one: true,
    });
  });

  it.each(['Example Growth Partners VI', 'Mock Lantern Europe Fund V', 'Example Secondaries IV'])(
    'is not the one of a fund of a sponsor: %s',
    (name) => {
      expect({ ours: isOurs(name), fund: isFundLike(name) }).toEqual({ ours: false, fund: true });
    },
  );

  it.each(['Primary Health Partners', 'Trial Primary Care Holdings', 'Sample Primaries'])(
    'needs more than the word "primary", or one that only says what a list is of: %s',
    (name) => {
      expect(isOneVehicle(name)).toBe(false);
    },
  );

  it('can have the year a fund began behind it, and a kind of fund has no name', () => {
    expect(isOneVehicle('Example Ridgeline Fund VI (2021)')).toBe(true);
    expect(isOneVehicle('Example Ridgeline Fund VI, L.P. (2021)')).toBe(true);
    expect(isOneVehicle('Buyout (2021)')).toBe(false);
  });

  it('is not the one of a company', () => {
    expect(isCompanyLike('Sample Beach Primaries III')).toBe(false);
  });
});
