import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import {
  codesOf,
  columnLines,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * A table with names across the top: a client on each row and a column for each vehicle. Each
 * filled cell is a record of its own, of the row it stands on and of the name over it, and it is
 * known by the cell the figure stands in.
 */

const CLIENTS = `
Client commitments by vehicle, US$ millions | | | |
 | | | |
Client | Sample Beach FoF IV | Sample Beach FoF V | Sample Beach Co-Invest II | Total
Trial Teachers Pension Plan | 50.0 | 75.0 | - | 125.0
Demo University Endowment | 15.0 | | 10.0 | 25.0
Total | 65.0 | 75.0 | 10.0 | 150.0
`;

describe('a column for each vehicle', () => {
  it('gives a commitment for each client and vehicle with an amount', () => {
    const reading = readSheets(drawnSheet('Matrix', CLIENTS));
    expect(rowLines(reading)).toEqual([
      '4 client_commitment: client Trial Teachers Pension Plan A4, vehicle Sample Beach FoF IV B3, committed 50000000.00 B4, currency USD',
      '5 client_commitment: client Demo University Endowment A5, vehicle Sample Beach FoF IV B3, committed 15000000.00 B5, currency USD',
      '4 client_commitment: client Trial Teachers Pension Plan A4, vehicle Sample Beach FoF V C3, committed 75000000.00 C4, currency USD',
      '5 client_commitment: client Demo University Endowment A5, vehicle Sample Beach Co-Invest II D3, committed 10000000.00 D5, currency USD',
    ]);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'client_commitment', headerRow: 3 });
  });

  it('shows the columns of the sheet as they stand, and says how they are read', () => {
    const sheet = sheetOf(readSheets(drawnSheet('Matrix', CLIENTS)));
    expect(columnLines(sheet)).toEqual([
      'A Client: client',
      'B Sample Beach FoF IV: committed',
      'C Sample Beach FoF V: committed',
      'D Sample Beach Co-Invest II: committed',
      'E Total: none',
    ]);
    expect(saidLines(sheet)).toEqual([
      'note B3: It has a column for each vehicle: each row is read once for every vehicle it has a figure under. Each figure is read as "Commitment", as the title in A1 says.',
      'note E3: Column E, "Total", is not read: it adds up the columns of the vehicles.',
      'note: Amounts are read in millions, as the title in A1 says.',
    ]);
    expect(skippedLines(sheet)).toEqual([
      '1: It stands over the table.',
      '2: It is empty.',
      '6: It is a total of other rows.',
    ]);
  });

  it('checks the total under each vehicle against its own rows', () => {
    const wrong = CLIENTS.replace('Total | 65.0', 'Total | 70.0');
    const reading = readSheets(drawnSheet('Matrix', wrong));
    expect(sheetOf(reading).totals.map(({ label, stated }) => `${label}: ${stated}`)).toEqual([
      'Total (Sample Beach FoF IV): 70000000.00',
      'Total (Sample Beach FoF V): 75000000.00',
      'Total (Sample Beach Co-Invest II): 10000000.00',
    ]);
    expect(codesOf(reading)).toContain('total_disagrees');
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'Cell B6 states 70,000,000.00 for the commitment, and the 2 rows it covers add up to 65,000,000.00.',
    );
  });
});

