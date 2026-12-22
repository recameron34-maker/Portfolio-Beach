import { BOOK_KINDS } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, bookField, bookFieldsOf } from './kinds.js';

describe('the kinds of the book', () => {
  it('describes every kind the contract names, once, and orders them all', () => {
    expect(Object.keys(BOOK_KIND_SPECS).sort()).toEqual([...BOOK_KINDS].sort());
    expect([...BOOK_KIND_ORDER].sort()).toEqual([...BOOK_KINDS].sort());
    for (const kind of BOOK_KINDS) expect(BOOK_KIND_SPECS[kind].kind).toBe(kind);
  });

  it('gives every field one key, a list for a coded value and a party for a name', () => {
    for (const kind of BOOK_KINDS) {
      const fields = bookFieldsOf(kind);
      expect(new Set(fields.map((f) => f.key)).size, kind).toBe(fields.length);
      for (const field of fields) {
        expect(field.type === 'term', `${kind}.${field.key}`).toBe(field.domain !== undefined);
        expect(field.type === 'name', `${kind}.${field.key}`).toBe(field.party !== undefined);
        expect(field.label.trim(), `${kind}.${field.key}`).not.toBe('');
      }
    }
  });

  it('asks for one of a group only by fields the kind has, none of them required already', () => {
    for (const kind of BOOK_KINDS)
      for (const group of BOOK_KIND_SPECS[kind].oneOf ?? [])
        for (const key of group) {
          const field = bookField(kind, key);
          expect(field, `${kind}.${key}`).toBeDefined();
          expect(field?.required, `${kind}.${key}`).toBeUndefined();
        }
  });
});
