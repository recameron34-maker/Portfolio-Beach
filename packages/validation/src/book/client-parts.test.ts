import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What each client has in each investment (decision 0041, D51). The book keeps an investment for
 * each vehicle as a whole, and what a client has committed to a vehicle. A sheet that parts every
 * deal by client holds neither: its columns became what the clients had committed to the vehicle,
 * once for each deal, and its rows as many deals of one name as there were clients. Every name and
 * every figure here is made up.
 */

const [TEACHERS, MUTUAL] = ['Sample Teachers Pension Plan', 'Trial Mutual Life Insurance'];
const [CEDAR, BIRCH] = ['Trial Cedar Holdings', 'Mock Birch Foods Inc'];
const [I, II] = ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II'];

const read = (lines: string): BookFileReading => readSheets(drawnSheet('Data', lines));

/** The records with the fields that matter here, in the order of the fields. */
const records = (reading: BookFileReading, ...fields: string[]): string[] =>
  reading.rows.map(({ kind, values }) =>
    [kind, ...fields.map((field) => values[field] ?? '-')].join(' | '),
  );

describe('a column for each client beside the investments', () => {
  it('is read from its total, as the position of the vehicle', () => {
    const reading = read(`
${I}: cost by client at September 30, 2026 (USD)
Company | ${TEACHERS} | ${MUTUAL} | Total
${CEDAR} | 9000000 | 5000000 | 14000000
${BIRCH} | 2000000 | 1000000 | 3000000
`);
    expect(records(reading, 'company', 'vehicle', 'asOf', 'cost')).toEqual([
      `holding | ${CEDAR} | ${I} | 2026-09-30 | 14000000.00`,
      `holding | ${BIRCH} | ${I} | 2026-09-30 | 3000000.00`,
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      `note B2: It has a column for each client (B "${TEACHERS}" and C "${MUTUAL}"). The book keeps what a vehicle has in an investment and not the part of each client, so column D, "Total", is read for them all, as the cost, as the title in A1 says.`,
    );
  });

  it('says what each vehicle put in where the rows name the vehicle', () => {
    const reading = read(`
Co-investment allocations (USD)
Deal | Vehicle | ${TEACHERS} | ${MUTUAL} | Total
${CEDAR} | ${I} | 9000000 | 5000000 | 14000000
${BIRCH} | ${I} | 2000000 | 1000000 | 3000000
${CEDAR} | ${II} | 4000000 | 500000 | 4500000
`);
    expect(records(reading, 'company', 'vehicle', 'committed')).toEqual([
      `holding | ${CEDAR} | ${I} | 14000000.00`,
      `holding | ${BIRCH} | ${I} | 3000000.00`,
      `holding | ${CEDAR} | ${II} | 4500000.00`,
    ]);
  });

  it('is not read where nothing gives the whole of an investment', () => {
    for (const figure of ['Allocation', 'Cost', 'Fair value']) {
      const reading = read(`
${figure} by client (USD)
Deal | Vehicle | ${TEACHERS} | ${MUTUAL}
${CEDAR} | ${I} | 9000000 | 5000000
${BIRCH} | ${I} | 2000000 | 1000000
`);
      expect(rowLines(reading), figure).toEqual([]);
      expect(saidLines(sheetOf(reading)), figure).toContain(
        `warning C2: It has a column for each client (C "${TEACHERS}" and D "${MUTUAL}"). The book keeps what a vehicle has in an investment and not the part of each client, so nothing on it is read. With a column for the total of each investment it can be read.`,
      );
    }
  });

  it('is read from its total where that says what the figures are', () => {
    const reading = read(`
Deal | Vehicle | Total commitment | ${TEACHERS} | ${MUTUAL}
${CEDAR} | ${I} | 14000000 | 9000000 | 5000000
${BIRCH} | ${I} | 3000000 | 2000000 | 1000000
`);
    expect(records(reading, 'company', 'vehicle', 'committed')).toEqual([
      `holding | ${CEDAR} | ${I} | 14000000.00`,
      `holding | ${BIRCH} | ${I} | 3000000.00`,
    ]);
  });

  it('is read from the total of each figure where a client has several', () => {
    const reading = read(`
${I} at September 30, 2026 (USD)
Company | ${TEACHERS} | | ${MUTUAL} | | Total |
 | Cost | Fair value | Cost | Fair value | Cost | Fair value
${CEDAR} | 9000000 | 11000000 | 5000000 | 6000000 | 14000000 | 17000000
${BIRCH} | 2000000 | 2500000 | 1000000 | 1200000 | 3000000 | 3700000
Total | 11000000 | 13500000 | 6000000 | 7200000 | 17000000 | 20700000
`);
    expect(records(reading, 'company', 'vehicle', 'cost', 'value')).toEqual([
      `holding | ${CEDAR} | ${I} | 14000000.00 | 17000000.00`,
      `holding | ${BIRCH} | ${I} | 3000000.00 | 3700000.00`,
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      `note B2: It has 2 columns for each client (B "${TEACHERS}" and D "${MUTUAL}"). The book keeps what a vehicle has in an investment and not the part of each client, so columns F and G are read for them all.`,
    );
    expect(sheetOf(reading).skipped.map(({ row, reason }) => `${row} ${reason}`)).toEqual([
      '1 It stands over the table.',
      '6 It is a total of other rows.',
    ]);
  });

  it('is not read where a client has several figures and nothing gives the whole', () => {
    const reading = read(`
${I} at September 30, 2026 (USD)
Company | ${TEACHERS} | | ${MUTUAL} |
 | Cost | Fair value | Cost | Fair value
${CEDAR} | 9000000 | 11000000 | 5000000 | 6000000
${BIRCH} | 2000000 | 2500000 | 1000000 | 1200000
`);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      `warning B2: It has 2 columns for each client (B "${TEACHERS}" and D "${MUTUAL}"). The book keeps what a vehicle has in an investment and not the part of each client, so nothing on it is read. With a column for the total of each investment it can be read.`,
    ]);
  });

  it('is what the clients committed where each vehicle has one deal', () => {
    const reading = read(`
Commitments (USD)
Vehicle | Deal | ${TEACHERS} | ${MUTUAL} | Total
${I} | ${CEDAR} | 9000000 | 5000000 | 14000000
${II} | ${BIRCH} | 2000000 | 1000000 | 3000000
`);
    expect(records(reading, 'client', 'vehicle', 'committed')).toEqual([
      `client_commitment | ${TEACHERS} | ${I} | 9000000.00`,
      `client_commitment | ${TEACHERS} | ${II} | 2000000.00`,
      `client_commitment | ${MUTUAL} | ${I} | 5000000.00`,
      `client_commitment | ${MUTUAL} | ${II} | 1000000.00`,
    ]);
  });
});

