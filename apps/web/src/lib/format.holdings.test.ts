import {
  checkHoldings,
  holdingsColumns,
  holdingsFigureText,
  holdingsKeyFields,
  holdingsRowsOf,
  teamHoldingsConfig,
} from '@pb/validation';
import { describe, expect, it } from 'vitest';
import tableExample from '../../../../config/team_holdings_table.json';
import { formatMoneyMIn, MISSING } from './format.js';

/*
 * The Team holdings read (decision 0034, slice A2), where a figure meets a page: a figure that is
 * not there is shown as the missing-value placeholder, and its total with it, never as a zero.
 * Every company and figure is invented.
 */

const { layout } = teamHoldingsConfig.parse(tableExample).source;
const column = holdingsColumns(layout);

/** One source row by column name, the fair value as the source has it (undefined: no such column). */
function record(investmentNumber: string, fairValue: string | null | undefined) {
  const cells = new Map<string, string | null>([
    [column.investmentNumber, investmentNumber],
    [column.companyName, 'Meridian Data Partners'],
    [column.vehicle, 'Synthetic Co-Invest Fund I'],
    [column.currency, 'EUR'],
    [column.cost, '1000000.00'],
    [column.periodEnd, '2025-12-31'],
  ]);
  if (fairValue !== undefined) cells.set(column.fairValue, fairValue);
  return cells;
}

function read(fairValue: string | null | undefined) {
  const rows = holdingsRowsOf(
    [record('INV-0001', fairValue), record('INV-0004', '2500000.00')],
    layout,
  );
  return checkHoldings({
    rows,
    controlTotals: null,
    asOf: '2025-12-31',
    keyFields: holdingsKeyFields(layout),
  });
}

describe('a Team holdings figure on a page', () => {
  it('shows a figure that is there, in its own currency', () => {
    const result = read('1500000.00');
    const shown = result.rows.map(({ row }) =>
      formatMoneyMIn(holdingsFigureText(row.fairValue), row.currency ?? ''),
    );
    expect(shown).toEqual(['EUR 1.5M', 'EUR 2.5M']);
    expect(formatMoneyMIn(result.totals[0]?.fairValue.sum, 'EUR')).toBe('EUR 4.0M');
  });

  it('shows the placeholder for a missing fair value and for its total, never a zero', () => {
    const missing = [undefined, null, '', '   ', 'n/a', 'TBD', '-', '1,5', '0,00', '1e6', '0x10'];
    for (const fairValue of missing) {
      const result = read(fairValue);
      const context = `a fair value of ${String(fairValue)}`;
      const first = result.rows[0];
      expect(
        first?.findings.map((found) => found.field),
        context,
      ).toEqual(['fairValue']);
      expect(formatMoneyMIn(holdingsFigureText(first?.row.fairValue ?? null), 'EUR'), context).toBe(
        MISSING,
      );
      expect(formatMoneyMIn(result.totals[0]?.fairValue.sum, 'EUR'), context).toBe(MISSING);
      // The cost of the same rows is all there, and still adds up.
      expect(formatMoneyMIn(result.totals[0]?.cost.sum, 'EUR'), context).toBe('EUR 2.0M');
    }
  });

  it('shows a zero that the source wrote as a zero', () => {
    const result = read('0');
    expect(result.rows[0]?.findings).toEqual([]);
    expect(formatMoneyMIn(holdingsFigureText(result.rows[0]?.row.fairValue ?? null), 'EUR')).toBe(
      'EUR 0.0M',
    );
    expect(formatMoneyMIn(result.totals[0]?.fairValue.sum, 'EUR')).toBe('EUR 2.5M');
  });
});
