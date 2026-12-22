import { describe, expect, it } from 'vitest';
import type { ITooltipParams } from 'ag-grid-community';
import type { InvestmentSummary } from '@pb/contracts';
import { investmentFixture } from '../test/fixtures.js';
import { columnsFor } from './Portfolio.js';

/** What the pointer is told over a figure of one position's row; null when nothing is. */
const told = (field: keyof InvestmentSummary, row: InvestmentSummary): string | null => {
  const getter = columnsFor(false).find((c) => c.field === field)?.tooltipValueGetter;
  if (getter === undefined) throw new Error(`${field} has no tooltip`);
  // The grid hands a getter more than it reads here: the row is all these take.
  const said: unknown = getter({
    data: row,
    value: row[field],
  } as unknown as ITooltipParams<InvestmentSummary>);
  return typeof said === 'string' ? said : null;
};

describe('the positions grid', () => {
  it('says over the amounts of a position whether they are payments or the totals of a statement', () => {
    const stated = investmentFixture({
      payments: 'stated',
      stated: {
        asOf: '2025-03-31',
        source: 'schedule',
        paidIn: '8000000',
        distributions: '0',
      },
      invested: '8000000',
      distributions: '0',
      grossIrr: null,
      irrFlag: 'undated_flows',
    });
    expect(told('invested', stated)).toBe('Stated for Mar 31, 2025');
    expect(told('distributions', stated)).toBe('Stated for Mar 31, 2025');
    expect(told('grossMoic', stated)).toBeNull();
    expect(told('grossIrr', stated)).toBe(
      'Not calculable: what was paid in is known only as a total, without dates',
    );
  });

  it('says over each figure of a position that its payments are missing', () => {
    const missing = investmentFixture({
      payments: 'missing',
      invested: null,
      distributions: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'payments_missing',
    });
    for (const field of ['invested', 'distributions', 'grossMoic'] as const)
      expect(told(field, missing), field).toBe('Payments missing from the record');
    expect(told('grossIrr', missing)).toBe('Not calculable: payments are missing from the record');
  });

  it('says of a sale whose money is not on record what is missing, and nothing over what was paid in', () => {
    const sale = investmentFixture({
      isActive: false,
      exitDate: '2024-06-14',
      payments: 'missing',
      distributions: null,
      nav: '0',
      navDate: null,
      reported: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'payments_missing',
    });
    expect(told('invested', sale)).toBeNull();
    for (const field of ['distributions', 'grossMoic'] as const)
      expect(told(field, sale), field).toBe('What was received is not on record');
    expect(told('nav', sale)).toBe(
      'Sold on Jun 14, 2024. What was received is not on record: add the payment, or a value of zero if nothing was.',
    );
  });

  it('says what an IRR runs to and nothing over amounts whose payments are on record', () => {
    const dated = investmentFixture();
    for (const field of ['invested', 'distributions', 'grossMoic'] as const)
      expect(told(field, dated), field).toBeNull();
    expect(told('grossIrr', dated)).toBe('Position cash flows to Jun 30, 2025, XIRR');
  });
});
