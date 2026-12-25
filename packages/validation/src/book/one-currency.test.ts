import { describe, expect, it } from 'vitest';
import type { BookSheetChoice } from '@pb/contracts';
import { drawnSheet, gridOf, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookCell, BookFileReading, BookGrid } from './reading.js';

/*
 * Amounts that are all in one currency (docs/08 section 19, rule 19.1; decision 0041, D26). A list
 * often says in a column what each investment is in, beside amounts somebody converted already.
 * Read by that column, dollars would go on record as euros. A total that adds them all up shows it,
 * because euros and dollars have no sum, and so does a title. Every name here is invented.
 */

const VEHICLE = 'Sample Beach Co-Invest I';
/** A list with its title and what stands under it, the currency of each investment in a column. */
const list = (under = '', { title = '', heading = 'Currency' } = {}): BookGrid =>
  drawnSheet(
    'Holdings',
    `
    ${title}
    Company               | Vehicle    | ${heading} | Cost       | Fair value | As of
    Sample Alder Software | ${VEHICLE} | EUR        | 10,800,000 | 12,900,000 | 2026-09-30
    Trial Birch Holdings  | ${VEHICLE} | USD        | 20,000,000 | 26,000,000 | 2026-09-30
    Mock Larch Aerospace  | ${VEHICLE} | GBP        | 5,300,000  | 5,700,000  | 2026-09-30
    ${under}
    `,
  );
/** The same with nothing said of the currency of any row. */
const bare = (under: string, title = ''): BookGrid =>
  drawnSheet(
    'Holdings',
    `
    ${title}
    Company               | Vehicle    | Cost       | Fair value | As of
    Sample Alder Software | ${VEHICLE} | 10,000,000 | 12,000,000 | 2026-09-30
    Mock Larch Aerospace  | ${VEHICLE} | 4,000,000  | 4,400,000  | 2026-09-30
    ${under}
    `,
  );
const answered = (fixed: Record<string, string>): BookSheetChoice[] => [
  { sheet: 'Holdings', use: true, fixed },
];
/** A number of a workbook, with the sign its format shows. */
const number = (text: string, currency?: string): BookCell => ({
  ...{ text, kind: 'number', percent: false },
  ...(currency === undefined ? {} : { shown: { currency } }),
});
/** Of each row its currency, with what is left open of it or keeps it from being placed. */
const currencies = ({ rows }: BookFileReading): string[] =>
  rows.map(({ values: { currency = null }, unsaid, findings }) =>
    [
      currency ?? 'none',
      ...(unsaid === undefined ? [] : [`unsaid by ${unsaid.by}`]),
      ...findings.flatMap(({ severity, code }) => (severity === 'error' ? code : [])),
    ].join(', '),
  );
const factOf = (reading: BookFileReading): string => {
  const fact = sheetOf(reading).fixed.find(({ field }) => field === 'currency');
  return fact === undefined ? 'none' : `${fact.value}, ${fact.from}`;
};
const asked = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field, reason }) => `${field}: ${reason}`);
const SUM = 'Total | | | 36,100,000 | 44,600,000 |';

describe('a cover that says what the amounts of its workbook are in', () => {
  const book = (says: string, choices: BookSheetChoice[] = []): BookFileReading =>
    readSheets([drawnSheet('Cover', `\n${VEHICLE}\n${says}\n`), list()], choices);
  const ALL = 'All amounts in US dollars';

  it('asks beside a column of other currencies, as a title of the sheet does', () => {
    const reading = book(ALL);
    expect(currencies(reading)).toEqual(['none, asked', 'USD', 'none, asked']);
    expect(sheetOf(reading, 'Holdings').needs.map(({ field }) => field)).toEqual(['amountsIn']);
  });

  it('is taken at its word, or leaves each in its own, as a person says', () => {
    expect(currencies(book(ALL, answered({ amountsIn: 'one' })))).toEqual(['USD', 'USD', 'USD']);
    expect(currencies(book(ALL, answered({ amountsIn: 'each' })))).toEqual(['EUR', 'USD', 'GBP']);
  });

  it.each(['All amounts in USD unless otherwise stated', 'Amounts in local currency'])(
    'leaves each in its own where it says so itself: %s',
    (says) => {
      const reading = book(says);
      expect(currencies(reading)).toEqual(['EUR', 'USD', 'GBP']);
      expect(sheetOf(reading, 'Holdings').needs).toEqual([]);
    },
  );
});