describe('whose the names across are', () => {
  it('takes the short names of our own vehicles, and leaves out a share', () => {
    const sheet = `
Commitments by client and vehicle, USD m | | | | | |
 | | | | | |
Client | Co-Invest I | CV I | Fund of Funds III | Total | %
Trial Teachers Pension Plan | 60.0 | - | 120.0 | 180.0 | 75.0%
Demo University Endowment | 20.0 | 40.0 | - | 60.0 | 25.0%
Total | 80.0 | 40.0 | 120.0 | 240.0 | 100.0%
`;
    const reading = readSheets(drawnSheet('Matrix', sheet));
    expect(rowLines(reading)).toEqual([
      '4 client_commitment: client Trial Teachers Pension Plan A4, vehicle Co-Invest I B3, committed 60000000.00 B4, currency USD',
      '5 client_commitment: client Demo University Endowment A5, vehicle Co-Invest I B3, committed 20000000.00 B5, currency USD',
      '5 client_commitment: client Demo University Endowment A5, vehicle CV I C3, committed 40000000.00 C5, currency USD',
      '4 client_commitment: client Trial Teachers Pension Plan A4, vehicle Fund of Funds III D3, committed 120000000.00 D4, currency USD',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note F3: Column F, "%", is not read: it is a share, which is worked out.',
    );
  });

  it('reads the commitments to funds with a column for each vehicle', () => {
    const sheet = `
Fund commitments by vehicle (US$ millions) | | | | | |
 | | | | | |
Manager | Fund | Vintage | Sample FoF IV | Sample FoF V | Demo Harbor SMA | Total
Example Ridge Partners | Example Ridge Fund VI | 2018 | 20.0 | | 10.0 | 30.0
Example Ridge Partners | Example Ridge Fund VII | 2022 | | 12.5 | | 12.5
Total | | | 20.0 | 12.5 | 10.0 | 42.5
`;
    const reading = readSheets(drawnSheet('By vehicle', sheet));
    expect(rowLines(reading)).toEqual([
      '4 commitment: sponsor Example Ridge Partners A4, fund Example Ridge Fund VI B4, vintage 2018 C4, vehicle Sample FoF IV D3, committed 20000000.00 D4, currency USD',
      '5 commitment: sponsor Example Ridge Partners A5, fund Example Ridge Fund VII B5, vintage 2022 C5, vehicle Sample FoF V E3, committed 12500000.00 E5, currency USD',
      '4 commitment: sponsor Example Ridge Partners A4, fund Example Ridge Fund VI B4, vintage 2018 C4, vehicle Demo Harbor SMA F3, committed 10000000.00 F4, currency USD',
    ]);
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Manager: sponsor',
      'B Fund: fund',
      'C Vintage: vintage',
      'D Sample FoF IV: committed',
      'E Sample FoF V: committed',
      'F Demo Harbor SMA: committed',
      'G Total: none',
    ]);
  });

  it('takes the names another sheet lists, whatever their form', () => {
    const vehicles = `
Vehicle | Vehicle type | Currency
Sample Northlight | Co-invest | USD
Sample Lakeside | Co-invest | USD
`;
    const matrix = `
Commitments, USD m | | |
 | | |
Client | Sample Northlight | Sample Lakeside | Total
Trial Teachers Pension Plan | 60.0 | 10.0 | 70.0
Demo University Endowment | 20.0 | 5.0 | 25.0
`;
    const reading = readSheets([drawnSheet('Vehicles', vehicles), drawnSheet('Matrix', matrix)]);
    expect(rowLines(reading).filter((line) => line.includes('client_commitment'))).toEqual([
      '4 client_commitment: client Trial Teachers Pension Plan A4, vehicle Sample Northlight B3, committed 60000000.00 B4, currency USD',
      '5 client_commitment: client Demo University Endowment A5, vehicle Sample Northlight B3, committed 20000000.00 B5, currency USD',
      '4 client_commitment: client Trial Teachers Pension Plan A4, vehicle Sample Lakeside C3, committed 10000000.00 C4, currency USD',
      '5 client_commitment: client Demo University Endowment A5, vehicle Sample Lakeside C3, committed 5000000.00 C5, currency USD',
    ]);
  });

  it('takes the word of the title for names that have no form', () => {
    const sheet = `
Commitments by vehicle and client, USD m | | |
 | | |
Vehicle | Trial Teachers | Demo Endowment | Total
Sample Beach FoF IV | 60.0 | 10.0 | 70.0
Sample Beach FoF V | 20.0 | 5.0 | 25.0
`;
    expect(rowLines(readSheets(drawnSheet('Matrix', sheet)))).toEqual([
      '4 client_commitment: vehicle Sample Beach FoF IV A4, client Trial Teachers B3, committed 60000000.00 B4, currency USD',
      '5 client_commitment: vehicle Sample Beach FoF V A5, client Trial Teachers B3, committed 20000000.00 B5, currency USD',
      '4 client_commitment: vehicle Sample Beach FoF IV A4, client Demo Endowment C3, committed 10000000.00 C4, currency USD',
      '5 client_commitment: vehicle Sample Beach FoF V A5, client Demo Endowment C3, committed 5000000.00 C5, currency USD',
    ]);
  });

  it('makes no vehicle of closings, which are commitments of the clients one by one', () => {
    const reading = readSheets(
      drawnSheet(
        'Matrix',
        `
Client commitments, USD m | | | |
 | | | |
Client | First close | Second close | Final close | Total
Trial Teachers Pension Plan | 60.0 | 10.0 | 5.0 | 75.0
Demo University Endowment | 20.0 | 5.0 | 1.0 | 26.0
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '4 client_commitment: client Trial Teachers Pension Plan A4, closingNumber 1 B3, commitmentDate none, committed 60000000.00 B4, currency USD',
      '5 client_commitment: client Demo University Endowment A5, closingNumber 1 B3, commitmentDate none, committed 20000000.00 B5, currency USD',
      '4 client_commitment: client Trial Teachers Pension Plan A4, closingNumber 2 C3, commitmentDate none, committed 10000000.00 C4, currency USD',
      '5 client_commitment: client Demo University Endowment A5, closingNumber 2 C3, commitmentDate none, committed 5000000.00 C5, currency USD',
      '4 client_commitment: client Trial Teachers Pension Plan A4, closingNumber 3 D3, commitmentDate none, committed 5000000.00 D4, currency USD',
      '5 client_commitment: client Demo University Endowment A5, closingNumber 3 D3, commitmentDate none, committed 1000000.00 D5, currency USD',
    ]);
  });

  it.each([
    ['strategies', 'Client commitments by strategy, USD m', 'Buyout | Growth | Secondaries'],
    ['years', 'Client commitments, USD m', '2024 | 2025 | 2026'],
  ])('makes no vehicle of %s', (_, title, names) => {
    const reading = readSheets(
      drawnSheet(
        'Matrix',
        `
${title} | | | |
 | | | |
Client | ${names} | Total
Trial Teachers Pension Plan | 60.0 | 10.0 | 5.0 | 75.0
Demo University Endowment | 20.0 | 5.0 | 1.0 | 26.0
`,
      ),
    );
    expect(rowLines(reading).filter((line) => line.includes('committed'))).toEqual([]);
  });
});

describe('a title that is the name of a figure', () => {
  it.each([
    'NAV at September 30, 2026 (USD)',
    'Fair value at 9/30/2026',
    'Net asset value as of September 30, 2026',
  ])('is no heading of a list where a row of names stands under it: %s', (title) => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
${title} | |
 | Sample Beach Co-Invest I | Sample Beach Co-Invest II
Trial Cedar Holdings | 12000000 | 14000000
Mock Birch Group | 9000000 | -
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '3 mark: company Trial Cedar Holdings A3, vehicle Sample Beach Co-Invest I B2, value 12000000.00 B3, asOf 2026-09-30, currency USD',
      '4 mark: company Mock Birch Group A4, vehicle Sample Beach Co-Invest I B2, value 9000000.00 B4, asOf 2026-09-30, currency USD',
      '3 mark: company Trial Cedar Holdings A3, vehicle Sample Beach Co-Invest II C2, value 14000000.00 C3, asOf 2026-09-30, currency USD',
    ]);
  });

  it('heads the list still where the names of one stand under it', () => {
    const reading = readSheets(
      drawnSheet(
        'Clients',
        `
Client name |
Demo University Endowment |
Trial Teachers Pension Plan |
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '2 client: client Demo University Endowment A2',
      '3 client: client Trial Teachers Pension Plan A3',
    ]);
  });
});

