import { describe, expect, it } from 'vitest';
import type { DoubleField } from '@pb/contracts';
import { choicesOf, goesBackWords, sideText } from './doubles.js';

const field = (
  name: string,
  stays: string | null,
  leaves: string | null,
  more: Partial<DoubleField> = {},
): DoubleField => ({
  field: name,
  stays,
  leaves,
  takes: false,
  before: null,
  choice: null,
  ...more,
});

describe('the sizes two clients commit', () => {
  const size = { choice: 'smallestCommitment' };
  const fields = [
    field('reportingCurrency', 'USD', 'EUR', size),
    field('smallestCommitment', '5000000.00', '4000000.00', size),
  ];
  const pair = { kind: 'client' as const, fields };

  it('are shown in the currency each of them reports in', () => {
    const [, smallest] = fields;
    if (smallest === undefined) throw new Error('no field');
    expect(sideText(pair, smallest, 'stays')).toBe('$5,000,000');
    expect(sideText(pair, smallest, 'leaves')).toBe('EUR 4,000,000');
  });

  it('are one choice with that currency', () => {
    expect(choicesOf(pair)).toEqual([
      expect.objectContaining({
        choice: 'smallestCommitment',
        label: 'Reporting currency and smallest commitment',
        leaves: 'Reporting currency EUR, Smallest commitment EUR 4,000,000',
      }),
    ]);
  });

  it('go back in it when a join is undone', () => {
    const taken = field('smallestCommitment', '4000000.00', null, {
      takes: true,
      before: '5000000.00',
    });
    expect(
      goesBackWords({ kind: 'client', fields: [field('reportingCurrency', 'EUR', null), taken] }),
    ).toEqual(['Smallest commitment: EUR 5,000,000 (now EUR 4,000,000)']);
  });

  it('go back in the currency from before, where the join took both', () => {
    const took = { takes: true };
    const joined = [
      field('reportingCurrency', 'EUR', null, { ...took, before: 'USD' }),
      field('smallestCommitment', '4000000.00', null, { ...took, before: '5000000.00' }),
    ];
    expect(goesBackWords({ kind: 'client', fields: joined })).toEqual([
      'Reporting currency: USD (now EUR)',
      'Smallest commitment: $5,000,000 (now EUR 4,000,000)',
    ]);
  });
});