describe('a total that names the currency of rows that name none', () => {
  it.each([
    ['in brackets', 'Total (EUR) | | 14,000,000 | 16,400,000 |'],
    ['in its words', 'Total in EUR | | 14,000,000 | 16,400,000 |'],
    ['beside its amounts', 'Total | | EUR 14,000,000 | EUR 16,400,000 |'],
    ['with a sign', 'Total | | \u20ac14,000,000 | \u20ac16,400,000 |'],
    ['beside one of its amounts', 'Total | | 14,000,000 | \u20ac16,400,000 |'],
  ])('says it for them all, %s', (_, under) => {
    const reading = readSheets(bare(under));
    expect(currencies(reading)).toEqual(['EUR', 'EUR']);
    expect(factOf(reading)).toMatch(/^EUR, the total in cell [CD]5$/);
    expect(saidLines(sheetOf(reading))).toEqual([]);
    expect(asked(reading)).toEqual([]);
  });

  it('says dollars too, so nothing on record is taken for the currency of the rows', () => {
    const reading = readSheets(bare('Total | | $14,000,000 | $16,400,000 |'));
    expect(currencies(reading)).toEqual(['USD', 'USD']);
    expect(factOf(reading)).toBe('USD, the total in cell C5');
  });

  it('says it for the rows it adds up and for no others', () => {
    const reading = readSheets(
      bare(`Total EUR | | 14,000,000 | 16,400,000 |
      Trial Birch Holdings | ${VEHICLE} | 20,000,000 | 26,000,000 | 2026-09-30
      Example Cedar Foods  | ${VEHICLE} | 5,000,000  | 5,500,000  | 2026-09-30
      Total USD | | 25,000,000 | 31,500,000 |`),
    );
    expect(currencies(reading)).toEqual(['EUR', 'EUR', 'USD', 'USD']);
    expect(asked(reading)).toEqual([]);
  });

  it('is asked about where it is not their sum', () => {
    const reading = readSheets(bare('Total (EUR) | | 15,000,000 | 17,400,000 |'));
    expect(currencies(reading)).toEqual([
      'none, unsaid by asked, currency_unsure',
      'none, unsaid by asked, currency_unsure',
    ]);
    expect(asked(reading)).toEqual([
      'currency: The total in cell C5 says EUR, and it is not the sum of the rows over it.',
    ]);
  });

  it('is asked about where a title says another', () => {
    const reading = readSheets(
      bare('Total (EUR) | | 14,000,000 | 16,400,000 |', 'Holdings in USD'),
    );
    expect(currencies(reading)).toEqual(['none, currency_unsure', 'none, currency_unsure']);
    expect(asked(reading)).toEqual([
      'currency: In row 3 the title in A1 says USD and the total in cell C5 says EUR. The same is so in 1 more row.',
    ]);
  });

  it('is asked about where the column says another in every row', () => {
    const drawn = drawnSheet(
      'Holdings',
      `
      Company               | Vehicle    | Currency | Fair value | As of
      Sample Alder Software | ${VEHICLE} | EUR      | 12,000,000 | 2026-09-30
      Mock Larch Aerospace  | ${VEHICLE} | EUR      | 4,400,000  | 2026-09-30
      Total USD             |            |          | 16,400,000 |
      `,
    );
    const reading = readSheets(drawn);
    expect(currencies(reading)).toEqual(['none, currency_unsure', 'none, currency_unsure']);
    expect(asked(reading)).toEqual([
      'currency: In row 2 cell C2 says EUR and the total in cell D4 says USD. The same is so in 1 more row.',
    ]);
    expect(currencies(readSheets(drawn, answered({ currency: 'USD' })))).toEqual(['USD', 'USD']);
  });

  it('is none by the dollar sign of its format where the sheet is in euros', () => {
    const sheet = (title: string, sign: string): BookGrid =>
      gridOf('Holdings', [
        [title],
        ['Company', 'Vehicle', 'Fair value', 'As of'],
        ['Sample Alder Software', VEHICLE, number('12000000'), '30 Sep 2026'],
        ['Mock Larch Aerospace', VEHICLE, number('4400000'), '30 Sep 2026'],
        ['Total', '', number('16400000', sign), ''],
      ]);
    expect(currencies(readSheets(sheet('Holdings in EUR', '$')))).toEqual(['EUR', 'EUR']);
    // With nothing else said it is an answer, as it is beside the amounts themselves.
    expect(currencies(readSheets(sheet('Holdings', '$')))).toEqual(['USD', 'USD']);
    expect(currencies(readSheets(sheet('Holdings', '\u20ac')))).toEqual(['EUR', 'EUR']);
    expect(currencies(readSheets(sheet('Holdings in USD', '\u20ac')))).toEqual([
      'none, currency_unsure',
      'none, currency_unsure',
    ]);
  });
});

