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

  it.each(['Unit', 'Amounts in'])('is what the amounts are in under "%s"', (heading) => {
    const reading = holdings(heading, ['EUR', 'USD', 'EUR']);
    expect(valuesOf(reading)).toEqual(['3500000.00 EUR', '4500000.00 USD', '5500000.00 EUR']);
    expect(reading.sheets[0]?.needs).toEqual([]);
    expect(saidOf(reading)).toEqual([
      `note: Column D, "${heading}", is read as the currency. Check that this is right.`,
    ]);
  });

  it.each(['Local', 'Reported in', 'Notes', 'Tranche', 'Region', 'Lead', ''])(
    'is asked about under any other heading: "%s"',
    (heading) => {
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
    },
  );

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
