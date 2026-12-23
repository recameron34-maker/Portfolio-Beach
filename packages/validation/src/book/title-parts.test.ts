import { describe, expect, it } from 'vitest';
import { namesInTitle } from './sheet-facts.js';
import { isAssetOf, isOfAFile } from './title-parts.js';

/* A title that names somebody and says more behind commas. Every name is made up. */

describe('the name in a title with commas', () => {
  it.each([
    ['Sample Water Testing, GBP m, last twelve months', ['Sample Water Testing']],
    ['Trial Cedar Holdings, financial years to 30 June', ['Trial Cedar Holdings']],
    ['Trial Cedar Holdings, nine months ended 30 September ($m)', ['Trial Cedar Holdings']],
    ['Trial Cedar Holdings, trading, $ in thousands', ['Trial Cedar Holdings']],
    [
      'Sample Beach Co-Invest II, quarter ended 30 September 2026, $ in thousands',
      ['Sample Beach Co-Invest II'],
    ],
    ['IRR inputs, Sample Beach Co-Invest II, USD', ['Sample Beach Co-Invest II']],
    [
      'Example Growth Partners III, L.P., as of September 30, 2026',
      ['Example Growth Partners III, L.P.'],
    ],
    ['USD m, Trial Cedar Holdings', ['Trial Cedar Holdings']],
    [
      'Trial Cedar Holdings, held by Sample Beach Co-Invest II',
      ['Trial Cedar Holdings', 'Sample Beach Co-Invest II'],
    ],
    ['Valuation inputs, Sample Beach Co-Invest II', ['Sample Beach Co-Invest II']],
    ['Commitment plan, Sample Beach Primaries III ($m)', ['Sample Beach Primaries III']],
    [
      'Example Growth Partners V - drawdowns paid by Sample Beach Primary Program II, USD',
      ['Example Growth Partners V', 'Sample Beach Primary Program II'],
    ],
    [
      'Our capital account, held by Sample Beach Fund of Funds III, L.P. (USD)',
      ['Sample Beach Fund of Funds III, L.P.'],
    ],
  ])('"%s"', (title, names) => {
    expect(namesInTitle(title)).toEqual(names);
  });

  it.each([
    ['Example Growth Partners III, L.P.', ['Example Growth Partners III, L.P.']],
    ['Trial Cedar Holdings, Inc.', ['Trial Cedar Holdings, Inc.']],
    ['Sample, Example and Trial Holdings', ['Sample, Example and Trial Holdings']],
    [
      'Trial Harbor Partners V, Sample Harbor Partners VI',
      ['Trial Harbor Partners V, Sample Harbor Partners VI'],
    ],
    ['Trial Cedar Holdings - Q3 2026', ['Trial Cedar Holdings']],
    ['Trial Cedar Holdings', ['Trial Cedar Holdings']],
    ['Portfolio, $ in thousands', []],
    ['Company figures, last twelve months', []],
    ['Holdings, as of 30 September 2026', []],
    ['Commitments by vehicle, USD m', []],
    ['Millions, in the currency of each fund', []],
    ['Fund columns are 100% of the fund, ours are our pro rata share', []],
  ])('is left as it is in "%s"', (title, names) => {
    expect(namesInTitle(title)).toEqual(names);
  });
});

describe('what a file is called', () => {
  it.each(['Fund programme monitor', 'Vehicle summary', 'Fund commitments tracker'])(
    '"%s" is no name of a vehicle',
    (name) => {
      expect(isOfAFile(name)).toBe(true);
    },
  );

  it.each(['Sample Beach Co-Invest II', 'Sample Beach Fund of Funds I', 'Trial Summary Partners'])(
    '"%s" can be one',
    (name) => {
      expect(isOfAFile(name)).toBe(false);
    },
  );
});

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
