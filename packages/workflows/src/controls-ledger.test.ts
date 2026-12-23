import { describe, expect, it } from 'vitest';
import { apartOf, ledgerTotals, shownTogether } from './controls-ledger.js';
import type { PaymentsOfType, PositionShown } from './controls-ledger.js';

const DAY = '2025-06-30';
const paid = (flowType: string, amount: string, over: Partial<PaymentsOfType> = {}) => ({
  flowType: `flow_type.${flowType}`,
  date: '2025-01-15',
  count: 1,
  amount,
  why: null,
  ...over,
});

describe('why no figure counts a payment', () => {
  const held = { investmentId: 'one', clientName: null, entryDate: '2024-01-15' };

  it('is nothing for one of an investment that is held by then', () => {
    expect(apartOf(held, false, DAY)).toBeNull();
    // What the day of the investment is not known of was never made after the day.
    expect(apartOf({ ...held, entryDate: null }, false, DAY)).toBeNull();
    expect(apartOf({ ...held, entryDate: DAY }, false, DAY)).toBeNull();
  });

  it('is that it came after the day, or for an investment made after it', () => {
    expect(apartOf(held, true, DAY)).toBe('after_the_day');
    expect(apartOf({ ...held, entryDate: '2025-07-01' }, false, DAY)).toBe('after_the_day');
  });

  it('is that no investment holds it, whose own the commitment is said first', () => {
    const none = { investmentId: null, clientName: null };
    expect(apartOf(none, false, DAY)).toBe('no_investment');
    expect(apartOf(none, true, DAY)).toBe('no_investment');
    expect(apartOf({ ...none, clientName: 'Sample Endowment' }, false, DAY)).toBe('client_account');
  });
});

describe('what the payments of a list come to', () => {
  it('adds them up by the type each has, and never counts a fee as invested', () => {
    const totals = ledgerTotals([
      paid('contribution', '-1000000.10', { count: 2 }),
      paid('contribution', '-500000.05', { why: 'after_the_day' }),
      paid('fee', '-1200.30'),
      paid('expense', '-99.70', { why: 'no_investment' }),
      paid('distribution', '250000'),
      paid('interest', '40.25'),
      paid('recallable', '9.75', { why: 'no_investment', count: 3 }),
    ]);
    expect(totals).toEqual({
      count: 10,
      paidIn: '1500000.15',
      feesAndExpenses: '1300',
      paidOut: '1501300.15',
      received: '250050',
      net: '-1251250.15',
      types: [
        { flowType: 'flow_type.contribution', count: 3, paidOut: '1500000.15', received: '0' },
        { flowType: 'flow_type.distribution', count: 1, paidOut: '0', received: '250000' },
        { flowType: 'flow_type.expense', count: 1, paidOut: '99.7', received: '0' },
        { flowType: 'flow_type.fee', count: 1, paidOut: '1200.3', received: '0' },
        { flowType: 'flow_type.interest', count: 1, paidOut: '0', received: '40.25' },
        { flowType: 'flow_type.recallable', count: 3, paidOut: '0', received: '9.75' },
      ],
      apart: [
        {
          why: 'no_investment',
          count: 4,
          paidIn: '0',
          feesAndExpenses: '99.7',
          paidOut: '99.7',
          received: '9.75',
          net: '-89.95',
        },
        {
          why: 'after_the_day',
          count: 1,
          paidIn: '500000.05',
          feesAndExpenses: '0',
          paidOut: '500000.05',
          received: '0',
          net: '-500000.05',
        },
      ],
    });
  });

  it('comes to nothing where there is none', () => {
    expect(ledgerTotals([])).toEqual({
      count: 0,
      paidIn: '0',
      feesAndExpenses: '0',
      paidOut: '0',
      received: '0',
      net: '0',
      types: [],
      apart: [],
    });
  });
});

describe('what the pages show beside it', () => {
  const dated: PositionShown = {
    payments: 'dated',
    invested: '1000000',
    distributions: '0',
    listed: { paidIn: '1000000', received: '0' },
  };
  const stated: PositionShown = {
    payments: 'stated',
    invested: '2500000.5',
    distributions: '300000',
    listed: { paidIn: '2000000.25', received: '100000' },
  };

  it('is the sum of the positions, and nothing beside it while every payment is listed', () => {
    expect(shownTogether([dated, dated])).toEqual({
      investments: 2,
      paidIn: '2000000',
      received: '0',
      stated: null,
      missing: 0,
    });
  });

  it('says by how much totals that a statement gives go past the payments listed', () => {
    expect(shownTogether([dated, stated])).toEqual({
      investments: 2,
      paidIn: '3500000.5',
      received: '300000',
      stated: { investments: 1, paidIn: '500000.25', received: '200000' },
      missing: 0,
    });
  });

  it('has no figure where a page has none: what was received, or everything', () => {
    expect(shownTogether([dated, { ...stated, distributions: null }])).toMatchObject({
      paidIn: '3500000.5',
      received: null,
      stated: { paidIn: '500000.25', received: null },
    });
    const missing: PositionShown = {
      payments: 'missing',
      invested: null,
      distributions: null,
      listed: { paidIn: '0', received: '0' },
    };
    expect(shownTogether([dated, missing])).toEqual({
      investments: 2,
      paidIn: null,
      received: null,
      stated: null,
      missing: 1,
    });
  });
});
