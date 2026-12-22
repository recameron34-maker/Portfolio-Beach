import { describe, expect, it } from 'vitest';
import type { ReportedValue } from '@pb/contracts';
import { irrBasis, NAV_BASIS, navBasis, POOLED_IRR_BASIS, valueBasis } from './value-words.js';

const reported = (overrides: Partial<ReportedValue> = {}): ReportedValue => ({
  amount: '26886145.89',
  date: '2025-03-31',
  countedFrom: '2025-03-31',
  paidInSince: '0',
  receivedSince: '0',
  usedUp: false,
  ...overrides,
});

describe('the line under a value (docs/08 section 2, "Value on a date")', () => {
  it('names the date of the Locked valuation while no cash has moved since', () => {
    expect(valueBasis(reported())).toBe('Locked Mar 31, 2025');
  });

  it('says what was Locked and what was added or taken off since', () => {
    expect(valueBasis(reported({ receivedSince: '3000000' }))).toBe(
      '$26.9M Locked Mar 31, 2025, less $3.0M received since',
    );
    expect(valueBasis(reported({ paidInSince: '1250000' }))).toBe(
      '$26.9M Locked Mar 31, 2025, plus $1.3M paid in since',
    );
    expect(valueBasis(reported({ paidInSince: '1250000', receivedSince: '3000000' }))).toBe(
      '$26.9M Locked Mar 31, 2025, plus $1.3M paid in and less $3.0M received since',
    );
  });

  it('leaves out an amount the page would show as nothing', () => {
    expect(valueBasis(reported({ receivedSince: '40000' }))).toBe('Locked Mar 31, 2025');
    expect(valueBasis(reported({ paidInSince: '40000', receivedSince: '3000000' }))).toBe(
      '$26.9M Locked Mar 31, 2025, less $3.0M received since',
    );
  });

  it('says why nothing is left of a value the cash used up', () => {
    expect(valueBasis(reported({ receivedSince: '30000000', usedUp: true }))).toBe(
      'No value left: $30.0M received since the $26.9M Locked Mar 31, 2025',
    );
  });

  it('says when no valuation is Locked', () => {
    expect(valueBasis(null)).toBe('No Locked valuation');
  });
});

describe('what a position of a list says of its NAV', () => {
  it('says what a held position rests on, and that nothing is Locked when it has no value', () => {
    expect(navBasis({ isActive: true, nav: '26886145.89', reported: reported() })).toBe(
      'Locked Mar 31, 2025',
    );
    expect(navBasis({ isActive: true, nav: null, reported: null })).toBe('No Locked valuation');
  });

  it('says nothing of a realized position, or of a value that came without its mark', () => {
    expect(navBasis({ isActive: false, nav: '0', reported: null })).toBeNull();
    expect(navBasis({ isActive: true, nav: '26886145.89', reported: null })).toBeNull();
  });
});

describe('the line under a gross IRR (docs/08 section 2, "What the IRR runs over")', () => {
  it('names the date the value is counted from, the day the flows end', () => {
    expect(irrBasis(reported())).toBe('Position cash flows to Mar 31, 2025, XIRR');
    // A deal valued at closing and paid for days later: the value is counted from the payment.
    expect(irrBasis(reported({ countedFrom: '2025-04-08' }))).toBe(
      'Position cash flows to Apr 8, 2025, XIRR',
    );
  });

  it('names no date when every flow counts: realized, or a value the cash used up', () => {
    expect(irrBasis(null)).toBe('Position cash flows, XIRR');
    expect(irrBasis(reported({ receivedSince: '30000000', usedUp: true }))).toBe(
      'Position cash flows, XIRR',
    );
  });

  it('gives pooled figures one wording each', () => {
    expect(NAV_BASIS).toBe('Locked marks, with cash since');
    expect(POOLED_IRR_BASIS).toBe('Pooled cash flows to each Locked mark, XIRR');
  });
});