describe('a total that adds up rows in several currencies', () => {
  it('is asked about once, and only the rows wait that the answer changes', () => {
    const reading = readSheets(list(SUM));
    expect(currencies(reading)).toEqual(['none, asked', 'USD', 'none, asked']);
    expect(asked(reading)).toEqual([
      'amountsIn: The total in cell D6 adds up rows in EUR, GBP and USD, and amounts in different currencies have no sum. Are the amounts all in one currency already, or each in its own? One would be USD, because the file names none.',
    ]);
    expect(reading.rows[0]?.findings[0]?.message).toBe(
      'Cell C3 says EUR, and the total in cell D6 adds up amounts in several currencies. Say which it is.',
    );
    expect(sheetOf(reading).totals.map(({ agrees }) => agrees)).toEqual([false, false]);
  });

  it('is of amounts in one currency, once a person says so', () => {
    const reading = readSheets(list(SUM), answered({ amountsIn: 'one' }));
    expect(currencies(reading)).toEqual(['USD', 'USD', 'USD']);
    expect(factOf(reading)).toBe('USD, the currency of the book, because the file names none');
    expect(asked(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note C2: Column C, "Currency", says EUR and GBP in 2 rows. That is taken for the currency of each investment itself: the amounts are in USD.',
    ]);
    // Another one is said for the whole sheet, where the page shows this one.
    const euros = readSheets(list(SUM), answered({ amountsIn: 'one', currency: 'EUR' }));
    expect(currencies(euros)).toEqual(['EUR', 'EUR', 'EUR']);
  });

  it('adds up the rows a person leaves out as well', () => {
    const without = (fixed: Record<string, string>): BookFileReading =>
      readSheets(
        list(SUM),
        answered(fixed).map((choice) => ({ ...choice, leaveOut: [5] })),
      );
    expect(currencies(without({}))).toEqual(['none, asked', 'USD']);
    expect(asked(without({}))).toEqual(asked(readSheets(list(SUM))));
    const one = without({ amountsIn: 'one' });
    expect(currencies(one)).toEqual(['USD', 'USD']);
    // The sums of the sheet count what is left out, in the same currency as the others.
    expect(sheetOf(one).skipped.flatMap(({ says = [] }) => says)).toEqual([
      expect.objectContaining({ currency: 'USD', cost: '5300000.00' }),
    ]);
  });

  it('is asked about for a row that names no currency, too', () => {
    const blank = `Example Cedar Foods | ${VEHICLE} | | 1,000,000 | 1,000,000 | 2026-09-30
      Total | | | 37,100,000 | 45,600,000 |`;
    const read = (fixed: Record<string, string>): string[] =>
      currencies(readSheets(list(blank), answered(fixed)));
    expect(read({}).at(-1)).toBe('none, asked');
    expect(read({ amountsIn: 'one' }).at(-1)).toBe('USD');
    expect(read({ amountsIn: 'each' })).toEqual([
      ...['EUR', 'USD', 'GBP'],
      'none, unsaid by asked, currency_unsure',
    ]);
  });

  it('says nothing, once a person says that each is in its own', () => {
    const reading = readSheets(list(SUM), answered({ amountsIn: 'each' }));
    expect(currencies(reading)).toEqual(['EUR', 'USD', 'GBP']);
    expect(asked(reading)).toEqual([]);
    expect(sheetOf(reading).findings.map(({ code }) => code)).toEqual([
      'total_mixed',
      'total_mixed',
    ]);
  });

  it.each([
    ['a title names', SUM, 'Portfolio in US dollars', 'the title in A1'],
    ['it names itself', SUM.replace('Total', 'Total USD'), '', 'the total in cell D6'],
    [
      'stands beside its amounts',
      'Total | | | $36,100,000 | $44,600,000 |',
      '',
      'the total in cell D6',
    ],
    [
      'its own column names',
      'Total | | USD | 36,100,000 | 44,600,000 |',
      '',
      'the total in cell D6',
    ],
  ])('is of amounts in the one %s', (_, under, title, from) => {
    const reading = readSheets(list(under, { title }));
    expect(currencies(reading)).toEqual(['USD', 'USD', 'USD']);
    expect(factOf(reading)).toBe(`USD, ${from}`);
    expect(asked(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      `warning C2: Column C, "Currency", says EUR and GBP in 2 rows. That is taken for the currency of each investment itself: the amounts are in USD, as ${from} says${title === '' ? '' : ' and the total in cell D6 shows'}, which adds them all up.`,
    ]);
    // What a person says stands above it.
    expect(currencies(readSheets(list(under, { title }), answered({ amountsIn: 'each' })))).toEqual(
      ['EUR', 'USD', 'GBP'],
    );
  });

  it('is of amounts in the one its format shows, where somebody chose that', () => {
    const sheet = (sign: string): BookGrid =>
      gridOf('Holdings', [
        ['Company', 'Vehicle', 'Currency', 'Fair value', 'As of'],
        ['Sample Alder Software', VEHICLE, 'EUR', number('12900000', sign), '30 Sep 2026'],
        ['Trial Birch Holdings', VEHICLE, 'USD', number('26000000', sign), '30 Sep 2026'],
        ['Total', '', '', number('38900000', sign), ''],
      ]);
    const euros = readSheets(sheet('\u20ac'));
    expect(currencies(euros)).toEqual(['EUR', 'EUR']);
    expect(factOf(euros)).toBe('EUR, the total in cell D4');
    // A dollar sign is how a cell looks until someone changes it.
    const dollars = readSheets(sheet('$'));
    expect(currencies(dollars)).toEqual(['none, asked', 'USD']);
    expect(asked(dollars)).toEqual([
      'amountsIn: The total in cell D4 adds up rows in EUR and USD, and amounts in different currencies have no sum. Are the amounts all in one currency already, or each in its own? One would be USD, because the file names none.',
    ]);
  });

  it('is asked about where only rounding makes it the sum, as a rate near one would', () => {
    const drawn = (total: string): BookGrid =>
      drawnSheet(
        'Holdings',
        `
        Company               | Vehicle    | Currency | Fair value (m) | As of
        Sample Alder Software | ${VEHICLE} | CHF      | 12.9            | 2026-09-30
        Trial Birch Holdings  | ${VEHICLE} | USD      | 26.0            | 2026-09-30
        Mock Larch Aerospace  | ${VEHICLE} | CHF      | 5.7             | 2026-09-30
        ${total}
        `,
      );
    const near = readSheets(drawn('Total USD | | | 44.7 |'));
    expect(currencies(near)).toEqual(['none, asked', 'USD', 'none, asked']);
    expect(asked(near)).toEqual([
      'amountsIn: The total in cell D5 adds up rows in CHF and USD, and amounts in different currencies have no sum. Are the amounts all in one currency already, or each in its own? One would be USD, as the total in cell D5 says.',
    ]);
    expect(currencies(readSheets(drawn('Total USD | | | 44.6 |')))).toEqual(Array(3).fill('USD'));
  });

  it('is asked about where a title and the total name two', () => {
    const reading = readSheets(
      list(SUM.replace('Total', 'Total USD'), { title: 'Holdings in EUR' }),
    );
    expect(currencies(reading)).toEqual(Array(3).fill('none, currency_unsure'));
    expect(asked(reading)).toEqual([
      'currency: The title in A1 says EUR and the total in cell D6 says USD.',
    ]);
  });

  it('is asked about where another column of amounts has no such total', () => {
    const under = 'Total | | | | 44,600,000 |';
    const reading = readSheets(list(under, { title: 'Portfolio in US dollars' }));
    expect(currencies(reading)).toEqual(['none, asked', 'USD', 'none, asked']);
    expect(asked(reading)).toEqual([
      'amountsIn: The total in cell E6 adds up rows in EUR, GBP and USD, and amounts in different currencies have no sum. Are the amounts all in one currency already, or each in its own? One would be USD, as the title in A1 says.',
    ]);
  });

  it('is the same over the groups of a list, whose headings name the currencies', () => {
    const drawn = drawnSheet(
      'Holdings',
      `
      Company               | Vehicle    | Fair value | As of
      EUR investments       |            |            |
      Sample Alder Software | ${VEHICLE} | 12,900,000 | 2026-09-30
      Mock Larch Aerospace  | ${VEHICLE} | 4,400,000  | 2026-09-30
      USD investments       |            |            |
      Trial Birch Holdings  | ${VEHICLE} | 26,000,000 | 2026-09-30
      Total                 |            | 43,300,000 |
      `,
    );
    const reading = readSheets(drawn);
    expect(currencies(reading)).toEqual(['none, asked', 'none, asked', 'USD']);
    expect(asked(reading)).toEqual([
      'amountsIn: The total in cell C7 adds up rows in EUR and USD, and amounts in different currencies have no sum. Are the amounts all in one currency already, or each in its own? One would be USD, because the file names none.',
    ]);
    expect(currencies(readSheets(drawn, answered({ amountsIn: 'one' })))).toEqual(
      Array(3).fill('USD'),
    );
    expect(currencies(readSheets(drawn, answered({ amountsIn: 'each' })))).toEqual([
      'EUR',
      'EUR',
      'USD',
    ]);
  });

  it('proves nothing where the rows are of one, are nought, or carry their own signs', () => {
    const inEuros = readSheets(
      drawnSheet(
        'Holdings',
        `
        Company               | Vehicle    | Currency | Fair value | As of
        Sample Alder Software | ${VEHICLE} | EUR      | 12,900,000 | 2026-09-30
        Trial Birch Holdings  | ${VEHICLE} | USD      | 0          | 2026-09-30
        Mock Larch Aerospace  | ${VEHICLE} | EUR      | 4,400,000  | 2026-09-30
        Total                 |            |          | 17,300,000 |
        `,
      ),
    );
    expect(currencies(inEuros)).toEqual(['EUR', 'USD', 'EUR']);
    const signed = readSheets(
      drawnSheet(
        'Holdings',
        `
        Company               | Vehicle    | Fair value  | As of
        Sample Alder Software | ${VEHICLE} | \u20ac12,900,000 | 2026-09-30
        Trial Birch Holdings  | ${VEHICLE} | $26,000,000 | 2026-09-30
        Total                 |            | 38,900,000  |
        `,
      ),
    );
    expect(currencies(signed)).toEqual(['EUR', 'USD']);
    expect([asked(inEuros), asked(signed)]).toEqual([[], []]);
  });

  it('is no proof where it is another figure, as one that somebody converted is', () => {
    const reading = readSheets(list('Total USD | | | 38,590,000 | 47,300,000 |'));
    expect(currencies(reading)).toEqual(['EUR', 'USD', 'GBP']);
    expect(asked(reading)).toEqual([]);
  });
});

