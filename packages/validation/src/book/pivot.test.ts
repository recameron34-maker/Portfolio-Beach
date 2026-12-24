import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * A pivot table and a check, beside the sheets they are of and alone in their file (decision 0041,
 * D51). Every name and figure is made up.
 */

const sheet = (name: string, lines: string): BookGrid => drawnSheet(name, `\n${lines}\n`);

const PIVOT = `As of | 30/09/2026 | |
Status | Unrealised | |

Row Labels | Sum of Cost | Sum of FMV | Count of Ref | Average of MOIC
Sample Beach Co-Invest I | 66.5 | 94.5 | 4 | 1.60
Demo Ivy Packaging | 13.2 | 15.8 | 1 | 1.28
Sample Cedar Logistics | 17.8 | 35.6 | 1 | 2.00
Trial Dogwood Foods | 16.0 | 12.1 | 1 | 0.76
Trial Elm Insurance Services | 19.5 | 31.0 | 1 | 2.34
Sample Beach Co-Invest II | 33.0 | 45.7 | 2 | 1.61
Demo Ginkgo Health | 20.4 | 33.8 | 1 | 1.66
Demo Hazel Education | 12.6 | 11.9 | 1 | 0.94
Grand Total | 99.5 | 140.2 | 6 | 1.60`;
const TRACKER = `Vehicle | Company | Cost (USD) | FMV (USD) | As of
Sample Beach Co-Invest I | Demo Ivy Packaging | 13200000 | 15800000 | 2026-09-30
Sample Beach Co-Invest I | Sample Cedar Logistics | 17800000 | 35600000 | 2026-09-30
Sample Beach Co-Invest II | Demo Ginkgo Health | 20400000 | 33800000 | 2026-09-30`;
const OF_ANOTHER = 'note: It is a pivot table: it adds up rows that stand on another sheet.';
const OF_ITS_SHEET = 'note: It is a pivot table: it adds up rows that stand on this sheet as well.';

const ELSEWHERE =
  'note: It is a pivot table: it adds up rows that are not in this file, so nothing on it is read. If it has a line for each investment, say what they are to have them read.';

const alone = (tab: string, lines: string): BookFileReading => readSheets(sheet(tab, lines));

