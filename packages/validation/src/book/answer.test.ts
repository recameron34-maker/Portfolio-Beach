import { describe, expect, it } from 'vitest';
import type { BookKind } from '@pb/contracts';
import { typedAnswer } from './answer.js';
import { LISTS } from './fixtures.js';

const read = (kind: BookKind, key: string, text: string): string => {
  const answer = typedAnswer(kind, key, text, { lists: LISTS, bookCurrency: 'USD' });
  if (answer === null) return 'none';
  return answer.value ?? `not used: ${answer.why}`;
};

describe('a value a person types', () => {
  it('is read as a cell of a file is', () => {
    expect(read('statement', 'value', '20,050,000')).toBe('20050000.00');
    expect(read('statement', 'value', '(1,200.5)')).toBe('-1200.50');
    expect(read('statement', 'asOf', '30 Jun 2026')).toBe('2026-06-30');
    expect(read('statement', 'statedIrr', '16.2%')).toBe('0.162');
    expect(read('statement', 'statedMultiple', '1.80x')).toBe('1.8');
    expect(read('statement', 'currency', 'EUR')).toBe('EUR');
    expect(read('statement', 'fund', ' Example Growth Partners III, L.P. ')).toBe(
      'Example Growth Partners III, L.P.',
    );
    expect(read('notice', 'noticeType', 'Capital call')).toBe('notice_type.capital_call');
  });

  it('is none when nothing is typed or the kind has no such field', () => {
    expect(read('statement', 'value', '  ')).toBe('none');
    expect(read('statement', 'sector', 'Software')).toBe('none');
  });

  it('says why it cannot be used', () => {
    expect(read('statement', 'asOf', '03/04/2026')).toBe(
      'not used: It could mean two things. Write a date as 30 Sep 2026.',
    );
    expect(read('statement', 'asOf', 'soon')).toMatch(/^not used: "soon"/);
    expect(read('statement', 'value', 'n/a')).toBe('not used: It says that there is none.');
  });

  it('is asked for once where its list has no such value, and then read as the answer says', () => {
    const from = { lists: LISTS, bookCurrency: 'USD' };
    const open = typedAnswer('fund_holding', 'sector', 'Aquaculture', from);
    expect(open).toMatchObject({ value: null, isUnlisted: true });
    const consumer = { code: 'sector.consumer', label: 'Consumer' };
    const said = (term: typeof consumer | null): ReturnType<typeof typedAnswer> => {
      const answers = new Map([['sector:aquaculture', term]]);
      return typedAnswer('fund_holding', 'sector', 'Aquaculture', { ...from, answers });
    };
    expect(said(consumer)).toEqual({ value: 'sector.consumer' });
    expect(said(null)).toEqual({
      value: null,
      why: '"Aquaculture" is left empty, as you said.',
    });
  });

  it('is a month for the first investment alone, and its last day for every other day', () => {
    expect(read('fund_holding', 'firstInvested', 'Mar-22')).toBe('2022-03-31');
    expect(read('fund_holding', 'firstInvested', 'March 14, 2022')).toBe('2022-03-14');
    expect(read('fund_holding', 'firstInvested', 'Q2 2022')).toMatch(
      /^not used: "Q2 2022" names no month, and this needs one\./,
    );
    expect(read('fund_holding', 'firstInvested', '2022')).toMatch(/names no month/);
    expect(read('cash_flow', 'date', 'Mar-22')).toMatch(/names no day/);
  });
});
