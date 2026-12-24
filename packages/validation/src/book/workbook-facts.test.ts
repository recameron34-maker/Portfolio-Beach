import { describe, expect, it } from 'vitest';
import type { BookFileReading, BookGrid } from './reading.js';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/*
 * What a cover, a read-me, a summary or the notes of a workbook say once for all its sheets: the
 * currency, the unit and the day (decision 0041, D51). Every name is invented.
 */

const sheet = (name: string, ...lines: string[]): BookGrid =>
  drawnSheet(name, `\n${lines.join('\n').trim()}\n`);

const POSITIONS = `
Company               | Vehicle                  | Invested on | Cost | Fair value
Sample Alder Software | Sample Beach Co-Invest I | 2021-03-15  | 22.0 | 37.3
Mock Larch Aerospace  | Sample Beach Co-Invest I | 2021-07-30  | 28.0 | 61.4
Demo Hazel Education  | Sample Beach Co-Invest I | 2023-02-08  | 12.6 | 11.9
`;
const IN_FULL = `
Company               | Vehicle                  | Invested on | Cost       | Fair value
Sample Alder Software | Sample Beach Co-Invest I | 2021-03-15  | 22,000,000 | 37,300,000
Mock Larch Aerospace  | Sample Beach Co-Invest I | 2021-07-30  | 28,000,000 | 61,400,000
Demo Hazel Education  | Sample Beach Co-Invest I | 2023-02-08  | 12,600,000 | 11,900,000
`;
const PAYMENTS = `
Date       | Company               | Vehicle                  | Type         | Amount
2021-03-15 | Sample Alder Software | Sample Beach Co-Invest I | Contribution | 22,000,000
2025-12-15 | Mock Larch Aerospace  | Sample Beach Co-Invest I | Distribution | 2,500,000
`;

/** What a sheet is asked, by field. */
const askedOf = (reading: BookFileReading, name: string): Record<string, string> =>
  Object.fromEntries(sheetOf(reading, name).needs.map(({ field, reason }) => [field, reason]));
/** What holds for all rows of a sheet, with where it stands. */
const fixedOf = (reading: BookFileReading, name: string): Record<string, string> =>
  Object.fromEntries(
    sheetOf(reading, name).fixed.map(({ field, value, from }) => [field, `${value}, ${from}`]),
  );
/** A field of each row of a sheet. */
const valuesOf = (reading: BookFileReading, name: string, field: string): unknown[] =>
  reading.rows.flatMap((row) => (row.sheet === name ? [row.values[field]] : []));
/** The first amount of a sheet with its currency and its day, for one line of a test. */
const firstOf = (reading: BookFileReading, name: string, field = 'cost'): string => {
  const { values = {} } = reading.rows.find((row) => row.sheet === name) ?? {};
  return [values[field], values.currency, values.asOf].map((value) => value ?? 'none').join(' ');
};
const withCover = (cover: string, positions = POSITIONS, name = 'Cover'): BookFileReading =>
  readSheets([sheet(name, cover), sheet('Positions', positions)]);

