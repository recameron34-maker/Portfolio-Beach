import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { namesInPart } from './names-in-title.js';
import { isOfSheet } from './sheet-words.js';

/*
 * The names in a title that says more than a name (decision 0041, D51). Every name is invented.
 */

const names = (text: string): string[] =>
  namesInPart(text).flatMap(({ name, isOfSheet: isNobody }) => (isNobody === true ? [] : [name]));

describe('a title with a name in it', () => {
  it('gives the name, and not the words beside it', () => {
    const said: [text: string, ...names: string[]][] = [
      ['Demo Lakeshore SMA, what we have in primaries', 'Demo Lakeshore SMA'],
      ['Demo Lakeshore SMA primary commitments', 'Demo Lakeshore SMA'],
      ['Demo Lakeshore SMA, primary commitments', 'Demo Lakeshore SMA'],
      ['Primaries in Demo Lakeshore SMA', 'Demo Lakeshore SMA'],
      ['Largest positions, Sample Beach Co-Invest II', 'Sample Beach Co-Invest II'],
      ['LARGEST POSITIONS, SAMPLE BEACH CO-INVEST II', 'SAMPLE BEACH CO-INVEST II'],
      ['Sample Beach Co-Invest II, tie-out', 'Sample Beach Co-Invest II'],
      ['IRR inputs, Sample Beach Co-Invest II', 'Sample Beach Co-Invest II'],
      ['Drivers of the quarter, Sample Beach Co-Invest II', 'Sample Beach Co-Invest II'],
      ['restrictions, Sample Beach Co-Invest II', 'Sample Beach Co-Invest II'],
      ['Trial Birch Holdings, sponsor base case', 'Trial Birch Holdings'],
      ['Trial Birch Holdings management case', 'Trial Birch Holdings'],
      ['Trial Birch Holdings Management Case', 'Trial Birch Holdings'],
      ['Trial Birch Holdings, per CIM', 'Trial Birch Holdings'],
      ['Trial Birch Holdings LBO', 'Trial Birch Holdings'],
      ['Trial Birch Holdings actuals', 'Trial Birch Holdings'],
      ['Trial Birch, adjusted', 'Trial Birch'],
      ['Demo Hazel Education, financial years', 'Demo Hazel Education'],
      ['Demo Hazel Education, Financial Years', 'Demo Hazel Education'],
      ['Demo Hazel Education, financial years to 30 June', 'Demo Hazel Education'],
      ['Demo Hazel Education, nine months ended September 30', 'Demo Hazel Education'],
      ['Example Grid Services FY', 'Example Grid Services'],
      ['Carrying value in Trial Harbor Partners V', 'Trial Harbor Partners V'],
      ['drawdowns paid by Sample Beach Primary Program II', 'Sample Beach Primary Program II'],
      ['Held by Sample Beach Fund of Funds III, L.P.', 'Sample Beach Fund of Funds III, L.P.'],
      ['2026, Sample Beach Fund of Funds III, L.P.', 'Sample Beach Fund of Funds III, L.P.'],
      ['Sample Beach co-invest II, fair values', 'Sample Beach co-invest II'],
      ['Allocation of the Trial Birch co-investment', 'Trial Birch'],
      ['FoF III flows', 'FoF III'],
      ['SBCI II call 7 pack', 'SBCI II'],
    ];
    for (const [text, ...expected] of said) expect(names(text), text).toEqual(expected);
  });

  it('gives a company and what holds it', () => {
    for (const text of [
      'Sample Alder Software, held by Sample Beach Co-Invest II',
      'Sample Alder Software held by Sample Beach Co-Invest II',
      'Sample Alder Software in Sample Beach Co-Invest II',
      'Sample Alder Software, a company of Sample Beach Co-Invest II',
    ])
      expect(names(text), text).toEqual(['Sample Alder Software', 'Sample Beach Co-Invest II']);
    expect(names('Bridge loan of SBCI II to Demo Foundry Group')).toEqual([
      'SBCI II',
      'Demo Foundry Group',
    ]);
  });

  it('names nobody where it only says what the sheet holds', () => {
    for (const text of [
      'Deals shown to us',
      'Overall score',
      'Tested',
      'Rates used',
      'Invoices to the vehicles',
      'Subscription line',
      'Cash by account',
      'FX forwards outstanding',
      'Payments to come',
      'Travel by person',
      'net IRR to clients',
      'IRR backup',
      'Paid to funds',
      "Assets, Liabilities and Partners' Capital",
      'Level 3 investments, nine',
      'single-asset CV',
      'Fund IRR calcs',
      'Fund programme monitor',
      'What drove the return of the quarter',
      'backup',
      'Development',
      'charts',
      'Board pack',
      'Sector',
    ])
      expect(names(text), text).toEqual([]);
  });
});

