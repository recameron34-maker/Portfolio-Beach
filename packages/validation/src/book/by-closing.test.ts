import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  readSheets,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What clients committed, with a column for each closing or for each vehicle (decision 0041, D51).
 * Every name and every figure here is made up.
 */

const TODAY = '2026-12-23';
const read = (lines: string, tab = 'Closings'): BookFileReading =>
  readSheets(drawnSheet(tab, lines), undefined, undefined, TODAY);
/** Each commitment as its client, the number and the day of its closing, and its amount. */
const commitmentsOf = (reading: BookFileReading): string[] =>
  reading.rows.map(({ kind, values: { client, closingNumber, commitmentDate, committed } }) =>
    [kind === 'client_commitment' ? client : kind, closingNumber, commitmentDate, committed]
      .map((one) => one ?? 'none')
      .join(' | '),
  );
const askedOf = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field, reason }) => `${field}: ${reason}`);

describe('commitments with a column for each closing', () => {
  it('are one for each client and closing, on the day of the closing', () => {
    const reading = read(`
      Sample Ridge Co-Invest Fund IV, L.P.
      Commitments by closing (USD)

       | First closing | Second closing | Final closing | Total | %
      Date | 2026-03-31 | 2026-07-15 | exp. Dec 2026
      Placeholder Teachers Pension | 50,000,000 | | 25,000,000 | 75,000,000 | 35.7%
      Mock City Employees Retirement System | 40,000,000 | 10,000,000 | | 50,000,000 | 23.8%
      Example Insurance Group | | 30,000,000 | | 30,000,000 | 14.3%
      Demo University Endowment | 15,000,000 | | | 15,000,000 | 7.1%
      Trial Family Office | | | 40,000,000 | 40,000,000 | 19.0%
      Total | 105,000,000 | 40,000,000 | 65,000,000 | 210,000,000 | 100.0%
    `);
    expect(commitmentsOf(reading)).toEqual([
      'Placeholder Teachers Pension | 1 | 2026-03-31 | 50000000.00',
      'Mock City Employees Retirement System | 1 | 2026-03-31 | 40000000.00',
      'Demo University Endowment | 1 | 2026-03-31 | 15000000.00',
      'Mock City Employees Retirement System | 2 | 2026-07-15 | 10000000.00',
      'Example Insurance Group | 2 | 2026-07-15 | 30000000.00',
    ]);
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Date: client',
      'B First closing 2026-03-31: committed',
      'C Second closing 2026-07-15: committed',
      'D Final closing exp. Dec 2026: none',
      'E Total: none',
      'F %: none',
    ]);
    const said = saidLines(sheetOf(reading)).join('\n');
    expect(said).toContain('each client is read once for every closing it has a figure under');
    expect(said).toContain(
      'it is of a closing still to come, and what is expected of one is not on record',
    );
    expect(said).toContain(
      'Column E, "Total", is not read: it adds up the columns of the closings',
    );
    expect(askedOf(reading)).toEqual([]);
  });

  it('take the day from a row under the names or from the names, and number the last closing', () => {
    const of = [
      'Sample Teachers Pension Plan | 1 | 2026-03-31 | 50000000.00',
      'Sample Teachers Pension Plan | 2 | 2026-07-15 | 25000000.00',
      'Demo Insurance Group | 2 | 2026-07-15 | 60000000.00',
      'Example University Endowment | 3 | 2026-11-30 | 20000000.00',
    ];
    const rows = `
      Sample Teachers Pension Plan | 50.0 | 25.0 | | 75.0
      Demo Insurance Group | | 60.0 | | 60.0
      Example University Endowment | | | 20.0 | 20.0
      Total | 50.0 | 85.0 | 20.0 | 155.0
    `;
    for (const heads of [
      ' | 1st close | 2nd close | Final close | Total\nClosing date | 31-Mar-26 | 15-Jul-26 | 30-Nov-26 |',
      'Investor | First close | Second close | Final close | Total\n | 2026-03-31 | 2026-07-15 | 2026-11-30 |',
      'Client | Close 1 (31-Mar-26) | Close 2 (15-Jul-26) | Close 3 (30-Nov-26) | Total signed',
      'LP | First closing 31 March 2026 | Second closing 15 July 2026 | Final closing 30 November 2026 | Total',
    ])
      expect(
        commitmentsOf(read(`\nExample Ridge Fund V: commitments, $m\n\n${heads}${rows}`)),
        heads,
      ).toEqual(of);
  });

  it('ask for the day where none stands with the closings, and not as if one were of them all', () => {
    const reading = read(`
      Example Ridge Fund V: commitments by closing ($m)
      Client | Type | First closing | Second closing | Third closing (expected March 2027) | Total signed
      Sample Teachers Pension Plan | Public pension | 50.0 | | 25.0 | 50.0
      Demo Insurance Group | Insurance | | 60.0 | | 60.0
    `);
    expect(commitmentsOf(reading)).toEqual([
      'Sample Teachers Pension Plan | 1 | none | 50000000.00',
      'Demo Insurance Group | 2 | none | 60000000.00',
    ]);
    expect(askedOf(reading)).toEqual([
      'commitmentDate: No day stands with the closings, and a client commitment that is not on record yet needs one. Write the day of each closing in the row under its name and add the file again, or give the day here if it is the same for them all.',
    ]);
  });

  it('leave a closing out whose day is still to come', () => {
    const reading = read(`
      Example Ridge Fund V: commitments by closing ($m)
      Client | First closing 31-Mar-26 | Second closing 31-Mar-27 | Total
      Sample Teachers Pension Plan | 50.0 | 25.0 | 75.0
      Demo Insurance Group | 30.0 | 60.0 | 90.0
    `);
    expect(commitmentsOf(reading)).toEqual([
      'Sample Teachers Pension Plan | 1 | 2026-03-31 | 50000000.00',
      'Demo Insurance Group | 1 | 2026-03-31 | 30000000.00',
    ]);
  });

  it('say where a total is not what the closings add up to', () => {
    const reading = read(`
      Client commitments to Example Ridge Fund V ($m)
      Client | First closing | Second closing | Total
      Sample Teachers Pension Plan | 50.0 | 25.0 | 80.0
      Demo Insurance Group | 30.0 | 60.0 | 90.0
      Example University Endowment | 10.0 | | 10.0
    `);
    expect(reading.rows).toHaveLength(5);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning D3: Column D, "Total", is not the sum of the closings in row 3: it states 80.0 there, and they add up to 75.0. Check that no closing is missing.',
    );
  });

  it('are known by their days alone where a column adds those up', () => {
    const lines = (total: string): string => `
      Example Ridge Fund V: client commitments ($m)
      Client | 31-Mar-26 | 15-Jul-26${total === '' ? '' : ' | Total'}
      Sample Teachers Pension Plan | 50.0 | 25.0${total === '' ? '' : ' | 75.0'}
      Demo Insurance Group | 10.0 | 60.0${total === '' ? '' : ' | 70.0'}
    `;
    expect(commitmentsOf(read(lines('Total')))).toEqual([
      'Sample Teachers Pension Plan | none | 2026-03-31 | 50000000.00',
      'Demo Insurance Group | none | 2026-03-31 | 10000000.00',
      'Sample Teachers Pension Plan | none | 2026-07-15 | 25000000.00',
      'Demo Insurance Group | none | 2026-07-15 | 60000000.00',
    ]);
    // Without it they can be what was committed until each day.
    expect(read(lines('')).rows).toEqual([]);
  });

  it('go by what a person says of a closing and of a row', () => {
    const lines = `
      Example Ridge Fund V: commitments by closing ($m)
      Client | First closing 31-Mar-26 | Second closing 15-Jul-26 | Total
      Sample Teachers Pension Plan | 50.0 | 25.0 | 75.0
      Demo Insurance Group | 30.0 | 60.0 | 90.0
    `;
    const choice = { sheet: 'Closings', use: true, columns: { C: null }, leaveOut: [4] };
    const reading = readSheets(drawnSheet('Closings', lines), [choice], undefined, TODAY);
    expect(commitmentsOf(reading)).toEqual([
      'Sample Teachers Pension Plan | 1 | 2026-03-31 | 50000000.00',
    ]);
    expect(skippedLines(sheetOf(reading))).toContain('4: You left it out.');
  });
});

