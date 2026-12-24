import type { BookKind } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  gridOf,
  readSheets,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * Several columns for each name (decision 0041, D51): the cost, the value and the multiple of each
 * vehicle side by side, two lists next to each other on one page, a date and an amount under each
 * deal. Every name and every figure here is made up.
 */

const I = 'Sample Beach Co-Invest I';
const II = 'Sample Beach Co-Invest II';

/** What each record says in some fields, one line for each. */
const records = (reading: BookFileReading, ...fields: string[]): string[] =>
  reading.rows.map(({ values }) => fields.map((field) => values[field] ?? '-').join(' | '));
/** The same with the cell of the sheet each of them is from. */
const cells = (reading: BookFileReading, field: string): string[] =>
  reading.rows.map(({ values, cells: from }) => `${from[field] ?? '-'} ${values[field] ?? '-'}`);
const kinds = (reading: BookFileReading): string[] => [
  ...new Set(reading.rows.map(({ kind }) => kind)),
];

/** A sheet as it is, and with every word of its first row of names merged over its columns. */
const bothWays = (drawn: BookGrid, merged: string[]): BookGrid[] => [drawn, { ...drawn, merged }];

const SCHEDULE = `
  Schedule of investments at September 30, 2026 (USD)
           | ${I} |          |       | ${II} |         |       | Total    |          |
  Company  | Cost     | FMV      | MOIC  | Cost    | FMV     | MOIC  | Cost     | FMV      | MOIC
  Trial Cedar Holdings | 9000000 | 11000000 | 1.22x | 2000000 | 2500000 | 1.25x | 11000000 | 13500000 | 1.23x
  Trial Birch Holdings | 5000000 | 6000000 | 1.20x | - | - | - | 5000000 | 6000000 | 1.20x
  Total | 14000000 | 17000000 | 1.21x | 2000000 | 2500000 | 1.25x | 16000000 | 19500000 | 1.22x
`;