describe('a pivot table that is all its file has', () => {
  it('is read as the list it is, with the vehicle over its companies', () => {
    const reading = alone('Pivot', PIVOT);
    const found = sheetOf(reading);
    expect(found).toMatchObject({ use: true, kind: 'holding', rowCount: 6 });
    expect(found.needs.map(({ field }) => field)).toEqual(['scale']);
    expect(reading.rows.map(({ values }) => [values.company, values.vehicle, values.asOf])).toEqual(
      [
        ['Demo Ivy Packaging', 'Sample Beach Co-Invest I', '2026-09-30'],
        ['Sample Cedar Logistics', 'Sample Beach Co-Invest I', '2026-09-30'],
        ['Trial Dogwood Foods', 'Sample Beach Co-Invest I', '2026-09-30'],
        ['Trial Elm Insurance Services', 'Sample Beach Co-Invest I', '2026-09-30'],
        ['Demo Ginkgo Health', 'Sample Beach Co-Invest II', '2026-09-30'],
        ['Demo Hazel Education', 'Sample Beach Co-Invest II', '2026-09-30'],
      ],
    );
    // What stands on the sheet is what a person sees, and the total adds the companies up.
    expect(found.columns.map(({ heading }) => heading)).toEqual([
      'Row Labels',
      'Sum of Cost',
      'Sum of FMV',
      'Count of Ref',
      'Average of MOIC',
    ]);
    expect(found.totals.every(({ agrees }) => agrees)).toBe(true);
  });

  /** The companies under who manages them, which no word on the sheet says. */
  const BY_MANAGER = `Row Labels | Sum of Cost (USD) | Sum of FMV (USD)
Mock Harborview Capital | 31000000 | 51400000
Demo Ivy Packaging | 13200000 | 15800000
Sample Cedar Logistics | 17800000 | 35600000
Trial Meridian Partners | 20400000 | 33800000
Demo Ginkgo Health | 20400000 | 33800000
Grand Total | 51400000 | 85200000`;

  it('takes the lines over its groups for sums where its own total has them once', () => {
    const reading = alone('Pivot', BY_MANAGER);
    expect(reading.rows.map(({ values }) => values.company)).toEqual([
      'Demo Ivy Packaging',
      'Sample Cedar Logistics',
      'Demo Ginkgo Health',
    ]);
    const sections = sheetOf(reading).needs.find(({ field }) => field === 'sections');
    expect(sections?.reason).toBe(
      'Rows 2 and 5 ("Mock Harborview Capital" and "Trial Meridian Partners") stand over a group of rows, and nothing says what a name there is of.',
    );
    const said = readSheets(sheet('Pivot', BY_MANAGER), [
      { sheet: 'Pivot', use: true, kind: 'holding', fixed: { sections: 'sponsor' } },
    ]);
    expect(said.rows.map(({ values }) => values.sponsor)).toEqual([
      'Mock Harborview Capital',
      'Mock Harborview Capital',
      'Trial Meridian Partners',
    ]);
  });

  it('is read under another tab, with its unit beside the figure', () => {
    const lines = PIVOT.replace('Sum of Cost', 'Sum of Cost (USD m)').replace(
      'Sum of FMV',
      'Sum of FMV (USD m)',
    );
    const reading = alone('Sheet4', lines);
    expect(sheetOf(reading).needs).toEqual([]);
    expect(reading.rows[0]?.values).toMatchObject({ cost: '13200000.00', value: '15800000.00' });
  });

  it('says what it adds up by where it has no line for an investment', () => {
    for (const [names, by] of [
      [['Healthcare', 'Software', 'Business services'], 'sector'],
      [['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II'], 'vehicle'],
    ] as const) {
      const rows = names.map((name, i) => `${name} | ${i + 2}0.5 | ${i + 3}0.5`).join('\n');
      const reading = alone('Pivot', `Row Labels | Sum of Cost | Sum of FMV\n${rows}`);
      expect(rowLines(reading), by).toEqual([]);
      expect(saidLines(sheetOf(reading)), by).toEqual([
        `note: It is a pivot table: it adds its figures up by ${by}, without a line for each investment, so there is nothing to record from it.`,
      ]);
    }
  });

  it('says that the rows are not in the file where its lines tell nothing', () => {
    const reading = alone(
      'Pivot',
      `Row Labels | Count of Deal | Average of Size\nInbound | 4 | 25.5\nOutbound | 7 | 31.0`,
    );
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([ELSEWHERE]);
  });

  it('is asked about where its lines can be vehicles of ours as well as funds of a sponsor', () => {
    const lines = `Row Labels | Sum of Commitment | Sum of NAV
Example Northgate Buyout IV | 25000000 | 20000000
Trial Meridian Growth Fund II | 35000000 | 25000000`;
    const reading = alone('Pivot', lines);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([ELSEWHERE]);
    const said = readSheets(sheet('Pivot', lines), [
      { sheet: 'Pivot', use: true, kind: 'commitment' },
    ]);
    expect(said.rows.map(({ values }) => [values.fund, values.committed, values.value])).toEqual([
      ['Example Northgate Buyout IV', '25000000.00', '20000000.00'],
      ['Trial Meridian Growth Fund II', '35000000.00', '25000000.00'],
    ]);
  });

  it('is known for one with the vehicles across as well', () => {
    const across = `Sum of Amount USD | Column Labels | | |
Row Labels | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III | Demo Teachers Mandate | Grand Total
Contribution | -40500000 | -27500000 | -11000000 | -79000000
Demo Quartz Coatings | | -20000000 | -5000000 | -25000000
Mock Ferry Logistics | -22500000 | -7500000 | | -30000000
Sample Orchard Dental | -18000000 | | -6000000 | -24000000
Distribution | 4500000 | | 1500000 | 6000000
Sample Orchard Dental | 4500000 | | 1500000 | 6000000
Grand Total | -36000000 | -27500000 | -9500000 | -73000000`;
    expect(saidLines(sheetOf(alone('Sheet2', across)))).toEqual([ELSEWHERE]);
    const beside = readSheets([sheet('Book', TRACKER), sheet('Sheet2', across)]);
    expect(saidLines(sheetOf(beside, 'Sheet2'))).toEqual([OF_ANOTHER]);
  });

  it('has a company on each line, and not one for them all, once a person says what it holds', () => {
    const lines = `Sum of FMV | Column Labels | |
Row Labels | Sample Beach Co-Invest I | Sample Beach Co-Invest II | Grand Total
Demo Ivy Packaging | 10000000 | 15000000 | 25000000
Trial Elm Insurance Services | 5000000 | | 5000000
Grand Total | 15000000 | 15000000 | 30000000`;
    expect(saidLines(sheetOf(alone('Pivot', lines)))).toEqual([ELSEWHERE]);
    const said = readSheets(sheet('Pivot', lines), [{ sheet: 'Pivot', use: true, kind: 'mark' }]);
    expect(sheetOf(said).needs.map(({ field }) => field)).toEqual(['asOf']);
    expect(said.rows.map(({ values }) => [values.company, values.vehicle, values.value])).toEqual([
      ['Demo Ivy Packaging', 'Sample Beach Co-Invest I', '10000000.00'],
      ['Trial Elm Insurance Services', 'Sample Beach Co-Invest I', '5000000.00'],
      ['Demo Ivy Packaging', 'Sample Beach Co-Invest II', '15000000.00'],
    ]);
  });

  it('asks for the vehicle where none was chosen over it', () => {
    const reading = alone(
      'Sheet4',
      `Vehicle | (All) | |

Row Labels | Sum of Commitment | Sum of NAV | Count of Fund
Buyout | 32000000 | 28000000 | 2
Example Ridgeline Fund VI | 20000000 | 16200000 | 1
Trial Northgate Buyout IV | 12000000 | 11800000 | 1
Growth | 10000000 | 10900000 | 1
Mock Alder Growth II | 10000000 | 10900000 | 1
Grand Total | 42000000 | 38900000 | 3`,
    );
    const found = sheetOf(reading);
    expect(found).toMatchObject({ use: true, kind: 'commitment', rowCount: 3 });
    expect(found.needs.map(({ field }) => field)).toEqual(['asOf', 'vehicle']);
    for (const { values } of reading.rows) expect(values).not.toHaveProperty('vehicle');
  });

  it('asks nothing of a filter over it that leaves nothing out', () => {
    for (const filter of ['Sector | (All)', 'Status | (Multiple Items)', 'Currency | (All)']) {
      const lines = PIVOT.replace('Status | Unrealised', filter);
      const reading = alone('Pivot', lines);
      expect(reading.rows, filter).toHaveLength(6);
      expect(
        sheetOf(reading).needs.map(({ field }) => field),
        filter,
      ).toEqual(['scale']);
    }
  });

  it('is read where a page of words is all that stands beside it', () => {
    const cover = sheet('Cover', `Sample Beach\nHoldings at quarter end\nPrepared by the team`);
    const reading = readSheets([cover, sheet('Pivot', PIVOT)]);
    expect(reading.rows).toHaveLength(6);
  });
});