describe('the currency, the unit and the day on the cover of a workbook', () => {
  it('hold for the sheets that say none themselves, and are shown with the cell they stand in', () => {
    const reading = withCover(`
      Sample Ridge Europe Co-Invest SCSp
      Quarterly book, 30 September 2026
      All amounts in EUR millions unless stated otherwise
    `);
    expect(askedOf(reading, 'Positions')).toEqual({});
    expect(firstOf(reading, 'Positions')).toBe('22000000.00 EUR 2026-09-30');
    expect(fixedOf(reading, 'Positions')).toEqual({
      asOf: '2026-09-30, A2 of "Cover"',
      currency: 'EUR, A3 of "Cover"',
    });
    const said = saidLines(sheetOf(reading, 'Positions'));
    expect(said).toContain('note: Amounts are read in millions, as A3 of "Cover" says.');
    expect(said.join()).not.toContain('names no currency');
    expect(sheetOf(reading, 'Positions').confidence).toBe('sure');
  });

  it('are read however they are put', () => {
    for (const cover of [
      'Currency: EUR. Figures in millions.\nAs of 30 September 2026',
      'Notes\n1. All figures are in EUR m.\n2. Values are as of 30 September 2026.\n3. Source: administrator reports.',
      'Quarter ended | 2026-09-30\nCurrency | EUR\nUnits | millions',
      'Reporting date | 2026-09-30\nAmounts | EUR millions',
      'Reporting date: 30 September 2026\nAll amounts in millions of euros',
      'EUR m, 30 September 2026',
      'Unless stated otherwise, all amounts are in EUR millions and as of 30 September 2026.',
      'Valuation date | 2026-09-30\nReporting currency is EUR; all numbers in millions',
      'Q3 2026\nEUR m',
      'Alle Angaben in Mio. EUR\nStand 30.09.2026',
      'Reporting date | 2026-09-30 | Currency | EUR | Unit | millions',
      'Reporting currency | EUR\nReporting unit | millions\nReporting date | 30.09.2026',
      'EUR m unless noted\nAs at Sept 30, 2026',
      'Amounts are shown in millions of EUR\nData as of quarter-end 30-Sep-26',
      'Summary at 30 September 2026\nAll amounts are in EUR millions.',
    ]) {
      const reading = withCover(cover);
      expect(askedOf(reading, 'Positions'), cover).toEqual({});
      expect(firstOf(reading, 'Positions'), cover).toBe('22000000.00 EUR 2026-09-30');
    }
  });

  it('are read from every page that speaks of the workbook', () => {
    for (const name of [
      'Cover',
      'Read me',
      'README',
      'Read me first',
      'Notes',
      'Notes & definitions',
      '0. Cover page',
      'About this book',
      'Basis of preparation',
      'General info',
      'Summary',
      'Overview',
      'Index',
      'Deckblatt',
      'Hinweise',
      // A page of words is one, whatever it is called.
      'Sheet1',
      'JK',
    ]) {
      const reading = withCover(
        'All amounts in EUR millions, as of 30 September 2026',
        POSITIONS,
        name,
      );
      expect(firstOf(reading, 'Positions'), name).toBe('22000000.00 EUR 2026-09-30');
      expect(askedOf(reading, 'Positions'), name).toEqual({});
    }
  });

  it('give way to what a sheet says itself', () => {
    const cover = 'All amounts in EUR millions unless stated otherwise\n30 September 2026';
    const titled = withCover(cover, `Positions at 30 June 2026, USD thousands\n${POSITIONS}`);
    expect(firstOf(titled, 'Positions')).toBe('22000.00 USD 2026-06-30');
    const headed = withCover(cover, POSITIONS.replace('Cost', 'Cost (GBP m)'));
    expect(valuesOf(headed, 'Positions', 'currency')).toEqual([null, null, null]);
    const byColumn = withCover(
      cover,
      `
      Company               | Vehicle                  | Currency | Cost | Fair value | As of
      Sample Alder Software | Sample Beach Co-Invest I | USD      | 22.0 | 37.3       | 2026-06-30
      Mock Larch Aerospace  | Sample Beach Co-Invest I | GBP      | 28.0 | 61.4       | 2026-06-30
      `,
    );
    expect(valuesOf(byColumn, 'Positions', 'currency')).toEqual(['USD', 'GBP']);
    expect(valuesOf(byColumn, 'Positions', 'asOf')).toEqual(['2026-06-30', '2026-06-30']);
    expect(valuesOf(byColumn, 'Positions', 'cost')).toEqual(['22000000.00', '28000000.00']);
    // The column is what counts, so nothing is said of the cover beside it.
    expect(
      sheetOf(byColumn, 'Positions').findings.filter(({ code }) => code === 'currency_overruled'),
    ).toEqual([]);
    const byTab = readSheets([sheet('Cover', cover), sheet('Positions Q2 2026', POSITIONS)]);
    expect(firstOf(byTab, 'Positions Q2 2026')).toBe('22000000.00 EUR 2026-06-30');
  });

  it('come before the name of the file, which is written in a hurry', () => {
    const reading = readSheets(
      [sheet('Cover', 'Quarter ended 30 September 2026'), sheet('Positions', IN_FULL)],
      [],
      'Book Q4 2026.xlsx',
    );
    expect(firstOf(reading, 'Positions')).toBe('22000000.00 USD 2026-09-30');
  });

  it('hold for one sort of list where they say so', () => {
    const reading = readSheets([
      sheet('Read me', 'Positions at 30 September 2026, EUR million. Payments in full USD.'),
      sheet('Positions', POSITIONS),
      sheet('Payments', PAYMENTS),
    ]);
    expect(firstOf(reading, 'Positions')).toBe('22000000.00 EUR 2026-09-30');
    expect(valuesOf(reading, 'Payments', 'currency')).toEqual(['USD', 'USD']);
    expect(valuesOf(reading, 'Payments', 'amount')).toEqual(['22000000.00', '2500000.00']);
    expect(askedOf(reading, 'Payments')).toEqual({});
  });

  it('do not hold for a sheet they leave out, whose unit is another', () => {
    const except = (words: string): BookFileReading =>
      readSheets([
        sheet('Notes', `Reporting date | 2026-09-30\n${words}`),
        sheet('Positions', POSITIONS),
        sheet('Payments', PAYMENTS),
      ]);
    for (const words of [
      'Amounts | EUR millions, except Payments',
      'All figures are in EUR millions except Payments, which are in full EUR.',
      'All figures are in EUR millions, except for payments (EUR in full)',
      'EUR millions other than cash flows',
    ]) {
      const reading = except(words);
      expect(firstOf(reading, 'Positions'), words).toBe('22000000.00 EUR 2026-09-30');
      expect(valuesOf(reading, 'Payments', 'amount'), words).toEqual(['22000000.00', '2500000.00']);
      expect(valuesOf(reading, 'Payments', 'currency'), words).toEqual(['EUR', 'EUR']);
      expect(askedOf(reading, 'Payments'), words).toEqual({});
    }
    const inDollars = except(
      'All figures are in EUR millions except payments, which are in full USD',
    );
    expect(valuesOf(inDollars, 'Payments', 'currency')).toEqual(['USD', 'USD']);
  });

  it('ask of a sheet that may be left out, or that is without another word', () => {
    const except = (words: string): BookFileReading =>
      readSheets([
        sheet('Notes', words, 'Values as of 30 September 2026'),
        sheet('Positions', IN_FULL),
        sheet('Payments', PAYMENTS),
      ]);
    const isOut = except('All figures in EUR, except Payments');
    expect(firstOf(isOut, 'Positions')).toBe('22000000.00 EUR 2026-09-30');
    expect(askedOf(isOut, 'Payments')).toEqual({
      currency:
        'A1 of "Notes" says "All figures in EUR, except Payments", and not what this sheet is in.',
    });
    expect(askedOf(except('All figures in EUR, except older deals'), 'Positions')).toEqual({
      currency:
        'A1 of "Notes" says "All figures in EUR, except older deals", and not whether this sheet is left out.',
    });
    const small = readSheets([
      sheet('Notes', 'All figures in thousands, except older deals', 'EUR'),
      sheet('Positions', POSITIONS),
    ]);
    expect(askedOf(small, 'Positions').scale).toBe(
      'Are the amounts whole, in thousands or in millions? A1 of "Notes" says "All figures in thousands, except older deals", and not whether this sheet is left out.',
    );
  });
});

