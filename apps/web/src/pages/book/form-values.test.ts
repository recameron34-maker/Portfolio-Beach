import { describe, expect, it } from 'vitest';
import { asTyped, readTyped, tidied } from './form-values.js';
import type { TypedValue } from './form-values.js';

const read = (type: Parameters<typeof readTyped>[0]['type'], typed: string): TypedValue =>
  readTyped({ type }, typed);
const value = (type: Parameters<typeof readTyped>[0]['type'], typed: string): string | null => {
  const answer = read(type, typed);
  if ('problem' in answer) throw new Error(`${typed}: ${answer.problem}`);
  return answer.value;
};
const problem = (type: Parameters<typeof readTyped>[0]['type'], typed: string): string => {
  const answer = read(type, typed);
  if (!('problem' in answer)) throw new Error(`${typed} was read as ${String(answer.value)}`);
  return answer.problem;
};

describe('an amount as typed', () => {
  it.each([
    ['1234567', '1234567'],
    ['1,234,567.50', '1234567.5'],
    ['1 234 567', '1234567'],
    ['1\u00a0234\u00a0567.25', '1234567.25'],
    ['$12,500,000', '12500000'],
    ['  12500000  ', '12500000'],
    ['.5', '0.5'],
    ['7.', '7'],
    ['0', '0'],
    ['007', '7'],
  ])('reads %j as %j', (typed, expected) => {
    expect(value('amount', typed)).toBe(expected);
  });

  it.each([
    ['-5,000', '-5000'],
    ['(1,250,000)', '-1250000'],
    ['($1,250,000.10)', '-1250000.1'],
    ['-$5,000', '-5000'],
    ['\u22125000', '-5000'],
    ['(0)', '0'],
  ])('reads %j as %j where the figure may be negative', (typed, expected) => {
    expect(value('signed', typed)).toBe(expected);
  });

  it('is a gap when nothing is typed, never a zero', () => {
    expect(value('amount', '')).toBeNull();
    expect(value('signed', '   ')).toBeNull();
  });

  it.each([
    '1.234.567,89',
    '1,23',
    '12,34,567',
    '12.5m',
    '1,234 567',
    'n/a',
    '12,500,',
    '5-',
    '--5',
  ])('refuses %j and says what to type', (typed) => {
    expect(problem('signed', typed)).toBe('Type the whole amount in digits, such as 12,500,000.');
  });

  it('refuses a negative cost, a fraction of a cent and more digits than a record holds', () => {
    expect(problem('amount', '-5')).toBe('This amount cannot be negative.');
    expect(problem('amount', '5.125')).toBe('Amounts go to the cent: two decimals.');
    expect(problem('amount', '1234567890123456789')).toBe('This amount is too large.');
    expect(value('amount', '123456789012345678.99')).toBe('123456789012345678.99');
  });
});

describe('the other types', () => {
  it('takes a share as a percentage and keeps every digit of it', () => {
    expect(value('percent', '12.5')).toBe('0.125');
    expect(value('percent', '12.5%')).toBe('0.125');
    expect(value('percent', '33.333333')).toBe('0.33333333');
    expect(value('percent', '-4.2 %')).toBe('-0.042');
    expect(problem('percent', '12,5')).toBe('Type a percentage, such as 12.5.');
  });

  it('takes a multiple with or without its x', () => {
    expect(value('multiple', '1.85x')).toBe('1.85');
    expect(value('multiple', '2')).toBe('2');
    expect(problem('multiple', '-1')).toBe('Type a multiple, such as 1.8.');
  });

  it('takes a number of shares, what one costs and how many it becomes', () => {
    const shares = { type: 'quantity' } as const;
    const price = { type: 'quantity', counts: 'price' } as const;
    const ratio = { type: 'quantity', counts: 'ratio' } as const;
    expect(readTyped(shares, '1,250,000')).toEqual({ value: '1250000' });
    expect(readTyped(shares, '1250000.12345678')).toEqual({ value: '1250000.12345678' });
    expect(readTyped(price, '$10.00')).toEqual({ value: '10' });
    expect(readTyped(price, '0.0035')).toEqual({ value: '0.0035' });
    expect(readTyped(ratio, '2:1')).toEqual({ value: '2' });
    expect(readTyped(ratio, '2')).toEqual({ value: '2' });
    expect(readTyped(ratio, '4 : 3')).toEqual({ value: '1.3333333333' });
  });

  it('says what to type where a number of shares, a price or a ratio cannot be read', () => {
    const problemOf = (field: Parameters<typeof readTyped>[0], typed: string): string => {
      const answer = readTyped(field, typed);
      return 'problem' in answer ? answer.problem : `read as ${String(answer.value)}`;
    };
    const shares = { type: 'quantity' } as const;
    // Money is not a number of shares: the cost stands in its own field.
    expect(problemOf(shares, '$12,500,000')).toContain('without a currency sign');
    expect(problemOf(shares, '-5')).toContain('Type the number in digits');
    expect(problemOf(shares, '0.123456789')).toBe('This goes to 8 decimals at most.');
    expect(problemOf(shares, '99999999999999999999')).toBe('This number is too large.');
    expect(problemOf({ ...shares, counts: 'price' }, '1,23')).toContain('what one share costs');
    for (const typed of ['2:0', '2:1:1', 'two', ':'])
      expect(problemOf({ ...shares, counts: 'ratio' }, typed)).toBe('Type a ratio, such as 2:1.');
  });

  it('takes an exchange rate as what one unit was worth in US dollars, above zero', () => {
    const rate = { type: 'quantity', counts: 'rate' } as const;
    expect(readTyped(rate, '1.0832')).toEqual({ value: '1.0832' });
    expect(readTyped(rate, '$1.0832')).toEqual({ value: '1.0832' });
    // One unit of a currency whose units are small, with every digit a record holds.
    expect(readTyped(rate, '0.00667123')).toEqual({ value: '0.00667123' });
    expect(readTyped(rate, '0')).toEqual({ problem: 'A rate is above zero.' });
    expect(readTyped(rate, 'EUR 1.08')).toEqual({
      problem: 'Type what one unit was worth in US dollars, such as 1.0832.',
    });
  });

  it('takes whole dates only, in a year a record can have', () => {
    expect(value('date', '2026-09-30')).toBe('2026-09-30');
    expect(problem('date', '2026-02-30')).toBe('Give the whole date.');
    expect(problem('date', '0026-09-30')).toBe('Check the year of this date.');
    expect(value('quarter_end', '2026-09-30')).toBe('2026-09-30');
    expect(problem('quarter_end', '2026-09-29')).toContain('last day of a quarter');
  });

  it('takes a year, a whole number, a currency and an email', () => {
    expect(value('year', '2024')).toBe('2024');
    expect(problem('year', '24')).toBe('Type a year, such as 2024.');
    expect(value('count', '3')).toBe('3');
    expect(problem('count', '3.5')).toBe('Type a whole number, such as 3.');
    expect(value('currency', 'usd')).toBe('USD');
    expect(problem('currency', '$')).toBe('Type the three-letter code, such as USD.');
    expect(value('country', 'germany')).toBe('DE');
    expect(value('country', ' us ')).toBe('US');
    expect(problem('country', 'Texas')).toBe(
      'Type a country by its name or its two-letter code, such as Germany or DE.',
    );
    expect(value('email', ' pat@example.test ')).toBe('pat@example.test');
    expect(problem('email', 'pat at example')).toBe('Type a whole email address.');
  });

  it('keeps words as they are written, without the spaces around them', () => {
    expect(value('name', '  Trial Cedar Holdings ')).toBe('Trial Cedar Holdings');
    expect(problem('name', 'x'.repeat(301))).toBe('This is too long: 300 characters at most.');
    expect(problem('text', 'x'.repeat(4001))).toBe('This is too long: 4,000 characters at most.');
  });
});

