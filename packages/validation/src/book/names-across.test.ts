import type { BookKind } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Whose the names across a table are, by what its rows are (decision 0041, D51): clients beside our
 * vehicles, vehicles beside companies, funds or clients, and names that only a person can tell.
 * Every name and every figure here is made up.
 */

const I = 'Sample Beach Co-Invest I';
const II = 'Sample Beach Co-Invest II';
const CEDAR = 'Trial Cedar Holdings';
const BIRCH = 'Mock Birch Foods Inc';
const TEACHERS = 'Sample Teachers Pension Plan';
const MUTUAL = 'Trial Mutual Life Insurance';

const records = (reading: BookFileReading, ...fields: string[]): string[] =>
  reading.rows.map(({ kind, values }) =>
    [kind, ...fields.map((field) => values[field] ?? '-')].join(' | '),
  );
const said = (reading: BookFileReading): string => saidLines(sheetOf(reading)).join('\n');

/** Two names across, two rows under them, and one figure for each pair. */
const matrix = (
  title: string,
  corner: string,
  [one, two]: readonly [string, string],
  [a, b]: readonly [string, string],
): BookFileReading =>
  readSheets(
    drawnSheet(
      'Data',
      `
      ${title}
      ${corner} | ${one} | ${two}
      ${a} | 9000000 | 2000000
      ${b} | 5000000 | 1000000
      `,
    ),
  );

describe('a column for each client', () => {
  it('gives what each has committed to the vehicle of the row', () => {
    for (const corner of ['Vehicle', 'Fund', '', 'Client']) {
      const reading = matrix('Commitments (USD)', corner, [TEACHERS, MUTUAL], [I, II]);
      expect(records(reading, 'client', 'vehicle', 'committed'), corner).toEqual([
        `client_commitment | ${TEACHERS} | ${I} | 9000000.00`,
        `client_commitment | ${TEACHERS} | ${II} | 5000000.00`,
        `client_commitment | ${MUTUAL} | ${I} | 2000000.00`,
        `client_commitment | ${MUTUAL} | ${II} | 1000000.00`,
      ]);
    }
  });

  it('is read with several columns under each, and no day of another client', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Client commitments (USD)
        Vehicle | ${TEACHERS} | | ${MUTUAL} |
        | Commitment | Closing date | Commitment | Closing date
        ${I} | 9000000 | 2024-03-29 | 4000000 | 2024-05-15
        ${II} | 7500000 | 2025-03-31 | 3000000 | 2025-04-30
        `,
      ),
    );
    expect(records(reading, 'client', 'vehicle', 'committed', 'commitmentDate')).toEqual([
      `client_commitment | ${TEACHERS} | ${I} | 9000000.00 | 2024-03-29`,
      `client_commitment | ${TEACHERS} | ${II} | 7500000.00 | 2025-03-31`,
      `client_commitment | ${MUTUAL} | ${I} | 4000000.00 | 2024-05-15`,
      `client_commitment | ${MUTUAL} | ${II} | 3000000.00 | 2025-04-30`,
    ]);
  });
});

describe('clients on the rows', () => {
  it('are no deals, whatever stands beside them', () => {
    const list = readSheets(
      drawnSheet(
        'Data',
        `
        Commitments (USD)
        | Vehicle | Commitment
        ${TEACHERS} | ${I} | 9000000
        ${MUTUAL} | ${I} | 7500000
        `,
      ),
    );
    expect(records(list, 'client', 'vehicle', 'committed')).toEqual([
      `client_commitment | ${TEACHERS} | ${I} | 9000000.00`,
      `client_commitment | ${MUTUAL} | ${I} | 7500000.00`,
    ]);
    const beside = readSheets(
      drawnSheet(
        'Data',
        `
        Commitments (USD)
        | Company | Commitment
        ${TEACHERS} | ${CEDAR} | 9000000
        ${MUTUAL} | ${CEDAR} | 7500000
        `,
      ),
    );
    expect(sheetOf(beside).kind).toBe('client_commitment');
  });

  it('commit to vehicles, so a column for each company is not read, and that is said', () => {
    for (const corner of ['Client', '']) {
      const reading = matrix('Commitments (USD)', corner, [CEDAR, BIRCH], [TEACHERS, MUTUAL]);
      expect(reading.rows, corner).toEqual([]);
      expect(said(reading), corner).toContain(
        `warning B2: It has a column for each company (B "${CEDAR}" and C "${BIRCH}"), and a client commitment has no place for one, so it is not read. If these are vehicles, write it in a line over the table: "Commitments by vehicle".`,
      );
    }
  });
});

describe('the funds of sponsors across, with "Fund" in the corner', () => {
  const FUNDS = ['Example Ridgeline Fund VI', 'Mock Alder Growth III'] as const;
  it.each([
    ['Unfunded commitments at September 30, 2026 (USD)', 'statement', 'unfunded'],
    ['Distributions to date at September 30, 2026 (USD)', 'statement', 'distributions'],
    ['Allocation by fund (USD)', 'commitment', 'committed'],
    ['Commitments (USD)', 'commitment', 'committed'],
    ['NAV at September 30, 2026 (USD)', 'mark', 'value'],
  ])('are read beside our vehicles: %s', (title, kind, field) => {
    const vehicles = ['Sample Beach Fund of Funds II', 'Sample Beach Fund of Funds III'] as const;
    const reading = matrix(title, 'Fund', FUNDS, vehicles);
    expect(records(reading, 'fund', 'vehicle', field)).toEqual([
      `${kind} | ${FUNDS[0]} | ${vehicles[0]} | 9000000.00`,
      `${kind} | ${FUNDS[0]} | ${vehicles[1]} | 5000000.00`,
      `${kind} | ${FUNDS[1]} | ${vehicles[0]} | 2000000.00`,
      `${kind} | ${FUNDS[1]} | ${vehicles[1]} | 1000000.00`,
    ]);
  });
});

describe('a total beside the names', () => {
  it('says what the figures under them are where no title does', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
      Company | ${I} | ${II} | Total cost
      ${CEDAR} | 9000000 | 2000000 | 11000000
      ${BIRCH} | 5000000 | 1000000 | 6000000
      `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'cost')).toEqual([
      `holding | ${CEDAR} | ${I} | 9000000.00`,
      `holding | ${BIRCH} | ${I} | 5000000.00`,
      `holding | ${CEDAR} | ${II} | 2000000.00`,
      `holding | ${BIRCH} | ${II} | 1000000.00`,
    ]);
    expect(said(reading)).toContain(
      'Each figure is read as "Cost": column D ("Total cost") adds them up.',
    );
  });
});

