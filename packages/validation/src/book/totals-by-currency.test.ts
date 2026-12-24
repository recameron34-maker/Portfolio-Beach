import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/*
 * Totals by currency (docs/08 section 19; decision 0041, D26). A list of investments in several
 * currencies has a total for each of them under it, because euros and dollars have no sum. Every
 * name here is invented.
 */

const LIST = `
  Company               | Vehicle                  | Currency | Cost       | Fair value | As of
  Sample Alder Software | Sample Beach Co-Invest I | EUR      | 10,000,000 | 12,000,000 | 2026-09-30
  Trial Birch Holdings  | Sample Beach Co-Invest I | USD      | 20,000,000 | 26,000,000 | 2026-09-30
  Mock Larch Aerospace  | Sample Beach Co-Invest I | EUR      | 4,000,000  | 4,400,000  | 2026-09-30
  Example Cedar Foods   | Sample Beach Co-Invest I | USD      | 5,000,000  | 5,500,000  | 2026-09-30`;
const COMPANIES = [
  'Sample Alder Software',
  'Trial Birch Holdings',
  'Mock Larch Aerospace',
  'Example Cedar Foods',
];

/** The companies of the list with some lines under it, its totals and what is said of the sheet. */
function read(under: string, list = LIST) {
  const reading = readSheets(drawnSheet('Holdings', `${list}\n${under}\n`));
  const sheet = sheetOf(reading);
  return {
    companies: reading.rows.map(({ values }) => values.company),
    totals: sheet.totals.map(
      ({ row, stated, added, agrees }) => `${row}: ${stated} ${agrees ? 'agrees' : added}`,
    ),
    said: saidLines(sheet),
  };
}
const AGREE = {
  companies: COMPANIES,
  totals: [
    '6: 14000000.00 agrees',
    '6: 16400000.00 agrees',
    '7: 25000000.00 agrees',
    '7: 31500000.00 agrees',
  ],
  said: [],
};

describe('a total of the investments in one currency', () => {
  it.each([
    ['in its words', 'Total EUR | | |', 'Total USD | | |'],
    ['in brackets', 'Total (EUR) | | |', 'Total (USD) | | |'],
    ['in its column', 'Total | | EUR |', 'Total | | USD |'],
    ['alone as its name', 'EUR | | |', 'USD | | |'],
    ['alone as its name and in its column', 'EUR | | EUR |', 'USD | | USD |'],
    ['with what the rows are', 'EUR investments | | |', 'USD investments | | |'],
    ['as the equivalent in it', 'EUR equivalent | | |', 'USD equivalent | | |'],
    ['as what they are kept in', 'EUR-denominated | | |', 'Total USD-denominated | | |'],
    ['in its column, under no name', '| | EUR |', '| | USD |'],
  ])('is held against the rows in it, which it names %s', (_, euros, dollars) => {
    expect(
      read(`${euros} 14,000,000 | 16,400,000 |\n${dollars} 25,000,000 | 31,500,000 |`),
    ).toEqual(AGREE);
  });

  it('says of the rows in its currency where it differs, and where it is of all in dollars', () => {
    const { companies, totals, said } = read(`Total EUR | | | 14,000,000 | 18,400,000 |
      Total USD | | | 40,120,000 | 49,210,000 |`);
    expect({ companies, totals }).toEqual({
      companies: COMPANIES,
      totals: [
        '6: 14000000.00 agrees',
        '6: 18400000.00 16400000.00',
        '7: 40120000.00 25000000.00',
        '7: 49210000.00 31500000.00',
      ],
    });
    expect(said).toEqual([
      'note E6: Cell E6 states 18,400,000.00 for the value, and the 2 rows it covers in EUR add up to 16,400,000.00. The others are in USD, and amounts in different currencies have no sum.',
      'note D7: Cell D7 states 40,120,000.00 for the cost, and the 2 rows it covers in USD add up to 25,000,000.00. The others are in EUR, and amounts in different currencies have no sum.',
      'note E7: Cell E7 states 49,210,000.00 for the value, and the 2 rows it covers in USD add up to 31,500,000.00. The others are in EUR, and amounts in different currencies have no sum.',
    ]);
  });

  it('names the currency of the rows it is held against, and none where it is of them all', () => {
    const inOne = (text: string, list = LIST): (string | undefined)[] =>
      readSheets(drawnSheet('Holdings', `${list}\n${text}\n`)).sheets.flatMap(({ totals }) =>
        totals.map(({ currency }) => currency),
      );
    expect(inOne('Total EUR | | | 14,000,000 | |')).toEqual(['EUR']);
    expect(inOne('Total | | | 39,000,000 | |')).toEqual([undefined]);
    // Where every row is in the one the total names, it covers them all.
    expect(inOne('Total EUR | | | 39,000,000 | |', LIST.replaceAll('USD', 'EUR'))).toEqual([
      undefined,
    ]);
  });

  it('is none of them by a dollar sign alone where the rows are in two dollars', () => {
    const list = LIST.replaceAll('EUR', 'CAD');
    const { totals, said } = read('Total $ | | | 25,000,000 | |', list);
    expect(totals).toEqual(['6: 25000000.00 39000000.00']);
    expect(said).toEqual([
      'note D6: Cell D6 states 25,000,000.00 for the cost, and the 4 rows it covers add up to 39,000,000.00. They are in CAD and USD, and amounts in different currencies have no sum.',
    ]);
    expect(read('Total $ | | | 25,000,000 | |').totals).toEqual(['6: 25000000.00 agrees']);
  });

  it('leaves a fund that is called by a currency and what it buys, with its vehicle beside it', () => {
    const { companies, totals } = read(
      'Euro Private Credit | Sample Beach Co-Invest I | EUR | 1,000,000 | 1,100,000 | 2026-09-30',
    );
    expect({ companies, totals }).toEqual({
      companies: [...COMPANIES, 'Euro Private Credit'],
      totals: [],
    });
  });

  it('leaves a company that is called as a currency is, where no other row is in it', () => {
    const { companies, totals } =
      read(`MAD      | Sample Beach Co-Invest I | EUR | 1,000,000 | 1,100,000 | 2026-09-30
      Sterling | Sample Beach Co-Invest I | GBP | 2,000,000 | 2,200,000 | 2026-09-30
      Euro Foods | Sample Beach Co-Invest I | GBP | 3,000,000 | 3,300,000 | 2026-09-30`);
    expect({ companies, totals }).toEqual({
      companies: [...COMPANIES, 'MAD', 'Sterling', 'Euro Foods'],
      totals: [],
    });
  });
});

