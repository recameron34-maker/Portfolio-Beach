import { BOOK_KINDS, isRelationKind } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { typedAnswer } from './answer.js';
import { LISTS } from './fixtures.js';
import { FIELD_TEXTS } from './guide.js';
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
        // Investor relations names our vehicles in words: a talk about one that is still to come opens none (D40).
        const inWords = isRelationKind(kind) && field.key === 'about';
        expect(field.type === 'name', `${kind}.${field.key}`).toBe(
          field.party !== undefined || inWords,
        );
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

  it('lays a long form out in parts that hold each of its fields once', () => {
    for (const kind of BOOK_KINDS) {
      const { parts } = BOOK_KIND_SPECS[kind];
      if (parts === undefined) continue;
      const held = parts.flatMap((part) => part.fields);
      expect([...held].sort(), kind).toEqual(
        bookFieldsOf(kind)
          .map((field) => field.key)
          .sort(),
      );
    }
    expect(BOOK_KIND_SPECS.security.parts).toBeDefined();
  });

  it('says which types a field counts for in the codes of the list that gives the type', () => {
    for (const kind of BOOK_KINDS) {
      const { typeField } = BOOK_KIND_SPECS[kind];
      const { domain } = bookField(kind, typeField ?? '') ?? {};
      const codes = (LISTS.get(domain ?? '') ?? []).map(({ code }) => code);
      for (const { key, forTypes } of bookFieldsOf(kind))
        for (const type of forTypes ?? []) expect(codes, `${kind}.${key}`).toContain(type);
    }
    expect(bookField('security', 'exercisePrice')?.forTypes).toContain('security_type.warrant');
    expect(bookField('security', 'exercisePrice')?.forTypes).not.toContain('security_type.common');
  });

  it('says of every field what it is, in one line, and of no field that is not there', () => {
    for (const kind of BOOK_KINDS) {
      for (const { key, means } of bookFieldsOf(kind))
        expect(means, `${kind}.${key}`).toMatch(/^[A-Z\d][^\n]+\.$/);
      const keys = bookFieldsOf(kind).map(({ key }) => key);
      expect(Object.keys(FIELD_TEXTS[kind] ?? {}).filter((key) => !keys.includes(key))).toEqual([]);
    }
  });

  it('shows of a field how it is written, in a way that is read', () => {
    const from = { lists: LISTS, bookCurrency: 'USD' };
    for (const kind of BOOK_KINDS)
      for (const { key, example } of bookFieldsOf(kind))
        if (example !== undefined)
          expect(typedAnswer(kind, key, example, from)?.value, `${kind}.${key}`).toEqual(
            expect.any(String),
          );
    expect(typedAnswer('holding', 'ownership', '4.2%', from)).toEqual({ value: '0.042' });
  });
});