describe('what speaks against the cover of a workbook', () => {
  const COVER = 'All amounts in EUR thousands unless stated otherwise\nQuarter ended | 2026-09-30';

  it('is an amount typed in full, and makes it a question', () => {
    const reading = withCover(COVER, IN_FULL);
    expect(askedOf(reading, 'Positions')).toEqual({
      scale:
        'Are the amounts whole, or in thousands? A1 of "Cover" says thousands, and the figures look whole already.',
    });
    expect(firstOf(reading, 'Positions')).toBe('22000000.00 EUR 2026-09-30');
  });

  it('is an amount that stays small', () => {
    const reading = withCover(COVER);
    expect(askedOf(reading, 'Positions')).toEqual({
      scale:
        'Are the amounts whole, in thousands or in millions? A1 of "Cover" says thousands, and most of them are small for that too.',
    });
  });

  it('is another unit in a heading of the sheet', () => {
    const reading = withCover(
      'All amounts in EUR millions\n30 September 2026',
      POSITIONS.replace('Cost', 'Cost (k)').replace('22.0', '22,000'),
    );
    expect(askedOf(reading, 'Positions').scale).toBe(
      'Are the amounts whole, in thousands or in millions? A1 of "Cover" says millions, and the heading of column D says thousands. One answer is for every amount here, so where both are right, write the unit into the other headings and add the file again.',
    );
    // A page that says itself that a sheet can state another is borne out by one that does.
    const isExcepted = withCover(
      'All amounts in EUR millions unless stated otherwise\n30 September 2026',
      POSITIONS.replace('Cost', 'Cost (k)').replace('22.0', '22,000').replace('28.0', '28,000'),
    );
    expect(askedOf(isExcepted, 'Positions')).toEqual({});
    expect(isExcepted.rows[0]?.values).toMatchObject({ cost: '22000000.00', value: '37300000.00' });
  });

  it('is a currency of its own in a cell', () => {
    const pounds = IN_FULL.replace('28,000,000 | 61,400,000', '£28,000,000 | £61,400,000');
    const reading = withCover('All amounts in EUR\n30 September 2026', pounds);
    expect(valuesOf(reading, 'Positions', 'currency')).toEqual([null, 'GBP', null]);
    expect(askedOf(reading, 'Positions')).toEqual({
      currency:
        'A1 of "Cover" says EUR and cell D3 says GBP. The other row is in GBP, and an answer here is for every row.',
    });
    // Where the page says that a sheet can state another, the cell is what it speaks of.
    const isExcepted = withCover(
      'All amounts in EUR unless stated otherwise\n30 September 2026',
      pounds,
    );
    expect(valuesOf(isExcepted, 'Positions', 'currency')).toEqual(['EUR', 'GBP', 'EUR']);
    expect(askedOf(isExcepted, 'Positions')).toEqual({});
  });

  it('is a sign in the format of the cells, whatever the page says of exceptions', () => {
    const shown = (sign: string): BookGrid => {
      const grid = sheet('Positions', IN_FULL);
      const rows = grid.rows.map((row) =>
        row.map((cell, at) =>
          at > 2 && /^\d/.test(cell.text)
            ? {
                ...cell,
                text: cell.text.replaceAll(',', ''),
                kind: 'number' as const,
                shown: { currency: sign },
              }
            : cell,
        ),
      );
      return { ...grid, rows };
    };
    const cover = sheet('Cover', 'All amounts in EUR unless stated otherwise', '30 September 2026');
    const dollars = readSheets([cover, shown('$')]);
    expect(askedOf(dollars, 'Positions')).toEqual({
      currency: 'A1 of "Cover" says EUR and the format of cell D2 says $.',
    });
    const euros = readSheets([cover, shown('\u20ac')]);
    expect(askedOf(euros, 'Positions')).toEqual({});
    expect(firstOf(euros, 'Positions')).toBe('22000000.00 EUR 2026-09-30');
  });

  it('is another page that says something else', () => {
    const reading = readSheets([
      sheet('Cover', 'All amounts in EUR millions\n30 September 2026'),
      sheet('Notes', 'All figures in USD thousands\nValues as of 30 June 2026'),
      sheet('Positions', POSITIONS),
    ]);
    expect(askedOf(reading, 'Positions')).toEqual({
      scale:
        'Are the amounts whole, in thousands or in millions? A1 of "Cover" says millions, and A1 of "Notes" says thousands.',
      currency: 'A1 of "Cover" says EUR and A1 of "Notes" says USD.',
      asOf: 'A2 of "Cover" says Sep 30, 2026, and A2 of "Notes" says Jun 30, 2026. Which of them are the figures of?',
    });
  });

  it('is a word on the sheet for another time', () => {
    const cover = 'All amounts in EUR millions\nQuarter ended 30 September 2026';
    for (const name of ['Before', 'Previous quarter', 'Prior positions', 'Opening']) {
      const reading = readSheets([sheet('Cover', cover), sheet(name, POSITIONS)]);
      expect(askedOf(reading, name).asOf, name).toBe(
        `Nothing on the sheet says which day the figures are of. A2 of "Cover" says Sep 30, 2026, and the name of the sheet says "${name}": is it that day all the same?`,
      );
    }
  });

  it('is a currency that names none', () => {
    const reading = withCover('All amounts in local currency\n30 September 2026', IN_FULL);
    expect(askedOf(reading, 'Positions')).toEqual({
      currency:
        'A1 of "Cover" says "All amounts in local currency", and that names no one currency.',
    });
  });
});

