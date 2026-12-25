import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * A deal we look at has much the same headings as an investment we hold, and a fund we look at the
 * same as one we committed to: a name, its sponsor, a vehicle and an amount. How far each is in the
 * pipeline tells the two apart: nothing is held, and nothing committed, before a deal is closed.
 */

const read = (lines: string, tab = 'Summary', file = 'Sample file.xlsx'): BookFileReading =>
  readSheets(drawnSheet(tab, `\n${lines.trim()}\n`), [], file);

describe('a deal that is still in the pipeline', () => {
  it('is no holding on the page that sums it up, whatever else the page gives', () => {
    const reading = read(`Demo Falcon - deal summary |
As of | 2026-11-30
Company | Trial Birch Holdings
Sponsor | Example Growth Partners
Sponsor fund | Example Growth Partners V
Sector | Industrials
Geography | North America
Deal type | Co-investment
Enterprise value ($m) | 500.0
LTM EBITDA ($m) | 50.2
Our commitment ($m) | 60.0
Vehicle | Sample Beach Co-Invest II
Stage | IC
Expected closing | 2026-12-11`);
    expect(sheetOf(reading).kind).toBe('deal');
    expect(rowLines(reading)).toEqual([
      '2 deal: company Trial Birch Holdings B3, sponsor Example Growth Partners B4, fund Example Growth Partners V B5, sector sector.industrials B6, geography geography.north_america B7, dealType deal_type.co_invest_equity B8, targetCommitment 60000000.00 B11, stage deal_stage.ic B13, expectedClose 2026-12-11 B14, name Trial Birch Holdings B3, currency USD',
    ]);
  });

  it('is no holding in a list with the vehicle each deal is for', () => {
    const reading = read(
      `Company | Sponsor | Vehicle | Deal type | Sector | Our commitment ($m) | Stage
Trial Birch Holdings | Example Growth Partners | Sample Beach Co-Invest II | Co-investment | Industrials | 60.0 | IC
Sample Clinic Software | Mock Ridge Capital | Sample Beach Co-Invest II | Co-investment | Software | 40.0 | Diligence`,
      'List of names',
    );
    expect(sheetOf(reading).kind).toBe('deal');
    expect(rowLines(reading)).toEqual([
      '2 deal: company Trial Birch Holdings A2, sponsor Example Growth Partners B2, dealType deal_type.co_invest_equity D2, sector sector.industrials E2, targetCommitment 60000000.00 F2, stage deal_stage.ic G2, name Trial Birch Holdings A2, currency USD',
      '3 deal: company Sample Clinic Software A3, sponsor Mock Ridge Capital B3, dealType deal_type.co_invest_equity D3, sector sector.software E3, targetCommitment 40000000.00 F3, stage deal_stage.diligence G3, name Sample Clinic Software A3, currency USD',
    ]);
  });
});

describe('a fund we have not committed to yet', () => {
  it.each([
    ['Stage', 'IC', 'Diligence'],
    ['Status', 'In diligence', 'Screening'],
    ['Pipeline stage', 'Sourced', 'Investment committee'],
  ])('is a deal, called after the fund: %s "%s"', (heading, first, second) => {
    const reading = read(
      `Fund | Manager | Strategy | Vehicle | ${heading} | Commitment ($m)
Example Growth Partners VI | Example Growth Partners | Buyout | Sample Beach Primaries III | ${first} | 25.0
Trial Larkspur Ventures III | Trial Larkspur Ventures | Venture | Sample Beach Primaries III | ${second} | 10.0`,
      'List of names',
    );
    const sheet = sheetOf(reading);
    expect(sheet.kind).toBe('deal');
    expect(columnLines(sheet)[2]).toBe('C Strategy: strategy');
    expect(rowLines(reading).map((line) => line.replace(/, stage.*(?=, target)/, ''))).toEqual([
      '2 deal: fund Example Growth Partners VI A2, sponsor Example Growth Partners B2, strategy strategy.buyout C2, targetCommitment 25000000.00 F2, name Example Growth Partners VI A2, currency USD',
      '3 deal: fund Trial Larkspur Ventures III A3, sponsor Trial Larkspur Ventures B3, strategy none C3, targetCommitment 10000000.00 F3, name Trial Larkspur Ventures III A3, currency USD',
    ]);
    expect(saidLines(sheet)).toContain(
      'note: No column names the deals, so each is named after the fund.',
    );
    expect(sheet.needs.map(({ field }) => field)).toEqual(['receivedDate', 'strategy:venture']);
  });
});

