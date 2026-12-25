import { describe, expect, it } from 'vitest';
import type { BookSheetChoice } from '@pb/contracts';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { BOOK_CURRENCY } from './one-currency.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * A currency in the name of a tab, in a title or in the name of a file with no mark before it
 * (docs/08 section 19, rule 19.1; decision 0041, D26): "Holdings EUR", "Cash EUR", "EUR holdings".
 * Passed over, a list in euros goes on record in dollars, and beside "Holdings USD" the two are
 * added as if they were one. Every name here is invented.
 */

const VEHICLE = 'Sample Beach Co-Invest I';
const holdings = (
  tab: string,
  title = '',
  [cost, value] = ['10,000,000', '12,000,000'],
): BookGrid =>
  drawnSheet(
    tab,
    `
    ${title}
    Company               | Vehicle    | Cost    | Fair value | As of
    Sample Alder Software | ${VEHICLE} | ${cost} | ${value}   | 2026-09-30
    Mock Larch Aerospace  | ${VEHICLE} | ${cost} | ${value}   | 2026-09-30
    `,
  );
const payments = (tab: string): BookGrid =>
  drawnSheet(
    tab,
    `
    Date       | Company               | Vehicle    | Type         | Amount
    2024-03-15 | Sample Alder Software | ${VEHICLE} | Capital call | 5,000,000
    2024-06-28 | Sample Alder Software | ${VEHICLE} | Distribution | 1,000,000
    `,
  );

/** What the rows of a sheet are in, and the question it asks or where the currency is from. */
function inWhat(reading: BookFileReading, name?: string): string {
  const { name: own, needs, fixed } = sheetOf(reading, name);
  const codes = reading.rows.flatMap(({ sheet, values }) =>
    sheet === own ? [values.currency ?? 'open'] : [],
  );
  const isOfCurrency = ({ field }: { field: string }): boolean => field === 'currency';
  const says = needs.find(isOfCurrency)?.reason ?? fixed.find(isOfCurrency)?.from ?? 'nothing';
  return `${[...new Set(codes)].join(' and ')}: ${says}`;
}
/** Whether a sheet says that nothing names a currency. */
const isAssumed = (reading: BookFileReading): boolean =>
  sheetOf(reading).findings.some(({ code }) => code === 'currency_assumed');
const OPEN = (place: string, code = 'EUR'): string =>
  `open: ${place} says ${code}, and nothing here says what the amounts are in.`;

