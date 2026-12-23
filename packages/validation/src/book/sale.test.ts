import { BOOK_SALE_SORTS } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { SALE_SPECS } from './sale.js';

describe('what the form that records a sale asks', () => {
  it('describes every sort of sale, each field once and with its words', () => {
    expect(Object.keys(SALE_SPECS).sort()).toEqual([...BOOK_SALE_SORTS].sort());
    for (const sort of BOOK_SALE_SORTS) {
      const { label, says, fields } = SALE_SPECS[sort];
      expect([label, says].map((words) => words.trim())).not.toContain('');
      expect(new Set(fields.map(({ key }) => key)).size, sort).toBe(fields.length);
      expect(new Set(fields.map((field) => field.label)).size, sort).toBe(fields.length);
      for (const field of fields) expect(field.help, `${sort}.${field.key}`).toBeDefined();
    }
  });

  it('starts every one of them with its day', () => {
    for (const sort of BOOK_SALE_SORTS)
      expect(SALE_SPECS[sort].fields[0]).toMatchObject({ key: 'soldOn', required: true });
  });

  it('asks about money in the same words whether all of it was sold or a part', () => {
    const money = ['received', 'receivedOn', 'toCome', 'expectedOn'];
    const of = (sort: 'whole' | 'part') =>
      SALE_SPECS[sort].fields.filter(({ key }) => money.includes(key));
    expect(of('part')).toEqual(of('whole'));
    expect(of('whole').map(({ key }) => key)).toEqual(money);
  });
});