describe('the cost, the value and the multiple of each vehicle', () => {
  it('are a holding for each company and vehicle', () => {
    for (const drawn of bothWays(drawnSheet('Data', SCHEDULE), ['B2:D2', 'E2:G2', 'H2:J2'])) {
      const reading = readSheets(drawn);
      expect(kinds(reading)).toEqual(['holding']);
      expect(records(reading, 'company', 'vehicle', 'cost', 'value', 'asOf')).toEqual([
        `Trial Cedar Holdings | ${I} | 9000000.00 | 11000000.00 | 2026-09-30`,
        `Trial Birch Holdings | ${I} | 5000000.00 | 6000000.00 | 2026-09-30`,
        `Trial Cedar Holdings | ${II} | 2000000.00 | 2500000.00 | 2026-09-30`,
      ]);
      expect(cells(reading, 'value')).toEqual(['C4 11000000.00', 'C5 6000000.00', 'F4 2500000.00']);
      expect(cells(reading, 'vehicle')).toEqual([`B2 ${I}`, `B2 ${I}`, `E2 ${II}`]);
      expect(cells(reading, 'company')[2]).toBe('A4 Trial Cedar Holdings');
    }
  });

  it('are said on the page for the sheet as it is', () => {
    const sheet = sheetOf(readSheets(drawnSheet('Data', SCHEDULE)));
    expect(sheet).toMatchObject({ use: true, kind: 'holding', headerRow: 3 });
    expect(columnLines(sheet)).toEqual([
      'A Company: company',
      `B ${I} Cost: cost`,
      `C ${I} FMV: value`,
      `D ${I} MOIC: statedMultiple`,
      `E ${II} Cost: cost`,
      `F ${II} FMV: value`,
      `G ${II} MOIC: statedMultiple`,
      'H Total Cost: none',
      'I Total FMV: none',
      'J Total MOIC: none',
    ]);
    expect(saidLines(sheet)).toContain(
      `note B2: It has 3 columns for each vehicle (B "${I}" and E "${II}"): each row is read once for every vehicle it has a figure under.`,
    );
    expect(saidLines(sheet)).toContain(
      'note H2: Columns H to J, "Total", are not read: they add up the columns of the vehicles.',
    );
    expect(skippedLines(sheet)).toEqual([
      '1: It stands over the table.',
      '2: It stands over the table.',
      '6: It is a total of other rows.',
    ]);
  });

  it('have their totals compared for each vehicle', () => {
    const apart = readSheets(
      drawnSheet('Data', SCHEDULE.replace('Total | 14000000', 'Total | 15000000')),
    );
    expect(apart.rows).toHaveLength(3);
    // One row holds the total of each vehicle, so each says whose it is and where it stands.
    expect(
      sheetOf(apart).totals.map(
        ({ cell, label, field, stated, added }) => `${cell} ${label} ${field}: ${stated} ${added}`,
      ),
    ).toEqual([
      `B6 Total (${I}) cost: 15000000.00 14000000.00`,
      `C6 Total (${I}) value: 17000000.00 17000000.00`,
      `E6 Total (${II}) cost: 2000000.00 2000000.00`,
      `F6 Total (${II}) value: 2500000.00 2500000.00`,
    ]);
  });

  it('say so of a row that is of none of them', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        SCHEDULE.replace(
          '  Total | 14000000',
          '  Trial Larch Holdings | 0 | 0 | - | 0 | 0 | - | 0 | 0 | -\n  Total | 14000000',
        ),
      ),
    );
    expect(reading.rows).toHaveLength(3);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '2: It stands over the table.',
      '6: It has nothing but 0 under the names.',
      '7: It is a total of other rows.',
    ]);
  });

  it('are compared with the total of each row', () => {
    const apart = readSheets(
      drawnSheet('Data', SCHEDULE.replace('1.25x | 11000000 |', '1.25x | 12500000 |')),
    );
    expect(apart.rows).toHaveLength(3);
    expect(saidLines(sheetOf(apart)).join('\n')).toContain(
      'warning H4: Column H, "Total Cost", is not the sum of the columns of the vehicles in row 4: it states 12500000 there, and they add up to 11000000. Check that no vehicle is missing.',
    );
  });

  it('are known by a word before their names too', () => {
    for (const label of ['Vehicle', 'Fund', 'Vehicle:']) {
      const reading = readSheets(
        drawnSheet(
          'Data',
          `
          ${label} | SB One | | SB Two |
          Company | Cost | FMV | Cost | FMV
          Trial Cedar Holdings | 9000000 | 11000000 | 2000000 | 2500000
          Trial Birch Holdings | 5000000 | 6000000 | 1000000 | 1500000
          `,
        ),
        [{ sheet: 'Data', use: true, fixed: { asOf: '2026-09-30' } }],
      );
      expect(records(reading, 'company', 'vehicle', 'value'), label).toEqual([
        'Trial Cedar Holdings | SB One | 11000000.00',
        'Trial Birch Holdings | SB One | 6000000.00',
        'Trial Cedar Holdings | SB Two | 2500000.00',
        'Trial Birch Holdings | SB Two | 1500000.00',
      ]);
      // "Fund" can be a sponsor's as well, so it is said, as on a list with a column of that name.
      expect(saidLines(sheetOf(reading)).join('\n').includes('Check that this is right')).toBe(
        label === 'Fund',
      );
    }
  });

  it('ask whose funds they are, and are read once somebody says it', () => {
    const grid = drawnSheet(
      'Data',
      `
      Fund | Example Ridgeline Fund VI | | Mock Alder Growth III |
      Company | Cost | FMV | Cost | FMV
      Trial Cedar Holdings | 9000000 | 11000000 | 2000000 | 2500000
      Trial Birch Holdings | 5000000 | 6000000 | 1000000 | 1500000
      `,
    );
    const open = readSheets(grid);
    expect(open.rows).toEqual([]);
    expect(saidLines(sheetOf(open))).toEqual([
      'warning B1: The names over the columns are "Example Ridgeline Fund VI" and "Mock Alder Growth III", and nothing says whether those are vehicles of ours or sponsors\' funds, so nothing on this sheet is read. If they are ours, say that the sheet holds "Holdings". If they are sponsors\' funds, say "Fund holdings", which keeps the figures as those of the whole fund.',
    ]);
    const told = (kind: BookKind) =>
      readSheets(grid, [{ sheet: 'Data', use: true, kind, fixed: { asOf: '2026-09-30' } }]);
    expect(records(told('fund_holding'), 'company', 'fund', 'value')).toEqual([
      'Trial Cedar Holdings | Example Ridgeline Fund VI | 11000000.00',
      'Trial Birch Holdings | Example Ridgeline Fund VI | 6000000.00',
      'Trial Cedar Holdings | Mock Alder Growth III | 2500000.00',
      'Trial Birch Holdings | Mock Alder Growth III | 1500000.00',
    ]);
    expect(records(told('holding'), 'company', 'vehicle', 'value')).toEqual([
      'Trial Cedar Holdings | Example Ridgeline Fund VI | 11000000.00',
      'Trial Birch Holdings | Example Ridgeline Fund VI | 6000000.00',
      'Trial Cedar Holdings | Mock Alder Growth III | 2500000.00',
      'Trial Birch Holdings | Mock Alder Growth III | 1500000.00',
    ]);
  });

  it('are read where only another sheet of the file, or the title, says whose the names are', () => {
    const table = `
      | SB One |          | SB Two |
      Company | Cost | FMV | Cost | FMV
      Trial Cedar Holdings | 9000000 | 11000000 | 2000000 | 2500000
      Trial Birch Holdings | 5000000 | 6000000 | 1000000 | 1500000
    `;
    const vehicles = gridOf('Vehicles', [
      ['Vehicle', 'Type'],
      ['SB One', 'SMA'],
      ['SB Two', 'SMA'],
    ]);
    const listed = readSheets([drawnSheet('Data', table), vehicles]);
    const titled = readSheets(
      drawnSheet('Data', `\n  Holdings by vehicle, September 30, 2026${table}`),
    );
    for (const reading of [listed, titled]) {
      const holdings = reading.rows.filter(({ kind }) => kind === 'holding');
      expect(holdings.map(({ values }) => `${values.vehicle ?? ''} ${values.cost ?? ''}`)).toEqual([
        'SB One 9000000.00',
        'SB One 5000000.00',
        'SB Two 2000000.00',
        'SB Two 1000000.00',
      ]);
    }
    // Nothing says it: the sheet is left out, as before.
    const open = readSheets(drawnSheet('Data', table));
    expect(open.rows).toEqual([]);
    expect(saidLines(sheetOf(open)).join(' ')).toContain('nothing says whose names they are');
  });

  it('can have another figure under one of the names, and a column of the row beside them', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Holdings at September 30, 2026
        | | ${I} | | | ${II} |
        Company | Sector | Commitment | Cost | FMV | Cost | FMV
        Trial Cedar Holdings | Software | 10000000 | 9000000 | 11000000 | 2000000 | 2500000
        Trial Birch Holdings | Industrials | 6000000 | 5000000 | 6000000 | 1000000 | 1500000
        `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'committed', 'cost', 'value')).toEqual([
      `Trial Cedar Holdings | ${I} | 10000000.00 | 9000000.00 | 11000000.00`,
      `Trial Birch Holdings | ${I} | 6000000.00 | 5000000.00 | 6000000.00`,
      `Trial Cedar Holdings | ${II} | - | 2000000.00 | 2500000.00`,
      `Trial Birch Holdings | ${II} | - | 1000000.00 | 1500000.00`,
    ]);
    expect(columnLines(sheetOf(reading))).toContain('B Sector: sector');
  });

  it('stay unread where nothing says what the names are of', () => {
    for (const [one, two] of [
      ['Equity', 'Shareholder loan'],
      ['Buyout', 'Growth'],
      ['Alpha', 'Beta'],
    ] as const) {
      const reading = readSheets(
        drawnSheet(
          'Data',
          `
          | ${one} | | ${two} |
          Company | Cost | FMV | Cost | FMV
          Trial Cedar Holdings | 9000000 | 11000000 | 2000000 | 2500000
          `,
        ),
      );
      expect(reading.rows, one).toEqual([]);
      expect(sheetOf(reading), one).toMatchObject({ use: false });
    }
  });

  it.each([
    ['EV/EBITDA', ''],
    ['Exit EV/EBITDA', 'Exit EV/EBITDA'],
  ])('are nobody over multiples, and the case that was approved is read', (first, second) => {
    const now = (multiple: string): string => (second === '' ? '' : `${multiple} |`);
    const reading = readSheets(
      drawnSheet(
        'Underwriting',
        `
        Underwriting against actual
                |            | Case approved by the committee | | | | Where we are now | | ${now('')}
        Company | Case date  | Exit | ${first} | MOIC | IRR | Exit expected | ${now(second)} MOIC | IRR | Gap
        Trial Cedar Holdings | 2021-02-24 | 2026-03-31 | 13.0x | 2.4x | 19.5% | 2027-06-30 | ${now('12.0x')} 2.1x | 14.0% | -0.3x
        Trial Birch Holdings | 2021-10-13 | 2026-12-31 | 11.0x | 2.2x | 17.0% | 2026-12-31 | ${now('11.5x')} 2.3x | 18.0% | 0.1x
        `,
      ),
    );
    expect(records(reading, 'company', 'plannedExit', 'exitMultiple', 'moic', 'irr')).toEqual([
      'Trial Cedar Holdings | 2026-03-31 | 13 | 2.4 | 0.195',
      'Trial Birch Holdings | 2026-12-31 | 11 | 2.2 | 0.17',
    ]);
  });

  it('say so where a name among them is none', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Holdings at September 30, 2026
        | ${I} | | ${II} | | Unallocated |
        Company | Cost | FMV | Cost | FMV | Cost | FMV
        Trial Cedar Holdings | 9000000 | 11000000 | 2000000 | 2500000 | 700000 | 800000
        Trial Birch Holdings | 5000000 | 6000000 | 1000000 | 1500000 | - | -
        `,
      ),
    );
    expect(reading.rows).toHaveLength(4);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'warning F2: Columns F and G, "Unallocated", are not read: that is the name of no vehicle. They hold 2 cells.',
    );
  });

  it('are taken as a person says, one figure for every name or one column alone', () => {
    const drawn = drawnSheet('Data', SCHEDULE);
    const own = { sheet: 'Data', use: true } as const;
    const all = readSheets(drawn, [{ ...own, columns: { E: 'paidIn' } }]);
    expect(records(all, 'vehicle', 'paidIn', 'cost')).toEqual([
      `${I} | 9000000.00 | -`,
      `${I} | 5000000.00 | -`,
      `${II} | 2000000.00 | -`,
    ]);
    const alone = readSheets(drawn, [{ ...own, columns: { F: null } }]);
    expect(records(alone, 'vehicle', 'cost', 'value')).toEqual([
      `${I} | 9000000.00 | 11000000.00`,
      `${I} | 5000000.00 | 6000000.00`,
      `${II} | 2000000.00 | -`,
    ]);
    expect(columnLines(sheetOf(alone))).toContain(`F ${II} FMV: none`);
    const row = readSheets(drawn, [{ ...own, leaveOut: [5] }]);
    expect(records(row, 'company')).toEqual(['Trial Cedar Holdings', 'Trial Cedar Holdings']);
  });
});