describe('what stands beside and under the figures', () => {
  const ALLOCATIONS = `
Co-invest allocations 2026 ($m) | | | | | | |
 | | | | | | |
Deal | Sponsor | Close | Total | Sample Beach Co-Invest II | Sample Beach Co-Invest III | Demo Harbor SMA | Check
Trial Birch Holdings | Example Growth Partners | 2026-12-11 | 60.0 | 35.0 | 15.0 | 10.0 | 0.0
Sample Clinic Software | Mock Ridge Capital | 2026-08-28 | 25.0 | 25.0 | - | - | 0.0
Total | | | 85.0 | 60.0 | 15.0 | 10.0 | 0.0
% of total | | | 100.0% | 70.6% | 17.6% | 11.8% |
Vehicle size | | | | 450.0 | 300.0 | 150.0 |
Max single deal (15%) | | | | 67.5 | 45.0 | 22.5 |
`;

  it('reads what each vehicle was allotted of a deal, with the total first and a check last', () => {
    const reading = readSheets(drawnSheet('Allocations', ALLOCATIONS));
    expect(rowLines(reading)).toEqual([
      '4 holding: company Trial Birch Holdings A4, sponsor Example Growth Partners B4, entryDate 2026-12-11 C4, vehicle Sample Beach Co-Invest II E3, committed 35000000.00 E4, currency USD',
      '5 holding: company Sample Clinic Software A5, sponsor Mock Ridge Capital B5, entryDate 2026-08-28 C5, vehicle Sample Beach Co-Invest II E3, committed 25000000.00 E5, currency USD',
      '4 holding: company Trial Birch Holdings A4, sponsor Example Growth Partners B4, entryDate 2026-12-11 C4, vehicle Sample Beach Co-Invest III F3, committed 15000000.00 F4, currency USD',
      '4 holding: company Trial Birch Holdings A4, sponsor Example Growth Partners B4, entryDate 2026-12-11 C4, vehicle Demo Harbor SMA G3, committed 10000000.00 G4, currency USD',
    ]);
  });

  it('takes the lines under the total for what they are', () => {
    const sheet = sheetOf(readSheets(drawnSheet('Allocations', ALLOCATIONS)));
    expect(skippedLines(sheet)).toEqual([
      '1: It stands over the table.',
      '2: It is empty.',
      '6: It is a total of other rows.',
      '7: It is worked out from other rows.',
      '8: It stands under the total.',
      '9: It stands under the total.',
    ]);
    expect(saidLines(sheet).filter((line) => /Column [DH]/.test(line))).toEqual([
      'note D3: Column D, "Total", is not read: it adds up the columns of the vehicles.',
      'note H3: Column H, "Check", is not read: it is a check of the others.',
    ]);
  });

  it('leaves out a row with nothing under any name', () => {
    const sheet = CLIENTS.replace(
      'Total | 65.0',
      'Mock Family Office | - | - | - | -\nTotal | 65.0',
    );
    const reading = readSheets(drawnSheet('Matrix', sheet));
    expect(rowLines(reading)).toHaveLength(4);
    expect(skippedLines(sheetOf(reading))).toContain('6: It has no figure under any name.');
  });

  it('takes nothing for a commitment of nothing', () => {
    const sheet = CLIENTS.replace('75.0 | -', '75.0 | 0.0');
    expect(rowLines(readSheets(drawnSheet('Matrix', sheet)))).toHaveLength(4);
  });

  it('leaves out a column that names nobody, with a warning', () => {
    const sheet = CLIENTS.replaceAll('Sample Beach Co-Invest II', 'Unallocated');
    const reading = readSheets(drawnSheet('Matrix', sheet));
    expect(rowLines(reading)).toHaveLength(3);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning D3: Column D, "Unallocated", is not read: it names no vehicle. It holds 2 cells.',
    );
  });

  it('does not read a second table under the first, and says so', () => {
    const sheet = `${CLIENTS} | | | |
Share of each vehicle | | | |
Client | Sample Beach FoF IV | Sample Beach FoF V | Sample Beach Co-Invest II |
Trial Teachers Pension Plan | 76.9% | 100.0% | - |
Demo University Endowment | 23.1% | - | 100.0% |
`;
    const reading = readSheets(drawnSheet('Matrix', sheet));
    expect(rowLines(reading)).toHaveLength(4);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning A8: Rows 8 to 11 are a second table with the same names across, and are not read. Give that table a sheet of its own.',
    );
  });
});

