import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import { isNameAlone, namesInPart } from './names-in-title.js';
import { namesInTitle } from './sheet-facts.js';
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
    for (const text of [
      'Sample Capital',
      'Trial Development',
      'Trial Summary Partners',
      'Fund II',
      'Acme',
    ])
      expect(isOfSheet(text), text).toBe(false);
  });
});

describe('the names over a table once its days and units are out of the title', () => {
  it('are told from what commas set off', () => {
    const said: [text: string, ...names: string[]][] = [
      ['Sample Water Testing, GBP m, last twelve months', 'Sample Water Testing'],
      ['Trial Cedar Holdings, financial years to 30 June', 'Trial Cedar Holdings'],
      ['Trial Cedar Holdings, nine months ended 30 September ($m)', 'Trial Cedar Holdings'],
      ['Trial Cedar Holdings, trading, $ in thousands', 'Trial Cedar Holdings'],
      ['Trial Cedar Holdings - Q3 2026', 'Trial Cedar Holdings'],
      ['USD m, Trial Cedar Holdings', 'Trial Cedar Holdings'],
      [
        'Sample Beach Co-Invest II, quarter ended 30 September 2026, $ in thousands',
        'Sample Beach Co-Invest II',
      ],
      ['Valuation inputs, Sample Beach Co-Invest II', 'Sample Beach Co-Invest II'],
      ['Commitment plan, Sample Beach Primaries III ($m)', 'Sample Beach Primaries III'],
      [
        'Example Growth Partners III, L.P., as of September 30, 2026',
        'Example Growth Partners III, L.P.',
      ],
      [
        'Trial Cedar Holdings, held by Sample Beach Co-Invest II',
        'Trial Cedar Holdings',
        'Sample Beach Co-Invest II',
      ],
      [
        'Example Growth Partners V - drawdowns paid by Sample Beach Primary Program II, USD',
        'Example Growth Partners V',
        'Sample Beach Primary Program II',
      ],
      [
        'Our capital account, held by Sample Beach Fund of Funds III, L.P. (USD)',
        'Sample Beach Fund of Funds III, L.P.',
      ],
      // Two of a kind are two names, and the sheet is asked which of them it is of.
      [
        'Trial Harbor Partners V, Sample Harbor Partners VI',
        'Trial Harbor Partners V',
        'Sample Harbor Partners VI',
      ],
      ['Sample, Example and Trial Holdings', 'Sample, Example and Trial Holdings'],
    ];
    for (const [text, ...expected] of said) expect(namesInTitle(text), text).toEqual(expected);
  });

  it('are none where it only says what the figures are', () => {
    for (const text of [
      'Portfolio, $ in thousands',
      'Company figures, last twelve months',
      'Holdings, as of 30 September 2026',
      'Commitments by vehicle, USD m',
      'Millions, in the currency of each fund',
      'Fund columns are 100% of the fund, ours are our pro rata share',
      'Vehicle summary',
      'Fund commitments tracker',
    ])
      expect(namesInTitle(text), text).toEqual([]);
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

describe('a vehicle over its rows, with its legal form', () => {
  it('is a name and no sentence, whatever its last letter is', () => {
    for (const name of [
      'Sample Beach Fund of Funds III, L.P.',
      'Sample Beach Single Asset Continuation Fund II, L.P.',
      'Trial Harbor Primary Program of the Lakes, Ltd.',
      'Mock Lantern Holdings of the Great Lakes, Inc.',
    ])
      expect(isNameAlone(name), name).toBe(true);
    for (const text of [
      'All figures are unaudited and can still change before the audit.',
      'Prepared by the administrator for Sample Beach Fund of Funds III, L.P.',
      'Values are those stated by Example Growth Partners III, L.P.',
      'Mock Harbor and Trial Cedar are held at cost.',
      'Example Growth Partners III called more in July, see the notice.',
      'Total',
    ])
      expect(isNameAlone(text), text).toBe(false);
  });

  it('gives the vehicle of the commitments and the cash flows under it', () => {
    for (const [one, other] of [
      ['Sample Beach Fund of Funds II, L.P.', 'Sample Beach Fund of Funds III, L.P.'],
      ['Sample Beach Fund of Funds II', 'Sample Beach Fund of Funds III'],
    ] as const) {
      const table = readSheets(
        drawnSheet(
          '30 Sep 2026',
          `
          Fund commitments by vehicle, USD m
          Fund                            | Committed | Paid in | NAV
          ${one}
          Example Growth Partners III     | 15.0      | 14.4    | 9.8
          Mock Harbor Equity Partners II  | 20.0      | 19.1    | 5.5
          Subtotal                        | 35.0      | 33.5    | 15.3
          ${other}
          Example Growth Partners IV      | 25.0      | 21.4    | 27.1
          Subtotal                        | 25.0      | 21.4    | 27.1
          `,
        ),
      );
      expect(sheetOf(table).needs, one).toEqual([]);
      expect(
        table.rows.map(({ values }) => [values.vehicle, values.fund]),
        one,
      ).toEqual([
        [one, 'Example Growth Partners III'],
        [one, 'Mock Harbor Equity Partners II'],
        [other, 'Example Growth Partners IV'],
      ]);
      const flows = readSheets(
        drawnSheet(
          '2026',
          `
          Cash flows 2026 by vehicle, USD
          Date       | Fund                           | Paid    | Received
          ${one}
          2026-02-11 | Example Growth Partners III    | 300,000 |
          2026-05-29 | Mock Harbor Equity Partners II |         | 1,250,000
          ${other}
          2026-01-22 | Example Growth Partners IV     | 2,450,000 |
          `,
        ),
        [],
        'FoF cash flows 2026.xlsx',
      );
      expect(
        flows.rows.map(({ values }) => [values.vehicle, values.fund]),
        one,
      ).toEqual([
        [one, 'Example Growth Partners III'],
        [one, 'Mock Harbor Equity Partners II'],
        [other, 'Example Growth Partners IV'],
      ]);
    }
  });

  it('is still a remark where a sentence ends with it', () => {
    const reading = readSheets(
      drawnSheet(
        'Commitments',
        `
        Sample Beach Primary Program II, USD m, 30 Sep 2026
        Fund                           | Committed | Paid in | NAV
        Example Growth Partners III    | 15.0      | 14.4    | 9.8
        Mock Harbor Equity Partners II | 20.0      | 19.1    | 5.5
        Values are those stated by Example Growth Partners III, L.P.
        `,
      ),
    );
    expect(reading.rows.map(({ values }) => values.vehicle)).toEqual([
      'Sample Beach Primary Program II',
      'Sample Beach Primary Program II',
    ]);
    expect(sheetOf(reading).skipped.at(-1)?.reason).toBe('It is a note, not a row.');
  });
});

describe('a name in its legal form at the head of a row', () => {
  it('makes a record of it, whatever words of headings stand beside it', () => {
    const reading = readSheets(
      drawnSheet(
        'Entities',
        `
        Entity                               | Short     | Type                 | Formed in | Final close | Base ccy
        Sample Beach Co-Invest I, L.P.       | SBCI I    | Co-investment fund   | Delaware  | 2019-12-13  | USD
        Sample Beach CV I, L.P.              | SB CV I   | Continuation vehicle | Delaware  | 2023-10-16  | USD
        Sample Beach GP, LLC                 | GP        | General partner      | Delaware  | n/a         | USD
        Sample Beach Fund of Funds III, L.P. | SB FoF III | Fund of funds       | Delaware  | 2022-02-28  | USD
        `,
      ),
    );
    expect(reading.sheets.length).toBe(1);
    expect(reading.rows.map(({ values }) => values.vehicle)).toEqual([
      'Sample Beach Co-Invest I, L.P.',
      'Sample Beach CV I, L.P.',
      'Sample Beach Fund of Funds III, L.P.',
    ]);
    // The line of our general partner is a record as well, and none of a vehicle.
    expect(skippedLines(sheetOf(reading))).toEqual([
      '4: "Sample Beach GP, LLC" is "General partner", by column C ("Type"). It runs our vehicles and is none that invests.',
    ]);
  });

  it('is over a block of its own where the headings come again, words of the team among them', () => {
    const reading = readSheets(
      drawnSheet(
        'Holdings',
        `
        Sample Beach Co-Invest I, L.P.  | Cost  | FMV | Our colour
        Trial Cedar Holdings            | 100   | 120 | green
        Mock Alder Software             | 200   | 260 | amber
        Sample Beach Co-Invest II, L.P. | Cost  | FMV | Our colour
        Example Birch Foods             | 300   | 310 | green
        `,
      ),
    );
    expect(reading.rows.map(({ values }) => [values.vehicle, values.company])).toEqual([
      ['Sample Beach Co-Invest I, L.P.', 'Trial Cedar Holdings'],
      ['Sample Beach Co-Invest I, L.P.', 'Mock Alder Software'],
      ['Sample Beach Co-Invest II, L.P.', 'Example Birch Foods'],
    ]);
  });

  it('is over a block of its own where all beside it are headings', () => {
    const reading = readSheets(
      drawnSheet(
        'Holdings',
        `
        Sample Beach Co-Invest I, L.P.  | Cost  | FMV
        Trial Cedar Holdings            | 100   | 120
        Mock Alder Software             | 200   | 260
        Sample Beach Co-Invest II, L.P. | Cost  | FMV
        Example Birch Foods             | 300   | 310
        `,
      ),
    );
    expect(reading.rows.map(({ values }) => [values.vehicle, values.company])).toEqual([
      ['Sample Beach Co-Invest I, L.P.', 'Trial Cedar Holdings'],
      ['Sample Beach Co-Invest I, L.P.', 'Mock Alder Software'],
      ['Sample Beach Co-Invest II, L.P.', 'Example Birch Foods'],
    ]);
  });
});
