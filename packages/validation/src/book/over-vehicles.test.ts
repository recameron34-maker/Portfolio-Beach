import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';
import { isSeveralNames } from './several-names.js';

/*
 * What a client has over several of our vehicles (decision 0041, D51). The total of each client was
 * offered as its commitment to one vehicle, asked once for the whole sheet. Every name is made up.
 */

const read = (tab: string, lines: string, file = `${tab}.xlsx`): BookFileReading =>
  readSheets([drawnSheet(tab, lines)], [], file);
const clients = ({ rows }: BookFileReading): string[] =>
  rows.map(({ kind, values: { client, committed } }) =>
    [kind, client, committed].filter((one) => one !== undefined && one !== null).join(', '),
  );
const said = (reading: BookFileReading, tab: string): string =>
  sheetOf(reading, tab)
    .findings.map(({ message }) => message)
    .join('\n');

describe('a list of clients with what each has in all', () => {
  it('gives the clients, without the marks behind their names and without the totals', () => {
    const reading = read(
      'Clients',
      `
      Client list

      Client | Type | Client since | In which vehicles | Total commitments ($m)
      Placeholder Teachers Pension | Public pension plan | 2019 | SBCI II, SBCI III, SBCI IV, Demo Pension SMA | 285.0
      Example Insurance Group | Insurance company | 2021 | SBCI III, SBE I | 55.0
      Trial Family Office (1) | Family office | 2024 | SB FoF IV | 15.0
      Sample Sovereign Fund (2) | Sovereign fund | prospect | - | -

      (1) KYC refresh due January 2027
      (2) Second meeting held in October
      `,
    );
    expect(sheetOf(reading, 'Clients')).toMatchObject({ use: true, kind: 'client', needs: [] });
    expect(clients(reading)).toEqual([
      'client, Placeholder Teachers Pension',
      'client, Example Insurance Group',
      'client, Trial Family Office',
    ]);
    expect(said(reading, 'Clients')).toContain(
      'Column E, "Total commitments ($m)", is not read: it is what a client has in all, over several vehicles, as column D ("In which vehicles") says, and a commitment is kept for one. It holds 3 cells.',
    );
  });

  it.each([
    ['Number of vehicles', '4', '3', 'column B ("Number of vehicles")'],
    ['# of funds', '4', '3', 'column B ("# of funds")'],
    [
      'Funds',
      'Sample Beach Co-Invest II and Sample Beach CV I',
      'Sample Beach Co-Invest II / Sample Beach Co-Invest III',
      'column B ("Funds")',
    ],
    ['VEHICLES', 'SBCI II; SBCI III', 'SBCI II\\nSBCI III', 'column B ("VEHICLES")'],
  ])('knows them by how the list says it: %s', (heading, one, two, where) => {
    const reading = read(
      'Clients',
      `
      Client | ${heading} | Total committed ($m)
      Placeholder Teachers Pension | ${one} | 285.0
      Mock City Employees Retirement System | ${two} | 140.0
      `,
    );
    expect(clients(reading)).toEqual([
      'client, Placeholder Teachers Pension',
      'client, Mock City Employees Retirement System',
    ]);
    expect(said(reading, 'Clients')).toContain(`over several vehicles, as ${where} says`);
  });

  it('knows them by a title over the list', () => {
    const reading = read(
      'Clients',
      `
      Clients and what they have with us in all vehicles, USD m
      Client | Type | Total commitments
      Placeholder Teachers Pension | Public pension plan | 285.0
      Mock City Employees Retirement System | Public pension plan | 140.0
      `,
    );
    expect(sheetOf(reading, 'Clients')).toMatchObject({ kind: 'client', needs: [] });
    expect(said(reading, 'Clients')).toContain('as the title over it says');
  });
});

describe('what a client has in one vehicle', () => {
  const LINES = `
    Client | Also in | Total commitment ($m) | Date signed
    Placeholder Teachers Pension | Sample Beach Co-Invest I, Sample Beach Co-Invest II | 85.0 | 2024-05-01
    Mock City Employees Retirement System | Sample Beach Co-Invest I, Sample Beach Co-Invest II | 40.0 | 2024-05-01
  `;

  it.each([
    ['a list whose title names the vehicle', `\nCommitments to Sample Beach Co-Invest III${LINES}`],
    [
      'the same with a column that says where else each is',
      `\nInvestors in Sample Beach Co-Invest III${LINES}`,
    ],
  ])('stays a commitment: %s', (_what, lines) => {
    const reading = read('Investors', lines, 'Book.xlsx');
    expect(sheetOf(reading, 'Investors')).toMatchObject({ kind: 'client_commitment', needs: [] });
    expect(reading.rows.map(({ values }) => [values.vehicle, values.committed])).toEqual([
      ['Sample Beach Co-Invest III', '85000000.00'],
      ['Sample Beach Co-Invest III', '40000000.00'],
    ]);
  });

  it('stays one where the vehicle is asked, because nothing says that there are several', () => {
    const reading = read(
      'Clients',
      `
      Client | Remarks | Commitment ($m)
      Placeholder Teachers Pension | asks about fees, IRR and TVPI | 285.0
      Mock City Employees Retirement System | meets in March and May | 140.0
      `,
    );
    expect(sheetOf(reading, 'Clients').kind).toBe('client_commitment');
    expect(sheetOf(reading, 'Clients').needs.map(({ field }) => field)).toContain('vehicle');
  });

  it('is read off the row that names one, beside rows that name several', () => {
    const reading = read(
      'Clients',
      `
      Client | Vehicles | Commitment ($m)
      Placeholder Teachers Pension | Sample Beach Co-Invest II; Sample Beach Co-Invest III | 85.0
      Example Insurance Group | Sample Beach Co-Invest III | 55.0
      `,
    );
    expect(clients(reading)).toEqual(['client_commitment, Example Insurance Group, 55000000.00']);
  });
});

describe('two of our vehicles in one cell', () => {
  it.each([
    'Sample Beach Co-Invest II and Sample Beach CV I',
    'Sample Beach Co-Invest II / Sample Beach Co-Invest III',
    'Sample Beach Co-Invest II & III',
    'Sample Beach Co-Invest II/III',
  ])('are two names: %s', (text) => {
    expect(isSeveralNames(text)).toBe(true);
  });

  it.each([
    'Demo Primaries & Co-Invest Fund II',
    'Sample Beach Co-Invest and Secondaries II',
    'Sample Beach Co-Invest II',
    'Trial Oil & Gas Co-Invest 2',
    'Example Growth and Income Fund III',
  ])('are one where one number is all there is: %s', (text) => {
    expect(isSeveralNames(text)).toBe(false);
  });
});
