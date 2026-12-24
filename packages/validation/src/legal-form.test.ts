import { describe, expect, it } from 'vitest';
import { inLaw, isOneInLaw } from './legal-form.js';

describe('the legal form at the end of a name', () => {
  it.each([
    ['Trial Cedar Holdings, Inc.', 'trialcedarholdings', 'inc'],
    ['Trial Cedar Holdings Incorporated', 'trialcedarholdings', 'inc'],
    ['Example Growth Partners III, L.P.', 'examplegrowthpartnersiii', 'lp'],
    ['Example Growth Partners III LP', 'examplegrowthpartnersiii', 'lp'],
    ['Example Growth Partners III Limited Partnership', 'examplegrowthpartnersiii', 'lp'],
    ['Example Growth Partners V L.P.', 'examplegrowthpartnersv', 'lp'],
    ['Sample Beach Co-Invest I, L.L.C.', 'samplebeachcoinvesti', 'llc'],
    ['Trial Harbor Foods S.p.A.', 'trialharborfoods', 'spa'],
    ['Trial Harbor Foods SpA', 'trialharborfoods', 'spa'],
    ['Trial Harbor Foods S.\u00e0 r.l.', 'trialharborfoods', 'sarl'],
    ['Trial Harbor Foods AG', 'trialharborfoods', 'ag'],
  ])('of %s', (name, base, form) => {
    expect(inLaw(name)).toEqual({ base, form });
  });

  it.each([
    // Words of a name, however common: two companies may differ by them alone.
    'Trial Cedar Holdings',
    'Trial Cedar Group',
    'Trial Cedar Company',
    'Example Growth Fund',
    // A business of its own, not a company in Italy.
    'Trial Harbor Spa',
    'TRIAL HARBOR SPA',
    // The letters of a series.
    'Trial Vehicle A',
    'Trial Vehicle A B',
    // A form and nothing else is a name.
    'Limited',
    'L.P.',
  ])('is not read from %s', (name) => {
    expect(inLaw(name).form).toBeNull();
  });
});

describe('two names that differ by their legal form alone', () => {
  it.each([
    ['Trial Cedar Holdings', 'Trial Cedar Holdings, Inc.', true],
    ['Trial Cedar Holdings, L.L.C.', 'TRIAL CEDAR HOLDINGS LLC', true],
    ['Trial Cedar Holdings, Inc.', 'Trial Cedar Holdings, LLC', false],
    ['Trial Cedar', 'Trial Cedar Holdings', false],
  ])('%s and %s: %s', (one, other, isOne) => {
    expect(isOneInLaw(one, other)).toBe(isOne);
    expect(isOneInLaw(other, one)).toBe(isOne);
  });
});