describe('a name as it stands', () => {
  it('is left whole', () => {
    for (const text of [
      'Trial Cedar Holdings, Inc.',
      'Sample Beach Co-Invest I, L.P.',
      'Sample Beach Fund of Funds III, L.P.',
      'Sample Harbor Fund of Funds IV',
      'Smith, Jones & Partners',
      'Trial Cedar, Berlin',
      'Bank of Example',
      'Sample Center for Dental Care',
      'Mock van der Berg',
      'Demo eHealth Services',
      'Trial 2020 Health Holdings',
      'Sample Capital',
      'Trial Development Company',
      'Example House of Brands',
      'Demo Hazel Education',
      'Larkspur',
      'trial cedar',
      'SBCI II',
      'Fund III',
      'Co-Invest 2',
      'FoF IV',
      'Example Growth Partners III',
      'Sample Beach Co-Invest I and II',
    ])
      expect(namesInPart(text), text).toEqual([{ name: text }]);
  });

  it('is told from the words that sheets are called by', () => {
    for (const text of ['backup', 'Board pack', 'Fund monitoring', 'Q3 charts', 'Level 3'])
      expect(isOfSheet(text), text).toBe(true);
    for (const text of ['Sample Capital', 'Trial Development', 'Fund II', 'Acme'])
      expect(isOfSheet(text), text).toBe(false);
  });
});

describe('a sheet under such a title', () => {
  it('has its company and its vehicle under their own names', () => {
    const flows = readSheets(
      drawnSheet(
        'Alder',
        `
        Sample Alder Software, held by Sample Beach Co-Invest II (USD)
        Date       | Type         | Amount
        2021-03-15 | Contribution | 18,000,000
        2023-07-03 | Contribution | 4,000,000
        2025-12-15 | Distribution | 2,500,000
        `,
      ),
      [],
      'IRR by investment.xlsx',
    );
    expect(sheetOf(flows).kind).toBe('cash_flow');
    for (const { values } of flows.rows)
      expect(values).toMatchObject({
        company: 'Sample Alder Software',
        vehicle: 'Sample Beach Co-Invest II',
      });

    const largest = readSheets(
      drawnSheet(
        'Largest',
        `
        Largest positions, Sample Beach Co-Invest II, 30-Sep-26, $m
        Company               | Cost | Fair value
        Sample Alder Software | 22.0 | 37.3
        Mock Larch Aerospace  | 21.7 | 53.5
        `,
      ),
      [],
      'Committee tables Q3 2026.xlsx',
    );
    expect(largest.rows.map(({ values }) => values.vehicle)).toEqual([
      'Sample Beach Co-Invest II',
      'Sample Beach Co-Invest II',
    ]);
    expect(saidLines(sheetOf(largest)).filter((line) => line.startsWith('warning'))).toEqual([]);
  });

  it('has nobody for its company who is something else to it', () => {
    for (const line of [
      'Lender: Sample National Bank. Limit 25,000,000. Margin 1.85%.',
      'Facility agent: Sample National Bank',
      'Administrator: Placeholder Fund Services; auditor: Mock Audit Partners',
    ]) {
      const reading = readSheets(
        drawnSheet(
          'Sub line',
          `
          Subscription line - Sample Beach Co-Invest II, L.P.
          ${line}

          Date       | Balance | Purpose
          2025-06-10 | 6000000 | Bridge
          2026-01-12 | 4000000 | Bridge
          `,
        ),
      );
      for (const { values } of reading.rows) {
        expect(values.vehicle, line).toBe('Sample Beach Co-Invest II, L.P.');
        expect(values.company ?? null, line).toBeNull();
      }
    }
  });

  it('takes the whole of it where a list of the file has it so', () => {
    const reading = readSheets([
      drawnSheet(
        'Vehicles',
        `
        Vehicle                                 | Vintage
        Demo Lakeshore SMA, what others gave us | 2021
        Sample Beach Co-Invest II               | 2021
        `,
      ),
      drawnSheet(
        'Holdings',
        `
        Demo Lakeshore SMA, what others gave us, 30-Sep-26, $m
        Company               | Cost | Fair value
        Sample Alder Software | 22.0 | 37.3
        `,
      ),
    ]);
    expect(reading.rows.at(-1)?.values.vehicle).toBe('Demo Lakeshore SMA, what others gave us');
  });
});