describe('a pivot table beside the rows it adds up', () => {
  it('is left out, whatever its tab', () => {
    for (const tab of ['Pivot', 'Sheet4']) {
      const reading = readSheets([sheet('Tracker', TRACKER), sheet(tab, PIVOT)]);
      expect(reading.rows, tab).toHaveLength(3);
      expect(saidLines(sheetOf(reading, tab)), tab).toEqual([OF_ANOTHER]);
    }
  });

  it('is left out where those stand on the same sheet, beside it or over it', () => {
    const ROWS = `Vehicle | Company | FMV (USD) | As of | | Row Labels | Sum of FMV
Sample Beach Co-Invest I | Demo Ivy Packaging | 15800000 | 2026-09-30 | | Demo Ginkgo Health | 33800000
Sample Beach Co-Invest I | Sample Cedar Logistics | 35600000 | 2026-09-30 | | Demo Ivy Packaging | 15800000
Sample Beach Co-Invest II | Demo Ginkgo Health | 33800000 | 2026-09-30 | | Sample Cedar Logistics | 35600000
 | | | | | Grand Total | 85200000`;
    const UNDER = `${TRACKER}

Row Labels | Sum of FMV (USD)
Demo Ginkgo Health | 33800000
Demo Ivy Packaging | 15800000
Sample Cedar Logistics | 35600000
Grand Total | 85200000`;
    for (const lines of [ROWS, UNDER]) {
      const reading = alone('Book', lines);
      expect(reading.rows).toHaveLength(3);
      const [, pivot] = reading.sheets;
      expect(pivot).toMatchObject({ use: false, needs: [] });
      expect(saidLines(pivot ?? sheetOf(reading))).toEqual([OF_ITS_SHEET]);
    }
  });

  it('is read as a list where only another pivot stands beside it', () => {
    const two = `Row Labels | Sum of Cost (USD) | Sum of FMV (USD) | | Row Labels | Sum of FMV (USD)
Demo Ivy Packaging | 13200000 | 15800000 | | Healthcare | 33800000
Demo Ginkgo Health | 20400000 | 33800000 | | Industrials | 15800000
Grand Total | 33600000 | 49600000 | | Grand Total | 49600000`;
    const reading = alone('Pivot', two);
    expect(reading.rows.map(({ values }) => values.company)).toEqual([
      'Demo Ivy Packaging',
      'Demo Ginkgo Health',
    ]);
    expect(saidLines(sheetOf(reading, 'Pivot, from column E'))).toEqual([
      'note: It is a pivot table: it adds its figures up by sector, without a line for each investment, so there is nothing to record from it.',
    ]);
  });

  it('is read once a person says what it holds', () => {
    const grids = [sheet('Tracker', TRACKER), sheet('Pivot', PIVOT)];
    const reading = readSheets(grids, [{ sheet: 'Pivot', use: true, kind: 'holding' }]);
    expect(reading.rows.filter(({ sheet }) => sheet === 'Pivot')).toHaveLength(6);
  });
});