describe('payments on the days of a calendar under each name', () => {
  const PAID = `
    Distributions received (USD)

    Date | ${CEDAR} | ${BIRCH}
    2026-05-12 | 1000000 | 500000
    2026-06-17 | 1100000 | 550000
    2026-08-21 | 1200000 | 600000
    `;
  it('are payments and no totals to date', () => {
    const reading = readSheets(drawnSheet('Data', PAID));
    expect(records(reading, 'company', 'date', 'distribution')).toEqual([
      `cash_flow | ${CEDAR} | 2026-05-12 | 1000000.00`,
      `cash_flow | ${CEDAR} | 2026-06-17 | 1100000.00`,
      `cash_flow | ${CEDAR} | 2026-08-21 | 1200000.00`,
      `cash_flow | ${BIRCH} | 2026-05-12 | 500000.00`,
      `cash_flow | ${BIRCH} | 2026-06-17 | 550000.00`,
      `cash_flow | ${BIRCH} | 2026-08-21 | 600000.00`,
    ]);
  });

  it('are what the column that adds them up is called', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
      Date | ${CEDAR} | ${BIRCH} | Total distributions
      2026-05-12 | 1000000 | 500000 | 1500000
      2026-06-17 | 1100000 | 550000 | 1650000
      `,
      ),
    );
    expect(records(reading, 'company', 'date', 'distribution')).toEqual([
      `cash_flow | ${CEDAR} | 2026-05-12 | 1000000.00`,
      `cash_flow | ${CEDAR} | 2026-06-17 | 1100000.00`,
      `cash_flow | ${BIRCH} | 2026-05-12 | 500000.00`,
      `cash_flow | ${BIRCH} | 2026-06-17 | 550000.00`,
    ]);
  });
});

describe('what was paid under each name at the end of each quarter', () => {
  const across = (title: string, rows: readonly string[]): ReturnType<typeof drawnSheet> =>
    drawnSheet(
      'Data',
      `
      ${title} by ${I}

      Date | ${CEDAR} | ${BIRCH}
      ${rows.join('\n')}
      `,
    );
  const FALLING = [
    '2026-03-31 | 1000000 | 500000',
    '2026-06-30 | 200000 | 550000',
    '2026-09-30 | 1200000 | 100000',
  ];
  const RISING = [
    '2026-03-31 | 1000000 | 500000',
    '2026-06-30 | 1200000 | 550000',
    '2026-09-30 | 1300000 | 600000',
  ];

  it('is a payment where it falls from one quarter to the next', () => {
    const reading = readSheets(across('Distributions received (USD)', FALLING));
    expect(records(reading, 'company', 'date', 'distribution')).toEqual([
      `cash_flow | ${CEDAR} | 2026-03-31 | 1000000.00`,
      `cash_flow | ${CEDAR} | 2026-06-30 | 200000.00`,
      `cash_flow | ${CEDAR} | 2026-09-30 | 1200000.00`,
      `cash_flow | ${BIRCH} | 2026-03-31 | 500000.00`,
      `cash_flow | ${BIRCH} | 2026-06-30 | 550000.00`,
      `cash_flow | ${BIRCH} | 2026-09-30 | 100000.00`,
    ]);
  });

  it('is what was paid until then where it only rises', () => {
    const reading = readSheets(across('Capital invested (USD)', RISING));
    expect(records(reading, 'company', 'asOf', 'paidIn')).toEqual([
      `holding | ${CEDAR} | 2026-03-31 | 1000000.00`,
      `holding | ${CEDAR} | 2026-06-30 | 1200000.00`,
      `holding | ${CEDAR} | 2026-09-30 | 1300000.00`,
      `holding | ${BIRCH} | 2026-03-31 | 500000.00`,
      `holding | ${BIRCH} | 2026-06-30 | 550000.00`,
      `holding | ${BIRCH} | 2026-09-30 | 600000.00`,
    ]);
  });

  it('is a payment where a person says so', () => {
    const reading = readSheets(across('Capital invested (USD)', RISING), [
      { sheet: 'Data', use: true, kind: 'cash_flow' },
    ]);
    expect(records(reading, 'company', 'date', 'contribution')).toEqual([
      `cash_flow | ${CEDAR} | 2026-03-31 | 1000000.00`,
      `cash_flow | ${CEDAR} | 2026-06-30 | 1200000.00`,
      `cash_flow | ${CEDAR} | 2026-09-30 | 1300000.00`,
      `cash_flow | ${BIRCH} | 2026-03-31 | 500000.00`,
      `cash_flow | ${BIRCH} | 2026-06-30 | 550000.00`,
      `cash_flow | ${BIRCH} | 2026-09-30 | 600000.00`,
    ]);
  });
});

describe('what a list of the same rows is told', () => {
  it('is told of the values of each vehicle as a whole', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
      NAV by vehicle, USD

      Quarter end | ${I} | ${II}
      2026-03-31 | 10000000 | 5000000
      2026-06-30 | 11000000 | 5500000
      2026-09-30 | 12000000 | 6000000
      `,
      ),
    );
    expect(rowLines(reading)).toEqual([]);
    expect(said(reading)).toContain('It gives the figures of each vehicle as a whole');
  });

  it.each([
    [
      'Ownership at September 30, 2026',
      '12.5% | 6.0%',
      '8.0% | 4.0%',
      'percentages stand',
      'A percentage',
    ],
    ['Performance', '1.8x | 1.7x', '0.9x | 0.95x', 'multiples stand', 'A multiple'],
  ])('is told that its rows are no records without an amount: %s', (title, one, two, are, by) => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        ${title}
        Company | ${I} | ${II}
        ${CEDAR} | ${one}
        ${BIRCH} | ${two}
        `,
      ),
    );
    expect(reading.rows).toEqual([]);
    expect(said(reading)).toContain(
      `It has a column for each vehicle (B "${I}" and C "${II}"), and only ${are} under them. ${by} by itself is no record, so nothing on it is read. The same table with the amounts would be read.`,
    );
  });

  it('is not told so where one of the figures is an amount', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Performance
        Company | ${I} | ${II}
        ${CEDAR} | 1.8x | 1.7x
        ${BIRCH} | 0.9x | 5,000,000
        `,
      ),
    );
    expect(said(reading)).toContain('nothing says what the figures under them are');
  });

  it('is asked what its rows are, and is read once a person has said it', () => {
    const drawn = drawnSheet(
      'Data',
      `
      Commitments by vehicle (USD)

       | ${I} | ${II}
      Northgate | 9000000 | 4000000
      Ironwood | 7500000 | 3000000
      Harrow | 6000000 | 2500000
      `,
    );
    const asked = readSheets(drawn);
    expect(rowLines(asked)).toEqual([]);
    expect(sheetOf(asked).findings.map(({ code }) => code)).toContain('which_kind');
    const told = readSheets(drawn, [
      { sheet: 'Data', use: true, kind: 'client_commitment', columns: { A: 'client' } },
    ]);
    expect(records(told, 'client', 'vehicle', 'committed')).toEqual([
      `client_commitment | Northgate | ${I} | 9000000.00`,
      `client_commitment | Ironwood | ${I} | 7500000.00`,
      `client_commitment | Harrow | ${I} | 6000000.00`,
      `client_commitment | Northgate | ${II} | 4000000.00`,
      `client_commitment | Ironwood | ${II} | 3000000.00`,
      `client_commitment | Harrow | ${II} | 2500000.00`,
    ]);
  });
});