describe('amounts that the format of their cells shows in millions', () => {
  it('are what the cells hold, with the cover or a title that says millions as well', () => {
    const rows = (grid: BookGrid): BookGrid => ({
      ...grid,
      rows: grid.rows.map((row) =>
        row.map((cell, at) =>
          at > 2 && /^\d/.test(cell.text)
            ? {
                ...cell,
                text: cell.text.replaceAll(',', ''),
                kind: 'number' as const,
                shown: { dividedBy: '1000000' as const },
              }
            : cell,
        ),
      ),
    });
    const cover = sheet('Cover', 'All amounts in EUR millions', '30 September 2026');
    const byCover = readSheets([cover, rows(sheet('Positions', IN_FULL))]);
    expect(askedOf(byCover, 'Positions')).toEqual({});
    expect(firstOf(byCover, 'Positions')).toBe('22000000.00 EUR 2026-09-30');
    const byTitle = readSheets(
      rows(sheet('Positions', `Positions at 30 September 2026, EUR m\n${IN_FULL}`)),
    );
    expect(askedOf(byTitle, 'Positions')).toEqual({});
    expect(firstOf(byTitle, 'Positions')).toBe('22000000.00 EUR 2026-09-30');
  });
});

describe('what a page says that is of something else', () => {
  /** Nothing on the page is of the positions, which are read as they were without it. */
  const alone = readSheets([
    sheet('Cover', 'Portfolio monitoring book'),
    sheet('Positions', IN_FULL),
  ]);
  const says = (cover: string, name = 'Cover'): string =>
    firstOf(withCover(cover, IN_FULL, name), 'Positions');

  it('is not taken for the sheets', () => {
    expect(firstOf(alone, 'Positions')).toBe('22000000.00 USD none');
    for (const [cover, name] of [
      ['Investment Committee, 18 November 2026', 'Cover'],
      ['Valuation committee, 30 September 2026', 'Index'],
      ['Board meeting, 31 October 2026', 'Cover'],
      ['Prepared by | DO | 2026-10-31', 'Cover'],
      ['Prepared 31 October 2026', 'Cover'],
      ['Status: after the second closing on 30 September 2026', 'Cover'],
      ['Fund closed 31 March 2021', 'Cover'],
      ['Next valuation: 31 December 2026', 'Notes'],
      ['FX rates as of 30 September 2026', 'Notes'],
      ['3. Currency: Demo Summit has a EUR sleeve, 25m minimum.', 'Notes'],
      ['Placeholder Summit Growth III: value of 30 June 2026 adjusted for flows', 'Notes'],
      ['Placeholder Summit Growth III reports in EUR thousands', 'Notes'],
      ['Mock Family Office pays EUR 2m on the 22nd, agreed with DO.', 'Notes'],
      ['Fund         | Currency\nDemo Summit V | EUR\nMock Alder II | EUR', 'Notes'],
      ['Currency | Rate\nEUR | 1.08\nGBP | 1.27', 'Notes'],
      ['Questions: fund operations (SA)', 'Read me'],
      ['Budget 2027 in EUR', 'Older'],
      ['All fees are in EUR.', 'Notes'],
      ['1. Demo Summit commitments are in EUR m.', 'Notes'],
      ['Send EUR invoices to accounts by the 30 September 2026.', 'Read me'],
      ['Exchange rates: EUR/USD 1.10 at 30 June 2026', 'Read me'],
      [
        'Sheet | What it shows | Unit\nPositions | Every holding with cost and value | EUR m',
        'Contents',
      ],
      ['USD\nExample Ridgeline Fund VI reports quarterly\nEUR\nMock Alder II does not', 'Notes'],
      ['Equity ticket of EUR 25m\nTarget closing 31 December 2026', 'Cover'],
      ['All marks before 30 June 2025 are those of the managers.', 'Notes'],
      ['Paid in full by 30 September 2026\nAmounts called in full: EUR 18m', 'Read me'],
    ] as const)
      expect(says(cover, name), cover).toBe('22000000.00 USD none');
  });

  it('is the unit over the own table of a summary, which other sheets need not have', () => {
    const reading = readSheets([
      sheet(
        'Summary',
        `
        Sample Beach Co-Invest I
        Returns at 30 September 2026, USD m

        Investment            | Invested | Unrealised | Gross MOIC
        Sample Alder Software | 22.0     | 37.3       | 1.70x
        Mock Larch Aerospace  | 28.0     | 61.4       | 2.19x
        `,
      ),
      sheet('Alder', 'Sample Alder Software', '', 'Date | Cash flow\n2021-03-15 | -22000000'),
      sheet('Positions', IN_FULL),
    ]);
    expect(askedOf(reading, 'Alder')).toEqual({});
    expect(valuesOf(reading, 'Alder', 'amount')).toEqual(['-22000000.00']);
    // The day of the summary is the day of what it sums up.
    expect(firstOf(reading, 'Positions')).toBe('22000000.00 USD 2026-09-30');
    expect(askedOf(reading, 'Positions')).toEqual({});
  });

  it('is named in the question where the amounts of another sheet are small', () => {
    const reading = readSheets([
      sheet(
        'Summary',
        `
        Returns at 30 September 2026 ($m)
        Vehicle                  | Invested | Unrealised
        Sample Beach Co-Invest I | 62.6     | 110.6
        `,
      ),
      sheet('Positions', POSITIONS),
    ]);
    expect(askedOf(reading, 'Positions').scale).toBe(
      'Are the amounts whole, in thousands or in millions? Nothing on the sheet says, and most of them are small for whole amounts. A1 of "Summary" says millions of its own figures.',
    );
  });

  it('is of one sheet alone where the line is the name of that sheet', () => {
    const VALUES = `
Company              | Vehicle                  | As of      | Value
Mock Larch Aerospace | Sample Beach Co-Invest I | 2026-09-30 | 9,000,000
`;
    for (const name of ['Holdings (EUR)', 'Holdings EUR', 'Portfolio EUR'])
      for (const point of ['', '1. ']) {
        const reading = readSheets([
          sheet('Contents', `Quarterly report\n${point}${name}\n${point}Valuations`),
          sheet(name, IN_FULL),
          sheet('Valuations', VALUES),
        ]);
        expect(fixedOf(reading, name).currency, name).toBe('EUR, the name of the sheet');
        expect(fixedOf(reading, 'Valuations').currency, name).toBe(
          'USD, the currency of the book, because the sheet names none',
        );
      }
  });

  it('is all it says where the file has no other sheet', () => {
    const reading = readSheets(sheet('Cover', `All amounts in EUR millions\n${POSITIONS}`));
    expect(firstOf(reading, 'Cover')).toBe('22000000.00 EUR none');
  });
});