describe('where it is not certain what a table with names across says', () => {
  it('says what to do where nothing says what the figures are', () => {
    const sheet = `
Client | Sample Beach FoF IV | Sample Beach FoF V
Trial Teachers Pension Plan | 50.0 | 75.0
Demo University Endowment | 15.0 | 5.0
`;
    const reading = readSheets(drawnSheet('Sheet1', sheet));
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning B1: It has a column for each vehicle (B "Sample Beach FoF IV" and C "Sample Beach FoF V"), and nothing says what the figures under them are, so it is not read. Say what the rows are, or write it in a line over the table, such as "Commitments by vehicle".',
    ]);
    // The word of a person is enough.
    const told = readSheets(drawnSheet('Sheet1', sheet), [
      { sheet: 'Sheet1', use: true, kind: 'client_commitment' },
    ]);
    expect(rowLines(told)).toEqual([
      '2 client_commitment: client Trial Teachers Pension Plan A2, vehicle Sample Beach FoF IV B1, committed 50.00 B2, currency USD',
      '3 client_commitment: client Demo University Endowment A3, vehicle Sample Beach FoF IV B1, committed 15.00 B3, currency USD',
      '2 client_commitment: client Trial Teachers Pension Plan A2, vehicle Sample Beach FoF V C1, committed 75.00 C2, currency USD',
      '3 client_commitment: client Demo University Endowment A3, vehicle Sample Beach FoF V C1, committed 5.00 C3, currency USD',
    ]);
  });

  it('reads an ordinary table with figures it does not know as before', () => {
    const sheet = `
Commitments, USD m | | | |
 | | | |
Fund | Vehicle | Commitment | Fund overhead | Fund paperwork
Example Ridge Fund VI | Sample Beach FoF IV | 20.0 | 1.0 | 2.0
Example Ridge Fund VII | Sample Beach FoF IV | 12.5 | 1.5 | 2.5
`;
    expect(rowLines(readSheets(drawnSheet('Funds', sheet)))).toEqual([
      '4 commitment: fund Example Ridge Fund VI A4, vehicle Sample Beach FoF IV B4, committed 20000000.00 C4, currency USD',
      '5 commitment: fund Example Ridge Fund VII A5, vehicle Sample Beach FoF IV B5, committed 12500000.00 C5, currency USD',
    ]);
  });

  it('takes no names without a form for companies where a title names the one they are parts of', () => {
    const sheet = (title: string): string => `
${title} | | |
Quarter | Heron | Larkspur | Total
30 Jun 2026 | 1000000 | 2000000 | 3000000
30 Sep 2026 | 1100000 | 2200000 | 3300000
`;
    const linesUnder = (title: string): string[] =>
      rowLines(readSheets(drawnSheet('Data', sheet(title))));
    expect(linesUnder('Trial Cedar Labs, LTM revenue (USD)')).toEqual([
      '3 quarter: periodEnd 2026-06-30 A3, revenueLtm 3000000.00 D3, company Trial Cedar Labs, currency USD',
      '4 quarter: periodEnd 2026-09-30 A4, revenueLtm 3300000.00 D4, company Trial Cedar Labs, currency USD',
    ]);
    // Nor where it says that they are something else, and then the total is of no company either.
    const other = readSheets(drawnSheet('Data', sheet('LTM revenue by manager (USD)')));
    expect(rowLines(other)).toEqual([]);
    expect(saidLines(sheetOf(other))).toEqual([
      'warning: The title in A1 says that its figures are the revenue, last twelve months, and nothing says whose they are, so nothing on it is read. Name the companies or the funds in a column, or over the columns with "by company" in the title.',
    ]);
    // Who prepared them is said of nothing.
    expect(linesUnder('LTM revenue, prepared by the finance team (USD)')).toHaveLength(4);
  });

  it('takes no class of shares for a company, and their total for what the title says', () => {
    const sheet = `
Trial Cedar Labs: value by class | | |
 | Common | Series A Preferred | Total
30 Jun 2026 | 1000000 | 2000000 | 3000000
30 Sep 2026 | 1100000 | 2200000 | 3300000
`;
    const reading = readSheets(drawnSheet('Classes', sheet));
    expect(rowLines(reading)).toEqual([
      '3 mark: asOf 2026-06-30 A3, value 3000000.00 D3, company Trial Cedar Labs, currency USD',
      '4 mark: asOf 2026-09-30 A4, value 3300000.00 D4, company Trial Cedar Labs, currency USD',
    ]);
  });

  it('reads nothing where one name stands over two columns', () => {
    const sheet = CLIENTS.replace('Sample Beach FoF V', 'Sample Beach FoF IV');
    expect(rowLines(readSheets(drawnSheet('Matrix', sheet)))).toEqual([]);
  });
});

