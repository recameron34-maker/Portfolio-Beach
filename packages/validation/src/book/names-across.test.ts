import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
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
