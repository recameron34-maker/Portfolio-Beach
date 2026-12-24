import { describe, expect, it } from 'vitest';
import type { BookPiece } from '@pb/contracts';
import { fieldsFromPage, isLaidOut, mainFields, takesPiece } from './from-page.js';
import type { BookFieldType } from './kinds.js';

const keysOf = (kind: Parameters<typeof fieldsFromPage>[0]): string[] =>
  fieldsFromPage(kind).map(({ key }) => key);
const takes = (type: BookFieldType, kind: BookPiece['kind'], text: string): boolean =>
  takesPiece({ type }, { kind, text });

describe('what a page of a paper can give a record', () => {
  it('is every field but the ones only we know', () => {
    expect(keysOf('statement')).toContain('value');
    expect(keysOf('statement')).toContain('statedIrr');
    expect(keysOf('statement')).not.toContain('investmentNumber');
    expect(keysOf('quarter')).not.toContain('atEntry');
    expect(keysOf('notice').slice(0, 3)).toEqual(['noticeType', 'fund', 'company']);
  });

  it('has the figures its kind is about among them', () => {
    expect(mainFields('statement')).toEqual(['asOf', 'value']);
    for (const kind of ['statement', 'notice', 'quarter'] as const)
      expect(keysOf(kind)).toEqual(expect.arrayContaining([...mainFields(kind)]));
    expect(mainFields('fund_holding')).toEqual([]);
  });

  it('is what holds for every company of a list, and not what each has of its own', () => {
    expect(keysOf('fund_holding')).toEqual(['fund', 'sponsor', 'asOf', 'currency']);
  });
});

describe('a sheet that is laid out as a page', () => {
  it('is one whose figures have a cell each, beside their words', () => {
    const column = {
      letter: 'B',
      heading: 'Value',
      field: 'value',
      scale: '1' as const,
      samples: [],
    };
    expect(isLaidOut({ columns: [column] })).toBe(false);
    expect(isLaidOut({ columns: [column, { ...column, letter: 'C', cell: 'B13' }] })).toBe(true);
    expect(isLaidOut({ columns: [] })).toBe(false);
  });
});

describe('what a field takes of what stands on a page', () => {
  it('is an amount by its sign, and any figure where it has none', () => {
    expect(takes('signed', 'amount', '(1,075,000)')).toBe(true);
    expect(takes('percent', 'amount', '14.2')).toBe(true);
    expect(takes('percent', 'amount', '(14.2%)')).toBe(true);
    expect(takes('amount', 'amount', '14.2%')).toBe(false);
    expect(takes('multiple', 'amount', '1.42x')).toBe(true);
    expect(takes('amount', 'amount', '1.42 X')).toBe(false);
    expect(takes('year', 'amount', '2019')).toBe(true);
    expect(takes('flag', 'amount', '1')).toBe(false);
    expect(takes('name', 'amount', '1,075,000')).toBe(false);
  });

  it('is a date for a day, and words for a name, a term or a text', () => {
    expect(takes('date', 'date', 'June 30, 2026')).toBe(true);
    expect(takes('quarter_end', 'date', '30/06/2026')).toBe(true);
    expect(takes('text', 'date', 'June 30, 2026')).toBe(false);
    for (const type of ['name', 'term', 'text', 'currency'] as const)
      expect(takes(type, 'words', 'Example Growth Partners III')).toBe(true);
    expect(takes('amount', 'words', 'nil')).toBe(false);
    expect(takes('date', 'words', 'the end of the quarter')).toBe(false);
  });
});
