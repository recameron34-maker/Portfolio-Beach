import { describe, expect, it } from 'vitest';
import { isClientLike } from './client-names.js';

describe('the name of an investor in our vehicles', () => {
  it.each([
    'Sample Teachers Pension Plan',
    'Sample Teachers',
    'Mock County Pension Fund',
    'Trial County Retirement System',
    'Demo Municipal Employees Retirement',
    'Demo University Endowment',
    'Placeholder Life Insurance Company',
    'Trial Mutual Insurance Co.',
    'Trial Mutual Life Insurance',
    'Sample Life Assurance',
    'Sample Harbor Foundation',
    'Example Family Office',
    'Beispiel Pensionskasse AG',
    'Trial Superannuation Fund',
  ])('is known by its form: %s', (name) => {
    expect(isClientLike(name)).toBe(true);
  });

  it.each([
    'Trial Cedar Holdings',
    'Trial Pension Services Ltd',
    'Mock Insurance Brokers Group',
    'Sample Retirement Villages',
    'Demo University Partners',
    'Trial Foundation Software',
    'Example Teachers College Holdings',
    'Sample Life Sciences, Inc.',
    'Placeholder Employee Benefits Software',
    'Demo Pension SMA',
    'Sample Teachers Co-Invest I, L.P.',
    'Example Growth Partners III',
    'Mock Endowment Capital Partners',
    'Trial Mutual Fund Services',
    'Sample Life Insurance Software',
    'Mock Harbor Insurance',
  ])('is no word in the name of something else: %s', (name) => {
    expect(isClientLike(name)).toBe(false);
  });
});