describe('names across that nothing explains', () => {
  const NAV = 'NAV at September 30, 2026 (USD)';
  const under = (corner: string, rows: readonly [string, string]): string => `
    ${NAV}
    ${corner} | SB One | SB Two
    ${rows[0]} | 9000000 | 2000000
    ${rows[1]} | 5000000 | 1000000
    `;
  const told = (lines: string, kind: BookKind): BookFileReading =>
    readSheets(drawnSheet('Data', lines), [{ sheet: 'Data', use: true, kind }]);

  it('are asked about where the title says what stands under them', () => {
    const reading = readSheets(drawnSheet('Data', under('Company', [CEDAR, BIRCH])));
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning B2: It has a column for each name (B "SB One" and C "SB Two"), and nothing says whose names they are, so nothing on it is read. Say what the rows are to have the names read as vehicles, or write whose they are in a line over the table: "NAV by vehicle".',
    ]);
  });

  it('are vehicles of ours beside companies once a person has said what the rows are', () => {
    const reading = told(under('Company', [CEDAR, BIRCH]), 'mark');
    expect(records(reading, 'company', 'vehicle', 'value')).toEqual([
      `mark | ${CEDAR} | SB One | 9000000.00`,
      `mark | ${BIRCH} | SB One | 5000000.00`,
      `mark | ${CEDAR} | SB Two | 2000000.00`,
      `mark | ${BIRCH} | SB Two | 1000000.00`,
    ]);
  });

  it('are vehicles of ours beside clients once a person has said that they commit', () => {
    const lines = under('Client', [TEACHERS, MUTUAL]).replace(NAV, 'Commitments (USD)');
    expect(rowLines(readSheets(drawnSheet('Data', lines)))).toEqual([]);
    expect(records(told(lines, 'client_commitment'), 'client', 'vehicle', 'committed')).toEqual([
      `client_commitment | ${TEACHERS} | SB One | 9000000.00`,
      `client_commitment | ${MUTUAL} | SB One | 5000000.00`,
      `client_commitment | ${TEACHERS} | SB Two | 2000000.00`,
      `client_commitment | ${MUTUAL} | SB Two | 1000000.00`,
    ]);
  });

  it('are companies beside our vehicles once a person has said what the rows are', () => {
    const lines = under('Vehicle', [I, II]).replace('SB One | SB Two', 'Cedar | Birch');
    const asked = readSheets(drawnSheet('Data', lines));
    expect(said(asked)).toContain('Say what the rows are to have the names read as companies');
    expect(records(told(lines, 'mark'), 'company', 'vehicle', 'value')).toEqual([
      `mark | Cedar | ${I} | 9000000.00`,
      `mark | Cedar | ${II} | 5000000.00`,
      `mark | Birch | ${I} | 2000000.00`,
      `mark | Birch | ${II} | 1000000.00`,
    ]);
  });

  it('are read without a question where another sheet lists them', () => {
    const reading = readSheets([
      drawnSheet('Data', under('Company', [CEDAR, BIRCH])),
      drawnSheet(
        'Vehicles',
        `
        Vehicle | Type
        SB One | Co-invest fund
        SB Two | Co-invest fund
        `,
      ),
    ]);
    expect(records(reading, 'company', 'vehicle', 'value').slice(0, 4)).toEqual([
      `mark | ${CEDAR} | SB One | 9000000.00`,
      `mark | ${BIRCH} | SB One | 5000000.00`,
      `mark | ${CEDAR} | SB Two | 2000000.00`,
      `mark | ${BIRCH} | SB Two | 1000000.00`,
    ]);
  });

  it('are no question where the title parts the figures by something else', () => {
    const lines = under('Vehicle', [I, II])
      .replace(NAV, 'NAV by strategy at September 30, 2026')
      .replace('SB One | SB Two', 'Core | Plus');
    expect(said(readSheets(drawnSheet('Data', lines)))).not.toContain('whose names they are');
  });

  it.each([
    ['Our book', 'Administrator'],
    ['Per our books', 'Per GP statement'],
    ['General ledger', 'Custodian'],
  ])('are no question where they say where a figure is from: %s, %s', (ours, theirs) => {
    const lines = under('Fund', ['Trial Northgate Buyout IV', 'Sample Ironwood Fund VI']).replace(
      'SB One | SB Two',
      `${ours} | ${theirs}`,
    );
    const reading = readSheets(drawnSheet('Data', lines));
    expect(rowLines(reading)).toEqual([]);
    expect(said(reading)).not.toContain('whose names they are');
  });

  const GROUPS = `
    Positions at September 30, 2026 (USD)
    Company | SB One | | SB Two |
     | Cost | Fair value | Cost | Fair value
    ${CEDAR} | 9000000 | 11000000 | 4000000 | 5000000
    ${BIRCH} | 7500000 | 8000000 | 3000000 | 3500000
    `;
  it('are asked about where each has several columns', () => {
    const reading = readSheets(drawnSheet('Data', GROUPS));
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning B2: It has 2 columns for each name (B "SB One" and D "SB Two"), and nothing says whose names they are, so nothing on it is read. Say what the rows are to have the names read as vehicles, or write whose they are in a line over the table: "By vehicle".',
    ]);
  });

  it('are vehicles with all their columns once a person has said what the rows are', () => {
    expect(records(told(GROUPS, 'holding'), 'company', 'vehicle', 'cost', 'value')).toEqual([
      `holding | ${CEDAR} | SB One | 9000000.00 | 11000000.00`,
      `holding | ${BIRCH} | SB One | 7500000.00 | 8000000.00`,
      `holding | ${CEDAR} | SB Two | 4000000.00 | 5000000.00`,
      `holding | ${BIRCH} | SB Two | 3000000.00 | 3500000.00`,
    ]);
  });
});

