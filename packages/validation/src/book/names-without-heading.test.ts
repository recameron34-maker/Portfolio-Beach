import type { BookKind } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { columnLines, gridOf, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/*
 * Whose names the first column has, where nothing stands over it and where "Investment" does
 * (decision 0041, D51). Every name and figure is invented.
 */

const VEHICLES = [
  'Sample Beach Co-Invest I',
  'Sample Beach Co-Invest I',
  'Sample Beach Co-Invest II',
];
const COMPANIES = ['Trial Larch Holdings', 'Mock Birch Group', 'Demo Heron Systems Inc.'];
const FUNDS = ['Trial Northgate Buyout IV', 'Sample Ironwood Fund VI', 'Example Harrow Street IX'];
const CLIENTS = [
  'Demo University Endowment',
  'Sample Harbor Insurance Company',
  'Trial Municipal Pension Fund',
];
const PLAIN = ['Cedar', 'Larch', 'Birch'];

/** A list of some names in our vehicles, with what stands over the names and over the figures. */
const list = (names: readonly string[], heading: string, ...figures: string[]) =>
  gridOf('Data', [
    ['Positions at September 30, 2026 (USD)'],
    [heading, 'Vehicle', ...figures],
    ...names.map((name, i) => [
      name,
      VEHICLES[i] ?? '',
      ...figures.map((_, k) => String((11 + i * 7 + k * 3) * 100_000)),
    ]),
  ]);
const readsAs = (grid: ReturnType<typeof list>): string[] =>
  readSheets(grid).rows.map(({ kind, values }) => {
    const of = ['company', 'fund', 'client'].find((field) => typeof values[field] === 'string');
    return `${kind}: ${of ?? 'nobody'} ${String(values[of ?? ''])}`;
  });
const asEach = (names: readonly string[], kind: BookKind, of: string): string[] =>
  names.map((name) => `${kind}: ${of} ${name}`);

describe('names with nothing over them', () => {
  it.each([
    ['companies with what was committed', COMPANIES, ['Commitment'], 'holding', 'company'],
    ['companies with what came back', COMPANIES, ['Distributions'], 'statement', 'company'],
    ['funds with what was committed', FUNDS, ['Commitment'], 'commitment', 'fund'],
    ['funds with what they are worth', FUNDS, ['NAV'], 'mark', 'fund'],
    ['clients with what they committed', CLIENTS, ['Commitment'], 'client_commitment', 'client'],
  ] as const)('are %s, by their form', (_, names, figures, kind, of) => {
    expect(readsAs(list(names, '', ...figures))).toEqual(asEach(names, kind, of));
  });

  it('are asked about where a client and a company can be called so, unless a title tells', () => {
    const named = list(PLAIN, '', 'Commitment');
    const reading = readSheets({ ...named, rows: named.rows.slice(1) });
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: The rows could be client commitments or holdings, and nothing on the sheet settles which. Say what they are to have them read. If they are neither, leave the sheet out.',
    ]);
    expect(readsAs(named)).toEqual(asEach(PLAIN, 'holding', 'company'));
  });

  it('are clients of any form where the sheet is called so', () => {
    const reading = readSheets({
      ...list(COMPANIES, '', 'Commitment'),
      name: 'Client commitments',
    });
    expect(reading.rows.map(({ kind, values }) => [kind, values.client])).toEqual(
      COMPANIES.map((name) => ['client_commitment', name]),
    );
  });

  it('are the vehicles of a list that adds the book up, one that holds a single company too', () => {
    const reading = readSheets(
      gridOf('Data', [
        ['', 'Cost', 'Fair value'],
        ['Sample Beach Co-Invest I', '10000000', '12000000'],
        ['Sample Beach Co-Invest II', '20000000', '26000000'],
        ['Sample Beach CV I', '30000000', '31000000'],
      ]),
    );
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: It adds the figures up by vehicle, without a line for each investment, so there is nothing to record from it.',
    ]);
  });
});

describe('the funds of sponsors under "Investment"', () => {
  it.each([[['NAV']], [['Cost', 'Fair value']]])('are no companies we hold: %s', (figures) => {
    expect(readsAs(list(FUNDS, 'Investment', ...figures))).toEqual(asEach(FUNDS, 'mark', 'fund'));
  });

  it('make no list of companies either', () => {
    const reading = readSheets(
      gridOf('Data', [
        ['Investment', 'Cost'],
        ...FUNDS.map((name, i) => [name, String((i + 1) * 1_000_000)]),
      ]),
    );
    expect(reading.rows).toEqual([]);
  });

  it('are none in a partnership that holds one company', () => {
    const names = ['Trial Larch Holdings, L.P.', 'Mock Birch Aggregator LP', 'Demo Heron Topco LP'];
    expect(readsAs(list(names, 'Investment', 'Cost', 'Fair value'))).toEqual(
      asEach(names, 'holding', 'company'),
    );
  });

  it('are what a person says they are', () => {
    const reading = readSheets(list(FUNDS, 'Investment', 'Cost', 'Fair value'), [
      { sheet: 'Data', use: true, kind: 'holding' },
    ]);
    expect(columnLines(sheetOf(reading))[0]).toBe('A Investment: company');
    expect(rowLines(reading)).toHaveLength(3);
  });
});