describe('a currency over its rows, with their sum beside it', () => {
  /** The list in groups, with what stands beside each currency, and with or without a column for it. */
  const grouped = (day: string, hasColumn: boolean): string => {
    const cell = (text: string): string => (hasColumn ? `${text} |` : '');
    const row = (name: string, currency: string, figures: string): string =>
      `${name} | Sample Beach Co-Invest I | ${cell(currency)} ${figures} | 2026-09-30`;
    return `
      Company | Vehicle | ${cell('Currency')} Cost | Fair value | As of
      EUR | | ${cell('')} 14,000,000 | 16,400,000 | ${day}
      ${row('Sample Alder Software', 'EUR', '10,000,000 | 12,000,000')}
      ${row('Mock Larch Aerospace', 'EUR', '4,000,000 | 4,400,000')}
      USD | | ${cell('')} 25,000,000 | 31,500,000 | ${day}
      ${row('Trial Birch Holdings', 'USD', '20,000,000 | 26,000,000')}
      ${row('Example Cedar Foods', 'USD', '5,000,000 | 5,500,000')}`;
  };

  it.each([
    ['with a column for it', '', true],
    ['with a column for it and the day on its line', '2026-09-30', true],
    ['with no column for it', '', false],
    ['with no column for it and the day on its line', '2026-09-30', false],
  ])('is their heading and gives it to them, %s', (_, day, hasColumn) => {
    const reading = readSheets(drawnSheet('Holdings', `${grouped(day, hasColumn)}\n`));
    const sheet = sheetOf(reading);
    expect(reading.rows.map(({ values }) => [values.company, values.currency])).toEqual([
      ['Sample Alder Software', 'EUR'],
      ['Mock Larch Aerospace', 'EUR'],
      ['Trial Birch Holdings', 'USD'],
      ['Example Cedar Foods', 'USD'],
    ]);
    expect(sheet.totals.map(({ row, agrees }) => [row, agrees])).toEqual([
      [2, true],
      [2, true],
      [5, true],
      [5, true],
    ]);
    expect(saidLines(sheet)).toEqual(
      hasColumn ? [] : ['warning: 2 rows are read in EUR, as the heading over them in A2 says.'],
    );
  });
});
