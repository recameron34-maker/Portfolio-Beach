import { describe, expect, it } from 'vitest';
import { LINE_REASONS, STATEMENT_LINES } from '@pb/calc';
import type { LineCheck } from '@pb/calc';
import { lineInFull, says } from './words.js';

/** What a line and our record say to each other: one sentence for each reason the rule can give. */

const line = (more: Partial<LineCheck>): LineCheck => ({
  line: 'contributions',
  stated: '500000',
  ours: '250000',
  difference: '250000',
  answer: 'differs',
  because: null,
  noticed: null,
  from: '2025-07-01',
  to: '2025-09-30',
  basis: 'payments',
  ...more,
});
const sentence = (more: Partial<LineCheck>): string | null => says(line(more), 'capital_account');

describe('a line that differs', () => {
  it('says what ours is, and what the notices come to', () => {
    expect(sentence({})).toBe('Ours are the payments on record from Jul 1, 2025 to Sep 30, 2025.');
    expect(sentence({ noticed: '300000' })).toBe(
      'Ours are the payments on record from Jul 1, 2025 to Sep 30, 2025. The notices due in that time come to 300,000.',
    );
    expect(sentence({ noticed: '500000', because: 'as_noticed' })).toContain(
      'the payment of one of them is not on record',
    );
  });

  it.each([
    [
      { line: 'opening', basis: 'statement', from: null, to: '2025-06-30' },
      'Ours is the closing balance of the statement for Jun 30, 2025.',
    ],
    [
      { line: 'opening', basis: 'mark', from: null, to: '2025-06-30' },
      'Ours is the value on record for Jun 30, 2025.',
    ],
    [{ line: 'paid_in', from: null }, 'Ours are the payments on record to Sep 30, 2025.'],
    [
      { line: 'unfunded', from: null },
      'Ours is the commitment less the payments on record to Sep 30, 2025.',
    ],
    [
      { line: 'received', basis: 'statement_and_payments', from: '2025-06-30' },
      'Ours is what was stated for Jun 30, 2025, with the payments on record since, to Sep 30, 2025.',
    ],
    [
      { line: 'committed', basis: 'commitment', from: null, to: null },
      'If the statement is right, correct the commitment in its own form.',
    ],
    [
      { line: 'paid_in', because: 'same_difference' },
      'This is the same difference as in the lines above.',
    ],
  ] satisfies [Partial<LineCheck>, string][])('%o', (more, words) => {
    expect(sentence(more)).toBe(words);
  });

  it('stands by itself with both amounts', () => {
    expect(lineInFull(line({}), 'capital_account')).toBe(
      'The statement gives contributions in the period of 500,000, and our record gives 250,000. Ours are the payments on record from Jul 1, 2025 to Sep 30, 2025.',
    );
    expect(lineInFull(line({ line: 'closing', basis: 'mark', ours: '0' }), 'schedule')).toBe(
      'The schedule gives a closing balance of 500,000, and our record gives none. Ours is the value on record for Sep 30, 2025.',
    );
  });
});

describe('a line that agrees', () => {
  it('has nothing to say but for the way it was counted', () => {
    const agrees = (because: LineCheck['because'], more: Partial<LineCheck> = {}): string | null =>
      sentence({ answer: 'agrees', because, ...more });
    expect(agrees(null)).toBeNull();
    expect(agrees('counted_ahead', { to: '2025-10-07' })).toBe(
      'With the payments to Oct 7, 2025, which the statement counts already.',
    );
    expect(agrees('with_fees')).toBe(
      'With the fees and expenses on record, which the statement counts too.',
    );
    expect(agrees('net_of_returned')).toBe(
      'The statement leaves out what came back and may be called again.',
    );
    expect(agrees('year_to_date', { from: '2025-01-01' })).toBe(
      'The statement gives the year to date: ours are the payments on record from Jan 1, 2025.',
    );
  });
});

describe('a line that is not compared', () => {
  const open = (because: LineCheck['because'], more: Partial<LineCheck> = {}): string | null =>
    sentence({ answer: 'not_compared', because, ...more });

  it('says what is not on record', () => {
    expect(open('no_payments', { ours: null, basis: null })).toBe(
      'No payment is on record by Sep 30, 2025.',
    );
    expect(open('older_payments')).toBe(
      'The first payments may not be on record: those that are come to less.',
    );
    expect(open('older_payments', { ours: null })).toBe(
      'Not every payment is on record, and no earlier statement gives this.',
    );
    expect(open('no_closing', { to: '2025-06-30' })).toBe(
      'No statement and no value is on record for Jun 30, 2025.',
    );
    expect(open('no_commitment', { to: null })).toBe('No commitment is on record.');
    expect(open('no_value')).toBe('No value is on record for Sep 30, 2025.');
    expect(open('no_period')).toBe(
      'The statement does not say when its period began. Ours are the payments on record from Jul 1, 2025 to Sep 30, 2025.',
    );
  });
});

it('has words without a gap for every line and reason, and none of them is a code', () => {
  for (const one of STATEMENT_LINES)
    for (const because of [null, ...LINE_REASONS])
      for (const answer of ['agrees', 'differs', 'not_compared'] as const)
        for (const to of [null, '2025-09-30']) {
          const words = `${lineInFull(line({ line: one, because, answer, to }), 'schedule')}`;
          expect(words, `${one} ${answer} ${because ?? ''}`).not.toMatch(
            /undefined|null|_| {2}|\bfor \.|\bby \.|statement gives/,
          );
        }
});