describe('names with a year in them', () => {
  const OLD = 'Sample Harbor Co-Invest 2021';
  const NEW = 'Sample Harbor Co-Invest 2023';

  it('are the vehicles of a list of companies', () => {
    for (const second of [NEW, I]) {
      const reading = matrix(
        'Cost by vehicle at September 30, 2026 (USD)',
        'Company',
        [OLD, second],
        [CEDAR, BIRCH],
      );
      expect(records(reading, 'company', 'vehicle', 'cost'), second).toEqual([
        `holding | ${CEDAR} | ${OLD} | 9000000.00`,
        `holding | ${BIRCH} | ${OLD} | 5000000.00`,
        `holding | ${CEDAR} | ${second} | 2000000.00`,
        `holding | ${BIRCH} | ${second} | 1000000.00`,
      ]);
    }
  });

  it('are the vehicles that clients committed to', () => {
    const reading = matrix('Commitments (USD)', 'Client', [OLD, NEW], [TEACHERS, MUTUAL]);
    expect(records(reading, 'client', 'vehicle', 'committed')).toEqual([
      `client_commitment | ${TEACHERS} | ${OLD} | 9000000.00`,
      `client_commitment | ${MUTUAL} | ${OLD} | 5000000.00`,
      `client_commitment | ${TEACHERS} | ${NEW} | 2000000.00`,
      `client_commitment | ${MUTUAL} | ${NEW} | 1000000.00`,
    ]);
  });

  it('are the funds of sponsors with the year they began', () => {
    const [one, two] = ['Example Ridgeline Fund VI (2021)', 'Mock Alder Growth Fund III (2023)'];
    const reading = matrix('Commitments (USD)', 'Vehicle', [one, two], [I, II]);
    expect(records(reading, 'vehicle', 'fund', 'committed')).toEqual([
      `commitment | ${I} | ${one} | 9000000.00`,
      `commitment | ${II} | ${one} | 5000000.00`,
      `commitment | ${I} | ${two} | 2000000.00`,
      `commitment | ${II} | ${two} | 1000000.00`,
    ]);
  });

  it('are none where one vehicle stands there twice, with the value at the end of each year', () => {
    const reading = matrix(
      'NAV by company (USD)',
      'Company',
      [`${I} 2025`, `${I} 2026`],
      [CEDAR, BIRCH],
    );
    expect(rowLines(reading)).toEqual([]);
  });

  it.each([
    '2027',
    'FY 2027',
    'Year 2027',
    'Fiscal year 2027',
    '2027 plan',
    'Commitments 2027',
    'Vintage 2027',
  ])('are none where nothing but a year stands there: %s', (first) => {
    const second = first.replace('2027', '2028');
    const reading = matrix(
      'Commitment plan (USD)',
      'Vehicle',
      [first, second],
      ['Sample Beach Fund of Funds II', 'Sample Beach Fund of Funds III'],
    );
    expect(records(reading, 'vehicle', 'year', 'planned')).toEqual([
      'commitment_plan | Sample Beach Fund of Funds II | 2027 | 9000000.00',
      'commitment_plan | Sample Beach Fund of Funds III | 2027 | 5000000.00',
      'commitment_plan | Sample Beach Fund of Funds II | 2028 | 2000000.00',
      'commitment_plan | Sample Beach Fund of Funds III | 2028 | 1000000.00',
    ]);
  });
});