describe('a figure over the names', () => {
  it('is of every name under it', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Schedule of investments at September 30, 2026
        | Cost | | | Fair value | |
        Company | ${I} | ${II} | Total | ${I} | ${II} | Total
        Trial Cedar Holdings | 9000000 | 2000000 | 11000000 | 11000000 | 2500000 | 13500000
        Trial Birch Holdings | 5000000 | - | 5000000 | 6000000 | - | 6000000
        Total | 14000000 | 2000000 | 16000000 | 17000000 | 2500000 | 19500000
        `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'cost', 'value')).toEqual([
      `Trial Cedar Holdings | ${I} | 9000000.00 | 11000000.00`,
      `Trial Birch Holdings | ${I} | 5000000.00 | 6000000.00`,
      `Trial Cedar Holdings | ${II} | 2000000.00 | 2500000.00`,
    ]);
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Company: company',
      `B Cost ${I}: cost`,
      `C Cost ${II}: cost`,
      'D Cost Total: none',
      `E Fair value ${I}: value`,
      `F Fair value ${II}: value`,
      'G Fair value Total: none',
    ]);
  });
});

describe('quarter ends over or under the names', () => {
  const NAMED = `
    | ${I} | | ${II} |
    Company | 30 Jun 2026 | 30 Sep 2026 | 30 Jun 2026 | 30 Sep 2026
    Trial Cedar Holdings | 10500000 | 11000000 | 4200000 | 4500000
    Trial Birch Holdings | 8000000 | 8500000 | 3000000 | 3300000
  `;
  const DATED = `
    | 30 Jun 2026 | | 30 Sep 2026 |
    Company | ${I} | ${II} | ${I} | ${II}
    Trial Cedar Holdings | 10500000 | 4200000 | 11000000 | 4500000
    Trial Birch Holdings | 8000000 | 3000000 | 8500000 | 3300000
  `;
  it('give a value for each company, vehicle and day', () => {
    for (const table of [NAMED, DATED]) {
      const reading = readSheets(drawnSheet('Data', `\n  Fair value by vehicle (USD)${table}`));
      expect(kinds(reading), table).toEqual(['mark']);
      expect(records(reading, 'vehicle', 'company', 'asOf', 'value').sort(), table).toEqual(
        [
          `${I} | Trial Cedar Holdings | 2026-06-30 | 10500000.00`,
          `${I} | Trial Cedar Holdings | 2026-09-30 | 11000000.00`,
          `${I} | Trial Birch Holdings | 2026-06-30 | 8000000.00`,
          `${I} | Trial Birch Holdings | 2026-09-30 | 8500000.00`,
          `${II} | Trial Cedar Holdings | 2026-06-30 | 4200000.00`,
          `${II} | Trial Cedar Holdings | 2026-09-30 | 4500000.00`,
          `${II} | Trial Birch Holdings | 2026-06-30 | 3000000.00`,
          `${II} | Trial Birch Holdings | 2026-09-30 | 3300000.00`,
        ].sort(),
      );
      // Each of them is from the cell it is written in.
      expect(new Set(cells(reading, 'asOf')), table).toEqual(
        new Set(
          table === NAMED ? ['B3 2026-06-30', 'C3 2026-09-30'] : ['B2 2026-06-30', 'D2 2026-09-30'],
        ),
      );
      expect(new Set(cells(reading, 'vehicle')), table).toEqual(
        new Set(table === NAMED ? [`B2 ${I}`, `D2 ${II}`] : [`B3 ${I}`, `C3 ${II}`]),
      );
    }
  });

  it('can stand between a name and its figures', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        | ${I} | | | | ${II} | | |
        | 30 Jun 2026 | | 30 Sep 2026 | | 30 Jun 2026 | | 30 Sep 2026 |
        Company | Cost | FMV | Cost | FMV | Cost | FMV | Cost | FMV
        Trial Cedar Holdings | 9000000 | 11000000 | 9100000 | 12000000 | 2000000 | 2500000 | 2100000 | 2600000
        `,
      ),
    );
    expect(kinds(reading)).toEqual(['holding']);
    expect(records(reading, 'vehicle', 'asOf', 'cost', 'value').sort()).toEqual([
      `${I} | 2026-06-30 | 9000000.00 | 11000000.00`,
      `${I} | 2026-09-30 | 9100000.00 | 12000000.00`,
      `${II} | 2026-06-30 | 2000000.00 | 2500000.00`,
      `${II} | 2026-09-30 | 2100000.00 | 2600000.00`,
    ]);
  });
});

