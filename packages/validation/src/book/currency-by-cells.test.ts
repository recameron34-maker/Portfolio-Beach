import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets } from './fixtures.js';

/*
 * A currency in the cells of a column that is not headed as one (decision 0041, D26): in the type
 * of a payment, "Capital call (EUR)", or alone under "Unit", "Local" or no heading at all. Every
 * name and figure is invented.
 */

const payments = (
  title: string,
  lines: readonly (readonly [type: string, amount: string])[],
  choices: Parameters<typeof readSheets>[1] = [],
): ReturnType<typeof readSheets> =>
  readSheets(
    drawnSheet(
      'Payments',
      [
        '',
        title,
        'Date | Company | Vehicle | Type | Amount',
        ...lines.map(([type, amount], i) =>
          type.startsWith('Total')
            ? `${type} | | | | ${amount}`
            : `2024-0${i + 1}-15 | Trial Birch Works | Sample Shore Co-Invest I | ${type} | ${amount}`,
        ),
        '',
      ].join('\n'),
    ),
    choices,
  );
const rowsOf = ({ rows }: ReturnType<typeof readSheets>): string[] =>
  rows.map(({ values: { flowType, amount, currency } }) =>
    [flowType?.replace('flow_type.', ''), amount, currency].map((one) => one ?? '-').join(' '),
  );
const saidOf = ({ sheets }: ReturnType<typeof readSheets>): string[] =>
  sheets.flatMap(({ needs, findings }) => [
    ...needs.map(({ field, reason }) => `${field}: ${reason}`),
    ...findings.map(({ severity, message }) => `${severity}: ${message}`),
  ]);

describe('a type of payment that names a currency', () => {
  it.each([
    'Capital call (EUR)',
    'Capital call EUR',
    'Capital call in EUR',
    'Capital call (\u20ac)',
  ])('says what its amount is in: %s', (call) => {
    const reading = payments('Payments of the year', [
      [call, '1,000,000'],
      [call.replace('Capital call', 'Distribution'), '250,000'],
    ]);
    expect(rowsOf(reading)).toEqual(['contribution 1000000.00 EUR', 'distribution 250000.00 EUR']);
    expect(saidOf(reading).join('\n')).not.toContain('names no currency');
    expect(reading.sheets[0]?.needs).toEqual([]);
  });

  it('says it of each payment where they are in two', () => {
    const reading = payments('Payments of the year', [
      ['Capital call (EUR)', '1,000,000'],
      ['Capital call (USD)', '2,000,000'],
      ['EUR distribution', '250,000'],
    ]);
    expect(rowsOf(reading)).toEqual([
      'contribution 1000000.00 EUR',
      'contribution 2000000.00 USD',
      'distribution 250000.00 EUR',
    ]);
  });

  it('leaves the one that says nothing open beside others in two', () => {
    const reading = payments('Payments of the year', [
      ['Capital call (EUR)', '1,000,000'],
      ['Capital call (USD)', '2,000,000'],
      ['Distribution', '250,000'],
    ]);
    expect(rowsOf(reading)).toEqual([
      'contribution 1000000.00 EUR',
      'contribution 2000000.00 USD',
      'distribution 250000.00 -',
    ]);
  });

  it('says nothing of the payments whose type names none, which can be in that of the book', () => {
    const reading = payments('Payments of the year', [
      ['Capital call', '1,000,000'],
      ['Capital call (EUR)', '2,000,000'],
      ['Distribution', '250,000'],
    ]);
    expect(rowsOf(reading)).toEqual([
      'contribution 1000000.00 -',
      'contribution 2000000.00 EUR',
      'distribution 250000.00 -',
    ]);
    expect(reading.rows[0]?.unsaid).toEqual({ by: 'asked' });
    expect(reading.sheets[0]?.needs).toEqual([
      {
        field: 'currency',
        label: 'Currency',
        reason:
          'In row 3 cell D3 names no currency, and the sheet has EUR. The same is so in 1 more row. The other row is in EUR, and an answer here is for every row.',
      },
    ]);
  });

  it('is asked about where their total adds them up as one', () => {
    const lines = [
      ['Capital call (EUR)', '1,000,000'],
      ['Capital call (USD)', '2,000,000'],
      ['Total', '3,000,000'],
    ] as const;
    const reading = payments('Payments of the year', lines);
    expect(reading.sheets[0]?.needs.map(({ field }) => field)).toEqual(['amountsIn']);
    const answered = payments('Payments of the year', lines, [
      { sheet: 'Payments', use: true, fixed: { amountsIn: 'each' } },
    ]);
    expect(rowsOf(answered)).toEqual([
      'contribution 1000000.00 EUR',
      'contribution 2000000.00 USD',
    ]);
  });

  it('names none where it speaks of an exchange', () => {
    const reading = payments('Payments of the year', [
      ['Capital call', '1,000,000'],
      ['Fee for the exchange of USD to EUR', '2,000'],
    ]);
    expect(rowsOf(reading)[0]).toBe('contribution 1000000.00 USD');
    expect(rowsOf(reading)[1]).toMatch(/ 2000\.00 USD$/);
  });
});

