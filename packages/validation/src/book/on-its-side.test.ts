import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  gridOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';

/*
 * A sheet with a column for each investment and a row for each thing known of it, read as if it
 * had been turned in Excel. Every name and figure is invented.
 */

/** What each record says, without the cells it is from. */
const recordsOf = (lines: string): string[] =>
  rowLines(readSheets(drawnSheet('Sheet1', lines))).map((line) =>
    line.replace(/^\d+ | [A-Z]+\d+(?=,|$)/g, ''),
  );
/** The same table turned: its first line has the labels. */
const turned = (lines: string): string => {
  const cells = lines
    .trim()
    .split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()));
  const width = Math.max(...cells.map((line) => line.length));
  return `\n${Array.from({ length: width }, (_, column) => cells.map((line) => line[column] ?? '').join(' | ')).join('\n')}\n`;
};

const FOUR = `
Side by side at 30-Sep-26 | | | |
$m | Sample Alder Software | Sample Birch Dental | Mock Larch Aerospace | Trial Dogwood Foods
Vehicle | Sample Beach Co-Invest II | Sample Beach Co-Invest II | Sample Beach Co-Invest II | Sample Beach Co-Invest I
Sponsor | Example Ridge Partners | Example Harbor Capital | Mock Lantern Capital | Example Harbor Capital
Sector | Software | Healthcare | Industrials | Consumer
Date invested | 2021-03-15 | 2021-11-02 | 2021-07-30 | 2019-04-12
 | | | |
Invested | 22.0 | 25.0 | 28.0 | 16.0
Distributed | 0.0 | 0.0 | 9.5 | 0.0
Fair value | 37.3 | 17.2 | 61.4 | 12.1
 | | | |
Operating figures | | | |
LTM revenue | 201.0 | 312.4 | 540.2 | 146.0
Rating | Green | Red | Green | Red
`;