describe('what is no commitment at a closing', () => {
  const nothing = (lines: string, tab?: string): void => {
    const reading = read(lines, tab);
    expect(
      reading.rows.filter(({ kind }) => kind === 'client_commitment'),
      lines,
    ).toEqual([]);
  };

  it('is what was paid at it, or came of it', () => {
    for (const title of [
      'Example Ridge Fund V: equalisation payments by closing ($)',
      'Example Ridge Fund V: interest due from later closings ($)',
      'Example Ridge Fund V: capital called at each closing ($)',
      'Example Ridge Fund V: refunds after each closing ($)',
      'Example Ridge Fund V: management fee catch-up by closing ($)',
    ])
      nothing(`
      ${title}
      Client | Second closing | Final closing | Total
      Sample Teachers Pension Plan | 150,000 | 100,000 | 250,000
      Demo Insurance Group | 120,000 | 90,000 | 210,000
    `);
  });

  it('is what our vehicles raised, or the days they closed on', () => {
    nothing(`
      Our funds and what came in at each closing ($m)
      Vehicle | First closing | Final closing | Total
      Sample Ridge Fund III | 150.0 | 100.0 | 250.0
      Sample Ridge Fund IV | 120.0 | 90.0 | 210.0
    `);
    nothing(`
      Our funds and their closings
      Vehicle | First closing | Final closing | Final size ($m)
      Sample Ridge Fund III | 31-Mar-21 | 30-Sep-21 | 250.0
      Sample Ridge Fund IV | 31-Mar-26 | 30-Nov-26 | 210.0
    `);
  });

  it('is a count of clients, or the balance an account closes with', () => {
    nothing(`
      Example Ridge Fund V

       | First closing | Second closing
      Date | 31-Mar-26 | 15-Jul-26
      Clients | 5 | 3
      Committed ($m) | 120.0 | 85.0
    `);
    nothing(
      `
      Example Ridge Fund V: client accounts ($m)
      Client | Opening | Contributions | Distributions | Closing
      Sample Teachers Pension Plan | 50.0 | 25.0 | 5.0 | 72.0
      Demo Insurance Group | 40.0 | 10.0 | 5.0 | 46.0
    `,
      'Accounts',
    );
  });

  it('leaves a list with a row for each commitment as it is', () => {
    const reading = read(
      `
      Client | Vehicle | Closing | Date | Commitment ($m)
      Sample Teachers Pension Plan | Example Ridge Fund V | 1 | 31-Mar-26 | 50.0
      Demo Insurance Group | Example Ridge Fund V | 2 | 15-Jul-26 | 60.0
    `,
      'Commitments',
    );
    expect(commitmentsOf(reading)).toEqual([
      'Sample Teachers Pension Plan | 1 | 2026-03-31 | 50000000.00',
      'Demo Insurance Group | 2 | 2026-07-15 | 60000000.00',
    ]);
  });
});

