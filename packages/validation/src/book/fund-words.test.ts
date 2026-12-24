import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* Headings of lists of funds, managers and commitments. Every name is made up. */

const read = (lines: string, tab = 'Sheet1') =>
  readSheets([drawnSheet(tab, `\n${lines.trim()}\n`)]);
const saidOf = (lines: string, tab?: string): string[] => saidLines(sheetOf(read(lines, tab)));

describe('words of a commitment', () => {
  it.each(['IP end', 'IP ends', 'IP end date', 'End of IP', 'IP expiry', 'Investment period end'])(
    '"%s" is the end of the investment period',
    (heading) => {
      const { rows } = read(`
Vehicle | Vintage | Commitment | ${heading}
Sample Beach Fund of Funds III | 2021 | 25,000,000 | 2026-06-30
Sample Beach Fund of Funds IV | 2022 | 20,000,000 | 2027-06-30`);
      expect(rows.map(({ values }) => values.investmentPeriodEnd)).toEqual([
        '2026-06-30',
        '2027-06-30',
      ]);
    },
  );

  it.each(['Admitted', 'Signed', 'Signed on', 'Subscribed', 'Date admitted'])(
    '"%s" over days is the day of the commitment',
    (heading) => {
      const { rows } = read(`
Client | Vehicle | Commitment | ${heading}
Trial Pension Plan | Sample Beach Fund of Funds III | 25,000,000 | 2021-06-30
Demo University Endowment | Sample Beach Fund of Funds III | 20,000,000 | 2021-09-30`);
      expect(rows.map(({ values }) => values.commitmentDate)).toEqual(['2021-06-30', '2021-09-30']);
    },
  );

  it('"Signed" over a "Y" is none, and the day is asked once', () => {
    const reading = read(`
Client | Vehicle | Commitment | Signed
Trial Pension Plan | Sample Beach Fund of Funds III | 25,000,000 | Y
Demo University Endowment | Sample Beach Fund of Funds III | 20,000,000 | Y`);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['commitmentDate']);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });

  it.each(['Underlying manager', 'Underlying GP', 'Underlying sponsor', 'Manager'])(
    '"%s" is the sponsor',
    (heading) => {
      const { rows } = read(`
Fund | ${heading} | Commitment | NAV
Example Growth Partners III | Example Growth Partners | 25,000,000 | 31,000,000
Trial Harbor Partners V | Trial Harbor Partners | 20,000,000 | 22,000,000`);
      expect(rows.map(({ kind, values }) => `${kind} ${values.sponsor ?? 'none'}`)).toEqual([
        'commitment Example Growth Partners',
        'commitment Trial Harbor Partners',
      ]);
    },
  );
});

describe('words of a fund', () => {
  it('keep apart what it has raised so far, what is ours and what the sponsor puts in', () => {
    const reading = read(
      `
Fund | GP | Target (USD) | Hard cap | Raised to date | Our commitment | GP commit
Example Growth Partners IV | Example Growth Partners | 3,000,000,000 | 3,500,000,000 | 2,900,000,000 | 25,000,000 | 2%
Trial Harbor Partners VI | Trial Harbor Partners | 1,500,000,000 | 1,800,000,000 | 1,100,000,000 | 20,000,000 | 3%`,
      'Funds in market',
    );
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Fund: fund',
      'B GP: sponsor',
      'C Target (USD): sizeTarget',
      'D Hard cap: sizeHardCap',
      'E Raised to date: none',
      'F Our commitment: none',
      'G GP commit: none',
    ]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note E1: Column E, "Raised to date", is not read: it is what the fund has raised so far, and the record keeps the size it ends with.',
      'note F1: Column F, "Our commitment", is not read: it is our part of the fund, and the record of a fund keeps the size of the whole.',
      'note G1: Column G, "GP commit", is not read: it is what the sponsor puts in itself, and the record of a fund has no place for that.',
    ]);
  });

  it('"Final size" is still the size it ended with', () => {
    const { rows } = read(`
Fund | GP | Final size (USD m) | Vintage
Example Growth Partners III | Example Growth Partners | 2,500 | 2021
Trial Harbor Partners V | Trial Harbor Partners | 1,500 | 2022`);
    expect(rows.map(({ values }) => values.sizeFinal)).toEqual(['2500000000.00', '1500000000.00']);
  });
});

describe('the column whose cells fit goes before the one that comes first', () => {
  it('"Region" over regions before "HQ" over cities', () => {
    const lines = `
Manager | HQ | Region | Strategy
Example Growth Partners | Chicago | North America | Growth
Trial Harbor Partners | London | Europe | Buyout`;
    expect(read(lines).rows.map(({ values }) => values.geography)).toEqual([
      'geography.north_america',
      'geography.europe',
    ]);
    expect(saidOf(lines).join('\n')).not.toContain('is read as the geography');
  });

  it('and "HQ" alone is read as before', () => {
    const { rows } = read(`
Manager | HQ | Strategy
Example Growth Partners | North America | Growth
Trial Harbor Partners | Europe | Buyout`);
    expect(rows.map(({ values }) => values.geography)).toEqual([
      'geography.north_america',
      'geography.europe',
    ]);
  });
});

describe('what a fund holds beside our part of it', () => {
  it('is read as the whole, and ours is left out', () => {
    const reading = read(`
Look-through of fund holdings as of 30-Jun-26, USD m
Fund | Portfolio company | Fund cost | Fund FV | Our cost | Our FV
Example Growth Partners III | Trial Cedar Holdings | 84.5 | 161.2 | 0.80 | 1.53
Example Growth Partners III | Sample Clinic Software | 120.0 | 138.4 | 1.14 | 1.31`);
    expect(
      reading.rows.map(({ kind, values }) =>
        [kind, values.cost ?? 'none', values.value ?? 'none'].join(' '),
      ),
    ).toEqual(['fund_holding 84500000.00 161200000.00', 'fund_holding 120000000.00 138400000.00']);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'Column F, "Our FV", is not read: it is our part of what the fund holds, and the record keeps the whole of it.',
    );
  });
});