describe('a commitment we made', () => {
  it.each([
    ['Status', 'Active', 'Harvesting'],
    ['Stage', 'Closed', 'Closed'],
    ['Stage', 'Investment period', 'Harvest'],
    ['Status', 'Approved', 'Approved'],
  ])('stays one with %s "%s"', (heading, first, second) => {
    const reading = read(
      `Fund | Manager | Vehicle | ${heading} | Commitment ($m)
Example Growth Partners VI | Example Growth Partners | Sample Beach Primaries III | ${first} | 25.0
Trial Larkspur Ventures III | Trial Larkspur Ventures | Sample Beach Primaries III | ${second} | 10.0`,
      'List of names',
    );
    expect(sheetOf(reading).kind).toBe('commitment');
    expect(rowLines(reading)).toHaveLength(2);
  });

  it('stays one beside a few that are not made yet, and is none among more of those', () => {
    const list = (...stages: string[]): BookFileReading =>
      read(
        [
          'Fund | Manager | Vehicle | Status | Commitment ($m)',
          ...stages.map(
            (stage, i) =>
              `Example Growth Partners ${['IV', 'V', 'VI', 'VII', 'VIII'][i] ?? ''} | Example Growth Partners | Sample Beach Primaries III | ${stage} | 25.0`,
          ),
        ].join('\n'),
        'List of names',
      );
    const register = list('Closed', 'Closed', 'Closed', 'Diligence', 'IC');
    expect(sheetOf(register).kind).toBe('commitment');
    expect(register.rows.map(({ row }) => row)).toEqual([2, 3, 4]);
    const pipeline = list('Closed', 'Passed', 'Diligence', 'IC', 'Closed');
    expect(sheetOf(pipeline).kind).toBe('deal');
    expect(pipeline.rows).toHaveLength(5);
  });

  it('stays one where what the fund has called stands beside it', () => {
    const reading = read(
      `Fund | Vehicle | Commitment ($m) | Paid in ($m) | Unfunded ($m) | Stage | As of
Example Growth Partners VI | Sample Beach Primaries III | 25.0 | 10.0 | 15.0 | Diligence | 2026-09-30
Trial Larkspur Ventures III | Sample Beach Primaries III | 10.0 | 4.0 | 6.0 | Screening | 2026-09-30`,
      'List of names',
    );
    expect(sheetOf(reading).kind).not.toBe('deal');
  });
});

describe('an investment we hold', () => {
  it.each(['Cost', 'Paid in', 'Total'])(
    'is one where a list has a company and its %s, and no list of companies',
    (figure) => {
      const reading = readSheets(
        drawnSheet(
          'Data',
          `
Sample Beach Co-Invest I: cost at September 30, 2026 (USD)
Company | ${figure}
Trial Cedar Holdings | 14000000
Mock Birch Foods Inc | 3000000
`,
        ),
      );
      expect(sheetOf(reading).use).toBe(true);
      expect(rowLines(reading)).toHaveLength(2);
      expect(new Set(reading.rows.map(({ kind }) => kind)).has('company')).toBe(false);
    },
  );

  it.each([
    ['the stage is the one of the company', 'Stage', 'Growth', 'Buyout'],
    ['the deal is closed', 'Stage', 'Closed', 'Closed'],
  ])('stays one where %s', (_is, heading, first, second) => {
    const reading = read(
      `Company | Sponsor | Vehicle | Deal type | Sector | Our commitment ($m) | ${heading}
Trial Birch Holdings | Example Growth Partners | Sample Beach Co-Invest II | Co-investment | Industrials | 60.0 | ${first}
Sample Clinic Software | Mock Ridge Capital | Sample Beach Co-Invest II | Co-investment | Software | 40.0 | ${second}`,
      'List of names',
    );
    expect(sheetOf(reading).kind).toBe('holding');
  });

  it('stays one where what it cost and is worth stands beside the stage of its exit', () => {
    const reading = read(
      `Company | Vehicle | Cost ($m) | Fair value ($m) | Stage
Trial Birch Holdings | Sample Beach Co-Invest II | 60.0 | 81.0 | Diligence
Sample Clinic Software | Sample Beach Co-Invest II | 40.0 | 52.0 | Screening`,
      'List of names',
    );
    expect(sheetOf(reading).kind).toBe('holding');
  });
});