describe('a title that names one currency over a column of several', () => {
  const titled = (fixed?: Record<string, string>): BookFileReading =>
    readSheets(
      list('', { title: 'Portfolio overview (USD)' }),
      fixed === undefined ? undefined : answered(fixed),
    );

  it('is asked about once, since either can be what the amounts are in', () => {
    const reading = titled();
    expect(currencies(reading)).toEqual(['none, asked', 'USD', 'none, asked']);
    expect(asked(reading)).toEqual([
      'amountsIn: The title in A1 says USD, and column C, "Currency", says EUR and GBP in 2 rows. Are the amounts all in one currency already, or each in its own? One would be USD, as the title in A1 says.',
    ]);
  });

  it('is what they are in, or what they are not, as a person says', () => {
    const one = titled({ amountsIn: 'one' });
    expect(currencies(one)).toEqual(['USD', 'USD', 'USD']);
    expect(factOf(one)).toBe('USD, the title in A1');
    const each = titled({ amountsIn: 'each' });
    expect(currencies(each)).toEqual(['EUR', 'USD', 'GBP']);
    expect([asked(one), asked(each), saidLines(sheetOf(each))]).toEqual([[], [], []]);
  });
});

describe('two blocks of a sheet, each under a title and headings of its own', () => {
  const HEADINGS = 'Company | Vehicle | Cost | Fair value | As of';
  const ALDER = `Sample Alder Software | ${VEHICLE} | 10,000,000 | 12,000,000 | 2026-09-30`;
  const BIRCH = `Trial Birch Holdings | ${VEHICLE} | 20,000,000 | 26,000,000 | 2026-09-30`;
  const LARCH = `Mock Larch Aerospace | ${VEHICLE} | 4,000,000 | 4,400,000 | 2026-09-30`;
  const blocks = (...lines: string[]): BookFileReading =>
    readSheets(drawnSheet('Data', `\n${lines.join('\n')}\n`));

  it('are each in the currency of its own title', () => {
    for (const [first, second] of [
      ['Holdings (USD)', 'Holdings (EUR)'],
      ['Holdings USD', 'Holdings EUR'],
      ['Holdings: USD', 'Holdings: EUR'],
      ['USD', 'EUR'],
    ]) {
      const reading = blocks(first ?? '', HEADINGS, BIRCH, '', second ?? '', HEADINGS, ALDER);
      expect(currencies(reading), first).toEqual(['USD', 'EUR']);
      expect(asked(reading), first).toEqual([]);
    }
  });

  it('are asked about under a title over them all', () => {
    for (const lines of [
      // Over the title of the first block stands one of the whole sheet.
      ['All amounts in USD', 'Holdings (USD)', HEADINGS, BIRCH, '', 'Holdings (EUR)', HEADINGS],
      // The first rows have a heading too, so the title is over all of them.
      ['Portfolio (USD)', HEADINGS, 'USD investments', BIRCH, 'EUR investments', HEADINGS],
      // The headings do not come again, so the lines are over groups of one list.
      ['Portfolio (USD)', HEADINGS, BIRCH, 'EUR investments'],
    ])
      expect(currencies(blocks(...lines, ALDER)), lines.join('/')).toEqual(['USD', 'none, asked']);
  });

  it('keep the total of each block', () => {
    const total = (cost: string, value: string): string => `Total | | ${cost} | ${value} |`;
    const reading = blocks(
      ...['Holdings (USD)', HEADINGS, BIRCH, total('20,000,000', '26,000,000'), ''],
      ...['Holdings (EUR)', HEADINGS, ALDER, LARCH, total('14,000,000', '16,400,000')],
    );
    expect(currencies(reading)).toEqual(['USD', 'EUR', 'EUR']);
    expect(asked(reading)).toEqual([]);
    expect(sheetOf(reading).totals.map(({ agrees }) => agrees)).toEqual([true, true, true, true]);
  });
});