describe('a row for each client of each investment', () => {
  it.each(['Allocation', 'Commitment', 'Cost', 'Fair value'])('is not read: %s', (figure) => {
    const reading = read(`
Co-investments at September 30, 2026 (USD)
Deal | Client | ${figure}
${CEDAR} | ${TEACHERS} | 9000000
${CEDAR} | ${MUTUAL} | 5000000
${BIRCH} | ${TEACHERS} | 2000000
${BIRCH} | ${MUTUAL} | 1000000
`);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning B2: Each row gives what one client has in an investment: column B names the clients. The book keeps what a vehicle has in an investment and not the part of each client, so nothing on it is read. With one row for each investment, its clients added up, it can be read.',
    );
  });

  it('is not read where the name of each investment is given once', () => {
    const reading = read(`
Co-investments at September 30, 2026 (USD)
Company | Vehicle | Client | Cost | Fair value
${CEDAR} | ${I} | ${TEACHERS} | 9000000 | 11000000
 | | ${MUTUAL} | 5000000 | 6000000
${BIRCH} | ${I} | ${TEACHERS} | 2000000 | 2500000
 | | ${MUTUAL} | 1000000 | 1200000
`);
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading).use).toBe(false);
  });

  it('is a holding where a column says whose vehicle it is', () => {
    const reading = read(`
Holdings at September 30, 2026 (USD)
Company | Vehicle | Client | Cost | Fair value
${CEDAR} | ${I} | ${TEACHERS} | 9000000 | 11000000
${CEDAR} | ${II} | ${MUTUAL} | 5000000 | 6000000
${BIRCH} | ${I} | ${TEACHERS} | 2000000 | 2500000
${BIRCH} | ${II} | ${MUTUAL} | 1000000 | 1200000
`);
    expect(records(reading, 'company', 'vehicle', 'cost', 'value')).toEqual([
      `holding | ${CEDAR} | ${I} | 9000000.00 | 11000000.00`,
      `holding | ${CEDAR} | ${II} | 5000000.00 | 6000000.00`,
      `holding | ${BIRCH} | ${I} | 2000000.00 | 2500000.00`,
      `holding | ${BIRCH} | ${II} | 1000000.00 | 1200000.00`,
    ]);
  });

  it('is read all the same where a person says what the rows are', () => {
    const drawn = drawnSheet(
      'Data',
      `
Commitments (USD)
Deal | Client | Vehicle | Commitment
${CEDAR} | ${TEACHERS} | ${I} | 9000000
${BIRCH} | ${TEACHERS} | ${I} | 2000000
`,
    );
    const reading = readSheets(drawn, [{ sheet: 'Data', use: true, kind: 'client_commitment' }]);
    expect(records(reading, 'client', 'vehicle', 'committed')).toEqual([
      `client_commitment | ${TEACHERS} | ${I} | 9000000.00`,
      `client_commitment | ${TEACHERS} | ${I} | 2000000.00`,
    ]);
  });
});