describe('two lists side by side', () => {
  const FIRST = 'Sample Harbor Fund of Funds IV';
  const SECOND = 'Sample Harbor Fund of Funds V';
  const LISTS_BESIDE = `
    Fund commitments ($m)
    ${FIRST} | | | ${SECOND} | |
    Fund | Commitment | Date | Fund | Commitment | Date
    Example Ridgeline Fund VI | 20.0 | 2018-03-15 | Sample Ironwood Fund VI | 22.5 | 2023-05-10
    Trial Northgate Buyout IV | 15.0 | 2019-06-28 | Example Harrow Street IX | 25.0 | 2024-02-01
    Total | 35.0 | | Mock Alder Growth III | 10.0 | 2024-09-30
    | | | Total | 57.5 |
  `;
  it('are of the vehicle over each of them', () => {
    for (const drawn of bothWays(drawnSheet('Data', LISTS_BESIDE), ['A2:C2', 'D2:F2'])) {
      const reading = readSheets(drawn);
      expect(records(reading, 'vehicle', 'fund', 'committed', 'commitmentDate')).toEqual([
        `${FIRST} | Example Ridgeline Fund VI | 20000000.00 | 2018-03-15`,
        `${FIRST} | Trial Northgate Buyout IV | 15000000.00 | 2019-06-28`,
        `${SECOND} | Sample Ironwood Fund VI | 22500000.00 | 2023-05-10`,
        `${SECOND} | Example Harrow Street IX | 25000000.00 | 2024-02-01`,
        `${SECOND} | Mock Alder Growth III | 10000000.00 | 2024-09-30`,
      ]);
      expect(cells(reading, 'fund')[2]).toBe('D4 Sample Ironwood Fund VI');
      // A row with the total of one list and a line of the other is read, and is not left out.
      expect(skippedLines(sheetOf(reading))).toEqual([
        '1: It stands over the table.',
        '2: It stands over the table.',
        '7: It is a total of other rows.',
      ]);
      const totals = sheetOf(reading).totals ?? [];
      expect(totals.map(({ row, agrees }) => `${row} ${String(agrees)}`)).toEqual([
        '6 true',
        '7 true',
      ]);
    }
  });
});