describe('a sheet with a column for each investment', () => {
  it('is read as one record for each, with every row as what it is labelled', () => {
    const reading = readSheets(drawnSheet('Side by side', FOUR));
    const lines = rowLines(reading);
    // Its rows are of our position, and one of them is of the company: an entry of its own.
    expect(lines.filter((line) => line.startsWith('2 quarter'))).toEqual([
      '2 quarter: company Sample Alder Software B2, vehicle Sample Beach Co-Invest II B3, revenueLtm 201000000.00 B13, periodEnd 2026-09-30, currency USD',
      '2 quarter: company Sample Birch Dental C2, vehicle Sample Beach Co-Invest II C3, revenueLtm 312400000.00 C13, periodEnd 2026-09-30, currency USD',
      '2 quarter: company Mock Larch Aerospace D2, vehicle Sample Beach Co-Invest II D3, revenueLtm 540200000.00 D13, periodEnd 2026-09-30, currency USD',
      '2 quarter: company Trial Dogwood Foods E2, vehicle Sample Beach Co-Invest I E3, revenueLtm 146000000.00 E13, periodEnd 2026-09-30, currency USD',
    ]);
    expect(lines.filter((line) => !line.startsWith('2 quarter'))).toEqual([
      '2 holding: company Sample Alder Software B2, vehicle Sample Beach Co-Invest II B3, sponsor Example Ridge Partners B4, sector sector.software B5, entryDate 2021-03-15 B6, paidIn 22000000.00 B8, distributions 0.00 B9, value 37300000.00 B10, asOf 2026-09-30, currency USD',
      '2 holding: company Sample Birch Dental C2, vehicle Sample Beach Co-Invest II C3, sponsor Example Harbor Capital C4, sector sector.healthcare C5, entryDate 2021-11-02 C6, paidIn 25000000.00 C8, distributions 0.00 C9, value 17200000.00 C10, asOf 2026-09-30, currency USD',
      '2 holding: company Mock Larch Aerospace D2, vehicle Sample Beach Co-Invest II D3, sponsor Mock Lantern Capital D4, sector sector.industrials D5, entryDate 2021-07-30 D6, paidIn 28000000.00 D8, distributions 9500000.00 D9, value 61400000.00 D10, asOf 2026-09-30, currency USD',
      '2 holding: company Trial Dogwood Foods E2, vehicle Sample Beach Co-Invest I E3, sponsor Example Harbor Capital E4, sector sector.consumer E5, entryDate 2019-04-12 E6, paidIn 16000000.00 E8, distributions 0.00 E9, value 12100000.00 E10, asOf 2026-09-30, currency USD',
    ]);
    const sheet = sheetOf(reading);
    expect(sheet.headerRow).toBeNull();
    expect(columnLines(sheet)).toEqual([
      'A2 : company',
      'A3 Vehicle: vehicle',
      'A4 Sponsor: sponsor',
      'A5 Sector: sector',
      'A6 Date invested: entryDate',
      'A8 Invested: paidIn',
      'A9 Distributed: distributions',
      'A10 Fair value: value',
      'A13 LTM revenue: none',
      'A14 Rating: none',
    ]);
    expect(saidLines(sheet)).toEqual([
      'note B2: It has a column for each investment (B "Sample Alder Software", C "Sample Birch Dental" and 2 more), and is read as if each of them were a row, with the words in column A as the headings.',
      'warning A2: The name over each column is read as the company. Check that this is right.',
      'warning A14: Row 14, "Rating", is not read: nothing this portal keeps of a holding goes by that name. Choose what it is if it belongs on record. It holds 4 cells.',
      'note: Amounts are read in millions, as the title in A2 says.',
      'note: Row 13 ("LTM revenue") is of the company and not of our investment. "Side by side, company figures" reads it from the same rows.',
    ]);
    expect(skippedLines(sheet)).toEqual([
      '1: It stands over the table.',
      '7: It is empty.',
      '11: It is empty.',
      '12: It is a heading over the rows under it, and says what they are, not whose.',
    ]);
  });

  it('is read like the same sheet with a row for each investment', () => {
    const own = FOUR.replace('$m', '').replace('\nSide by side at 30-Sep-26 | | | |', '');
    const lines = own.split('\n').filter((line) => line.replace(/[ |]/g, '') !== '');
    const facts = lines.filter((line) => !line.startsWith('Operating')).join('\n');
    const title = '\nSide by side at 30-Sep-26, $m\n';
    expect(recordsOf(`${title}${facts}\n`)).toEqual(recordsOf(`${title}${turned(facts).trim()}\n`));
    // Our position in each of the four, and the company's own figures beside it.
    expect(recordsOf(`${title}${facts}\n`)).toHaveLength(8);
  });

  it('takes a name, a vehicle or a day that is merged over several of them for each', () => {
    const grid = gridOf('Snapshot', [
      ['Portfolio snapshot (USD)'],
      ['', 'Sample Alder Software', 'Sample Birch Dental', 'Mock Larch Aerospace'],
      ['Vehicle', 'Sample Beach Co-Invest II', '', 'Sample Beach Co-Invest III'],
      ['As of', '30 September 2026', '', ''],
      ['Cost', '22,000,000', '25,000,000', '28,000,000'],
      ['Fair value', '37,300,000', '17,200,000', '61,400,000'],
    ]);
    expect(rowLines(readSheets({ ...grid, merged: ['B3:C3', 'B4:D4'] }))).toEqual([
      '2 holding: company Sample Alder Software B2, vehicle Sample Beach Co-Invest II B3, asOf 2026-09-30 B4, cost 22000000.00 B5, value 37300000.00 B6, currency USD',
      '2 holding: company Sample Birch Dental C2, vehicle Sample Beach Co-Invest II B3, asOf 2026-09-30 B4, cost 25000000.00 C5, value 17200000.00 C6, currency USD',
      '2 holding: company Mock Larch Aerospace D2, vehicle Sample Beach Co-Invest III D3, asOf 2026-09-30 B4, cost 28000000.00 D5, value 61400000.00 D6, currency USD',
    ]);
  });

  it('tells a label that stands twice apart by the words over its rows', () => {
    const reading = readSheets(
      drawnSheet(
        'Comparison',
        `
Portfolio comparison (USD) | |
Company | Sample Alder Software | Sample Birch Dental
Vehicle | Sample Beach Co-Invest II | Sample Beach Co-Invest III
30 June 2026 | |
Cost | 22,000,000 | 25,000,000
Fair value | 35,900,000 | 21,300,000
30 September 2026 | |
Cost | 22,000,000 | 26,000,000
Fair value | 37,300,000 | 17,200,000
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '2 holding: company Sample Alder Software B2, vehicle Sample Beach Co-Invest II B3, cost 22000000.00 B5, value 35900000.00 B6, asOf 2026-06-30 A5, currency USD',
      '2 holding: company Sample Alder Software B2, vehicle Sample Beach Co-Invest II B3, cost 22000000.00 B8, value 37300000.00 B9, asOf 2026-09-30 A8, currency USD',
      '2 holding: company Sample Birch Dental C2, vehicle Sample Beach Co-Invest III C3, cost 25000000.00 C5, value 21300000.00 C6, asOf 2026-06-30 A5, currency USD',
      '2 holding: company Sample Birch Dental C2, vehicle Sample Beach Co-Invest III C3, cost 26000000.00 C8, value 17200000.00 C9, asOf 2026-09-30 A8, currency USD',
    ]);
  });

  it('leaves out its total, a row a person leaves out and what stands under it', () => {
    const lines = `
Company | Sample Alder Software | Sample Birch Dental | Total
Vehicle | Sample Beach Co-Invest II | Sample Beach Co-Invest III |
As of | 2026-09-30 | 2026-09-30 |
Cost | 22000000 | 25000000 | 47000000
Distributions | 1000000 | 0 | 1000000
Fair value | 37300000 | 17200000 | 54500000
 | | |
Source: the quarterly reports of the managers | | |
Reviewer | Initials | Day |
`;
    const reading = readSheets(drawnSheet('Comparison', lines), [
      { sheet: 'Comparison', use: true, leaveOut: [5] },
    ]);
    expect(rowLines(reading)).toEqual([
      '1 holding: company Sample Alder Software B1, vehicle Sample Beach Co-Invest II B2, asOf 2026-09-30 B3, cost 22000000.00 B4, value 37300000.00 B6, currency USD',
      '1 holding: company Sample Birch Dental C1, vehicle Sample Beach Co-Invest III C2, asOf 2026-09-30 C3, cost 25000000.00 C4, value 17200000.00 C6, currency USD',
    ]);
    const sheet = sheetOf(reading);
    expect(skippedLines(sheet)).toEqual([
      '5: You left it out.',
      '8: It is a note, not a row.',
      '9: It is a note, not a row.',
    ]);
    expect(saidLines(sheet)).toEqual([
      'note B1: It has a column for each investment (B "Sample Alder Software" and C "Sample Birch Dental"), and is read as if each of them were a row, with the words in column A as the headings.',
      'note D1: Column D, "Total", is not read: it adds up the columns of the others.',
      'note: The file names no currency, so its amounts are read as USD, the currency of the book.',
      'warning: What stands under the figures is not read: 1 row from row 9 on.',
    ]);
  });

  it('reads a label as what a person says it is, by its cell', () => {
    const reading = readSheets(drawnSheet('Side by side', FOUR), [
      { sheet: 'Side by side', use: true, columns: { A8: 'cost', A9: null } },
    ]);
    expect(rowLines(reading)[0]).toBe(
      '2 holding: company Sample Alder Software B2, vehicle Sample Beach Co-Invest II B3, sponsor Example Ridge Partners B4, sector sector.software B5, entryDate 2021-03-15 B6, cost 22000000.00 B8, value 37300000.00 B10, asOf 2026-09-30, currency USD',
    );
  });

  it('is not turned where a name stands over more than one column of figures', () => {
    const reading = readSheets(
      drawnSheet(
        'Then and now',
        `
Company | Sample Alder Software | | Sample Birch Dental |
Vehicle | Sample Beach Co-Invest II | | Sample Beach Co-Invest III |
Net revenue | 120.4 | 201.0 | 290.8 | 312.4
EBITDA | 30.1 | 48.2 | 41.0 | 39.7
`,
      ),
    );
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading).findings.map(({ code }) => code)).toEqual(['on_its_side']);
  });

  it('takes no case of a plan and no part of a figure for the name of a company', () => {
    const under = (words: string): string[] =>
      rowLines(
        readSheets(
          drawnSheet(
            'Summary',
            `\n | ${words}\nInvested | 120.4 | 201.0 | 80.6\nFair value | 30.1 | 48.2 | 18.1\n`,
          ),
        ),
      );
    // What is on record is read, of whoever a title or a person names.
    expect(under('Actual | Budget | Variance')).toEqual([
      '3 statement: value 30.10 B3, currency USD',
    ]);
    expect(under('Gross | Net | Difference')).toEqual([]);
  });

  it('gives each vehicle its own terms where nothing else is named', () => {
    const reading = readSheets(
      drawnSheet(
        'Our vehicles',
        `
Vehicle | Sample Beach Co-Invest II | Sample Beach Co-Invest III
Vintage | 2019 | 2023
Commitments | 450000000 | 300000000
Currency | USD | USD
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '1 vehicle: vehicle Sample Beach Co-Invest II B1, vintage 2019 B2, currency USD B4',
      '1 vehicle: vehicle Sample Beach Co-Invest III C1, vintage 2023 C2, currency USD C4',
    ]);
  });

  it('takes no length of time for a name, and no names alone for records', () => {
    const fees = `
Example Ridgeline Fund VII, L.P. | | |
Fees and expenses, period ending 30-Sep-26 (USD) | | |
Investor: Sample Harbor Fund of Funds V | | |
 | | |
 | QTD | YTD | Since inception
Management fees, gross of offsets | 120,000 | 360,000 | 1,840,000
Management fees, net | 100,000 | 300,000 | 1,600,000
Partnership expenses | 20,000 | 61,000 | 240,000
`;
    expect(rowLines(readSheets(drawnSheet('Fee template', fees)))).toEqual([]);
    const bids = `
 | Sample Alder Software | Sample Birch Dental
Number of bidders | 4 | 7
Management fees | 120,000 | 360,000
Partnership expenses | 20,000 | 61,000
`;
    expect(rowLines(readSheets(drawnSheet('Process', bids)))).toEqual([]);
  });

  it('leaves a sheet that checks the others as what it is', () => {
    const checks = `
Check | This file | Administrator | Difference
Cost, Co-Invest I | 66.5 | 66.5 | 0.0
Cost, Co-Invest II | 75.0 | 75.0 | 0.0
Fair value, Co-Invest I | 94.5 | 94.5 | 0.0
`;
    const pack = `
Check | Pack | Ledger | Difference
Commitment | 113,576 | 113,576 | 0
Called | 77,946 | 77,946 | 0
NAV | 73,171 | 73,171 | 0
`;
    const positions = `
Company | Vehicle | Cost | Fair value
Trial Cedar Labs | Sample Beach Co-Invest I | 17,500,000 | 28,900,000
Demo Lakeside Hotels | Sample Beach Co-Invest II | 20,000,000 | 22,400,000
`;
    for (const lines of [checks, pack]) {
      const sheet = drawnSheet('Checks', lines);
      const beside = readSheets([drawnSheet('Positions', positions), sheet]);
      expect(rowLines(beside)).toHaveLength(2);
      expect(saidLines(sheetOf(beside, 'Checks'))).toEqual([
        'note: It checks the other sheets and holds no records of its own.',
      ]);
      const alone = readSheets(sheet);
      expect(rowLines(alone)).toEqual([]);
      expect(saidLines(sheetOf(alone))).toEqual([
        'note: It checks figures against each other and holds no records.',
      ]);
    }
  });

  it('says what the columns are of', () => {
    const terms = `
Terms of the funds in market | |
 | Example Ridgeline Fund VIII | Mock Alder Growth IV
Manager | Example Ridgeline Partners | Mock Alder Equity
Vintage | 2027 | 2027
Target | $3.5bn | $900m
`;
    const reading = readSheets(drawnSheet('Comparison', terms));
    expect(rowLines(reading)).toEqual([
      '2 fund: fund Example Ridgeline Fund VIII B2, sponsor Example Ridgeline Partners B3, vintage 2027 B4, sizeTarget 3500000000.00 B5, currency USD',
      '2 fund: fund Mock Alder Growth IV C2, sponsor Mock Alder Equity C3, vintage 2027 C4, sizeTarget 900000000.00 C5, currency USD',
    ]);
    expect(saidLines(sheetOf(reading))[0]).toBe(
      'note B2: It has a column for each sponsor fund (B "Example Ridgeline Fund VIII" and C "Mock Alder Growth IV"), and is read as if each of them were a row, with the words in column A as the headings.',
    );
  });

  it('reads the classes of shares of one company, each figure under its own', () => {
    const classes = `
Trial Cedar Labs, Inc. as of September 30, 2026 (USD) | | | |
 | Common | Series A Preferred | Series B Preferred | Series C Preferred
Type | Common | Preferred | Preferred | Preferred
Shares outstanding | 12,400,000 | 3,100,000 | 4,250,000 | 5,600,000
Issue price | n/a | 2.50 | 6.40 | 11.75
Shares held by us | - | - | 1,171,875 | 851,064
Cost | - | - | 7,500,000 | 10,000,000
Liquidation preference | n/a | 1.0x | 1.0x | 1.25x
Participation | n/a | Non-participating | Non-participating | Participating, cap 3.0x
Rank | 4 | 3 | 2 | 1
Dividend | None | 8% non-cumulative | 8% non-cumulative | 8% cumulative
Conversion ratio | n/a | 1:1 | 1:1 | 1:1
`;
    const reading = readSheets(drawnSheet('Classes', classes));
    expect(reading.sheets.map(({ name, kind }) => `${name}: ${kind ?? 'none'}`)).toEqual([
      'Classes: security',
    ]);
    const lines = rowLines(reading);
    expect(lines).toHaveLength(4);
    expect(lines[2]).toContain('company Trial Cedar Labs, Inc.');
    expect(lines[2]).toMatch(/Series B Preferred D2.*1171875.* D6.*7500000\.00 D7/);
  });

  it('takes no list with odd headings for one on its side, and reads it as a person says', () => {
    const odd = `
 | Heads | Sites
Trial Cedar Holdings | 412 | 12
Mock Larch Aerospace | 300 | 4
`;
    const grids = drawnSheet('Places', odd);
    expect(saidLines(sheetOf(readSheets(grids)))).toEqual([
      'warning: The rows could be vehicles or clients, and nothing on the sheet settles which. Say what they are to have them read. If they are neither, leave the sheet out.',
    ]);
    const told = readSheets(grids, [
      { sheet: 'Places', use: true, kind: 'company', columns: { A: 'company', B: null, C: null } },
    ]);
    expect(rowLines(told)).toEqual([
      '2 company: company Trial Cedar Holdings A2',
      '3 company: company Mock Larch Aerospace A3',
    ]);
  });

  it('leaves out an investment that a row of it calls planned or declined', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
Holdings at September 30, 2026 (USD)
Company | Trial Cedar Holdings | Mock Birch Group | Demo Quarry Supplies
Vehicle | Sample Beach Co-Invest I | Sample Beach Co-Invest I | Sample Beach Co-Invest I
Status | Closed | Declined | Planned
Cost | 9,000,000 | 2,000,000 | 4,000,000
Fair value | 9,500,000 | 2,000,000 | 4,000,000
`,
      ),
    );
    expect(reading.rows.map(({ values }) => values.company)).toEqual(['Trial Cedar Holdings']);
    expect(skippedLines(sheetOf(reading)).slice(1)).toEqual([
      '2: Its status in C4 is "Declined".',
      '2: Row 4, "Status", says "Planned", and what is planned or expected is not on record.',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note A4: Row 4, "Status", is not read: it says which rows are planned, and those are left out.',
    );
  });
});
