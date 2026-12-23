import { describe, expect, it } from 'vitest';
import type { BookNeed, MissingRecord } from '@pb/contracts';
import { LACKING, missingFixture } from '../../test/fixtures-missing.js';
import { formOf, gapRows } from './gaps.js';
import { readForm } from './record-entry.js';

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
      'cash_flow MI-004: date, flowType, amount',
      'cash_flow MI-002: date, amount',
      'statement Example Growth Partners IV: asOf, value, paidIn, distributions',
      'quarter MI-005: periodEnd, revenueLtm, ebitdaLtm, ev, netDebt',
      'quarter MI-006: netDebt',
      'quarter MI-005: periodEnd, revenueLtm, ebitdaLtm, ev, netDebt',
    ]);
  });

  it('leave out what no record of the book closes', () => {
    const items = missingFixture(['value']).gaps.flatMap((gap) => gap.items);
    const closed = items.filter(({ record }) => record !== null);
    expect(closed.length).toBeLessThan(items.length);
    expect(linesOf('value')).toHaveLength(closed.length);
  });

  it('are one for each exchange rate, with its currency and its day, and only the rate to fill in', () => {
    const rows = gapRows(missingFixture(['exchange_rate']).gaps);
    expect(
      rows.map(({ kind, values, open }) => [kind, values.currency, values.date, open]),
    ).toEqual([
      ['exchange_rate', 'EUR', '2026-06-30', ['dollars']],
      ['exchange_rate', 'EUR', '2023-04-28', ['dollars']],
      // The day of the latest rate is whichever day it is of.
      ['exchange_rate', 'EUR', null, ['date', 'dollars']],
    ]);
  });

  it('leave out what is useful and not needed: a row nobody fills in comes back as a problem', () => {
    expect(linesOf('securities', 'fund_terms', 'base_case')).toEqual([]);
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

  it('ask on the row of an investment for the value it lacks too, since that row has a place for it', () => {
    // Nothing else of the value is asked for: the two would be the same figure.
    expect(linesOf('value', 'entry_date')).toEqual([
      'holding MI-002: entryDate',
      'holding MI-004: entryDate, asOf, value',
      'statement Example Growth Partners IV: asOf, value, paidIn, distributions',
    ]);
    expect(linesOf('value')).toContain('mark MI-004: asOf, value');
  });
});

describe('the form that closes a gap', () => {
  const recordOf = (need: BookNeed, id: string): MissingRecord => {
    const item = missingFixture([need]).gaps[0]?.items.find(
      (one) => (one.investmentId ?? one.commitmentId) === id,
    );
    if (item === undefined || item.record === null) throw new Error(`no record for ${need}`);
    return item.record;
  };

  it('knows whose record it is, and asks for no name', () => {
    expect(formOf(recordOf('payments', LACKING.alder))).toEqual({
      fixed: {
        investmentNumber: 'MI-001',
        company: 'Trial Alder Systems',
        fund: null,
        vehicle: 'Sample Beach Co-Invest I',
        client: null,
      },
      begin: { flowType: 'flow_type.contribution', currency: 'USD' },
    });
    expect(formOf(recordOf('value', LACKING.clientsOwn)).fixed).toEqual({
      investmentNumber: null,
      company: null,
      fund: 'Example Growth Partners IV',
      vehicle: 'Sample Harvest Account',
      client: 'Example Pension Plan',
    });
  });

  it('asks for the name of a class, which is no name on record yet', () => {
    const { fixed, begin } = formOf(recordOf('securities', LACKING.alder));
    expect(fixed).toEqual({
      investmentNumber: 'MI-001',
      company: 'Trial Alder Systems',
      vehicle: 'Sample Beach Co-Invest I',
    });
    expect(begin).toEqual({ currency: 'USD' });
  });

  it('starts with what is on record as somebody would type it, and sends it as it is kept', () => {
    const record = recordOf('received', LACKING.maple);
    const { fixed, begin } = formOf(record);
    expect(begin).toMatchObject({
      asOf: '2026-06-30',
      cost: '12,500,000.55',
      paidIn: '14,000,000',
      ownership: '4.2',
      sector: 'sector.software',
    });
    expect(begin).not.toHaveProperty('distributions');
    const { values, problems } = readForm({
      kind: record.kind,
      record: null,
      fixed,
      typed: { ...begin, distributions: '0' },
    });
    expect(problems).toEqual({});
    expect(values).toMatchObject({
      investmentNumber: 'MI-002',
      company: 'Trial Maple Foods',
      vehicle: 'Sample Beach Co-Invest I',
      asOf: '2026-06-30',
      cost: '12500000.55',
      paidIn: '14000000',
      distributions: '0',
      ownership: '0.042',
    });
  });
});