describe('a date and an amount under each deal', () => {
  const PAIRS = `
    XIRR by deal, Sample Beach Co-Invest II
    USD
    Trial Cedar Holdings | | | Trial Larkspur Software | | | Demo Foundry Group |
    Date | Amount | | Date | Amount | | Date | Amount
    2022-04-14 | -18500000 | | 2022-11-03 | -12000000 | | 2023-09-18 | -15250000
    2023-06-30 | 925000 | | 2024-02-09 | -2500000 | | 2024-08-22 | 3050000
    2025-03-28 | 3400000 | | 2026-09-30 | 21450000 | | 2026-09-30 | 16900000
    2026-09-30 | 29800000 | | | | | |
    | | | | | | |
    IRR | 15.7% | | IRR | 11.2% | | IRR | 10.5%
    MOIC | 1.84x | | MOIC | 1.48x | | MOIC | 1.31x
  `;
  it('are its cash flows, and what it is worth today is a value of that day', () => {
    for (const drawn of bothWays(drawnSheet('Deals', PAIRS), ['A3:B3', 'D3:E3', 'G3:H3'])) {
      const reading = readSheets(drawn);
      expect(kinds(reading)).toEqual(['cash_flow', 'mark']);
      const { rows } = reading;
      const payments = { ...reading, rows: rows.filter(({ kind }) => kind === 'cash_flow') };
      expect(records(payments, 'company', 'date', 'amount', 'vehicle')).toEqual([
        `Trial Cedar Holdings | 2022-04-14 | -18500000.00 | ${II}`,
        `Trial Cedar Holdings | 2023-06-30 | 925000.00 | ${II}`,
        `Trial Cedar Holdings | 2025-03-28 | 3400000.00 | ${II}`,
        `Trial Larkspur Software | 2022-11-03 | -12000000.00 | ${II}`,
        `Trial Larkspur Software | 2024-02-09 | -2500000.00 | ${II}`,
        `Demo Foundry Group | 2023-09-18 | -15250000.00 | ${II}`,
        `Demo Foundry Group | 2024-08-22 | 3050000.00 | ${II}`,
      ]);
      const values = { ...reading, rows: rows.filter(({ kind }) => kind === 'mark') };
      expect(records(values, 'company', 'asOf', 'value', 'vehicle')).toEqual([
        `Trial Cedar Holdings | 2026-09-30 | 29800000.00 | ${II}`,
        `Trial Larkspur Software | 2026-09-30 | 21450000.00 | ${II}`,
        `Demo Foundry Group | 2026-09-30 | 16900000.00 | ${II}`,
      ]);
      expect(cells(values, 'value')).toEqual([
        'B8 29800000.00',
        'E7 21450000.00',
        'H7 16900000.00',
      ]);
      expect(cells(reading, 'date')[3]).toBe('D5 2022-11-03');
      expect(saidLines(sheetOf(reading)).join('\n')).toMatch(/2026-09-30.*worth/);
      expect(skippedLines(sheetOf(reading)).slice(3)).toEqual([
        '8: It gives a value at a date, which is no cash flow. "Deals, our value" reads it.',
        '9: It is empty.',
        '10: It is worked out from other rows.',
        '11: It is worked out from other rows.',
      ]);
    }
  });
});

