import { describe, expect, it, vi } from 'vitest';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { saysOf } from './book.js';

vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));

describe('what a kind is for, in the private portal', () => {
  it('says of a list only some may read that every browser opens it', () => {
    expect(saysOf('restricted_name')).toBe(
      'A name we may not invest in before somebody has looked at it. The browser of every member opens the whole book, so keep here only what each of them may know.',
    );
  });

  it('says of every other kind what it says of itself', () => {
    for (const kind of BOOK_KIND_ORDER.filter((k) => BOOK_KIND_SPECS[k].readBy === undefined))
      expect(saysOf(kind)).toBe(BOOK_KIND_SPECS[kind].says);
  });
});