describe('commitments of clients with a column for each vehicle', () => {
  const vehiclesOf = (reading: BookFileReading): string[] =>
    reading.rows.map(({ kind, values: { client, vehicle, committed } }) =>
      [kind, client, vehicle, committed].join(' | '),
    );

  it('are to vehicles of ours, whatever those are called, and not to funds of others', () => {
    const reading = read(
      `
      Client commitments ($m)
      Client | Fund I | Fund II | Total
      Sample Teachers Pension Plan | 60.0 | 75.0 | 135.0
      Demo Insurance Group | 40.0 | | 40.0
    `,
      'Commitments',
    );
    expect(vehiclesOf(reading)).toEqual([
      'client_commitment | Sample Teachers Pension Plan | Fund I | 60000000.00',
      'client_commitment | Demo Insurance Group | Fund I | 40000000.00',
      'client_commitment | Sample Teachers Pension Plan | Fund II | 75000000.00',
    ]);
  });

  it('are read of the ones that were made, and not of the one a client only talks about', () => {
    const reading = read(
      `
      Re-up tracker: who comes into Fund IV
      $m

      Client | SRCI II | SRCI III | SRCI IV (indicated) | Circle | Last spoken | Comment
      Placeholder Teachers Pension | 60.0 | 75.0 | 75.0 | hard | 2026-02-12 | Board paper in March
      Mock City Employees Retirement System | 40.0 | 50.0 | 50.0 | hard | 2026-02-20
      Example Insurance Group | | 30.0 | 20-30 | soft | 2026-01-29 | Solvency capital
      Demo University Endowment | | 20.0 | 15.0 | soft | 2026-02-05
      Trial Family Office | | | 40.0 | none | 2025-11-18 | New relationship
      Total | 100.0 | 175.0 | 200-210
    `,
      'Re-ups',
    );
    expect(vehiclesOf(reading)).toEqual([
      'client_commitment | Placeholder Teachers Pension | SRCI II | 60000000.00',
      'client_commitment | Mock City Employees Retirement System | SRCI II | 40000000.00',
      'client_commitment | Placeholder Teachers Pension | SRCI III | 75000000.00',
      'client_commitment | Mock City Employees Retirement System | SRCI III | 50000000.00',
      'client_commitment | Example Insurance Group | SRCI III | 30000000.00',
      'client_commitment | Demo University Endowment | SRCI III | 20000000.00',
    ]);
    expect(askedOf(reading).map((line) => line.split(':')[0])).toEqual(['commitmentDate']);
    expect(saidLines(sheetOf(reading))).toContain(
      'note D4: Column D, "SRCI IV (indicated)", is not read: nothing of it is settled yet, and what is only expected is not on record.',
    );
  });
});