describe('a total of the names on each row', () => {
  it('is said where it is another figure than they add up to', () => {
    const sheet = CLIENTS.replace('75.0 | - | 125.0', '75.0 | - | 130.0');
    const reading = readSheets(drawnSheet('Matrix', sheet));
    expect(rowLines(reading)).toHaveLength(4);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning E4: Column E, "Total", is not the sum of the columns of the vehicles in row 4: it states 130.0 there, and they add up to 125.0. Check that no vehicle is missing.',
    );
  });

  it('is known by its figures whatever it is called', () => {
    const sheet = CLIENTS.replace(' | Total', ' | Whole house');
    const reading = readSheets(drawnSheet('Matrix', sheet));
    expect(rowLines(reading)).toHaveLength(4);
    expect(saidLines(sheetOf(reading))).toContain(
      'note E3: Column E, "Whole house", is not read: it adds up the columns of the vehicles.',
    );
    const named = CLIENTS.replace(' | Total', ' | Commitment');
    expect(saidLines(sheetOf(readSheets(drawnSheet('Matrix', named))))).toContain(
      'note E3: Column E, "Commitment", is not read: it adds up the columns of the vehicles.',
    );
  });
});

describe('what a person says of a table with names across', () => {
  const read = (choice: Partial<BookSheetChoice>): BookFileReading =>
    readSheets(drawnSheet('Matrix', CLIENTS), [{ sheet: 'Matrix', use: true, ...choice }]);
  const records = (reading: BookFileReading): string[] =>
    rowLines(reading).map((line) => line.replace(/^(\d+) .* committed \S+ (\w+),.*$/, '$1 $2'));

  it('leaves out the column of one name, or a row', () => {
    const column = read({ columns: { C: null } });
    expect(records(column)).toEqual(['4 B4', '5 B5', '5 D5']);
    expect(columnLines(sheetOf(column))[2]).toBe('C Sample Beach FoF V: none');
    expect(saidLines(sheetOf(column))).toContain(
      'note C3: Column C, "Sample Beach FoF V", is not read: you left it out.',
    );
    const row = read({ leaveOut: [4] });
    expect(records(row)).toEqual(['5 B5', '5 D5']);
    expect(skippedLines(sheetOf(row))).toContain('4: You left it out.');
  });

  it('gives all the names the figure said of one', () => {
    const reading = read({ kind: 'client_commitment', columns: { B: 'committed' } });
    expect(records(reading)).toEqual(['4 B4', '5 B5', '4 C4', '5 D5']);
  });

  it('reads the total alone where that is asked for', () => {
    const columns = { B: null, C: null, D: null, E: 'committed' };
    const reading = read({ kind: 'client_commitment', columns });
    expect(records(reading)).toEqual(['4 E4', '5 E5']);
  });
});