describe('a currency behind words that say what the rows are', () => {
  const WAYS: readonly (readonly [string, string])[] = [
    ['Holdings EUR', 'EUR'],
    ['Holdings \u20ac', 'EUR'],
    ['Holdings Euro', 'EUR'],
    ['Holdings-EUR', 'EUR'],
    ['Holdings EUR v2', 'EUR'],
    ['Holdings EUR Q3 2026', 'EUR'],
    ['Q3 2026 Holdings EUR', 'EUR'],
    ['Holdings EUR 30.09.2026', 'EUR'],
    ['Portfolio overview CHF', 'CHF'],
    ['Schedule of investments GBP', 'GBP'],
    ['Co-investments SEK', 'SEK'],
    ['Holdings USD', 'USD'],
  ];

  it.each(WAYS)('is what the amounts are in: the tab "%s"', (words, code) => {
    const reading = readSheets(holdings(words));
    expect(inWhat(reading)).toBe(`${code}: the name of the sheet`);
    expect(isAssumed(reading)).toBe(false);
  });

  it.each(WAYS)('is what the amounts are in: the title "%s"', (words, code) => {
    expect(inWhat(readSheets(holdings('Data', words)))).toBe(`${code}: the title in A1`);
  });

  it('is so with a colon between them, or in the cell beside them', () => {
    for (const title of [
      'Holdings: EUR',
      'Portfolio: EUR',
      'Cash flows: EUR',
      'Investments: EUR m',
    ])
      expect(inWhat(readSheets(holdings('Data', title))), title).toBe('EUR: the title in A1');
    const reading = readSheets(holdings('Data', 'Holdings | EUR'));
    expect(inWhat(reading)).toBe('EUR: B1, beside "Holdings"');
  });

  it('is said by the name of a file, where its sheets say nothing', () => {
    const reading = readSheets([holdings('Data'), payments('Payments USD')], [], 'Book EUR.xlsx');
    expect(inWhat(reading, 'Data')).toBe('EUR: the name of the file');
    expect(inWhat(reading, 'Payments USD')).toBe('USD: the name of the sheet');
  });

  it('is so of cash and payments', () => {
    for (const tab of ['Cash EUR', 'Payments EUR', 'Cash flows EUR', 'Capital calls EUR'])
      expect(inWhat(readSheets(payments(tab))), tab).toBe('EUR: the name of the sheet');
  });

  it('comes with the unit beside it', () => {
    for (const words of ['Holdings EUR m', 'Holdings EUR in millions', 'Holdings EUR mn Q3 2026']) {
      const reading = readSheets(holdings(words, '', ['10', '12']));
      expect(
        reading.rows.map(({ values: { currency, cost } }) => `${currency ?? ''} ${cost ?? ''}`),
        words,
      ).toEqual(['EUR 10000000.00', 'EUR 10000000.00']);
    }
  });

  it('keeps two tabs in two currencies apart', () => {
    const reading = readSheets([holdings('Holdings USD'), holdings('Holdings EUR')]);
    expect(inWhat(reading, 'Holdings USD')).toBe('USD: the name of the sheet');
    expect(inWhat(reading, 'Holdings EUR')).toBe('EUR: the name of the sheet');
  });

  it('is asked about where there are two of them', () => {
    for (const tab of ['Holdings EUR and GBP', 'Holdings EUR, GBP'])
      expect(inWhat(readSheets(holdings(tab))), tab).toMatch(
        /^open: The name of the sheet says "(?:Holdings )?EUR(?: and|,) GBP", and that names no one currency\.$/,
      );
  });
});

describe('amounts that a line says are converted', () => {
  it('are in the currency they were converted to', () => {
    for (const words of [
      'Amounts converted to EUR',
      'Holdings (converted to EUR)',
      'All figures translated into EUR',
      'Amounts in EUR at closing rates',
      'Holdings, converted into EUR at the exchange rate of the day',
      'Amounts converted from USD to EUR',
      'Amounts translated from US dollars into EUR at 0.85',
    ])
      expect(inWhat(readSheets(holdings('Data', words))), words).toBe('EUR: the title in A1');
  });

  it('are not in the one they were converted from', () => {
    const reading = readSheets(holdings('Data', 'Amounts converted from EUR'));
    expect(inWhat(reading)).toBe(`USD: ${BOOK_CURRENCY}`);
  });
});

describe('a cover that says it once for all sheets', () => {
  const cover = (says: string): BookGrid =>
    drawnSheet('Cover', `\n${VEHICLE}\n${says}\n30 September 2026\n`);
  const under = (says: string): BookFileReading => readSheets([cover(says), holdings('Data')]);

  it.each([
    'Portfolio overview EUR',
    'Holdings EUR',
    'Quarterly report EUR',
    'Schedule of investments EUR',
    'The amounts are converted to EUR',
    'Converted into EUR at closing rates',
    'Amounts converted from USD to EUR',
  ])('is heard: "%s"', (says) => {
    expect(inWhat(under(says), 'Data')).toBe('EUR: A2 of "Cover"');
  });

  it('is not of the amounts where it speaks of a rate, of one amount or of what they were in', () => {
    for (const says of [
      'EUR/USD 1.18',
      'EUR 25m facility',
      'Converted from EUR',
      'Hedged into EUR',
    ])
      expect(inWhat(under(says), 'Data'), says).toBe(`USD: ${BOOK_CURRENCY}`);
  });
});

