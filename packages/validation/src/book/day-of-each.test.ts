import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/*
 * The accounts of a company come in after our value of it, so a list can have a day for each. The
 * figures of September once went in as those of June, or our value as that of a quarter before.
 */

type Reading = ReturnType<typeof readSheets>;
const read = (headings: string, first: string, second: string): Reading =>
  readSheets(
    drawnSheet(
      'Dashboard',
      `
      $m
      Company | Vehicle | ${headings}
      Sample Cedar Labs | Trial Beach Co-Invest I | ${first}
      Demo Oak Foods | Trial Beach Co-Invest I | ${second}
      `,
    ),
  );
const days = ({ rows }: Reading, kind: string): (string | null | undefined)[] =>
  rows
    .filter((row) => row.kind === kind)
    .map(({ values }) => values[kind === 'quarter' ? 'periodEnd' : 'asOf']);

describe('a line with a day for our value and one for the figures of the company', () => {
  const VALUED = ['2026-09-30', '2026-09-30'];
  const REPORTED = ['2026-06-30', '2026-09-30'];

  it('gives each record its own, whichever stands first', () => {
    const one = read(
      'Valuation date | Cost | Value | Financials as of | LTM revenue | LTM EBITDA',
      '2026-09-30 | 18.0 | 33.3 | 2026-06-30 | 148.9 | 30.1',
      '2026-09-30 | 24.0 | 40.8 | 2026-09-30 | 88.1 | 14.6',
    );
    expect([days(one, 'holding'), days(one, 'quarter')]).toEqual([VALUED, REPORTED]);
    const other = read(
      'LTM revenue | LTM EBITDA | LTM as of | Cost | NAV | NAV date',
      '148.9 | 30.1 | 2026-06-30 | 18.0 | 33.3 | 2026-09-30',
      '88.1 | 14.6 | 2026-09-30 | 24.0 | 40.8 | 2026-09-30',
    );
    expect([days(other, 'holding'), days(other, 'quarter')]).toEqual([VALUED, REPORTED]);
  });

  it('says of the other day whose it is', () => {
    const reading = readSheets(
      drawnSheet(
        'KPIs',
        `
        $m
        Company | Valuation date | Financials as of | LTM revenue | LTM EBITDA
        Sample Cedar Labs | 2026-09-30 | 2026-06-30 | 148.9 | 30.1
        Demo Oak Foods | 2026-09-30 | 2026-09-30 | 88.1 | 14.6
        `,
      ),
    );
    expect(days(reading, 'quarter')).toEqual(REPORTED);
    expect(saidLines(sheetOf(reading))).toContain(
      'note B2: Column B, "Valuation date", is not read: it is the day of our value, and column C ("Financials as of") gives the one these are of.',
    );
  });
});

describe('a line with one day', () => {
  it('has it for both, whatever it is called', () => {
    const reading = read(
      'Cost | Value | Financials as of | LTM revenue',
      '18.0 | 33.3 | 2026-09-30 | 148.9',
      '24.0 | 40.8 | 2026-09-30 | 88.1',
    );
    expect(days(reading, 'holding')).toEqual(['2026-09-30', '2026-09-30']);
    expect(days(reading, 'quarter')).toEqual(['2026-09-30', '2026-09-30']);
    expect(columnLines(sheetOf(reading, 'Dashboard')).slice(4, 5)).toEqual([
      'E Financials as of: asOf',
    ]);
  });
});
