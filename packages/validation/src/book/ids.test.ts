import { describe, expect, it } from 'vitest';
import {
  codesOf,
  gridOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';

/* Workbooks kept like a database: a record is listed once, and its ID stands for it elsewhere. */

const VEHICLES = gridOf('Vehicles', [
  ['Vehicle Code', 'Name', 'Vintage'],
  ['101', 'Sample Beach Co-Invest I', '2022'],
  ['102', 'Sample Beach Co-Invest II', '2024'],
]);
const COMPANIES = gridOf('Companies', [
  ['ID', 'Company', 'Sector'],
  ['C-1', 'Trial Cedar Holdings', 'Software'],
  ['C-2', 'Trial Oak Group', 'Healthcare'],
]);
const positions = (headings: string[], ...rows: string[][]) =>
  gridOf('Positions', [[...headings, 'As of', 'Cost', 'Fair Value'], ...rows]);

describe('IDs that stand for names', () => {
  it('are read as the names the sheets that list them give, numbers too', () => {
    const reading = readSheets([
      positions(
        ['Entity ID', 'Company Code'],
        ['101', 'C-1', '2026-09-30', '10000000', '15000000'],
        ['102', 'c-2', '2026-09-30', '20000000', '18000000'],
      ),
      VEHICLES,
      COMPANIES,
    ]);
    expect(rowLines(reading, 'Positions')).toEqual([
      '2 holding: vehicle Sample Beach Co-Invest I A2, company Trial Cedar Holdings B2, asOf 2026-09-30 C2, cost 10000000.00 D2, value 15000000.00 E2, currency USD',
      '3 holding: vehicle Sample Beach Co-Invest II A3, company Trial Oak Group B3, asOf 2026-09-30 C3, cost 20000000.00 D3, value 18000000.00 E3, currency USD',
    ]);
    expect(sheetOf(reading, 'Positions').confidence).toBe('sure');
    expect(saidLines(sheetOf(reading, 'Positions')).slice(0, 2)).toEqual([
      'note A1: Column A, "Entity ID", holds IDs, and each is read as the name the file gives it.',
      'note B1: Column B, "Company Code", holds IDs, and each is read as the name the file gives it.',
    ]);
  });

  it('are read so under a plain heading too, when most of its cells are IDs', () => {
    const reading = readSheets([
      positions(
        ['Vehicle', 'Company'],
        ['101', 'Trial Cedar Holdings', '2026-09-30', '10000000', '15000000'],
        ['Sample Beach Co-Invest II', 'Trial Oak Group', '2026-09-30', '20000000', '18000000'],
        ['102', 'Trial Elm Foods', '2026-09-30', '5000000', '5500000'],
      ),
      VEHICLES,
    ]);
    expect(
      reading.rows.filter(({ sheet }) => sheet === 'Positions').map(({ values }) => values.vehicle),
    ).toEqual([
      'Sample Beach Co-Invest I',
      'Sample Beach Co-Invest II',
      'Sample Beach Co-Invest II',
    ]);
  });

  it('beside the names they stand for are left out, and teach the rest of the file', () => {
    const reading = readSheets([
      positions(
        ['Fund ID', 'Fund', 'Company'],
        [
          'F1',
          'Sample Beach Co-Invest I',
          'Trial Cedar Holdings',
          '2026-09-30',
          '10000000',
          '15000000',
        ],
      ),
      gridOf('Capital Calls', [
        ['Fund ID', 'Company', 'Issue Date', 'Due Date', 'Amount'],
        ['F1', 'Trial Cedar Holdings', '2026-11-01', '2026-11-15', '500000'],
      ]),
    ]);
    expect(saidLines(sheetOf(reading, 'Positions'))).toContain(
      'note A1: Column A, "Fund ID", is not read: it is the ID of the vehicle that column B names.',
    );
    expect(rowLines(reading, 'Capital Calls')).toEqual([
      '2 notice: vehicle Sample Beach Co-Invest I A2, company Trial Cedar Holdings B2, issueDate 2026-11-01 C2, dueDate 2026-11-15 D2, amount 500000.00 E2, noticeType notice_type.capital_call, currency USD',
    ]);
  });

  it('no sheet explains are not made into names: the name is asked for instead', () => {
    const reading = readSheets(
      positions(
        ['Vehicle ID', 'Company'],
        ['V1', 'Trial Cedar Holdings', '2026-09-30', '10000000', '15000000'],
        ['V1', 'Trial Oak Group', '2026-09-30', '20000000', '18000000'],
      ),
    );
    const sheet = sheetOf(reading);
    expect(sheet.needs).toEqual([
      { field: 'vehicle', label: 'Vehicle', reason: 'No column and no title gives the vehicle.' },
    ]);
    expect(saidLines(sheet)).toContain(
      'warning A1: Column A, "Vehicle ID", is not read: it holds IDs, and no sheet of this file says which vehicle each one is. It holds 2 cells.',
    );
    expect(codesOf(reading)).toEqual([
      'column_unknown',
      'currency_assumed',
      '2 missing',
      '3 missing',
    ]);
  });

  it('one row uses and no sheet lists leave a gap on that row, which says so', () => {
    const reading = readSheets([
      positions(
        ['Vehicle Code', 'Company'],
        ['101', 'Trial Cedar Holdings', '2026-09-30', '10000000', '15000000'],
        ['109', 'Trial Oak Group', '2026-09-30', '20000000', '18000000'],
        ['Sample Beach Co-Invest II', 'Trial Elm Foods', '2026-09-30', '5000000', '5500000'],
      ),
      VEHICLES,
    ]);
    const [first, second, third] = reading.rows;
    expect([first, second, third].map((row) => row?.values.vehicle)).toEqual([
      'Sample Beach Co-Invest I',
      null,
      'Sample Beach Co-Invest II',
    ]);
    expect(second === undefined ? [] : saidLines(second)).toEqual([
      'error A3: No sheet of this file says which vehicle the ID "109" is.',
    ]);
  });

  it('two sheets give to different names stand for neither', () => {
    const reading = readSheets([
      positions(
        ['Vehicle Code', 'Company'],
        ['101', 'Trial Cedar Holdings', '2026-09-30', '10000000', '15000000'],
      ),
      VEHICLES,
      gridOf('Old vehicles', [
        ['Vehicle Code', 'Vehicle', 'Vintage'],
        ['101', 'Sample Beach Growth I', '2015'],
      ]),
    ]);
    expect(reading.rows[0]?.values.vehicle).toBeUndefined();
    expect(sheetOf(reading, 'Positions').needs.map(({ field }) => field)).toEqual(['vehicle']);
  });

  it('of a column the person named are read as names as well', () => {
    const grids = [
      positions(
        ['Unit', 'Company'],
        ['101', 'Trial Cedar Holdings', '2026-09-30', '10000000', '15000000'],
      ),
      VEHICLES,
    ];
    const reading = readSheets(grids, [
      { sheet: 'Positions', use: true, columns: { A: 'vehicle' } },
    ]);
    expect(reading.rows[0]?.values.vehicle).toBe('Sample Beach Co-Invest I');
  });

  it('of a commitment give the vehicle, the fund and the client it is between', () => {
    const reading = readSheets([
      gridOf('Commitments', [
        ['Commitment ID', 'Vehicle Code', 'Fund', 'Commitment'],
        ['K1', '101', 'Example Growth Partners III', '25000000'],
      ]),
      gridOf('Cash flows', [
        ['Commitment ID', 'Date', 'Type', 'Amount'],
        ['K1', '2026-03-31', 'Capital Call', '5000000'],
      ]),
      VEHICLES,
    ]);
    expect(rowLines(reading, 'Cash flows')).toEqual([
      '2 cash_flow: fund Example Growth Partners III A2, date 2026-03-31 B2, flowType flow_type.contribution C2, amount 5000000.00 D2, vehicle Sample Beach Co-Invest I A2, currency USD',
    ]);
  });
});

describe('a sheet with more about the investments another sheet has the figures of', () => {
  const DETAILS = gridOf('Deal Facts', [
    ['Company', 'Vehicle', 'Deal Type', 'Entry Date', 'Sector', 'Sponsor'],
    [
      'Trial Cedar Holdings',
      'Sample Beach Co-Invest I',
      'Co-Invest',
      '2022-03-31',
      'Software',
      'Example Growth Partners',
    ],
    [
      'Trial Oak Group',
      'Sample Beach Co-Invest I',
      'Co-Invest',
      '2023-01-15',
      'Healthcare',
      'Example Harbor Capital',
    ],
    [
      'Trial Fir Labs',
      'Sample Beach Co-Invest I',
      'Co-Invest',
      '2024-01-15',
      'Healthcare',
      'Example Harbor Capital',
    ],
  ]);
  const figures = gridOf('Positions', [
    ['Company', 'Vehicle', 'Sector', 'As of', 'Cost', 'Fair Value'],
    ['Trial Cedar Holdings', 'Sample Beach Co-Invest I', '', '2026-09-30', '10000000', '15000000'],
    [
      'Trial Oak Group',
      'Sample Beach Co-Invest I',
      'Consumer',
      '2026-09-30',
      '20000000',
      '18000000',
    ],
  ]);

  it('fills the gaps of their rows, and says where the two disagree', () => {
    const reading = readSheets([figures, DETAILS]);
    expect(rowLines(reading)).toEqual([
      '2 holding: company Trial Cedar Holdings A2, vehicle Sample Beach Co-Invest I B2, sector sector.software Deal Facts!E2, asOf 2026-09-30 D2, cost 10000000.00 E2, value 15000000.00 F2, dealType deal_type.co_invest_equity Deal Facts!C2, entryDate 2022-03-31 Deal Facts!D2, sponsor Example Growth Partners Deal Facts!F2, currency USD',
      '3 holding: company Trial Oak Group A3, vehicle Sample Beach Co-Invest I B3, sector sector.consumer C3, asOf 2026-09-30 D3, cost 20000000.00 E3, value 18000000.00 F3, dealType deal_type.co_invest_equity Deal Facts!C3, entryDate 2023-01-15 Deal Facts!D3, sponsor Example Harbor Capital Deal Facts!F3, currency USD',
    ]);
    const [, oak] = reading.rows;
    expect(oak === undefined ? [] : saidLines(oak)).toEqual([
      'warning C3: The sheet "Deal Facts" gives another sector for this investment in E3. The one on this row is kept.',
    ]);
  });

  it('lists the investments no other sheet has figures for', () => {
    const facts = sheetOf(readSheets([figures, DETAILS]), 'Deal Facts');
    expect(facts).toMatchObject({ use: true, kind: 'holding', confidence: 'sure', rowCount: 2 });
    expect(skippedLines(facts)).toEqual([
      '4: No sheet of this file gives figures for this investment.',
    ]);
    expect(facts.needs).toEqual([]);
  });

  it('is left out when no sheet has the figures, and says what to do', () => {
    const reading = readSheets(DETAILS);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, confidence: 'sure' });
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: It says more about investments and gives no cost, value or commitment for them, so nothing on it is read. Put the schedule with those figures in the same file, and the two are read together.',
    ]);
  });

  it('gives what the figures lack, so it is not asked', () => {
    const reading = readSheets([
      gridOf('Positions', [
        ['Company', 'As of', 'Cost', 'Fair Value'],
        ['Trial Cedar Holdings', '2026-09-30', '10000000', '15000000'],
        ['Trial Oak Group', '2026-09-30', '20000000', '18000000'],
      ]),
      DETAILS,
    ]);
    expect(sheetOf(reading, 'Positions').needs).toEqual([]);
    expect(reading.rows.map(({ values }) => values.vehicle)).toEqual([
      'Sample Beach Co-Invest I',
      'Sample Beach Co-Invest I',
    ]);
  });

  it('leaves alone a company held twice that it does not tell apart', () => {
    const reading = readSheets([
      gridOf('Positions', [
        ['Company', 'As of', 'Cost', 'Fair Value'],
        ['Trial Cedar Holdings', '2026-09-30', '10000000', '15000000'],
      ]),
      gridOf('Deal Facts', [
        ['Company', 'Vehicle', 'Entry Date', 'Sponsor'],
        [
          'Trial Cedar Holdings',
          'Sample Beach Co-Invest I',
          '2022-03-31',
          'Example Growth Partners',
        ],
        [
          'Trial Cedar Holdings',
          'Sample Beach Co-Invest II',
          '2024-03-31',
          'Example Growth Partners',
        ],
      ]),
    ]);
    expect(sheetOf(reading, 'Positions').needs.map(({ field }) => field)).toEqual(['vehicle']);
    expect(reading.rows[0]?.values.sponsor).toBeUndefined();
  });

  it('can be left out by the person', () => {
    const reading = readSheets([figures, DETAILS], [{ sheet: 'Deal Facts', use: false }]);
    expect(sheetOf(reading, 'Deal Facts').use).toBe(false);
    expect(reading.rows[0]?.values.sponsor).toBeUndefined();
  });
});