describe('a currency in front of words that say what the rows are', () => {
  const WAYS = [
    'EUR holdings',
    'EUR Holdings Q3 2026',
    'Q3 2026 EUR holdings',
    'Euro investments',
    '\u20ac positions',
    'EUR-denominated investments',
    'EUR sleeve',
    'EUR exposure',
  ];

  it.each(WAYS)('is of the investments, so their amounts are asked about: "%s"', (words) => {
    const inTab = readSheets(holdings(words));
    expect(inWhat(inTab)).toBe(OPEN('The name of the sheet'));
    expect(inTab.rows.map(({ unsaid }) => unsaid)).toEqual([
      { by: 'asked', named: 'EUR' },
      { by: 'asked', named: 'EUR' },
    ]);
    expect(isAssumed(inTab)).toBe(false);
    expect(inWhat(readSheets(holdings('Data', words)))).toBe(OPEN('The title in A1'));
  });

  it('is asked once for the sheet, and the answer is for all its rows', () => {
    const answer: BookSheetChoice[] = [
      { sheet: 'EUR holdings', use: true, fixed: { currency: 'EUR' } },
    ];
    const reading = readSheets(holdings('EUR holdings'), answer);
    expect(sheetOf(reading).needs).toEqual([]);
    expect(reading.rows.map(({ values }) => values.currency)).toEqual(['EUR', 'EUR']);
  });

  it('leaves nothing to ask where it is the currency of the book', () => {
    for (const words of ['USD holdings', '$ investments', 'US dollar positions']) {
      const reading = readSheets(holdings(words));
      expect(inWhat(reading), words).toBe('USD: the name of the sheet');
      expect(isAssumed(reading), words).toBe(false);
    }
  });

  it('gives way to what is said of the amounts', () => {
    const cover = drawnSheet('Cover', `\n${VEHICLE}\nAll amounts in US dollars\n`);
    expect(inWhat(readSheets([cover, holdings('EUR holdings')]), 'EUR holdings')).toMatch(/^USD: /);
    for (const title of ['All amounts in USD', 'Portfolio (USD)', 'EUR holdings (USD)'])
      expect(inWhat(readSheets(holdings('EUR holdings', title))), title).toBe(
        'USD: the title in A1',
      );
  });
});