describe('a sheet that names no currency beside one that does', () => {
  it('is read in that of the book, in words that are true of the file', () => {
    const reading = readSheets([
      sheet('Europe', `Positions, EUR\n${IN_FULL}`),
      sheet('America', IN_FULL),
    ]);
    expect(saidLines(sheetOf(reading, 'America'))).toContain(
      'warning: Nothing on this sheet names a currency, so its amounts are read as USD, the currency of the book. The sheet "Europe" says EUR.',
    );
    expect(fixedOf(reading, 'America').currency).toBe(
      'USD, the currency of the book, because the sheet names none',
    );
  });

  it('is told so where the other sheet is not read', () => {
    const accounts = (title: string): string => `${title}
Client | Opening balance | Contributions | Distributions | Net gain | Closing balance
Sample Teachers Retirement Plan | 47,921,053 | - | (1,026,316) | 2,467,105 | 49,361,842
Mock County Pension Fund | 19,168,421 | - | (410,526) | 986,842 | 19,744,737`;
    for (const [title, said] of [
      [
        'Capital accounts by client, 30 September 2026 (USD)',
        'note: Nothing on this sheet names a currency, so its amounts are read as USD, the currency of the book. The sheet "Capital accounts" says USD.',
      ],
      [
        'Capital accounts by client, 30 September 2026 (EUR)',
        'warning: Nothing on this sheet names a currency, so its amounts are read as USD, the currency of the book. The sheet "Capital accounts" says EUR.',
      ],
      [
        'Capital accounts by client, 30 September 2026',
        'note: The file names no currency, so its amounts are read as USD, the currency of the book.',
      ],
    ] as const) {
      const reading = readSheets([
        sheet('Capital accounts', accounts(title)),
        sheet('Positions', IN_FULL),
      ]);
      expect(sheetOf(reading, 'Capital accounts').use, title).toBe(false);
      expect(saidLines(sheetOf(reading, 'Positions')), title).toContain(said);
    }
  });
});
