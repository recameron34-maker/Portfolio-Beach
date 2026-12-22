import { describe, expect, it } from 'vitest';
import type { BookNeed } from '@pb/contracts';
import { missingFixture } from '../../test/fixtures-missing.js';
import { gapRows } from './gaps.js';

/** Each row on a line: its kind, what it is of, and the cells that somebody has to fill in. */
const linesOf = (...needs: BookNeed[]): string[] =>
  gapRows((needs.length === 0 ? missingFixture() : missingFixture(needs)).gaps).map(
    ({ kind, values, open }) =>
      `${kind} ${values.investmentNumber ?? values.company ?? values.fund ?? values.client ?? ''}: ${open.join(', ')}`,
  );

describe('the rows that close the gaps', () => {
  it('are one for each record, in the order of the sheets, with what has to be filled in', () => {
    expect(linesOf()).toEqual([
      'company Trial Willow Health: sector, geography',
      'client_commitment Example Pension Plan: ownership',
      'commitment Example Growth Partners III: commitmentDate',
      'holding MI-002: entryDate, distributions',
      'holding MI-004: entryDate, asOf, value',
      'cash_flow MI-001: date, amount',
      'cash_flow MI-003: date, flowType, amount',
      'cash_flow MI-002: date, amount',
      'statement Example Growth Partners IV: asOf, value, paidIn, distributions',
      'quarter MI-005: periodEnd, revenueLtm, ebitdaLtm, ev, netDebt',
      'quarter MI-006: netDebt',
      'quarter MI-005: periodEnd, revenueLtm, ebitdaLtm, ev, netDebt',
    ]);
  });

  it('leave out what no record of the book closes', () => {
    expect(linesOf('base_case')).toEqual([]);
    expect(linesOf('value')).toHaveLength(2);
  });

  it('are one for a company that two positions hold', () => {
    expect(linesOf('company')).toEqual(['company Trial Willow Health: sector, geography']);
  });

  it('are one for an investment that lacks two facts of one row, and two where the days differ', () => {
    expect(linesOf('received', 'entry_date')[0]).toBe('holding MI-002: entryDate, distributions');
    const { gaps } = missingFixture(['received', 'entry_date']);
    const later = gaps.map((gap) =>
      gap.need === 'received'
        ? {
            ...gap,
            items: gap.items.map((item) => ({
              ...item,
              record: item.record && {
                ...item.record,
                values: { ...item.record.values, asOf: '2026-03-31' },
              },
            })),
          }
        : gap,
    );
    expect(
      gapRows(later).filter(({ values }) => values.investmentNumber === 'MI-002'),
    ).toHaveLength(2);
  });

  it('keep the quarter at entry and the latest one apart: they are two of one company', () => {
    const rows = gapRows(missingFixture(['quarter', 'entry_quarter']).gaps);
    expect(rows.map(({ values }) => [values.investmentNumber, values.atEntry])).toEqual([
      ['MI-005', null],
      ['MI-006', null],
      ['MI-005', 'true'],
    ]);
  });

  it('ask on the row of an investment for the value it lacks too, since that row needs one', () => {
    // Nothing else of the value is asked for: the two would be the same figure.
    expect(linesOf('value', 'entry_date')).toEqual([
      'holding MI-002: entryDate',
      'holding MI-004: entryDate, asOf, value',
      'statement Example Growth Partners IV: asOf, value, paidIn, distributions',
    ]);
    expect(linesOf('value')).toContain('mark MI-004: asOf, value');
  });
});