describe('columns of the row beside those of each vehicle', () => {
  const CALLS = `
    Capital calls 2026 by vehicle, USD
    | | | | Sample Beach Fund of Funds II | | | Sample Beach Fund of Funds III | |
    Fund | Call no. | Notice date | Due date | Investments | Fees | Total | Investments | Fees | Total
    Example Ridgeline Fund VI | 11 | 2026-02-02 | 2026-02-16 | 1100000 | 125000 | 1225000 | 2200000 | 250000 | 2450000
    Example Ridgeline Fund VI | 12 | 2026-05-04 | 2026-05-18 | 900000 | 0 | 900000 | 1800000 | 0 | 1800000
    Mock Alder Growth III | 4 | 2026-06-08 | 2026-06-22 | 500000 | 40000 | 540000 | 1000000 | 80000 | 1080000
    Total | | | | 2500000 | 165000 | 2665000 | 5000000 | 330000 | 5330000
  `;
  it('are of every notice, and a total within a vehicle is its amount', () => {
    const reading = readSheets(drawnSheet('Calls', CALLS));
    expect(kinds(reading)).toEqual(['notice']);
    expect(records(reading, 'vehicle', 'fund', 'amount', 'dueDate')).toEqual([
      'Sample Beach Fund of Funds II | Example Ridgeline Fund VI | 1225000.00 | 2026-02-16',
      'Sample Beach Fund of Funds II | Example Ridgeline Fund VI | 900000.00 | 2026-05-18',
      'Sample Beach Fund of Funds II | Mock Alder Growth III | 540000.00 | 2026-06-22',
      'Sample Beach Fund of Funds III | Example Ridgeline Fund VI | 2450000.00 | 2026-02-16',
      'Sample Beach Fund of Funds III | Example Ridgeline Fund VI | 1800000.00 | 2026-05-18',
      'Sample Beach Fund of Funds III | Mock Alder Growth III | 1080000.00 | 2026-06-22',
    ]);
    // "Investments" holds amounts here, and names nothing the rows are of.
    expect(saidLines(sheetOf(reading))[0]).toBe(
      'note E2: It has 3 columns for each vehicle (E "Sample Beach Fund of Funds II" and H "Sample Beach Fund of Funds III"): each row is read once for every vehicle it has a figure under.',
    );
  });
});

