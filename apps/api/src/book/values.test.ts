import { describe, expect, it } from 'vitest';
import type { BookKind, BookValues } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { checkValues, missingFrom } from './values.js';

const lists = new Map([
  [
    'sector',
    [
      { code: 'sector.software', label: 'Software' },
      { code: 'sector.healthcare', label: 'Healthcare' },
    ],
  ],
]);

/** The value kept for one field, or the words of its refusal. */
function kept(kind: BookKind, field: string, text: string): string | null {
  const { values, findings } = checkValues(kind, { [field]: text }, lists);
  return findings[0]?.message ?? values[field] ?? null;
}

describe('the check of every value before it reaches the record', () => {
  it.each<[BookKind, string, string, string]>([
    ['holding', 'cost', '1250000.5', '1250000.50'],
    ['holding', 'cost', '0', '0.00'],
    ['holding', 'value', '-1250000', '-1250000.00'],
    ['holding', 'cost', '999999999999999999.99', '999999999999999999.99'],
    ['holding', 'ownership', '0.125', '0.125'],
    ['holding', 'ownership', '0.123456789', '0.12345679'],
    ['holding', 'statedIrr', '-0.02', '-0.02'],
    ['holding', 'statedMultiple', '1.80', '1.8'],
    ['holding', 'asOf', '2026-09-30', '2026-09-30'],
    ['holding', 'company', '  Trial   Cedar Holdings ', 'Trial Cedar Holdings'],
    ['holding', 'company', 'Trial \ud83c\udf32 Holdings', 'Trial \ud83c\udf32 Holdings'],
    ['holding', 'sector', 'sector.software', 'sector.software'],
    ['vehicle', 'vintage', '2021', '2021'],
    ['client_commitment', 'closingNumber', '02', '2'],
    ['contact', 'email', 'Person@Example.com', 'person@example.com'],
  ])('keeps a %s with %s given as %s', (kind, field, text, value) => {
    expect(kept(kind, field, text)).toBe(value);
  });

  it.each<[BookKind, string, string, RegExp]>([
    ['holding', 'cost', '1,250,000', /^Cost: Write it in digits/],
    ['holding', 'cost', '1.255', /to the cent/],
    ['holding', 'cost', '-5', /^Cost: It cannot be negative\.$/],
    ['holding', 'cost', '1e9', /digits/],
    ['holding', 'cost', '1000000000000000000', /digits/],
    ['holding', 'ownership', '12000', /too large/],
    ['holding', 'statedMultiple', '1.8x', /in digits/],
    ['holding', 'asOf', '2026-02-30', /not a day/],
    ['holding', 'asOf', '0026-02-03', /year does not look right|not a day/],
    ['holding', 'company', ' - ', /no letter and no digit/],
    ['holding', 'company', 'x'.repeat(301), /too long for a name/],
    ['holding', 'note', 'x'.repeat(4001), /longer than 4000/],
    ['holding', 'note', 'a\u0000b', /cannot be read/],
    ['holding', 'company', 'Trial \ud83c Holdings', /cannot be read/],
    ['holding', 'sector', 'Software', /Choose one of: Software, Healthcare/],
    ['holding', 'currency', 'usd', /three letters/],
    ['vehicle', 'vintage', '21', /from 1980 to 2100/],
    ['client_commitment', 'closingNumber', '0', /whole number/],
    ['contact', 'email', 'person at example', /not an email address/],
  ])('refuses a %s with %s given as %s', (kind, field, text, words) => {
    const { values, findings } = checkValues(kind, { [field]: text }, lists, { [field]: 'F12' });
    expect(values[field]).toBeNull();
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toMatch(words);
    expect(findings[0]).toMatchObject({ severity: 'error', field, cell: 'F12' });
  });

  it('gives every field of the kind, and a gap as a gap', () => {
    const { values, findings } = checkValues('client', { client: ' ' }, lists);
    const gaps = BOOK_KIND_SPECS.client.fields.map(({ key }) => [key, null] as const);
    expect(values).toEqual(Object.fromEntries(gaps));
    expect(findings).toEqual([]);
    expect(Object.keys(checkValues('sponsor', {}, lists).values)).toEqual([
      'sponsor',
      'tier',
      'geography',
      'description',
    ]);
  });

  it('refuses a field the kind does not have', () => {
    expect(kept('client', 'shoeSize', '44')).toBe('shoeSize: a client has no such field.');
  });
});

describe('what a row does not give', () => {
  const missing = (kind: BookKind, values: BookValues): (string | null)[][] =>
    missingFrom(kind, checkValues(kind, values, lists).values, []).map((f) => [f.field, f.message]);

  it('names each field it cannot do without, and each group of which one is needed', () => {
    expect(missing('holding', { company: 'Trial Cedar' })).toEqual([
      ['vehicle', 'Vehicle is missing.'],
      ['asOf', 'As of is missing.'],
      [null, 'Give at least one of: cost, paid in to date, value or commitment.'],
    ]);
    expect(missing('client', { client: 'Example Pension Plan' })).toEqual([]);
  });

  it('asks no date and no figure of an investment that is only opened, and both once one is there', () => {
    const cedar = { company: 'Trial Cedar', vehicle: 'Sample Fund I', exitDate: '2024-06-28' };
    expect(missing('holding', cedar)).toEqual([]);
    expect(missing('holding', { ...cedar, distributions: '22000000' })).toEqual([
      ['asOf', 'As of is missing.'],
      [null, 'Give at least one of: cost, paid in to date, value or commitment.'],
    ]);
  });

  it('does not call a value missing that is already refused', () => {
    const said = checkValues('holding', { cost: 'much', asOf: 'soon' }, lists);
    expect(
      missingFrom('holding', said.values, said.findings).map((finding) => finding.field),
    ).toEqual(['company', 'vehicle']);
  });
});
