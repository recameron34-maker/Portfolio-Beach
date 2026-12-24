import type { BookKind } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { whyNoPlace } from './no-place.js';
import { readHeading } from './headings.js';

const saysOf = (lines: string): string[] =>
  saidLines(sheetOf(readSheets(drawnSheet('Marks', lines)))).filter((line) =>
    line.includes('is not read'),
  );

describe('why a column is not read', () => {
  it('never says that a record has no place for what is only not known by that name', () => {
    expect(
      saysOf(`
        Company | Vehicle | As of | Cost | Value | Why | LTM revenue
        Sample Alder Software | Sample Beach Co-Invest I | 2026-09-30 | 12000000 | 15000000 | New contract | 48000000
        Trial Birch Holdings | Sample Beach Co-Invest I | 2026-09-30 | 8000000 | 7000000 | Lost a customer | 31000000
      `),
    ).toEqual([
      'warning F1: Column F, "Why", is not read: nothing this portal keeps of a holding goes by that name. Choose what it is if it belongs on record. It holds 2 cells.',
      'warning G1: Column G, "LTM revenue", is not read: a holding has no place for it. It holds 2 cells.',
    ]);
  });

  it('says so of a word that could be any figure or any day of the record', () => {
    const says = (kind: BookKind, heading: string): string =>
      whyNoPlace(kind, readHeading(heading));
    const unsaid = (kind: string): string =>
      `nothing this portal keeps of ${kind} goes by that name`;
    expect(says('deal', 'Amount ($m)')).toBe(unsaid('a deal'));
    expect(says('commitment', 'When')).toBe(unsaid('a fund commitment'));
    expect(says('vehicle', 'Size')).toBe(unsaid('a vehicle'));
    expect(says('sponsor', 'AUM (USDbn)')).toBe(unsaid('a sponsor'));
  });

  it('says that there is no place for what another kind of record keeps', () => {
    expect(whyNoPlace('company', readHeading('Investment date'))).toBe(
      'a company has no place for it',
    );
    expect(whyNoPlace('holding', readHeading('Net debt'))).toBe('a holding has no place for it');
  });
});

describe('the cost at the end of a roll-forward', () => {
  const sheet = (names: string): string => `
Sample Beach Co-Invest II, quarter ended 30 September 2026, USD
${names} | Opening fair value | Purchases | Distributions | Unrealized gain (loss) | Closing fair value | Cost
Trial Fir Components | 28800000 | 0 | 0 | 600000 | 29400000 | 15700000
Example Rail Parts | 12600000 | 0 | (150000) | (550000) | 11900000 | 12600000
`;
  const saidOfCost = (names: string): string[] =>
    saidLines(sheetOf(readSheets(drawnSheet('Rollforward', sheet(names))))).filter((line) =>
      line.includes('"Cost"'),
    );

  it('is kept with the holding, and it says how to have it', () => {
    expect(saidOfCost('Investment')).toEqual([
      'warning G2: Column G, "Cost", is not read: a capital account statement keeps no cost: load the file once more with these rows read as holdings to have it. It holds 2 cells.',
    ]);
  });

  it('has no place where the rows are funds', () => {
    expect(saidOfCost('Fund')).toEqual([
      'warning G2: Column G, "Cost", is not read: a capital account statement has no place for it. It holds 2 cells.',
    ]);
  });
});

describe('a question between two kinds', () => {
  it('leaves room for neither', () => {
    const sheet = `
 | Heads | Sites
Trial Cedar Holdings | 412 | 12
Mock Larch Aerospace | 300 | 4
`;
    expect(saidLines(sheetOf(readSheets(drawnSheet('Places', sheet))))).toEqual([
      'warning: The rows could be vehicles or clients, and nothing on the sheet settles which. Say what they are to have them read. If they are neither, leave the sheet out.',
    ]);
  });
});