describe('payments with a column for each name', () => {
  const PAID = `
Date | Company | Type | Sample Beach Co-Invest I | Sample Beach Co-Invest II | Total
2022-04-14 | Trial Cedar Holdings | Contribution | 6500000 | 18500000 | 25000000
2023-06-30 | Trial Cedar Holdings | Distribution | 325000 | - | 325000
`;

  it('are read once for each vehicle that paid or received, where a column says which it did', () => {
    const reading = readSheets(drawnSheet('Data', PAID));
    expect(rowLines(reading)).toEqual([
      '2 cash_flow: date 2022-04-14 A2, company Trial Cedar Holdings B2, flowType flow_type.contribution C2, vehicle Sample Beach Co-Invest I D1, amount 6500000.00 D2, currency USD',
      '3 cash_flow: date 2023-06-30 A3, company Trial Cedar Holdings B3, flowType flow_type.distribution C3, vehicle Sample Beach Co-Invest I D1, amount 325000.00 D3, currency USD',
      '2 cash_flow: date 2022-04-14 A2, company Trial Cedar Holdings B2, flowType flow_type.contribution C2, vehicle Sample Beach Co-Invest II E1, amount 18500000.00 E2, currency USD',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note D1: It has a column for each vehicle: each row is read once for every vehicle it has a figure under. Each figure is read as "Amount": column C ("Type") says what each payment is.',
    );
  });

  it('are read of companies side by side too, and whatever the column of types is called', () => {
    const sheet = `
Sample Beach Co-Invest I | | | |
Date | Trial Cedar Holdings | Trial Birch Holdings | What
2022-04-14 | 6500000 | 18500000 | Capital call
2023-06-15 | 325000 | | Dividend
`;
    expect(rowLines(readSheets(drawnSheet('Data', sheet)))).toEqual([
      '3 cash_flow: date 2022-04-14 A3, flowType flow_type.contribution D3, company Trial Cedar Holdings B2, amount 6500000.00 B3, vehicle Sample Beach Co-Invest I, currency USD',
      '4 cash_flow: date 2023-06-15 A4, flowType flow_type.distribution D4, company Trial Cedar Holdings B2, amount 325000.00 B4, vehicle Sample Beach Co-Invest I, currency USD',
      '3 cash_flow: date 2022-04-14 A3, flowType flow_type.contribution D3, company Trial Birch Holdings C2, amount 18500000.00 C3, vehicle Sample Beach Co-Invest I, currency USD',
    ]);
  });

  it('are not read where nothing says whether they were paid or received', () => {
    const sheet = PAID.replace('| Type ', '| Ref ')
      .replace('Contribution', 'A-1')
      .replace('Distribution', 'A-2');
    const reading = readSheets(drawnSheet('Data', sheet));
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning D1: It has a column for each vehicle (D "Sample Beach Co-Invest I" and E "Sample Beach Co-Invest II"), and nothing says what the figures under them are, so it is not read. Say what the rows are, or write it in a line over the table, such as "Cash flows by vehicle".',
    ]);
  });
});