describe('what each client has in each vehicle', () => {
  it('is a commitment for each of them', () => {
    const reading = readSheets(
      drawnSheet(
        'Clients',
        `
        Client commitments by vehicle, US$ millions
        | ${I} | | ${II} |
        Client | Commitment | Date | Commitment | Date
        Sample Teachers Pension Plan | 50.0 | 2021-03-31 | 75.0 | 2024-06-30
        Trial Mutual Life Insurance | 40.0 | 2021-03-31 | - |
        Total | 90.0 | | 75.0 |
        `,
      ),
    );
    expect(kinds(reading)).toEqual(['client_commitment']);
    expect(records(reading, 'client', 'vehicle', 'committed', 'commitmentDate')).toEqual([
      `Sample Teachers Pension Plan | ${I} | 50000000.00 | 2021-03-31`,
      `Trial Mutual Life Insurance | ${I} | 40000000.00 | 2021-03-31`,
      `Sample Teachers Pension Plan | ${II} | 75000000.00 | 2024-06-30`,
    ]);
  });
});

describe('a table with several columns under each name', () => {
  /** What stands over the names, over what the rows are and over the figures. */
  interface Laid {
    label: string;
    down: string;
    names: string[];
    heads: string[];
    rows: string[][];
  }
  /** The same rows with the names in a column of their own, as a list has them. */
  const asList = ({ label, down, names, heads, rows }: Laid): string[][] => [
    [down, label, ...heads],
    ...names.flatMap((name, i) =>
      rows.map(([of = '', ...figures]) => [
        of,
        name,
        ...figures.slice(i * heads.length, (i + 1) * heads.length),
      ]),
    ),
  ];
  const asGroups = ({ label, down, names, heads, rows }: Laid): string[][] => [
    [label, ...names.flatMap((name) => [name, ...heads.slice(1).map(() => '')])],
    [down, ...names.flatMap(() => heads)],
    ...rows,
  ];
  const FIGURES = [
    ['9000000', '11000000', '2000000', '2500000'],
    ['5000000', '6000000', '1000000', '1500000'],
    ['4000000', '4000000', '3000000', '2000000'],
  ];
  const rowsOf = (names: readonly string[]): string[][] =>
    names.map((name, i) => [name, ...(FIGURES[i] ?? [])]);
  const COMPANIES = ['Trial Cedar Holdings', 'Trial Birch Holdings', 'Trial Larch Holdings'];
  const FUNDS = ['Trial Northgate Buyout IV', 'Sample Ironwood Fund VI', 'Example Harrow Fund IX'];
  const OURS = [
    'Sample Beach Fund of Funds II',
    'Sample Beach Fund of Funds III',
    'Sample Beach CV I',
  ];
  const THEIRS = ['Example Ridgeline Fund VI', 'Mock Alder Growth III'];

  /** Checks that a table says what the list says that has the names in a column. */
  const expectSame = (laid: Laid, isRead = false): void => {
    const what = `${laid.label} over ${laid.down}: ${laid.names.join(', ')}: ${laid.heads.join(', ')}`;
    const read = (rows: string[][]): string[] =>
      readSheets(gridOf('Data', rows)).rows.map(({ kind, values }) =>
        [kind, ...Object.entries(values).map((entry) => entry.join(' '))].sort().join(' | '),
      );
    const [list, groups] = [read(asList(laid)), read(asGroups(laid))];
    expect([what, ...groups]).toEqual([what, ...list]);
    if (isRead) expect([what, list.length]).toEqual([what, laid.names.length * laid.rows.length]);
  };

  // Each table is read twice, so the tables are dealt out: one test over all of them takes too long.
  it.each(
    ['Vehicle', 'Fund', 'Investor', 'Held by'].flatMap((label) =>
      ['Company', 'Deal', 'Investment'].map((down) => ({ label, down })),
    ),
  )('says what the list says that has the names in a column: $label over $down', (words) => {
    for (const names of [
      [I, II],
      ['SB One', 'SB Two'],
      THEIRS,
      ['Example Ridgeline Fund VI', 'Example Ridgeline Fund VII'],
    ])
      for (const heads of [
        ['Cost', 'FMV'],
        ['Invested', 'Value'],
      ])
        expectSame({ ...words, names, heads, rows: rowsOf(COMPANIES) });
  });

  describe.each(['Called', 'NAV'])('of the funds each vehicle is in, with what is %s', (figure) => {
    const heads = ['Commitment', figure];

    it.each(['Vehicle', 'Fund', 'Investor'])('says so where %s stands across', (label) => {
      for (const down of ['Fund', 'Fund name', 'Investment'])
        expectSame({ label, down, names: [I, II], heads, rows: rowsOf(FUNDS) }, true);
    });

    it.each(['Fund', 'Fund name', 'Underlying fund'])(
      'says so where %s stands across and the vehicles down',
      (label) => {
        for (const down of ['Vehicle', 'Fund'])
          expectSame({ label, down, names: THEIRS, heads, rows: rowsOf(OURS) }, true);
      },
    );
  });
});