describe('what clients had committed in all by each closing', () => {
  const TITLE = 'Sample Harbor Fund of Funds V, client commitments ($m)';
  it('is not read as a new commitment at each, where no amount falls and none is missing', () => {
    for (const lines of [
      `
${TITLE}
Client | First close 2025-03-31 | Second close 2025-09-30 | Final close 2026-01-31
Sample Teachers Pension Plan | 25.0 | 25.0 | 40.0
Trial County Retirement System | 10.0 | 15.0 | 15.0
Demo Insurance Group | | 60.0 | 60.0
`,
      `
${TITLE}
Client | First close 2025-03-31 | Second close 2025-09-30 | Final close 2026-01-31 | Total
Sample Teachers Pension Plan | 25.0 | 25.0 | 40.0 | 40.0
Trial County Retirement System | 10.0 | 15.0 | 15.0 | 15.0
`,
    ])
      expect(commitmentsOf(read(lines))).toEqual([]);
  });

  it.each([
    [
      'a client that did not come in again',
      `
${TITLE}
Client | First close 2025-03-31 | Second close 2025-09-30
Sample Teachers Pension Plan | 25.0 | 25.0
Trial County Retirement System | 10.0 |
`,
      3,
    ],
    [
      'an amount that falls',
      `
${TITLE}
Client | First close 2025-03-31 | Second close 2025-09-30
Sample Teachers Pension Plan | 25.0 | 40.0
Trial County Retirement System | 10.0 | 5.0
`,
      4,
    ],
    [
      'a total that adds them up',
      `
${TITLE}
Client | First close 2025-03-31 | Second close 2025-09-30 | Total
Sample Teachers Pension Plan | 25.0 | 25.0 | 50.0
Trial County Retirement System | 10.0 | 15.0 | 25.0
`,
      4,
    ],
  ])('is no doubt with %s', (_, lines, held) => {
    expect(commitmentsOf(read(lines))).toHaveLength(held);
  });
});
