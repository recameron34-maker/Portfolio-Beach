import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';

/*
 * A table with a day on each row and names across the top (decision 0041, D7 and D51): the values
 * behind a chart, the payments behind an IRR. What stands at the foot of such a table is of no day.
 */

describe('values by day, with names across', () => {
  it('are read once for every name and day', () => {
    const sheet = `
Value history, $m | | |
Quarter end | Sample Alder Software | Sample Birch Dental | Mock Larch Aerospace
2025-12-31 | 33.9 | 23.1 | 54.0
2026-03-31 | 34.8 | | 0
`;
    const reading = readSheets(drawnSheet('History', sheet));
    expect(rowLines(reading)).toEqual([
      '3 mark: asOf 2025-12-31 A3, company Sample Alder Software B2, value 33900000.00 B3, currency USD',
      '4 mark: asOf 2026-03-31 A4, company Sample Alder Software B2, value 34800000.00 B4, currency USD',
      '3 mark: asOf 2025-12-31 A3, company Sample Birch Dental C2, value 23100000.00 C3, currency USD',
      '3 mark: asOf 2025-12-31 A3, company Mock Larch Aerospace D2, value 54000000.00 D3, currency USD',
      '4 mark: asOf 2026-03-31 A4, company Mock Larch Aerospace D2, value 0.00 D4, currency USD',
    ]);
    // Nothing but their place says whose names they are.
    expect(saidLines(sheetOf(reading))).toEqual([
      'note B2: It has a column for each company: each row is read once for every company it has a figure under. Each figure is read as "Value", as the title in A1 says.',
      'note B2: The name over each column is read as the company. Check that this is right.',
      'note: Amounts are read in millions, as the title in A1 says.',
    ]);
  });

  it('take the vehicle from the words under each name, and leave out what stands at the foot', () => {
    const sheet = `
History of marks | | | |
USD | | | |
Date | Sample Alder Software | Sample Birch Dental | Mock Larch Aerospace | All three
 | Sample Beach Co-Invest II | Sample Beach Co-Invest II | Sample Beach Co-Invest III |
31/12/2025 | 33,900,000 | 23,100,000 | 54,000,000 | 111,000,000
31/03/2026 | 34,800,000 | 22,000,000 | 56,100,000 | 112,900,000
Cost | 22,000,000 | 25,000,000 | 28,000,000 | 75,000,000
MOIC | 1.58x | 0.88x | 2.00x | 1.51x
`;
    const reading = readSheets(drawnSheet('Marks', sheet));
    expect(rowLines(reading)).toEqual([
      '5 mark: asOf 2025-12-31 A5, company Sample Alder Software B3, vehicle Sample Beach Co-Invest II B4, value 33900000.00 B5, currency USD',
      '6 mark: asOf 2026-03-31 A6, company Sample Alder Software B3, vehicle Sample Beach Co-Invest II B4, value 34800000.00 B6, currency USD',
      '5 mark: asOf 2025-12-31 A5, company Sample Birch Dental C3, vehicle Sample Beach Co-Invest II C4, value 23100000.00 C5, currency USD',
      '6 mark: asOf 2026-03-31 A6, company Sample Birch Dental C3, vehicle Sample Beach Co-Invest II C4, value 22000000.00 C6, currency USD',
      '5 mark: asOf 2025-12-31 A5, company Mock Larch Aerospace D3, vehicle Sample Beach Co-Invest III D4, value 54000000.00 D5, currency USD',
      '6 mark: asOf 2026-03-31 A6, company Mock Larch Aerospace D3, vehicle Sample Beach Co-Invest III D4, value 56100000.00 D6, currency USD',
    ]);
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Date: asOf',
      'B Sample Alder Software: value',
      'C Sample Birch Dental: value',
      'D Mock Larch Aerospace: value',
      'E All three: none',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '2: It stands over the table.',
      '4: It gives the vehicle of each name.',
      '7: It gives no date, and every line of this table is of one.',
      '8: It is worked out from other rows.',
    ]);
  });

  it('leave out words under the names that say nothing known', () => {
    const sheet = `
Value history, $m | |
Quarter end | Trial Cedar Holdings | Trial Oak Group
 | watch | steady
2025-12-31 | 33.9 | 23.1
2026-03-31 | 34.8 | 24.0
`;
    const reading = readSheets(drawnSheet('History', sheet));
    expect(reading.rows).toHaveLength(4);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '3: It says something of each name, and no heading says what.',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning B3: Row 3 says "watch" and "steady" under the names, and no heading says what that is, so it is not read.',
    );
  });

  it('are none where a scenario, a currency or a figure stands across', () => {
    const across = (names: string): string => `
Value history, $m | |
Quarter end | ${names}
2025-12-31 | 33.9 | 23.1
2026-03-31 | 34.8 | 24.0
`;
    for (const names of [
      'Base case | Downside',
      'EUR | GBP',
      'Gross | Net',
      'Realized | Unrealized',
      'Software | Healthcare',
      'Cost | Fair value',
    ]) {
      const { findings } = sheetOf(readSheets(drawnSheet('History', across(names))));
      expect(
        findings.map(({ code }) => code),
        names,
      ).not.toContain('by_name');
    }
  });
});