describe('what is allocated to each', () => {
  const DAY = 'at September 30, 2026 (USD)';

  it('is what a vehicle has committed, in a list of deals or companies', () => {
    for (const [title, corner] of [
      [`Allocations ${DAY}`, 'Deal'],
      [`Co-investments ${DAY}`, 'Company'],
    ] as const) {
      const reading = readSheets(
        drawnSheet(
          'Data',
          `
          ${title}
          ${corner} | Vehicle | Allocation
          ${CEDAR} | ${I} | 9000000
          ${BIRCH} | ${II} | 7500000
          `,
        ),
      );
      expect(records(reading, 'company', 'vehicle', 'committed'), corner).toEqual([
        `holding | ${CEDAR} | ${I} | 9000000.00`,
        `holding | ${BIRCH} | ${II} | 7500000.00`,
      ]);
    }
  });

  it.each(['Deal', 'Company'])(
    'is what the title says of an amount that a vehicle has in each: %s',
    (corner) => {
      const reading = readSheets(
        drawnSheet(
          'Data',
          `
          Allocations ${DAY}
          ${corner} | Vehicle | Amount | %
          ${CEDAR} | ${I} | 9000000 | 64%
          ${CEDAR} | ${II} | 5000000 | 36%
          ${BIRCH} | ${II} | 7500000 | 100%
          `,
        ),
      );
      expect(records(reading, 'company', 'vehicle', 'committed')).toEqual([
        `holding | ${CEDAR} | ${I} | 9000000.00`,
        `holding | ${CEDAR} | ${II} | 5000000.00`,
        `holding | ${BIRCH} | ${II} | 7500000.00`,
      ]);
    },
  );

  it('is read from a total whose word stands under it alone', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Allocations ${DAY}
        Deal | Vehicle | ${TEACHERS} | | ${MUTUAL} | | Total
         | | Amount | % | Amount | % | Amount
        ${CEDAR} | ${I} | 9000000 | 64% | 5000000 | 36% | 14000000
        ${BIRCH} | ${I} | 2000000 | 67% | 1000000 | 33% | 3000000
        `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'committed')).toEqual([
      `holding | ${CEDAR} | ${I} | 14000000.00`,
      `holding | ${BIRCH} | ${I} | 3000000.00`,
    ]);
  });

  it('is what a client has committed to the vehicle, unless it is a percentage', () => {
    const list = (one: string, two: string): BookFileReading =>
      readSheets(
        drawnSheet(
          'Data',
          `
          Clients by vehicle
          Client | Vehicle | Allocation
          ${TEACHERS} | ${I} | ${one}
          ${MUTUAL} | ${I} | ${two}
          `,
        ),
      );
    expect(records(list('9000000', '6000000'), 'client', 'committed', 'ownership')).toEqual([
      `client_commitment | ${TEACHERS} | 9000000.00 | -`,
      `client_commitment | ${MUTUAL} | 6000000.00 | -`,
    ]);
    expect(records(list('60%', '40%'), 'client', 'committed')).toEqual([
      `client | ${TEACHERS} | -`,
      `client | ${MUTUAL} | -`,
    ]);
  });

  /** An amount and its share under each name, by words that say little. */
  const shared = (title: string, corner: string, names: readonly string[]): string => `
    ${title}
    ${corner} | ${names.join(' | | ')} |
    ${corner.replace(/[^|]/g, '')} | ${names.map(() => 'Allocation | %').join(' | ')}
    `;

  it('is read with the share beside it under each vehicle', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `${shared(`Deal allocations ${DAY}`, 'Deal', [I, II, 'Total']).trimEnd()}
        ${CEDAR} | 9000000 | 64% | 5000000 | 36% | 14000000 | 100%
        ${BIRCH} | 2000000 | 67% | 1000000 | 33% | 3000000 | 100%
        `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'committed')).toEqual([
      `holding | ${CEDAR} | ${I} | 9000000.00`,
      `holding | ${BIRCH} | ${I} | 2000000.00`,
      `holding | ${CEDAR} | ${II} | 5000000.00`,
      `holding | ${BIRCH} | ${II} | 1000000.00`,
    ]);
  });

  it('is read from the total where the parts are those of clients', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `${shared(`Allocations ${DAY}`, 'Deal | Vehicle', [TEACHERS, MUTUAL, 'Total']).trimEnd()}
        ${CEDAR} | ${I} | 9000000 | 64% | 5000000 | 36% | 14000000 | 100%
        ${BIRCH} | ${I} | 2000000 | 67% | 1000000 | 33% | 3000000 | 100%
        `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'committed')).toEqual([
      `holding | ${CEDAR} | ${I} | 14000000.00`,
      `holding | ${BIRCH} | ${I} | 3000000.00`,
    ]);
  });

  it('is nothing where two columns under each name have words that no list knows', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Client commitments (USD)
        Client | ${I} | | ${II} |
         | Hard | Soft | Hard | Soft
        ${TEACHERS} | 9000000 | 640000 | 5000000 | 360000
        ${MUTUAL} | 2000000 | 670000 | 1000000 | 330000
        `,
      ),
    );
    expect(rowLines(reading)).toEqual([]);
  });
});

