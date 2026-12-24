import { describe, expect, it } from 'vitest';
import { comparePapers } from './compare-papers.js';
import type { Said } from './compare-papers.js';

const statement = (key: string, values: Said['values']): Said => ({
  key,
  kind: 'statement',
  title: `Account ${key}`,
  values: { fund: 'Example Growth Partners III', asOf: '2026-09-30', ...values },
});

describe('two papers about the same', () => {
  it('lets the later one take the place of one whose every figure it gives, one of them otherwise', () => {
    const before = [statement('a', { value: '100', paidIn: '80' })];
    const after = [statement('a', { value: '104.50', paidIn: '80.00' })];
    expect(comparePapers(before, after)).toEqual({
      given: 2,
      again: 2,
      changes: [
        {
          kind: 'statement',
          about: 'Account a',
          field: 'value',
          earlier: '100',
          later: '104.50',
          currencies: { earlier: null, later: null },
        },
      ],
      verdict: 'replaces',
    });
  });

  it('takes an amount in another currency for another amount, and a multiple for the same', () => {
    const [says, usd] = [{ value: '100', statedMoic: '1.5' }, { currency: 'USD' }];
    const before = [statement('a', { ...says, ...usd })];
    expect(comparePapers(before, [statement('a', { ...says, currency: 'EUR' })])).toMatchObject({
      changes: [
        {
          field: 'value',
          earlier: '100',
          later: '100',
          currencies: { earlier: 'USD', later: 'EUR' },
        },
      ],
      verdict: 'replaces',
    });
    // One that names none is read in the currency of the other.
    expect(comparePapers(before, [statement('a', says)])).toMatchObject({ verdict: 'same' });
    expect(
      comparePapers([statement('a', says)], [statement('a', { ...usd, value: '101' })]),
    ).toMatchObject({ changes: [{ currencies: { earlier: 'USD', later: 'USD' } }] });
  });

  it('counts a figure the earlier one did not give as one that changed', () => {
    const before = [statement('a', { value: '100', unfunded: null })];
    const after = [statement('a', { value: '100', unfunded: '20' })];
    expect(comparePapers(before, after)).toMatchObject({
      given: 1,
      again: 1,
      changes: [{ field: 'unfunded', earlier: null, later: '20' }],
      verdict: 'replaces',
    });
  });

  it('knows two that say the same, however the numbers and names are written', () => {
    const before = [statement('a', { value: '100.00', statedIrr: '0.12' })];
    const after = [
      statement('a', { fund: 'Example Growth III', value: '100', statedIrr: '0.1200', note: 'v2' }),
    ];
    expect(comparePapers(before, after)).toEqual({
      given: 2,
      again: 2,
      changes: [],
      verdict: 'same',
    });
  });

  it('never lets one that leaves something out take the place of the other', () => {
    const before = [statement('a', { value: '100', paidIn: '80' }), statement('b', { value: '5' })];
    // One figure of the first account is not in it.
    expect(
      comparePapers(before, [statement('a', { value: '104' }), statement('b', { value: '5' })]),
    ).toMatchObject({ given: 3, again: 2, verdict: 'part' });
    // It does not speak of the second account.
    expect(comparePapers(before, [statement('a', { value: '104', paidIn: '80' })])).toMatchObject({
      given: 3,
      again: 2,
      verdict: 'part',
    });
  });

  it('does not take a paper that gave no figure of something for one that said nothing of it', () => {
    const quarter = (key: string, values: Said['values']): Said => ({
      key,
      kind: 'quarter',
      title: `Quarter ${key}`,
      values,
    });
    const before = [quarter('a', { revenueLtm: '10' }), quarter('b', { commentary: 'On plan.' })];
    expect(comparePapers(before, [quarter('a', { revenueLtm: '11' })]).verdict).toBe('part');
  });

  it('looks at what the later one says of more besides only where both speak of it', () => {
    const before = [statement('a', { value: '100' })];
    const after = [statement('a', { value: '100' }), statement('b', { value: '5' })];
    expect(comparePapers(before, after)).toMatchObject({ changes: [], verdict: 'same' });
  });

  it('adds up what several rows of one paper say of the same', () => {
    const before = [statement('a', { value: '100' }), statement('a', { paidIn: '80' })];
    const after = [statement('a', { value: null, paidIn: '81' }), statement('a', { value: '100' })];
    expect(comparePapers(before, after)).toMatchObject({
      given: 2,
      again: 2,
      changes: [{ field: 'paidIn', earlier: '80', later: '81' }],
      verdict: 'replaces',
    });
  });

  it('compares a notice by its amount, its type and its days', () => {
    const notice = (values: Said['values']): Said => ({
      key: 'n',
      kind: 'notice',
      title: 'Capital call, due Oct 14, 2026',
      values: {
        vehicle: 'Sample Beach Co-Invest I',
        noticeType: 'notice_type.capital_call',
        ...values,
      },
    });
    const before = [notice({ amount: '5000', issueDate: '2026-10-01', dueDate: '2026-10-14' })];
    const after = [notice({ amount: '5500', issueDate: '2026-10-03', dueDate: '2026-10-14' })];
    expect(comparePapers(before, after)).toMatchObject({
      given: 4,
      again: 4,
      changes: [
        { kind: 'notice', field: 'issueDate', earlier: '2026-10-01', later: '2026-10-03' },
        { kind: 'notice', field: 'amount', earlier: '5000', later: '5500' },
      ],
      verdict: 'replaces',
    });
  });
});