describe('payments by day, with names across', () => {
  const FLOWS = `
Sample Harbor Fund of Funds IV: flows by fund, USD (calls negative) | | |
 | | |
Date | Example Ridgeline Fund VI | Trial Northgate Buyout IV | Mock Alder Growth II
2018-05-15 | -4000000 | -2250000 |
2018-11-20 | -3600000 | | -2500000
2021-12-15 | 6200000 | 5900000 | 0
NAV 2026-09-30 | 16200000 | 8100000 | 10900000
IRR | 16.1% | 14.7% | 18.4%
TVPI | 1.76x | 1.71x | 1.77x
`;

  it('are read once for every name with an amount on the day, by their sign', () => {
    const reading = readSheets(drawnSheet('Flows', FLOWS));
    expect(rowLines(reading)).toEqual([
      '4 cash_flow: date 2018-05-15 A4, fund Example Ridgeline Fund VI B3, amount -4000000.00 B4, vehicle Sample Harbor Fund of Funds IV, flowType flow_type.contribution B4, currency USD',
      '5 cash_flow: date 2018-11-20 A5, fund Example Ridgeline Fund VI B3, amount -3600000.00 B5, vehicle Sample Harbor Fund of Funds IV, flowType flow_type.contribution B5, currency USD',
      '6 cash_flow: date 2021-12-15 A6, fund Example Ridgeline Fund VI B3, amount 6200000.00 B6, vehicle Sample Harbor Fund of Funds IV, flowType flow_type.distribution B6, currency USD',
      '4 cash_flow: date 2018-05-15 A4, fund Trial Northgate Buyout IV C3, amount -2250000.00 C4, vehicle Sample Harbor Fund of Funds IV, flowType flow_type.contribution C4, currency USD',
      '6 cash_flow: date 2021-12-15 A6, fund Trial Northgate Buyout IV C3, amount 5900000.00 C6, vehicle Sample Harbor Fund of Funds IV, flowType flow_type.distribution C6, currency USD',
      '5 cash_flow: date 2018-11-20 A5, fund Mock Alder Growth II D3, amount -2500000.00 D5, vehicle Sample Harbor Fund of Funds IV, flowType flow_type.contribution D5, currency USD',
      // What each fund is worth now stands under them, and is an entry of its own.
      '7 mark: fund Example Ridgeline Fund VI B3, asOf 2026-09-30 A7, value 16200000.00 B7, vehicle Sample Harbor Fund of Funds IV, currency USD',
      '7 mark: fund Trial Northgate Buyout IV C3, asOf 2026-09-30 A7, value 8100000.00 C7, vehicle Sample Harbor Fund of Funds IV, currency USD',
      '7 mark: fund Mock Alder Growth II D3, asOf 2026-09-30 A7, value 10900000.00 D7, vehicle Sample Harbor Fund of Funds IV, currency USD',
    ]);
    // The title says what a minus is, so nothing is asked.
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('are payments with nothing over the days and a total at the foot too', () => {
    const sheet = `
Net flows by fund (USD), Sample Beach Primaries III, L.P. | |
 | |
 | Example Ridgeline Fund VI | Trial Northgate Buyout IV
2022-04-14 | -1500000 | -250000
2024-11-03 | 400000 | -900000
Total | -1100000 | -1150000
`;
    const reading = readSheets(drawnSheet('Sheet1', sheet));
    expect(rowLines(reading).map((line) => line.replace(/, vehicle .*/, ''))).toEqual([
      '4 cash_flow: date 2022-04-14 A4, fund Example Ridgeline Fund VI B3, amount -1500000.00 B4',
      '5 cash_flow: date 2024-11-03 A5, fund Example Ridgeline Fund VI B3, amount 400000.00 B5',
      '4 cash_flow: date 2022-04-14 A4, fund Trial Northgate Buyout IV C3, amount -250000.00 C4',
      '5 cash_flow: date 2024-11-03 A5, fund Trial Northgate Buyout IV C3, amount -900000.00 C5',
    ]);
    expect(sheetOf(reading).totals.map(({ agrees }) => agrees)).toEqual([true, true]);
  });

  it('take their type from the title where it names one', () => {
    const sheet = `
Distributions by company, USD | |
 | |
Date | Trial Cedar Holdings | Demo Foundry Group
2023-06-30 | 925000 | 325000
2024-06-28 | | 410000
`;
    expect(rowLines(readSheets(drawnSheet('Sheet1', sheet)))).toEqual([
      '4 cash_flow: date 2023-06-30 A4, company Trial Cedar Holdings B3, amount 925000.00 B4, flowType flow_type.distribution, currency USD',
      '4 cash_flow: date 2023-06-30 A4, company Demo Foundry Group C3, amount 325000.00 C4, flowType flow_type.distribution, currency USD',
      '5 cash_flow: date 2024-06-28 A5, company Demo Foundry Group C3, amount 410000.00 C5, flowType flow_type.distribution, currency USD',
    ]);
  });

  it('do not take a value for one, and say where it stands', () => {
    const sheet = sheetOf(readSheets(drawnSheet('Flows', FLOWS)));
    expect(skippedLines(sheet)).toEqual([
      '1: It stands over the table.',
      '2: It is empty.',
      '7: It gives a value at a date, which is no cash flow. "Flows, our value" reads them.',
      '8: It is worked out from other rows.',
      '9: It is worked out from other rows.',
    ]);
    expect(saidLines(sheet)).toEqual([
      'note B3: It has a column for each fund: each row is read once for every fund it has a figure under. Each figure is read as "Amount", as the title in A1 says.',
      'note A7: Row 7, "NAV 2026-09-30", gives what each fund is worth and is no payment. "Flows, our value" reads them.',
      'note B4: The title in A1 says "Sample Harbor Fund of Funds IV: flows by fund, USD (calls negative)", so amounts above zero are read as distributions, and amounts in brackets or with a minus as contributions.',
    ]);
  });

  const WORKING = `
Gross IRR by investment - Sample Beach Co-Invest II, L.P. | | |
USD, money paid in is negative. Last line = fair value at 30 September 2026. | | |
 | | |
 | Trial Cedar Holdings | Trial Larkspur Software | All
2022-04-14 | -18500000 | | -18500000
2022-11-03 | | -12000000 | -12000000
2023-06-30 | 925000 | | 925000
2026-09-30 | 29800000 | 21450000 | 51250000
 | | |
XIRR | 15.7% | 11.2% | 12.6%
MOIC | 1.84x | 1.48x | 1.46x
`;

  it('are read from the working of an IRR, with the value of today at its end as one', () => {
    const reading = readSheets(drawnSheet('XIRR', WORKING));
    expect(rowLines(reading)).toEqual([
      '5 cash_flow: date 2022-04-14 A5, company Trial Cedar Holdings B4, amount -18500000.00 B5, vehicle Sample Beach Co-Invest II, L.P., flowType flow_type.contribution B5, currency USD',
      '7 cash_flow: date 2023-06-30 A7, company Trial Cedar Holdings B4, amount 925000.00 B7, vehicle Sample Beach Co-Invest II, L.P., flowType flow_type.distribution B7, currency USD',
      '6 cash_flow: date 2022-11-03 A6, company Trial Larkspur Software C4, amount -12000000.00 C6, vehicle Sample Beach Co-Invest II, L.P., flowType flow_type.contribution C6, currency USD',
      '8 mark: company Trial Cedar Holdings B4, asOf 2026-09-30 A8, value 29800000.00 B8, vehicle Sample Beach Co-Invest II, L.P., currency USD',
      '8 mark: company Trial Larkspur Software C4, asOf 2026-09-30 A8, value 21450000.00 C8, vehicle Sample Beach Co-Invest II, L.P., currency USD',
    ]);
    const sheet = sheetOf(reading);
    expect(sheet.needs).toEqual([]);
    expect(columnLines(sheet)).toEqual([
      'A : date',
      'B Trial Cedar Holdings: amount',
      'C Trial Larkspur Software: amount',
      'D All: none',
    ]);
    expect(skippedLines(sheet)).toEqual([
      '1: It stands over the table.',
      '2: It stands over the table.',
      '3: It is empty.',
      '8: It gives a value at a date, which is no cash flow. "XIRR, our value" reads them.',
      '9: It is empty.',
      '10: It is worked out from other rows.',
      '11: It is worked out from other rows.',
    ]);
    expect(saidLines(sheet)).toEqual([
      'note B4: It has a column for each company: each row is read once for every company it has a figure under. Each figure is read as "Amount": the title in A1 names a return, and money paid in and money received are what one is worked out from.',
      'note D4: Column D, "All", is not read: it adds up the columns of the companies.',
      'note A8: Row 8, 2026-09-30, gives what each company is worth and is no money received, as the title in A2 says. "XIRR, our value" reads them.',
      'note B5: The title in A2 says "USD, money paid in is negative. Last line = fair value at 30 September 2026.", so amounts above zero are read as distributions, and amounts in brackets or with a minus as contributions.',
    ]);
  });

  it('know the value of today by the return worked out under it', () => {
    const silent = WORKING.replace(' Last line = fair value at 30 September 2026.', '');
    const sheet = sheetOf(readSheets(drawnSheet('XIRR', silent)));
    expect(sheet.rowCount).toBe(3);
    expect(saidLines(sheet)).toContain(
      'note A8: Row 8, 2026-09-30, gives what each company is worth and is no money received: it is the last line, at the end of a quarter, above zero for them all, and a return is worked out from it. "XIRR, our value" reads them.',
    );
  });

  it('know it with no return beside it where the last day alone has something for each of them', () => {
    const lines = (last: string): string => `
Cash flows by deal, USD | | |
Date | Trial Cedar Holdings | Trial Oak Group | Demo Foundry Inc
2022-04-14 | -18500000 | |
2022-11-03 | | -12000000 |
2023-09-18 | | | -15250000
2024-08-22 | 3400000 | | 3050000
${last}
`;
    const reading = readSheets(
      drawnSheet('Flows', lines('2026-09-30 | 29800000 | 21450000 | 16900000')),
    );
    expect(sheetOf(reading).rowCount).toBe(5);
    expect(sheetOf(reading, 'Flows, our value').rowCount).toBe(3);
    expect(saidLines(sheetOf(reading))).toContain(
      'note A7: Row 7, 2026-09-30, gives what each company is worth and is no money received: it is the last line, at the end of a quarter, and the only one with an amount above zero for all 3. "Flows, our value" reads them.',
    );
    // Interest that all of them pay at each quarter end is money.
    const interest = readSheets(
      drawnSheet(
        'Flows',
        lines('2026-06-30 | 298000 | 214500 | 169000\n2026-09-30 | 298000 | 214500 | 169000'),
      ),
    );
    expect(interest.rows).toHaveLength(11);
  });

  it('are read to the end where nothing says that the last is a value, with a word', () => {
    const sheet = `
Cash flows by deal, USD | |
Date | Trial Cedar Holdings | Trial Oak Group
2022-04-14 | -18500000 |
2022-11-03 | | -12000000
2026-09-30 | 29800000 | 21450000
`;
    const reading = readSheets(drawnSheet('Flows', sheet));
    expect(reading.rows).toHaveLength(4);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning A5: Row 5, 2026-09-30, is the last line, at the end of a quarter, and has an amount above zero for every company. If those are values and no money received, leave the row out.',
    );
  });

  it('keep the company and the type each line has', () => {
    const sheet = `
Flows by vehicle (USD) | | | | |
 | | | | |
Date | Company | Type | SBCI I | SBCI II | Total
2022-04-14 | Trial Cedar Holdings | Contribution | 6,500,000 | 18,500,000 | 25,000,000
2023-06-30 | Trial Cedar Holdings | Distribution | 325,000 | 925,000 | 1,250,000
2023-09-18 | Demo Foundry Group | Contribution | 0 | 15,250,000 | 15,250,000
`;
    const reading = readSheets(drawnSheet('Flows', sheet));
    expect(rowLines(reading)).toEqual([
      '4 cash_flow: date 2022-04-14 A4, company Trial Cedar Holdings B4, flowType flow_type.contribution C4, vehicle SBCI I D3, amount 6500000.00 D4, currency USD',
      '5 cash_flow: date 2023-06-30 A5, company Trial Cedar Holdings B5, flowType flow_type.distribution C5, vehicle SBCI I D3, amount 325000.00 D5, currency USD',
      '4 cash_flow: date 2022-04-14 A4, company Trial Cedar Holdings B4, flowType flow_type.contribution C4, vehicle SBCI II E3, amount 18500000.00 E4, currency USD',
      '5 cash_flow: date 2023-06-30 A5, company Trial Cedar Holdings B5, flowType flow_type.distribution C5, vehicle SBCI II E3, amount 925000.00 E5, currency USD',
      '6 cash_flow: date 2023-09-18 A6, company Demo Foundry Group B6, flowType flow_type.contribution C6, vehicle SBCI II E3, amount 15250000.00 E6, currency USD',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note F3: Column F, "Total", is not read: it adds up the columns of the vehicles.',
    );
  });

  it('are asked about where no sign and no word says it, and read where a person does', () => {
    const sheet = `
Date | Trial Cedar Holdings | Trial Oak Group
2022-04-14 | 18500000 |
2022-11-03 | | 12000000
2023-06-30 | 925000 |
`;
    const open = readSheets(drawnSheet('Sheet1', sheet));
    expect(open.rows).toEqual([]);
    expect(saidLines(sheetOf(open))).toEqual([
      'warning B1: It has a column for each company (B "Trial Cedar Holdings" and C "Trial Oak Group"), and nothing says what the figures under them are, so it is not read. Say what the rows are, or write it in a line over the table, such as "Cash flows by company".',
    ]);
    const told = readSheets(drawnSheet('Sheet1', sheet), [
      { sheet: 'Sheet1', use: true, kind: 'cash_flow' },
    ]);
    expect(told.rows).toHaveLength(3);
  });

  it('knows the value of today by a note under the table, which is no line of it', () => {
    const sheet = `
XIRR by company (USD) | | |
Date | Sample Alder Software | Mock Larch Aerospace | Trial Fir Components
2020-12-18 | | | -15700000
2021-03-15 | -18000000 | |
2021-07-30 | | -28000000 |
2024-06-14 | | 9450000 |
2026-09-30 | 37300000 | 61400000 | 29400000
 | | |
Last line is fair value at quarter end. | | |
`;
    const reading = readSheets(drawnSheet('Check of returns', sheet));
    expect(rowLines(reading)).toEqual([
      '4 cash_flow: date 2021-03-15 A4, company Sample Alder Software B2, amount -18000000.00 B4, currency USD',
      '5 cash_flow: date 2021-07-30 A5, company Mock Larch Aerospace C2, amount -28000000.00 C5, currency USD',
      '6 cash_flow: date 2024-06-14 A6, company Mock Larch Aerospace C2, amount 9450000.00 C6, currency USD',
      '3 cash_flow: date 2020-12-18 A3, company Trial Fir Components D2, amount -15700000.00 D3, currency USD',
      '7 mark: company Sample Alder Software B2, asOf 2026-09-30 A7, value 37300000.00 B7, currency USD',
      '7 mark: company Mock Larch Aerospace C2, asOf 2026-09-30 A7, value 61400000.00 C7, currency USD',
      '7 mark: company Trial Fir Components D2, asOf 2026-09-30 A7, value 29400000.00 D7, currency USD',
    ]);
    const { skipped, findings } = sheetOf(reading);
    expect(skipped.map(({ row, reason }) => `${row}: ${reason}`)).toEqual([
      '1: It stands over the table.',
      '7: It gives a value at a date, which is no cash flow. "Check of returns, our value" reads them.',
      '8: It is empty.',
      '9: It is a note, not a row.',
    ]);
    expect(
      findings.flatMap(({ code, message }) => (code === 'value_at_end' ? [message] : [])),
    ).toEqual([
      'Row 7, 2026-09-30, gives what each company is worth and is no money received, as the note in A9 says. "Check of returns, our value" reads them.',
    ]);
  });
});
