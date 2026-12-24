import { describe, expect, it } from 'vitest';
import {
  drawnSheet,
  linesOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';

/*
 * The facts of an investment in two columns, and a table by quarter or by day beside them. Read as
 * one table, "Vehicle" was the heading of the names, and "Sponsor", "Cost" and "Fair value" were
 * four companies.
 */

const INDIGO = `
Example Indigo Software | | | | | |
Tear sheet, 30 September 2026, $m | | | | | |
 | | | | | |
Vehicle | Sample Harbour Co-Invest II | | Quarter to | LTM revenue | LTM EBITDA | Net debt
Sponsor | Mock Summit Growth | | 2026-03-31 | 58.1 | 15.2 | 66.0
Sector | Software | | 2026-06-30 | 60.4 | 16.1 | 64.2
Cost | 24.0 | | 2026-09-30 | 62.9 | 17.1 | 61.6
Fair value | 40.8 | | | | |
`;

const HOLDING =
  '7 holding: cost 24000000.00 B7, value 40800000.00 B8, asOf 2026-09-30, vehicle Sample Harbour Co-Invest II, sponsor Mock Summit Growth, sector sector.software, company Example Indigo Software, currency USD';
const LAST_QUARTER =
  '7 quarter: periodEnd 2026-09-30 D7, revenueLtm 62900000.00 E7, ebitdaLtm 17100000.00 F7, netDebt 61600000.00 G7, vehicle Sample Harbour Co-Invest II, company Example Indigo Software, currency USD';

/** What each entry of a file is read as, by its name. */
const kindsOf = (reading: ReturnType<typeof readSheets>): string[] =>
  reading.sheets.map(({ name, use, kind, rowCount }) =>
    use ? `${name}: ${kind ?? 'none'}, ${rowCount}` : `${name}: left out`,
  );
/** Every name that is read as one of a company, a vehicle or a sponsor. */
const namesOf = ({ rows }: ReturnType<typeof readSheets>): (string | null | undefined)[] => [
  ...new Set(rows.flatMap(({ values }) => [values.company, values.vehicle, values.fund])),
];

describe('the facts of an investment beside a table', () => {
  it('are one holding, and the table has its quarters', () => {
    const reading = readSheets(drawnSheet('Indigo', INDIGO));
    expect(kindsOf(reading)).toEqual(['Indigo: holding, 1', 'Indigo, from column D: quarter, 3']);
    expect(rowLines(reading, 'Indigo')).toEqual([HOLDING]);
    expect(rowLines(reading, 'Indigo, from column D')[2]).toBe(LAST_QUARTER);
    expect(reading.sheets.flatMap(({ needs }) => needs)).toEqual([]);
  });

  it.each([
    ['Sponsor', ['Sponsor', 'Vehicle', 'Sector', 'Cost', 'Fair value']],
    ['Sector', ['Sector', 'Vehicle', 'Cost', 'Fair value', 'Sponsor']],
    ['Cost', ['Cost', 'Fair value', 'Vehicle', 'Sponsor', 'Sector']],
  ])('are the same with "%s" first', (_, order) => {
    const lines = INDIGO.split('\n');
    const facts = lines.slice(4, 9).map((line) => line.split('|').slice(0, 2));
    const sheet = order.map((label, i) => {
      const fact = facts.find(([own]) => own?.trim() === label) ?? [];
      return [...fact, ...(lines[4 + i] ?? '').split('|').slice(2)].join('|');
    });
    const reading = readSheets(
      drawnSheet('Indigo', [...lines.slice(0, 4), ...sheet, ''].join('\n')),
    );
    expect(kindsOf(reading)).toEqual(['Indigo: holding, 1', 'Indigo, from column D: quarter, 3']);
    expect(namesOf(reading)).toEqual([
      'Example Indigo Software',
      'Sample Harbour Co-Invest II',
      undefined,
    ]);
  });

  it('are found with the table on the left', () => {
    const sheet = INDIGO.split('\n').map((line) => {
      const cells = line.split('|');
      return cells.length < 7 || cells[3]?.trim() === ''
        ? cells.length < 7
          ? line
          : [' ', ' ', ' ', ' ', ' ', cells[0], cells[1]].join('|')
        : [...cells.slice(3), ' ', cells[0], cells[1]].join('|');
    });
    const reading = readSheets(drawnSheet('Indigo', sheet.join('\n')));
    expect(kindsOf(reading)).toContain('Indigo: quarter, 3');
    expect(rowLines(reading, 'Indigo')[2]).toContain(
      '7 quarter: periodEnd 2026-09-30 A7, revenueLtm 62900000.00 B7',
    );
    expect(rowLines(reading, 'Indigo')[2]).toContain('company Example Indigo Software');
  });

  it('stand under a heading of their own and beside one', () => {
    const reading = readSheets(
      drawnSheet(
        'Indigo',
        `
Example Indigo Software, $m | | | | | |
Our investment | | | Results | | |
Vehicle | Sample Harbour Co-Invest II | | Quarter to | LTM revenue | LTM EBITDA | Net debt
Cost | 24.0 | | 2026-03-31 | 58.1 | 15.2 | 66.0
Fair value 30-Sep-26 | 40.8 | | 2026-06-30 | 60.4 | 16.1 | 64.2
MOIC | 1.70x | | 2026-09-30 | 62.9 | 17.1 | 61.6
`,
      ),
    );
    expect(kindsOf(reading)).toEqual(['Indigo: holding, 1', 'Indigo, from column D: quarter, 3']);
    expect(rowLines(reading, 'Indigo')).toEqual([
      '4 holding: asOf 2026-09-30 A5, cost 24000000.00 B4, value 40800000.00 B5, statedMultiple 1.7 B6, vehicle Sample Harbour Co-Invest II, company Example Indigo Software, currency USD',
    ]);
  });

  it('need no empty column when the table says by itself what it is', () => {
    const sheet = INDIGO.split('\n').map((line) => {
      const cells = line.split('|');
      return [...cells.slice(0, 2), ...cells.slice(3)].join('|');
    });
    const reading = readSheets(drawnSheet('Indigo', sheet.join('\n')));
    expect(kindsOf(reading)).toEqual(['Indigo: holding, 1', 'Indigo, from column C: quarter, 3']);
  });

  it('stand beside a line for each figure as well', () => {
    const reading = readSheets(
      drawnSheet(
        'Indigo',
        `
Example Indigo Software | | | | | | |
Tear sheet, 30 September 2026, $m | | | | | | |
 | | | | | | |
Vehicle | Sample Harbour Co-Invest II | | LTM | Q1-26 | Q2-26 | Q3-26
Sponsor | Mock Summit Growth | | Revenue | 58.1 | 60.4 | 62.9
Cost | 24.0 | | EBITDA | 15.2 | 16.1 | 17.1
Fair value | 40.8 | | Net debt | 66.0 | 64.2 | 61.6
`,
      ),
    );
    expect(kindsOf(reading)).toEqual(['Indigo: holding, 1', 'Indigo, from column D: quarter, 3']);
    expect(rowLines(reading, 'Indigo, from column D')[2]).toBe(
      '5 quarter: periodEnd 2026-09-30 G4, revenueLtm 62900000.00 G5, ebitdaLtm 17100000.00 G6, netDebt 61600000.00 G7, vehicle Sample Harbour Co-Invest II, company Example Indigo Software, currency USD',
    );
  });

  it('are cut off from a wider table under both', () => {
    const reading = readSheets(
      drawnSheet(
        'Indigo',
        `
Example Indigo Software, 30 September 2026, $m | | | | | |
 | | | | | |
Vehicle | Sample Harbour Co-Invest II | | Quarter | LTM revenue | LTM EBITDA | Net debt
Sponsor | Mock Summit Growth | | 2026-03-31 | 58.1 | 15.2 | 66.0
Cost | 24.0 | | 2026-06-30 | 60.4 | 16.1 | 64.2
Fair value | 40.8 | | 2026-09-30 | 62.9 | 17.1 | 61.6
 | | | | | |
Payments | | | | | |
Date | Type | Amount | Currency | Comment | |
2022-03-31 | Contribution | 20.0 | USD | closing | |
2023-05-12 | Contribution | 4.0 | USD | add-on | |
`,
      ),
    );
    expect(kindsOf(reading)).toEqual([
      'Indigo: holding, 1',
      'Indigo, from column D: quarter, 3',
      'Indigo, from row 8: cash_flow, 2',
    ]);
    expect(rowLines(reading, 'Indigo, from row 8')[0]).toBe(
      '10 cash_flow: date 2022-03-31 A10, flowType flow_type.contribution B10, amount 20000000.00 C10, currency USD D10, note closing E10, vehicle Sample Harbour Co-Invest II, company Example Indigo Software',
    );
  });
});

describe('labels with no figure beside a table', () => {
  const NAMES = `
Company | Example Indigo Software | | Date | FMV ($m)
Vehicle | Sample Harbour Co-Invest II | | 2026-03-31 | 37.4
Sponsor | Mock Summit Growth | | 2026-06-30 | 38.4
Sector | Software | | 2026-09-30 | 40.8
`;

  it('say whose the values are, and are left out with what they do hold', () => {
    const reading = readSheets(drawnSheet('Indigo', NAMES));
    expect(kindsOf(reading)).toEqual(['Indigo: left out', 'Indigo, from column D: mark, 3']);
    expect(rowLines(reading, 'Indigo, from column D')[2]).toBe(
      '4 mark: asOf 2026-09-30 D4, value 40800000.00 E4, company Example Indigo Software, vehicle Sample Harbour Co-Invest II, currency USD',
    );
    expect(saidLines(sheetOf(reading, 'Indigo'))).toEqual([
      'warning A4: It is a page with a label on each row, and the labels do not say what it is of, so "Sector" is not read. Say what it is to have it read. What it says of whose the figures are and of which day holds for the table beside it.',
    ]);
  });

  it.each([
    [1, ', currency USD'],
    [2, ', vehicle Sample Harbour Co-Invest II, currency USD'],
  ])('are enough with %s of them', (count, rest) => {
    const lines = NAMES.split('\n').map((line, at) =>
      at <= count ? line : ` | |${line.split('|').slice(2).join('|')}`,
    );
    const reading = readSheets(drawnSheet('Indigo', lines.join('\n')));
    expect(kindsOf(reading)).toEqual(['Indigo: left out', 'Indigo, from column D: mark, 3']);
    expect(rowLines(reading)[2]).toBe(
      `4 mark: asOf 2026-09-30 D4, value 40800000.00 E4, company Example Indigo Software${rest}`,
    );
    expect(saidLines(sheetOf(reading, 'Indigo'))).toEqual([
      'note A1: It is a page with a label on each row and no figure. What it says of whose the figures are and of which day holds for the table beside it.',
    ]);
  });
});

describe('a list beside the facts that the portal keeps nowhere', () => {
  it('is left out by itself, with what it holds', () => {
    const reading = readSheets(
      drawnSheet(
        'Indigo',
        `
        Company | Example Indigo Software | | Site | Staff | Floors
        Vehicle | Sample Harbour Co-Invest II | | North | 120 | 3
        Cost ($m) | 24.0 | | South | 85 | 2
        Value ($m) | 40.8 | | | |
        Valued at | 2026-09-30 | | | |
        `,
      ),
    );
    expect(kindsOf(reading)).toEqual(['Indigo: holding, 1', 'Indigo, from column D: left out']);
    expect(saidLines(sheetOf(reading, 'Indigo, from column D'))).toEqual([
      'warning: The headings are "Site", "Staff" and "Floors". They do not say what its rows are, so this half of the sheet is not read. Say what they are to have them read.',
    ]);
  });
});

describe('the fund that bought a company', () => {
  const page = (fund: string): string => `
Trial Birch Holdings | | | | |
One-page summary, 30 September 2026 | | | | |
Sponsor | Example Growth Partners | | $m | FY25A | LTM Sep-26
Fund | ${fund} | | Revenue | 262.4 | 280.3
Deal type | Co-investment | | EBITDA | 47.1 | 50.2
Our ask | $60m | | Net debt | 240.0 | 231.0
`;
  const vehicles = (fund: string): unknown[] =>
    readSheets(drawnSheet('One-pager', page(fund)))
      .rows.filter(({ kind }) => kind === 'quarter')
      .map(({ values }) => values.vehicle);

  it('is no vehicle of ours that its quarters are for', () => {
    expect(vehicles('Example Growth Partners V')).toEqual([undefined, undefined]);
    expect(vehicles('Sample Harbour Co-Invest II')).toEqual([
      'Sample Harbour Co-Invest II',
      'Sample Harbour Co-Invest II',
    ]);
  });
});

describe('a page about our commitment to a fund', () => {
  const MERIDIAN = `
Sample Meridian Buyout Fund VI | | | | |
Tear sheet as of 30 June 2026 | | | Largest companies of the fund ($m) | |
 | | | | |
Manager | Sample Meridian Capital | | Company | Cost | Value
Vintage | 2021 | | Sample Umber Packaging | 310.0 | 402.0
Fund size ($m) | 4,200 | | Mock Chestnut Data | 198.0 | 356.4
Our vehicle | Sample Harbour Primaries III | | Trial Hazelnut Retail | 265.0 | 318.0
Our commitment ($m) | 40.0 | | Total | 773.0 | 1,076.4
NAV ($m) | 38.4 | | | |
Comment | Two sales expected. The manager plans its next fund for 2027. | | | |
`;

  it('has the companies of the fund beside it, which are none of ours', () => {
    const reading = readSheets(drawnSheet('Meridian VI', MERIDIAN));
    expect(kindsOf(reading)).toEqual([
      'Meridian VI: commitment, 1',
      'Meridian VI, from column D: fund_holding, 3',
    ]);
    expect(rowLines(reading)).toEqual([
      '4 commitment: sponsor Sample Meridian Capital B4, vintage 2021 B5, vehicle Sample Harbour Primaries III B7, committed 40000000.00 B8, value 38400000.00 B9, note Two sales expected. The manager plans its next fund for 2027. B10, asOf 2026-06-30, fund Sample Meridian Buyout Fund VI, currency USD',
      ...[
        ['5', 'Sample Umber Packaging', '310000000.00', '402000000.00'],
        ['6', 'Mock Chestnut Data', '198000000.00', '356400000.00'],
        ['7', 'Trial Hazelnut Retail', '265000000.00', '318000000.00'],
      ].map(
        ([row, name, cost, value]) =>
          `${row} fund_holding: company ${name} D${row}, cost ${cost} E${row}, value ${value} F${row}, asOf 2026-06-30, sponsor Sample Meridian Capital, fund Sample Meridian Buyout Fund VI, currency USD`,
      ),
    ]);
    expect(skippedLines(sheetOf(reading, 'Meridian VI, from column D'))).toContain(
      '8: It is a total of other rows.',
    );
  });

  it('is the same with the companies under it', () => {
    const lines = MERIDIAN.split('\n').slice(1, -1);
    const half = (from: number, to: number): string[] =>
      lines.map((line) => line.split('|').slice(from, to).join('|'));
    const reading = readSheets(
      drawnSheet('Meridian VI', ['', ...half(0, 2), ' ', ...half(3, 6).slice(3), ''].join('\n')),
    );
    expect(reading.rows.map(({ kind }) => kind)).toEqual([
      'commitment',
      'fund_holding',
      'fund_holding',
      'fund_holding',
    ]);
  });
});

describe('an answer for one half', () => {
  const grid = drawnSheet('Indigo', INDIGO);

  it('leaves out that half alone', () => {
    const left = readSheets(grid, [{ sheet: 'Indigo', use: false }]);
    expect(kindsOf(left)).toEqual(['Indigo: left out', 'Indigo, from column D: quarter, 3']);
    expect(rowLines(left)[2]).toBe(LAST_QUARTER);
    const right = readSheets(grid, [{ sheet: 'Indigo, from column D', use: false }]);
    expect(kindsOf(right)).toEqual(['Indigo: holding, 1', 'Indigo, from column D: left out']);
    expect(rowLines(right)).toEqual([HOLDING]);
  });

  it('holds for that half alone', () => {
    const reading = readSheets(grid, [
      { sheet: 'Indigo, from column D', use: true, columns: { G: null }, scale: '1000' },
    ]);
    expect(rowLines(reading, 'Indigo')).toEqual([HOLDING]);
    expect(rowLines(reading, 'Indigo, from column D')[2]).toBe(
      '7 quarter: periodEnd 2026-09-30 D7, revenueLtm 62900.00 E7, ebitdaLtm 17100.00 F7, vehicle Sample Harbour Co-Invest II, company Example Indigo Software, currency USD',
    );
  });
});

/*
 * One table can have words in its first two columns, a column of air behind them, or a line with
 * two words over its figures. None of these is two parts, and each is read as it was.
 */
describe('what is one table stays one', () => {
  it.each([
    [
      'a list of facts with where each was found',
      `
Field | Value | Source | Page
Company | Example Indigo Software | Memo | 3
Vehicle | Sample Harbour Co-Invest II | Memo | 4
Cost ($m) | 24.0 | Statement | 1
Value ($m) | 40.8 | Statement | 1
As of | 2026-09-30 | Statement | 1
`,
    ],
    [
      'a line for each figure with what moved it',
      `
Example Indigo Software, $m | | |
Measure | 2026-09-30 | Comment | Change
LTM revenue | 62.9 | price rise | 2.5
LTM EBITDA | 17.1 | price rise | 1.0
Net debt | 61.6 | paid down | -2.6
`,
    ],
    [
      'a line for each figure, with air before the budget',
      `
Example Indigo Software, $m | | | | |
LTM | Q1-26 | Q2-26 | Q3-26 | | Budget Q4-26
Revenue | 58.1 | 60.4 | 62.9 | | 64.0
EBITDA | 15.2 | 16.1 | 17.1 | | 17.8
Net debt | 66.0 | 64.2 | 61.6 | | 60.0
`,
    ],
    [
      'a list with a column of air',
      `
Company | Vehicle | | Cost ($m) | Value ($m) | As of
Example Indigo Software | Sample Harbour Co-Invest II | | 24.0 | 40.8 | 2026-09-30
Trial Birch Dental | Sample Harbour Co-Invest I | | 25.0 | 17.2 | 2026-09-30
Sample Larch Packaging | Sample Harbour Co-Invest I | | 12.0 | 18.6 | 2026-09-30
`,
    ],
    [
      'a list with the class and the strategy first',
      `
Sector | Strategy | | Company | Vehicle | Value ($m) | As of
Software | Buyout | | Example Indigo Software | Sample Harbour Co-Invest II | 40.8 | 2026-09-30
Healthcare | Growth | | Trial Birch Dental | Sample Harbour Co-Invest I | 17.2 | 2026-09-30
`,
    ],
    [
      'a list with a column for each company',
      `
$m | | Example Indigo Software | Trial Birch Dental | Sample Larch Packaging
Vehicle | | Sample Harbour Co-Invest II | Sample Harbour Co-Invest I | Sample Harbour Co-Invest I
Sponsor | | Mock Summit Growth | Example Ridge Partners | Example Ridge Partners
Cost | | 24.0 | 25.0 | 12.0
Fair value 30-Sep-26 | | 40.8 | 17.2 | 18.6
`,
    ],
    [
      'an account with a column for each stretch of time',
      `
Example Granite Growth IV | | | |
Vehicle: Sample Harbour Primaries III, 30 June 2026, USD | | | |
 | | Quarter to date | Year to date | Since inception
Opening balance | | 58,000,000 | 55,000,000 | 0
Contributions | | 1,250,000 | 2,500,000 | 44,000,000
Distributions | | (3,480,250) | (3,480,250) | (15,300,000)
Net income | | 5,430,250 | 7,180,250 | 32,500,000
Closing balance | | 61,200,000 | 61,200,000 | 61,200,000
`,
    ],
    [
      'an export with a line for each figure of each company',
      `
Company | Measure | | Amount | Date
Example Indigo Software | LTM revenue | | 62,900,000 | 2026-09-30
Example Indigo Software | LTM EBITDA | | 17,100,000 | 2026-09-30
Trial Birch Dental | LTM revenue | | 88,000,000 | 2026-09-30
Trial Birch Dental | LTM EBITDA | | 14,000,000 | 2026-09-30
`,
    ],
    [
      'the terms of what we hold',
      `
Example Indigo Software, Sample Harbour Co-Invest II | | |
Instrument | Amount | Date | Rate
Preferred equity | 20,000,000 | 2022-03-31 | 8.0%
Loan note | 4,000,000 | 2023-05-12 | 10.0%
`,
    ],
    [
      'a list of what is to be done',
      `
Item | Status | Owner | Due
Valuation memo | open | SB | 2026-10-15
Board pack | done | TM | 2026-10-02
Bank covenant | open | SB | 2026-10-31
`,
    ],
  ])('%s', (_, lines) => {
    const { sheets, rows } = readSheets(drawnSheet('Book', lines));
    expect(sheets.map(({ name }) => name)).toEqual(['Book']);
    expect(rows.every(({ sheet }) => sheet === 'Book')).toBe(true);
  });

  it('and a page over its table is a page over its table', () => {
    const reading = readSheets(
      drawnSheet(
        'Indigo',
        `
Example Indigo Software, 30 September 2026, $m | | |
Vehicle | Sample Harbour Co-Invest II | |
Cost | 24.0 | |
Fair value | 40.8 | |
 | | |
Quarter to | LTM revenue | LTM EBITDA | Net debt
2026-06-30 | 60.4 | 16.1 | 64.2
2026-09-30 | 62.9 | 17.1 | 61.6
`,
      ),
    );
    expect(kindsOf(reading)).toEqual(['Indigo, rows 2 to 4: holding, 1', 'Indigo: quarter, 2']);
  });

  it('and is said once, whichever half is looked at', () => {
    const lines = linesOf(readSheets(drawnSheet('Indigo', INDIGO)));
    expect(lines.filter((line) => /not read/i.test(line))).toEqual([]);
  });
});