describe('a column that holds nothing but currencies', () => {
  const COMPANIES = ['Trial Birch Works', 'Trial Oak Works', 'Trial Elm Works'];
  const holdings = (
    heading: string,
    cells: readonly string[],
    {
      title = 'Holdings as of 31 December 2024',
      value = 'Fair value',
      names = COMPANIES,
      amounts = ['3,500,000', '4,500,000', '5,500,000'],
      choices = [] as Parameters<typeof readSheets>[1],
    } = {},
  ): ReturnType<typeof readSheets> =>
    readSheets(
      drawnSheet(
        'Data',
        [
          '',
          title,
          `Company | Vehicle | ${value} | ${heading}`,
          ...cells.map(
            (cell, i) =>
              `${names[i] ?? ''} | Sample Shore Co-Invest I | ${amounts[i] ?? ''} | ${cell}`,
          ),
          '',
        ].join('\n'),
      ),
      choices,
    );
  const valuesOf = ({ rows }: ReturnType<typeof readSheets>): string[] =>
    rows.map(({ values: { value, currency } }) => `${value ?? '-'} ${currency ?? '-'}`);

  it.each([
    'Unit',
    'Amounts in',
    'Reported in',
    'Denominated in',
    'Valuation currency',
    'Vehicle currency',
    'Original ccy',
  ])('is what the amounts are in under "%s"', (heading) => {
    const reading = holdings(heading, ['EUR', 'USD', 'EUR']);
    expect(valuesOf(reading)).toEqual(['3500000.00 EUR', '4500000.00 USD', '5500000.00 EUR']);
    expect(reading.sheets[0]?.needs).toEqual([]);
    expect(saidOf(reading)).toEqual([
      `note: Column D, "${heading}", is read as the currency. Check that this is right.`,
    ]);
  });

  it.each([
    'Local',
    'Notes',
    'Tranche',
    'Region',
    'Lead',
    'Hedge currency',
    'Currency exposure',
    '',
  ])('is asked about under any other heading: "%s"', (heading) => {
    const asked = holdings(heading, ['EUR', 'USD', 'EUR']);
    const words = heading === '' ? 'column D' : `column D, "${heading}",`;
    expect(asked.sheets[0]?.needs.map(({ reason }) => reason)).toEqual([
      `No heading says what currency the amounts are in, and ${words} says EUR in 2 rows. Are the amounts all in one currency already, or each in its own? One would be USD, because the file names none.`,
    ]);
    expect(valuesOf(asked)).toEqual(['3500000.00 -', '4500000.00 USD', '5500000.00 -']);
    const [each, one] = ['each', 'one'].map((amountsIn) =>
      valuesOf(
        holdings(heading, ['EUR', 'USD', 'EUR'], {
          choices: [{ sheet: 'Data', use: true, fixed: { amountsIn } }],
        }),
      ),
    );
    expect(each).toEqual(['3500000.00 EUR', '4500000.00 USD', '5500000.00 EUR']);
    expect(one).toEqual(['3500000.00 USD', '4500000.00 USD', '5500000.00 USD']);
  });

  it('is none where its cells are people, or say more than that somewhere', () => {
    expect(valuesOf(holdings('Lead', ['Ron', 'Ron', 'Ron']))[0]).toBe('3500000.00 USD');
    const many = Array.from({ length: 400 }, (_, i) => (i === 399 ? 'Sold in May' : 'EUR'));
    const names = many.map((_, i) => `Trial Works ${String(i + 1)}`);
    const reading = holdings('Notes', many, { names, amounts: many.map(() => '3,500,000') });
    expect(new Set(valuesOf(reading))).toEqual(new Set(['3500000.00 USD']));
  });

  it.each([
    ['Unit', 'EUR m', 'EUR'],
    ['Unit', '$m', 'USD'],
    ['Currency', 'GBP millions', 'GBP'],
  ])('says the unit of the amounts as well: "%s" over "%s"', (heading, cell, currency) => {
    const reading = holdings(heading, [cell, cell], { amounts: ['3.5', '42.25'] });
    expect(valuesOf(reading)).toEqual([`3500000.00 ${currency}`, `42250000.00 ${currency}`]);
    expect(reading.sheets[0]?.needs).toEqual([]);
    expect(saidOf(reading)).toContain('note: Amounts are read in millions, as cell D3 says.');
  });

  it('is asked about where it gives more than one unit', () => {
    const reading = holdings('Unit', ['EUR m', 'EUR 000'], { amounts: ['3.5', '42250'] });
    expect(reading.sheets[0]?.needs.map(({ field }) => field)).toEqual(['scale']);
  });

  it.each(['JPY 1,000', 'JPY 000', 'JPY k'])(
    'is no unit of a rate, which would be the dollars of many: "%s"',
    (cell) => {
      const { rows } = readSheets(
        drawnSheet(
          'Rates',
          `
Exchange rates in US dollars
Date | Currency | Rate
2024-12-31 | EUR | 1.0389
2024-12-31 | ${cell} | 6.36
`,
        ),
      );
      expect(rows.map(({ values: { currency } }) => currency)).toEqual(['EUR', null]);
      expect(rows[1]?.findings.map(({ code }) => code)).toEqual(['unknown_currency']);
    },
  );

  it('leaves the rows it says nothing for open', () => {
    const reading = holdings('Unit', ['EUR', '', 'EUR']);
    expect(valuesOf(reading)).toEqual(['3500000.00 EUR', '4500000.00 -', '5500000.00 EUR']);
    expect(reading.sheets[0]?.needs.map(({ reason }) => reason)).toEqual([
      'In row 4 cell D4 names no currency, and the sheet has EUR. The other 2 rows are in EUR, and an answer here is for every row.',
    ]);
  });

  it('is asked about where the title says another', () => {
    const reading = holdings('Unit', ['EUR', 'USD', 'EUR'], {
      title: 'Holdings as of 31 December 2024 (USD)',
    });
    expect(reading.sheets[0]?.needs.map(({ field }) => field)).toEqual(['amountsIn']);
  });

  it('says nothing of amounts whose heading names their currency', () => {
    const reading = holdings('Sleeve', ['EUR', 'USD', 'EUR'], { value: 'Fair value (USD)' });
    expect(valuesOf(reading)).toEqual(['3500000.00 USD', '4500000.00 USD', '5500000.00 USD']);
    expect(reading.sheets[0]?.needs).toEqual([]);
  });

  it('is not read where a person left it out', () => {
    const reading = holdings('Unit', ['EUR', 'USD', 'EUR'], {
      choices: [{ sheet: 'Data', use: true, columns: { D: null } }],
    });
    expect(valuesOf(reading)).toEqual(['3500000.00 USD', '4500000.00 USD', '5500000.00 USD']);
  });

  it('is known on a page with a label beside each value', () => {
    const page = (label: string): ReturnType<typeof readSheets> =>
      readSheets(
        drawnSheet(
          'Data',
          `
Trial Birch Works
${label} | EUR
Cost | 1,000,000
Fair value | 1,500,000
Vehicle | Sample Shore Co-Invest I
As of | 2024-12-31
`,
        ),
      );
    for (const label of ['Unit', 'Valuation currency', 'Reported in'])
      expect(valuesOf(page(label))).toEqual(['1500000.00 EUR']);
    expect(page('Region').sheets[0]?.needs.map(({ field }) => field)).toEqual(['amountsIn']);
  });

  it('adds up the tranches of one company only where a person says they are in one', () => {
    const errorsOf = (amountsIn?: string): unknown[][] =>
      holdings('Tranche', ['EUR', 'USD'], {
        names: ['Trial Birch Works', 'Trial Birch Works'],
        choices:
          amountsIn === undefined ? [] : [{ sheet: 'Data', use: true, fixed: { amountsIn } }],
      }).rows.map(({ values: { value }, findings }) => [
        value,
        ...findings.flatMap(({ severity, code }) => (severity === 'error' ? code : [])),
      ]);
    expect(errorsOf()).toEqual([['8000000.00', 'asked']]);
    expect(errorsOf('one')).toEqual([['8000000.00']]);
    expect(errorsOf('each')).toEqual([
      ['3500000.00', 'lines_apart'],
      ['4500000.00', 'lines_apart'],
    ]);
  });
});

