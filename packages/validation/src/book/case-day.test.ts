import { describe, expect, it } from 'vitest';
import { dayOfCase } from './case-day.js';

const from = 'the title in A1';
const dayIn = (text: string, ...values: string[]): string | null =>
  dayOfCase(
    'base_case',
    [{ text, from }],
    values.map((value) => ({ value, from })),
  )?.value ?? null;

describe('the day of a base case that a title gives', () => {
  it.each([
    'Base case of 2 May 2024',
    'Mock Juniper Software: base case (2 May 2024)',
    'IC case, 2 May 2024',
    'Case date: 2 May 2024',
    'Base case dated May 2, 2024',
    'Approved by the investment committee on 2 May 2024',
    'Base cases approved on 2024-05-02',
    'IC 2 May 2024',
  ])('is taken from "%s"', (text) => {
    expect(dayIn(text, '2024-05-02')).toBe('2024-05-02');
  });

  it.each([
    'Base case, exit 31 December 2030',
    'Base case: years to 31 December 2030',
    'Case 2 - 31 December 2030',
    'Base case as of 31 December 2030',
    'Base cases at 31 December 2030',
    'Printed on 31 December 2030',
    'Underwritten returns, 31 December 2030 exit',
  ])('is not taken from "%s"', (text) => {
    expect(dayIn(text, '2030-12-31')).toBeNull();
  });

  it('is not taken where two days could be it, or for any other kind', () => {
    expect(dayIn('Base case of 2 May 2024, updated 3 June 2025', '2024-05-02', '2025-06-03')).toBe(
      null,
    );
    expect(
      dayOfCase(
        'holding',
        [{ text: 'Base case of 2 May 2024', from }],
        [{ value: '2024-05-02', from }],
      ),
    ).toBeNull();
  });
});