describe('a value on record as a field shows it', () => {
  it('puts separators in an amount and the cents only where there are some', () => {
    expect(asTyped({ type: 'amount' }, '12500000.00')).toBe('12,500,000');
    expect(asTyped({ type: 'signed' }, '-1250000.50')).toBe('-1,250,000.50');
    expect(asTyped({ type: 'signed' }, '-0.50')).toBe('-0.50');
    expect(asTyped({ type: 'amount' }, null)).toBe('');
  });

  it('shows a share as a percentage and a multiple as its number', () => {
    expect(asTyped({ type: 'percent' }, '0.125')).toBe('12.5');
    expect(asTyped({ type: 'percent' }, '0.33333333')).toBe('33.333333');
    expect(asTyped({ type: 'multiple' }, '1.850000')).toBe('1.85');
  });

  it('shows shares by the thousand, what one costs to the cent at least, and a ratio as one', () => {
    expect(asTyped({ type: 'quantity' }, '1250000.00000000')).toBe('1,250,000');
    expect(asTyped({ type: 'quantity' }, '1250000.50000000')).toBe('1,250,000.5');
    expect(asTyped({ type: 'quantity', counts: 'price' }, '10.0000000000')).toBe('10.00');
    expect(asTyped({ type: 'quantity', counts: 'price' }, '9.1666666667')).toBe('9.1666666667');
    expect(asTyped({ type: 'quantity', counts: 'ratio' }, '2.0000000000')).toBe('2:1');
    expect(asTyped({ type: 'quantity', counts: 'ratio' }, '1.3333333333')).toBe('1.3333333333:1');
  });

  it('shows an exchange rate with at least four decimals, and every other one it has', () => {
    const rate = { type: 'quantity', counts: 'rate' } as const;
    expect(asTyped(rate, '1.19000000')).toBe('1.1900');
    expect(asTyped(rate, '1.08324100')).toBe('1.083241');
    expect(asTyped(rate, '150.00000000')).toBe('150.0000');
    expect(readTyped(rate, asTyped(rate, '0.00667123'))).toEqual({ value: '0.00667123' });
  });

  it('reads back to the value it came from, for every type', () => {
    const cases = [
      ['quantity', '1250000.5'],
      ['amount', '12500000'],
      ['signed', '-1250000.5'],
      ['percent', '0.12345678'],
      ['multiple', '1.85'],
      ['date', '2026-09-30'],
      ['quarter_end', '2026-06-30'],
      ['year', '2021'],
      ['count', '2'],
      ['currency', 'EUR'],
      ['country', 'DE'],
      ['email', 'pat@example.test'],
      ['name', 'Trial Cedar Holdings'],
      ['term', 'sector.software'],
      ['text', 'A note'],
    ] as const;
    for (const [type, stored] of cases)
      expect(value(type, asTyped({ type }, stored)), type).toBe(stored);
  });

  it('tidies what was typed once it can be read, and leaves the rest alone', () => {
    expect(tidied({ type: 'amount' }, '12500000')).toBe('12,500,000');
    expect(tidied({ type: 'amount' }, '12.5m')).toBe('12.5m');
    expect(tidied({ type: 'percent' }, '12.50%')).toBe('12.5');
    expect(tidied({ type: 'currency' }, 'usd')).toBe('USD');
    expect(tidied({ type: 'country' }, 'uk')).toBe('United Kingdom');
  });
});