describe('a total in another currency than its rows', () => {
  it('is not held against them, and no row is said to be missing', () => {
    const under = `Total USD | | | 25,000,000 | 31,500,000 |
      Total EUR | | | 20,000,000 | 25,200,000 |`;
    const reading = readSheets(
      drawnSheet(
        'Holdings',
        `
        Company              | Vehicle    | Currency | Cost       | Fair value | As of
        Trial Birch Holdings | ${VEHICLE} | USD      | 20,000,000 | 26,000,000 | 2026-09-30
        Example Cedar Foods  | ${VEHICLE} | USD      | 5,000,000  | 5,500,000  | 2026-09-30
        ${under}
        `,
      ),
    );
    expect(currencies(reading)).toEqual(['USD', 'USD']);
    expect(sheetOf(reading).totals.map(({ agrees, currency }) => [agrees, currency])).toEqual([
      ...[
        [true, undefined],
        [true, undefined],
      ],
      ...[
        [false, 'EUR'],
        [false, 'EUR'],
      ],
    ]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note D5: Cell D5 states 20,000,000.00 for the cost in EUR. The rows it covers are in USD, so there is no sum to hold it against.',
      'note E5: Cell E5 states 25,200,000.00 for the value in EUR. The rows it covers are in USD, so there is no sum to hold it against.',
    ]);
  });
});