describe('rows with several columns under each name that are not on record', () => {
  const PLANNED = 'and what is planned or expected is not on record.';

  it('are left out under every name where a column of the row says so', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Schedule of investments at September 30, 2026 (USD)
         | | ${I} | | ${II} |
        Company | Status | Cost | FMV | Cost | FMV
        Trial Cedar Holdings | Closed | 9000000 | 9500000 | 5000000 | 5500000
        Trial Birch Holdings | Declined | 2000000 | 2000000 | 1000000 | 1000000
        Demo Quarry Supplies | Planned | 4000000 | 4000000 | 1000000 | 1000000
        `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'cost', 'value')).toEqual([
      `Trial Cedar Holdings | ${I} | 9000000.00 | 9500000.00`,
      `Trial Cedar Holdings | ${II} | 5000000.00 | 5500000.00`,
    ]);
    expect(skippedLines(sheetOf(reading)).slice(2)).toEqual([
      '5: Its status is "Declined".',
      `6: Column B, "Status", says "Planned", ${PLANNED}`,
    ]);
    expect(
      saidLines(sheetOf(reading)).filter((line) => line.includes('Column B, "Status"')),
    ).toHaveLength(1);
  });

  it('are left out under the one name whose own column says so', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Commitments at September 30, 2026 (USD)
         | ${I} | | ${II} |
        Company | Commitment | Status | Commitment | Status
        Trial Cedar Holdings | 9000000 | Closed | 5000000 | Closed
        Trial Birch Holdings | 2000000 | Closed | 1000000 | Declined
        Demo Quarry Supplies | 4000000 | Planned | 3000000 | Closed
        `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'committed')).toEqual([
      `Trial Cedar Holdings | ${I} | 9000000.00`,
      `Trial Birch Holdings | ${I} | 2000000.00`,
      `Trial Cedar Holdings | ${II} | 5000000.00`,
      `Demo Quarry Supplies | ${II} | 3000000.00`,
    ]);
    // What is left out of a row that is read under another name is said too.
    expect(skippedLines(sheetOf(reading)).slice(2)).toEqual([
      '5: Its status is "Declined".',
      `6: Column C, "Status", says "Planned", ${PLANNED}`,
    ]);
  });
});