describe('rows beside names across that are not on record', () => {
  const QUARRY = 'Demo Quarry Supplies';
  const HARBOR = 'Example Harbor Tools';
  const PLANNED = 'and what is planned or expected is not on record.';
  /** A row for each word of the column beside the companies, with the figures of two vehicles. */
  const withStatus = (heading: string, words: readonly string[]): BookFileReading =>
    readSheets(
      drawnSheet(
        'Data',
        `
        Commitments at September 30, 2026 (USD)
        Company | ${heading} | ${I} | ${II} | Total
        ${words
          .map(
            (word, i) =>
              `Trial Holding ${'ABCDEF'[i] ?? ''} | ${word} | 9000000 | 5000000 | 14000000`,
          )
          .join('\n')}
        `,
      ),
    );
  const read = (reading: BookFileReading): string[] =>
    reading.rows.map(({ row, values }) => `${row} ${values.vehicle ?? '-'}`);

  it('are left out under every name, with the reason a list gives', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Commitments at September 30, 2026 (USD)
        Company | Status | ${I} | ${II} | Total
        ${CEDAR} | Closed | 9000000 | 5000000 | 14000000
        ${BIRCH} | Declined | 2000000 | 1000000 | 3000000
        ${QUARRY} | Planned | 4000000 | 1000000 | 5000000
        `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'committed')).toEqual([
      `holding | ${CEDAR} | ${I} | 9000000.00`,
      `holding | ${CEDAR} | ${II} | 5000000.00`,
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '4: Its status is "Declined".',
      `5: Column B, "Status", says "Planned", ${PLANNED}`,
    ]);
    expect(said(reading).match(/Column B, "Status"[^\n]*/g)).toEqual([
      'Column B, "Status", is not read: it says which rows are planned, and those are left out.',
    ]);
  });

  it('are told by a word given once over its rows, wherever those stand on the sheet', () => {
    const words = ['Closed', '', 'Planned', '', 'Closed', ''];
    expect(read(withStatus('Status', words))).toEqual(
      [I, II].flatMap((vehicle) => [3, 4, 7, 8].map((row) => `${row} ${vehicle}`)),
    );
    // Over the first rows it says nothing, under the last name no more than under the first.
    expect(read(withStatus('Status', ['', '', 'Planned']))).toEqual(
      [I, II].flatMap((vehicle) => [3, 4].map((row) => `${row} ${vehicle}`)),
    );
  });

  it('are read once a person leaves out the column that says so', () => {
    const drawn = drawnSheet(
      'Data',
      `
      Commitments at September 30, 2026 (USD)
      Company | Status | ${I} | ${II}
      ${CEDAR} | Closed | 9000000 | 5000000
      ${QUARRY} | Planned | 4000000 | 1000000
      `,
    );
    const choice = { sheet: 'Data', use: true, columns: { B: null } };
    expect(readSheets(drawn).rows).toHaveLength(2);
    expect(readSheets(drawn, [choice]).rows).toHaveLength(4);
  });

  it('are payments that are still expected', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Capital calls (USD)
        Date | Fund | Status | Sample Beach Fund of Funds IV | Sample Beach Fund of Funds V
        2026-03-14 | Example Ridgeline Fund VI | Paid | 2000000 | 1000000
        2026-12-18 | Example Ridgeline Fund VI | Expected | 1500000 | 500000
        `,
      ),
    );
    expect(records(reading, 'date', 'amount')).toEqual([
      'cash_flow | 2026-03-14 | 2000000.00',
      'cash_flow | 2026-03-14 | 1000000.00',
    ]);
  });

  it('are the budget of a company beside its actual figures', () => {
    const inWords = readSheets(
      drawnSheet(
        'Data',
        `
        Revenue, last twelve months (USD)
        Quarter end | Basis | ${CEDAR} | ${BIRCH}
        2026-06-30 | Actual | 90000000 | 40000000
        2026-09-30 | Actual | 92000000 | 41000000
        2026-12-31 | Budget | 95000000 | 42000000
        `,
      ),
    );
    const inLetters = readSheets(
      drawnSheet(
        'Data',
        `
        Revenue, last twelve months (USD)
        Period | ${CEDAR} | ${BIRCH}
        Q2 2026A | 90000000 | 40000000
        Q3 2026A | 92000000 | 41000000
        Q4 2026F | 95000000 | 42000000
        `,
      ),
    );
    for (const reading of [inWords, inLetters])
      expect(records(reading, 'company', 'periodEnd', 'revenueLtm')).toEqual([
        `quarter | ${CEDAR} | 2026-06-30 | 90000000.00`,
        `quarter | ${CEDAR} | 2026-09-30 | 92000000.00`,
        `quarter | ${BIRCH} | 2026-06-30 | 40000000.00`,
        `quarter | ${BIRCH} | 2026-09-30 | 41000000.00`,
      ]);
    expect(skippedLines(sheetOf(inWords)).slice(-1)).toEqual([
      `5: Column B, "Basis", says "Budget", ${PLANNED}`,
    ]);
    expect(skippedLines(sheetOf(inLetters)).slice(-1)).toEqual([
      `5: Column A, "Period", says "Q4 2026F", ${PLANNED}`,
    ]);
  });

  it('are left out where a deal is read from the total of its clients too', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        Cost of the investments of ${I} at September 30, 2026 (USD)
        Company | Status | ${TEACHERS} | ${MUTUAL} | Total
        ${CEDAR} | Closed | 6000000 | 3000000 | 9000000
        ${HARBOR} | Closed | 4000000 | 2000000 | 6000000
        ${BIRCH} | Declined | 1000000 | 1000000 | 2000000
        ${QUARRY} | Planned | 3000000 | 1000000 | 4000000
        `,
      ),
    );
    expect(records(reading, 'company', 'vehicle', 'cost')).toEqual([
      `holding | ${CEDAR} | ${I} | 9000000.00`,
      `holding | ${HARBOR} | ${I} | 6000000.00`,
    ]);
    expect(skippedLines(sheetOf(reading)).slice(1)).toEqual([
      '5: Its status is "Declined".',
      `6: Column B, "Status", says "Planned", ${PLANNED}`,
    ]);
  });
});
