import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import { kindOfSheetName } from './headings.js';

/* What a title settles of the rows, the unit and the day. Every name is made up. */

const read = (lines: string, tab = 'Sheet1') =>
  readSheets([drawnSheet(tab, `\n${lines.trim()}\n`)]);

describe('what the rows are', () => {
  it.each([
    ['Sample Beach Fund of Funds I: fund commitments', 'commitment'],
    ['Sample Beach Fund of Funds I, L.P.: capital calls', 'notice'],
    ['Sample Beach Fund of Funds I: Example Growth Partners III, L.P.: capital calls', 'notice'],
    ['Commitment pacing, plan against actual', 'commitment_plan'],
    ['Fund commitments', 'commitment'],
  ])('"%s" says %s', (title, kind) => {
    expect(kindOfSheetName(title)).toBe(kind);
  });

  it.each([
    'Drawdown no. 3 to investors, due 20-May-26',
    'Example Growth Partners III, L.P.',
    'Trial Cedar Holdings, Inc.',
  ])('"%s" says nothing', (title) => {
    expect(kindOfSheetName(title)).toBeNull();
  });

  it.each([
    ['Cost by vehicle', null],
    ['Investments by vehicle', 'holding'],
    ['Returns by sponsor, Q3 2026', null],
    ['Revenue by company', null],
    ['Distributions by fund (USD)', null],
    ['By vehicle', null],
    ['Holdings by vehicle', 'holding'],
    ['NAV by vehicle', 'mark'],
    ['Commitments by client', 'client_commitment'],
    ['By vehicle: cash flows', 'cash_flow'],
  ])('"%s" says %s, and not what it is parted by', (title, kind) => {
    expect(kindOfSheetName(title)).toBe(kind);
  });

  it('is not settled by what the figures are parted by', () => {
    const { rows } = read(`
Cost by vehicle, September 30, 2026
 | Vehicle | Cost
Trial Cedar Holdings | Sample Beach Co-Invest I | 25,000,000
Mock Birch Group | Sample Beach Co-Invest II | 20,000,000`);
    expect(rows.map(({ kind, values }) => `${kind} ${values.company ?? 'none'}`)).toEqual([
      'holding Trial Cedar Holdings',
      'holding Mock Birch Group',
    ]);
  });

  it('is settled for a list that could be of funds and of commitments', () => {
    const { rows } = read(`
Sample Harbor Fund of Funds V: fund commitments
Fund | Commitment | Date
Example Growth Partners III | 25,000,000 | 2021-06-30
Trial Harbor Partners V | 20,000,000 | 2022-06-30`);
    expect(rows.map(({ kind, values }) => `${kind} ${values.vehicle ?? 'none'}`)).toEqual([
      'commitment Sample Harbor Fund of Funds V',
      'commitment Sample Harbor Fund of Funds V',
    ]);
  });

  const LIST = `
Client | Type | Domicile
Trial Pension Plan | Public pension | United States
Demo University Endowment | Endowment | United States`;

  it('is a list where the only tab is called so', () => {
    expect(read(LIST, 'List').rows.map(({ kind }) => kind)).toEqual(['client', 'client']);
  });

  it('and is what the other sheets look up where there are others', () => {
    const other = drawnSheet(
      'Holdings',
      `
Company | Vehicle | As of | Cost (USD) | Value (USD)
Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 20,000,000 | 37,300,000
`,
    );
    const reading = readSheets([drawnSheet('List', `${LIST}\n`), other]);
    expect(sheetOf(reading, 'List').use).toBe(false);
    expect(sheetOf(reading, 'Holdings').use).toBe(true);
  });
});

describe('the unit in a title', () => {
  it.each([
    'Commitments: all vehicles (US$ millions)',
    'Commitments: Sample Beach (USD m)',
    'USD m. Fund columns are 100% of the fund, ours are our pro rata share',
  ])('is seen in "%s"', (title) => {
    const { rows } = read(`
${title}
Vehicle | Fund | Commitment | NAV
Sample Beach Fund of Funds III | Example Growth Partners III | 25 | 27
Sample Beach Fund of Funds III | Trial Harbor Partners V | 20 | 22`);
    expect(rows.map(({ values }) => values.committed)).toEqual(['25000000.00', '20000000.00']);
  });
});

describe('the day in a title', () => {
  const holdings = (title: string): (string | null | undefined)[] =>
    read(`
${title}
Company | Vehicle | Cost | Value
Trial Cedar Holdings | Sample Beach Co-Invest I | 20.1 | 37.3`).rows.map(
      ({ values }) => values.asOf,
    );

  it.each([
    'Closed co-investments at 30 September 2026, USD m',
    'Closed deals, 30 September 2026, USD m',
    'Closed investments as of 30 September 2026, USD m',
    'Quarter close 30 September 2026, USD m',
  ])('is the one of the figures in "%s"', (title) => {
    expect(holdings(title)).toEqual(['2026-09-30']);
  });

  it.each([
    'Sample Beach Co-Invest I, closed 30 June 2021, USD m',
    'Final close 30 June 2021, USD m',
    'First close 30 June 2021, USD m',
  ])('is another one in "%s"', (title) => {
    expect(holdings(title)).toEqual([undefined]);
  });
});