describe('two columns that say a currency', () => {
  const holdings = (
    [one, other]: readonly [string, string],
    rows: readonly (readonly [string, string])[],
    { title = '', choice = {} } = {},
  ): ReturnType<typeof readSheets> =>
    readSheets(
      drawnSheet(
        'Data',
        [
          '',
          `Holdings as of 31 December 2024${title}`,
          `Company | Vehicle | Fair value | ${one} | ${other}`,
          ...rows.map(
            (cells, i) =>
              `Trial Works ${String(i + 1)} | Sample Shore Co-Invest I | ${String(i + 3)},500,000 | ${cells.join(' | ')}`,
          ),
          '',
        ].join('\n'),
      ),
      [{ sheet: 'Data', use: true, ...choice }],
    );
  const codesOf = ({ rows }: ReturnType<typeof readSheets>): unknown[] =>
    rows.map(({ values: { currency } }) => currency);
  const askedOf = ({ sheets }: ReturnType<typeof readSheets>): string[] =>
    sheets.flatMap(({ needs }) => needs.map(({ field, reason }) => `${field}: ${reason}`));
  const APART = [
    ['GBP', 'EUR'],
    ['SEK', 'EUR'],
  ] as const;

  it.each([
    ['Local currency', 'Fund currency'],
    ['Currency', 'Reporting currency'],
    ['Original currency', 'Converted to'],
    ['Local', 'Fund'],
  ])('is asked about where one says the same for all: "%s" and "%s"', (own, all) => {
    const asked = [
      `amountsIn: Column E ("${all}") says EUR, and column D, "${own}", says GBP and SEK in 2 rows. Are the amounts all in one currency already, or each in its own? One would be EUR, as column E ("${all}") says.`,
    ];
    expect(askedOf(holdings([own, all], APART))).toEqual(asked);
    const answered = (amountsIn: string): unknown[] =>
      codesOf(holdings([own, all], APART, { choice: { fixed: { amountsIn } } }));
    expect(answered('one')).toEqual(['EUR', 'EUR']);
    expect(answered('each')).toEqual(['GBP', 'SEK']);
  });

  it('is asked about in the same way whichever stands first', () => {
    const turned = APART.map(([own, all]) => [all, own] as const);
    expect(askedOf(holdings(['Fund currency', 'Local currency'], turned))).toEqual([
      'amountsIn: Column D ("Fund currency") says EUR, and column E, "Local currency", says GBP and SEK in 2 rows. Are the amounts all in one currency already, or each in its own? One would be EUR, as column D ("Fund currency") says.',
    ]);
  });

  it('is asked about where both say several', () => {
    const heads = ['Local currency', 'Vehicle currency'] as const;
    const rows = [
      ['GBP', 'EUR'],
      ['USD', 'EUR'],
      ['USD', 'USD'],
    ] as const;
    const reading = holdings(heads, rows);
    expect(askedOf(reading)).toEqual([
      'amountsIn: Column E ("Vehicle currency") says EUR and USD, and column D, "Local currency", says GBP in 1 row. Are the amounts all in one currency already, or each in its own? One would be USD, because the file names none. If they are in what column E says, choose it as the currency.',
    ]);
    // What the two agree on is settled, and a row in dollars beside euros is not.
    expect(codesOf(reading)).toEqual([null, null, 'USD']);
    const answered = (choice: object): unknown[] => codesOf(holdings(heads, rows, { choice }));
    expect(answered({ fixed: { amountsIn: 'each' } })).toEqual(['GBP', 'USD', 'USD']);
    expect(answered({ fixed: { amountsIn: 'one' } })).toEqual(['USD', 'USD', 'USD']);
    const chosen = holdings(heads, rows, { choice: { columns: { E: 'currency' } } });
    expect([askedOf(chosen), codesOf(chosen)]).toEqual([[], ['EUR', 'EUR', 'USD']]);
  });

  it('is asked about where one of them says that all are in dollars', () => {
    const reading = holdings(
      ['Currency', 'Vehicle currency'],
      [
        ['USD', 'EUR'],
        ['USD', 'GBP'],
        ['USD', 'USD'],
      ],
    );
    expect(askedOf(reading)).toEqual([
      'amountsIn: Column D ("Currency") says USD, and column E, "Vehicle currency", says EUR and GBP in 2 rows. Are the amounts all in one currency already, or each in its own? One would be USD, as column D ("Currency") says.',
    ]);
  });

  it('is settled by a title that says each amount is in its own', () => {
    const title = ' (in local currency)';
    const own = holdings(['Local currency', 'Fund currency'], APART, { title });
    expect([askedOf(own), codesOf(own)]).toEqual([[], ['GBP', 'SEK']]);
    // It is not said of the other column, whichever of them names more.
    const other = holdings(
      ['Local currency', 'Fund currency'],
      [
        ['SEK', 'EUR'],
        ['SEK', 'GBP'],
      ],
      { title },
    );
    expect(codesOf(other)).toEqual([null, null]);
  });

  it('is no question where they say the same, or where one is of something else', () => {
    const same = holdings(
      ['Local currency', 'Fund currency'],
      [
        ['EUR', 'EUR'],
        ['USD', 'USD'],
      ],
    );
    expect([askedOf(same), codesOf(same)]).toEqual([[], ['EUR', 'USD']]);
    const hedged = holdings(['Currency', 'Hedge currency'], APART);
    expect([askedOf(hedged), codesOf(hedged)]).toEqual([[], ['GBP', 'SEK']]);
  });

  it('is settled by the one that is filled', () => {
    const rows = [
      ['', 'EUR'],
      ['', 'USD'],
    ] as const;
    expect(codesOf(holdings(['Currency', 'Fund currency'], rows))).toEqual(['EUR', 'USD']);
    // Row by row as well: a blank beside euros is no krona, whatever the other rows are in.
    const partly = holdings(
      ['Local currency', 'Fund currency'],
      [
        ['', 'EUR'],
        ['SEK', 'EUR'],
        ['GBP', 'EUR'],
      ],
      { choice: { fixed: { amountsIn: 'each' } } },
    );
    expect(codesOf(partly)).toEqual(['EUR', 'SEK', 'GBP']);
  });

  it.each([
    ['Fund currency', 'Local currency', 'Cost (local)', ['EUR', 'EUR']],
    ['Base currency', 'Local currency', 'Local cost', ['EUR', 'EUR']],
    ['Local currency', 'Base currency', 'Local cost', ['GBP', 'SEK']],
    ['Local currency', 'Base currency', 'Cost (base)', ['EUR', 'EUR']],
    ['Local currency', 'Fund currency', 'Cost in fund currency', ['EUR', 'EUR']],
    ['Notes', 'Local', 'Cost (local)', ['EUR', 'EUR']],
  ])(
    'is the one that the amounts speak of: "%s" and "%s" beside "%s"',
    (one, other, cost, codes) => {
      const reading = readSheets(
        drawnSheet(
          'Data',
          `
Holdings as of 31 December 2024
Company | Vehicle | ${one} | ${other} | ${cost}
Trial Birch Works | Sample Shore Co-Invest I | GBP | EUR | 3,500,000
Trial Oak Works | Sample Shore Co-Invest I | SEK | EUR | 4,500,000
`,
        ),
      );
      expect([askedOf(reading), codesOf(reading)]).toEqual([[], codes]);
    },
  );

  it.each([
    ['Base currency', 'Investment currency'],
    ['Vehicle currency', 'Commitment currency'],
  ])('is the first where a list gives no amounts: "%s" and "%s"', (one, other) => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
Vehicle | Type | ${one} | ${other}
Sample Shore Co-Invest I | Co-invest | USD | EUR
Sample Elbow Co-Invest | Co-invest | USD | GBP
`,
      ),
    );
    expect([askedOf(reading), codesOf(reading)]).toEqual([[], ['USD', 'USD']]);
  });

  it('leaves the word to a title', () => {
    const [asked = ''] = askedOf(
      holdings(['Local currency', 'Fund currency'], APART, { title: ' (USD)' }),
    );
    expect(asked).toContain('The title in A1 says USD, and column D, "Local currency", says');
  });
});
