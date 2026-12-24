import { describe, expect, it } from 'vitest';
import { isAssetOf } from './one-asset.js';

/* The company in the name of a vehicle that holds it alone. Every name is made up. */

describe('the company of a vehicle that holds one', () => {
  it.each([
    ['Sample Water Testing', 'Sample Water Testing CV'],
    ['Sample Water Testing', 'Sample Water Testing CV II, L.P.'],
    ['Sample Water Testing', 'Sample Water Testing Continuation Fund'],
  ])('"%s" in "%s"', (company, vehicle) => {
    expect(isAssetOf(company, vehicle)).toBe(true);
  });

  it.each([
    ['Sample Beach', 'Sample Beach Co-Invest II'],
    ['Trial Cedar', 'Trial Cedar Holdings'],
    ['Sample Water Testing', 'Trial Harbor Continuation Fund II'],
  ])('"%s" is only short for "%s", or another one', (company, vehicle) => {
    expect(isAssetOf(company, vehicle)).toBe(false);
  });
});