describe('what the headings with the names say more', () => {
  it('takes the unit and the currency out of the names', () => {
    const sheet = CLIENTS.replace(', US$ millions', '')
      .replace('FoF IV |', 'FoF IV ($m) |')
      .replace('FoF V |', 'FoF V (EUR m) |')
      .replace('Co-Invest II |', 'Co-Invest II ($m) |')
      // The total is in dollars, at 1.25 for a euro.
      .replace('| 125.0', '| 143.75')
      .replace('| 150.0', '| 168.75');
    expect(rowLines(readSheets(drawnSheet('Matrix', sheet)))).toEqual([
      '4 client_commitment: client Trial Teachers Pension Plan A4, vehicle Sample Beach FoF IV B3, committed 50000000.00 B4, currency USD',
      '5 client_commitment: client Demo University Endowment A5, vehicle Sample Beach FoF IV B3, committed 15000000.00 B5, currency USD',
      '4 client_commitment: client Trial Teachers Pension Plan A4, vehicle Sample Beach FoF V C3, committed 75000000.00 C4, currency EUR',
      '5 client_commitment: client Demo University Endowment A5, vehicle Sample Beach Co-Invest II D3, committed 10000000.00 D5, currency USD',
    ]);
  });

  it('takes one heading over all the names for what their figures are', () => {
    const sheet = `
 | Commitment by vehicle, $m | | |
Client | Sample Beach FoF IV | Sample Beach FoF V | Total
Trial Teachers Pension Plan | 50.0 | 75.0 | 125.0
Demo University Endowment | 15.0 | 5.0 | 20.0
`;
    for (const merged of [[], ['B1:D1']]) {
      const reading = readSheets({ ...drawnSheet('Matrix', sheet), merged });
      expect(rowLines(reading)).toEqual([
        '3 client_commitment: client Trial Teachers Pension Plan A3, vehicle Sample Beach FoF IV B2, committed 50000000.00 B3, currency USD',
        '4 client_commitment: client Demo University Endowment A4, vehicle Sample Beach FoF IV B2, committed 15000000.00 B4, currency USD',
        '3 client_commitment: client Trial Teachers Pension Plan A3, vehicle Sample Beach FoF V C2, committed 75000000.00 C3, currency USD',
        '4 client_commitment: client Demo University Endowment A4, vehicle Sample Beach FoF V C2, committed 5000000.00 C4, currency USD',
      ]);
    }
  });
});