describe('a currency in the name of a vehicle or a fund', () => {
  const ofOne = (tab: string): BookGrid =>
    drawnSheet(
      tab,
      `
      Company               | Cost       | Fair value | As of
      Sample Alder Software | 10,000,000 | 12,000,000 | 2026-09-30
      `,
    );

  it('is of the vehicle, so its amounts are asked about', () => {
    for (const tab of ['Sample Beach Co-Invest I EUR', 'Sample EUR Co-Invest II'])
      expect(inWhat(readSheets(ofOne(tab))), tab).toBe(OPEN('The name of the sheet'));
  });

  it('is so where a label or a cell of a row names it', () => {
    const over = drawnSheet(
      'Data',
      `
      Vehicle               | Sample Beach Co-Invest I EUR
      Company               | Cost       | Fair value | As of
      Sample Alder Software | 10,000,000 | 12,000,000 | 2026-09-30
      `,
    );
    expect(inWhat(readSheets(over))).toBe(OPEN('B1, beside "Vehicle"'));
    const rows = (name: string): BookGrid =>
      drawnSheet(
        'Data',
        `
        Company               | Vehicle    | Cost       | Fair value | As of
        Sample Alder Software | ${name}    | 10,000,000 | 12,000,000 | 2026-09-30
        Mock Larch Aerospace  | ${VEHICLE} | 4,000,000  | 4,400,000  | 2026-09-30
        `,
      );
    for (const name of ['Sample Beach Co-Invest II EUR', 'Sample Beach Co-Invest II (EUR)']) {
      const reading = readSheets(rows(name));
      expect(
        reading.rows.map(({ values }) => values.currency),
        name,
      ).toEqual([null, 'USD']);
      expect(inWhat(reading), name).toContain(
        'In row 2 the name in cell B2 says EUR, and nothing here says what the amounts are in.',
      );
    }
    // The name of a company can be a word like the code of a currency.
    const company = readSheets(
      drawnSheet(
        'Data',
        `
        Company           | Vehicle    | Cost       | Fair value | As of
        Trial SAR Systems | ${VEHICLE} | 10,000,000 | 12,000,000 | 2026-09-30
        `,
      ),
    );
    expect(inWhat(company)).toBe(`USD: ${BOOK_CURRENCY}`);
  });

  it('is so where a cover names the one vehicle of the file, or a person gives it', () => {
    const cover = (line: string): BookGrid =>
      drawnSheet('Cover', `\nQuarterly report\n${line}\n30 September 2026\n`);
    for (const name of ['Sample Beach Co-Invest I EUR', 'Sample Beach Co-Invest I (EUR)']) {
      const reading = readSheets([cover(`Vehicle | ${name}`), ofOne('Data')]);
      expect(inWhat(reading, 'Data'), name).toBe(OPEN('B2 of "Cover", beside "Vehicle"'));
    }
    const given = { vehicle: 'Sample Beach Co-Invest I EUR' };
    const choose = (fixed: Record<string, string>): string =>
      inWhat(readSheets(ofOne('Data'), [{ sheet: 'Data', use: true, fixed }]));
    expect(choose(given)).toBe(OPEN('The name you gave'));
    expect(choose({ ...given, currency: 'USD' })).toBe('USD: your answer');
  });

  it('is so over a block of rows, and of no other block', () => {
    const block = (vehicle: string, company: string): string => `${vehicle}
      Company    | Cost       | Fair value | As of
      ${company} | 10,000,000 | 12,000,000 | 2026-09-30`;
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
        ${block('Sample Beach Co-Invest I USD', 'Sample Alder Software')}

        ${block('Sample Beach Co-Invest II EUR', 'Mock Larch Aerospace')}
        `,
      ),
    );
    expect(reading.rows.map(({ values }) => values.currency)).toEqual(['USD', null]);
    expect(inWhat(reading)).toContain('In row 7 the name in cell A5 says EUR, and nothing here');
  });

  it('is so beside any other word, by its code or its sign', () => {
    for (const tab of ['Europe EUR', 'EUR Buyout', 'Sample Beach \u20ac', 'Buyout-EUR'])
      expect(inWhat(readSheets(holdings(tab))), tab).toBe(OPEN('The name of the sheet'));
  });

  it('is none where the word is a name', () => {
    for (const title of [
      'MAD Holdings',
      'Sterling Investments',
      'Euro Growth Fund II',
      'Trial CAD Systems',
      'Trial Cedar Holdings',
    ]) {
      const reading = readSheets(holdings('Data', title));
      expect(inWhat(reading), title).toBe(`USD: ${BOOK_CURRENCY}`);
      expect(isAssumed(reading), title).toBe(true);
    }
  });
});

describe('a currency that is said of something else', () => {
  it('says nothing of the amounts', () => {
    for (const title of [
      'FX rate EUR/USD 1.10',
      '1.10 USD per EUR',
      'Rate used: 1.18 USD per EUR',
      '1 EUR = 1.18 USD',
      'EUR/USD',
      'FX EUR',
      'EUR 25m facility',
    ])
      expect(inWhat(readSheets(holdings('Data', title))), title).toBe(`USD: ${BOOK_CURRENCY}`);
  });

  it('leaves a list with a currency in each row as it is', () => {
    const list = drawnSheet(
      'EUR holdings',
      `
      Company               | Vehicle    | Currency | Cost       | As of
      Sample Alder Software | ${VEHICLE} | EUR      | 10,000,000 | 2026-09-30
      Mock Larch Aerospace  | ${VEHICLE} | GBP      | 4,000,000  | 2026-09-30
      `,
    );
    const reading = readSheets(list);
    expect(reading.rows.map(({ values }) => values.currency)).toEqual(['EUR', 'GBP']);
    expect(sheetOf(reading).needs).toEqual([]);
    expect(saidLines(sheetOf(reading)).filter((line) => line.includes('EUR'))).toEqual([]);
  });
});