const BY_HAND = `Placeholder Marlin Marine: IRR by hand (sponsor shows 6%) | | | | | |
Vehicle: Example Shoal SMA | | | | | |
Rate used | 4.54% | | | | |

No. | Date | Days | Flow (USD) | Factor | PV | Remark
1 | 20-May-22 | 0 | (6,000,000) | 1.0000 | (6,000,000) | Equity at closing
2 | 10-Oct-25 | 1,239 | 3,050,000 | 0.8600 | 2,623,048 | Two vessels sold, our share
3 | 30-Sep-26 | 1,594 | 4,100,000 | 0.8236 | 3,376,952 | NAV, not cash
 | | | 1,150,000 | | 0 | `;

describe('a check', () => {
  it('is read where it is all its file has, with the value as one and the sum left out', () => {
    for (const tab of ['Check', 'Reconciliation', 'Marlin']) {
      const reading = alone(tab, BY_HAND);
      const found = sheetOf(reading);
      expect(found, tab).toMatchObject({ use: true, kind: 'cash_flow', rowCount: 2, needs: [] });
      expect(
        reading.rows.map(({ values: { date, amount, asOf, value, company } }) => [
          date ?? asOf,
          amount ?? `worth ${value ?? ''}`,
          company,
        ]),
        tab,
      ).toEqual([
        ['2022-05-20', '-6000000.00', 'Placeholder Marlin Marine'],
        ['2025-10-10', '3050000.00', 'Placeholder Marlin Marine'],
        ['2026-09-30', 'worth 4100000.00', 'Placeholder Marlin Marine'],
      ]);
      expect(skippedLines(found).slice(-2), tab).toEqual([
        `8: It gives a value at a date, which is no cash flow. "${tab}, our value" reads it.`,
        '9: It is a total of other rows, and is not compared with them here.',
      ]);
    }
  });

  it.each([
    'Check | This file | Administrator | Difference\nCost, Co-Invest I | 66.5 | 66.5 | 0.0\nCost, Co-Invest II | 75.0 | 75.0 | 0.0',
    'Check | Pack | Ledger | Diff\nCommitment | 113,576 | 113,576 | 0\nCalled | 77,946 | 77,946 | 0',
    'Company | Our value | Administrator | Variance\nTrial Cedar Labs | 28.9 | 28.9 | 0.0\nDemo Lakeside Hotels | 22.4 | 22.1 | 0.3',
    'Control | Expected | Actual | OK?\nRows | 14 | 14 | Yes\nTotal cost | 141.5 | 141.5 | Yes',
    'Test | Result\nCost ties to the ledger | OK\nFMV ties to the statement | OK',
  ])('sets one figure against another, in whatever file: %s', (lines) => {
    for (const tab of ['Checks', 'Reconciliation']) {
      const reading = alone(tab, lines);
      expect(reading.rows, tab).toEqual([]);
      expect(sheetOf(reading).needs, tab).toEqual([]);
      expect(saidLines(sheetOf(reading)), tab).toEqual([
        'note: It checks figures against each other and holds no records.',
      ]);
    }
  });

  it('is no more than a name over a list of positions, or over payments with a check beside them', () => {
    const list = alone('Check', TRACKER);
    expect(sheetOf(list)).toMatchObject({ use: true, kind: 'holding', rowCount: 3 });
    const payments = `Date | Company | Vehicle | Type | Amount (USD) | Match
2026-02-17 | Trial Cedar Labs | Sample Beach Co-Invest I | Contribution | 4,000,000 | OK
2026-05-29 | Trial Cedar Labs | Sample Beach Co-Invest I | Distribution | 1,250,000 | OK`;
    const paid = alone('Recon', payments);
    expect(sheetOf(paid)).toMatchObject({ use: true, kind: 'cash_flow', rowCount: 2 });
  });

  it('stays out beside the sheets it checks', () => {
    const checks =
      'Check | Result | Difference\nCost ties to the ledger | OK | 0\nFMV ties | OK | 0';
    const reading = readSheets([sheet('Tracker', TRACKER), sheet('Checks', checks)]);
    expect(reading.rows).toHaveLength(3);
    expect(saidLines(sheetOf(reading, 'Checks'))).toEqual([
      'note: It checks the other sheets and holds no records of its own.',
    ]);
  });
});