describe('a plan with a column for each year', () => {
  const PLAN = `
Commitment pacing plan, USD m (approved March 2026) | | | | |
 | | | | |
Vehicle | 2026 | 2027 | 2028 | Total
Sample Beach Fund of Funds III | 40 | 25 | 0 | 65
Sample Beach Fund of Funds IV (1) | | 60 | 80 | 140
Total | 40 | 85 | 80 | 205
of which closed so far | 22 | | | 22
 | | | |
(1) Assumes a first close in the second quarter of 2027. | | | |
`;

  it('is read once for every vehicle and year with an amount, and nought is one', () => {
    const reading = readSheets(drawnSheet('Pacing', PLAN));
    expect(rowLines(reading)).toEqual([
      '4 commitment_plan: vehicle Sample Beach Fund of Funds III A4, year 2026 B3, planned 40000000.00 B4, currency USD',
      '4 commitment_plan: vehicle Sample Beach Fund of Funds III A4, year 2027 C3, planned 25000000.00 C4, currency USD',
      '5 commitment_plan: vehicle Sample Beach Fund of Funds IV A5, year 2027 C3, planned 60000000.00 C5, currency USD',
      '4 commitment_plan: vehicle Sample Beach Fund of Funds III A4, year 2028 D3, planned 0.00 D4, currency USD',
      '5 commitment_plan: vehicle Sample Beach Fund of Funds IV A5, year 2028 D3, planned 80000000.00 D5, currency USD',
    ]);
    const sheet = sheetOf(reading);
    expect(columnLines(sheet)).toEqual([
      'A Vehicle: vehicle',
      'B 2026: planned',
      'C 2027: planned',
      'D 2028: planned',
      'E Total: none',
    ]);
    expect(saidLines(sheet)).toEqual([
      'note B3: It has a column for each year: each row is read once for every year it has a figure under. Each figure is read as "Planned commitments", as the title in A1 says.',
      'note E3: Column E, "Total", is not read: it adds up the columns of the years.',
      'note: Amounts are read in millions, as the title in A1 says.',
    ]);
    expect(skippedLines(sheet)).toEqual([
      '1: It stands over the table.',
      '2: It is empty.',
      '6: It is a total of other rows.',
      '7: It stands under the total.',
      '8: It is empty.',
      '9: It stands under the total.',
    ]);
  });

  it('is known by the name of the sheet too', () => {
    const sheet = `
New commitments by vehicle, US$ millions | |
 | |
Vehicle | FY27 | FY28
Sample Beach Fund of Funds III | 100 | 60
of which signed | 20 | 0
`;
    expect(rowLines(readSheets(drawnSheet('Plan by vehicle', sheet)))).toEqual([
      '4 commitment_plan: vehicle Sample Beach Fund of Funds III A4, year 2027 B3, planned 100000000.00 B4, currency USD',
      '4 commitment_plan: vehicle Sample Beach Fund of Funds III A4, year 2028 C3, planned 60000000.00 C4, currency USD',
    ]);
  });

  it('is not read where a vehicle has a row for each strategy', () => {
    const sheet = `
Commitment plan by vehicle and strategy, US$ millions | | |
 | | |
Vehicle | Strategy | 2027 | 2028
Sample Beach Fund of Funds III | Buyout | 100 | 60
 | Growth | 20 | 10
`;
    const reading = readSheets(drawnSheet('Plan', sheet));
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: It plans commitments for each year with more than one row for a vehicle. A commitment plan has one figure for each vehicle and year, so it is not read. Add the rows of each vehicle up on one line.',
    ]);
  });

  it('is not read where it is by strategy', () => {
    const sheet = `
New commitments by strategy, US$ millions | |
 | |
Strategy | 2027 | 2028
Buyout | 120 | 125
Growth | 40 | 40
`;
    const reading = readSheets(drawnSheet('Plan by strategy', sheet));
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: It plans commitments for each year in parts (row 4 "Buyout" and row 5 "Growth"), and no line adds them up. A commitment plan has one figure for each vehicle and year: add a line "Total" under them and load the file again.',
    ]);
  });
});
