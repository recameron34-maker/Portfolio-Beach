import { describe, expect, it } from 'vitest';
import {
  columnLines,
  dateCell,
  drawnSheet,
  gridOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';
import { isMoreThanAny, isWrongWayRound } from './currencies.js';
import { readCell, PLAIN_STYLE } from './values.js';
import { bookField } from './kinds.js';
import { rateHeading } from './rate-words.js';

/*
 * What a currency was worth in US dollars (decision 0041, D26): a sheet of them is read for what
 * it is, in the entry workbook and in a team's own words, and a rate that is not in dollars, or is
 * the other way round, is never taken for one that is.
 */

const read = (name: string, ...lines: string[]): BookFileReading =>
  readSheets(drawnSheet(name, ['', ...lines, ''].join('\n')));
/** Each row as "2026-09-30 EUR 1.0832". */
const ratesOf = ({ rows }: BookFileReading): string[] =>
  rows.map(({ values: { date, currency, dollars } }) =>
    [date, currency, dollars].map((value) => value ?? 'none').join(' '),
  );

describe('a sheet of exchange rates', () => {
  it('gives what one unit was worth in dollars, day by day', () => {
    const reading = read(
      'FX rates',
      'Date       | Currency | Rate to USD | Source',
      '2026-06-30 | EUR      | 1.0832      | Custodian',
      '2026-06-30 | GBP      | 1.2701      | Custodian',
      '2026-09-30 | JPY      | 0.00669012  | Custodian',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'exchange_rate', needs: [] });
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Date: date',
      'B Currency: currency',
      'C Rate to USD: dollars',
      'D Source: note',
    ]);
    expect(ratesOf(reading)).toEqual([
      '2026-06-30 EUR 1.0832',
      '2026-06-30 GBP 1.2701',
      '2026-09-30 JPY 0.00669012',
    ]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
    // The currency is what each rate is of. No amount stands on the sheet to be in one.
    expect(saidLines(sheetOf(reading))).toEqual([]);
  });

  it.each([
    ['a number of the workbook', '1.293', 'number'],
    ['a text with a point', '1.293', 'text'],
    ['a text with a comma', '1,293', 'text'],
  ] as const)('takes three places for what they are in %s, and asks nothing', (_, text, kind) => {
    // One unit of no currency is worth a thousand dollars.
    const reading = readSheets(
      gridOf('Rates', [
        ['Date', 'Currency', 'Rate to USD'],
        [dateCell('2026-06-30'), 'GBP', { text, kind, percent: false }],
        [dateCell('2026-09-30'), 'GBP', { text, kind, percent: false }],
      ]),
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'exchange_rate', needs: [] });
    expect(ratesOf(reading)).toEqual(['2026-06-30 GBP 1.293', '2026-09-30 GBP 1.293']);
  });

  it.each([
    'USD per unit',
    'US dollars for one unit',
    'US$ per 1 unit',
    'USD equivalent',
    'Exchange rate',
    'FX rate',
    'Spot rate',
    'Closing rate (USD)',
    'Rate',
  ])('knows the rate under "%s"', (heading) => {
    const reading = read(
      'Exchange rates',
      `Quarter end | CCY | ${heading}`,
      '2026-06-30  | EUR | 1.0832',
      '2026-09-30  | EUR | 1.1102',
    );
    expect(sheetOf(reading), heading).toMatchObject({ kind: 'exchange_rate', needs: [] });
    expect(ratesOf(reading), heading).toEqual(['2026-06-30 EUR 1.0832', '2026-09-30 EUR 1.1102']);
  });

  it('takes a dollar sign beside a rate for what it is, and no other sign', () => {
    const dollars = bookField('exchange_rate', 'dollars');
    if (dollars === undefined) throw new Error('no such field');
    const rate = (text: string): string | null | undefined => {
      const cell = { text, kind: 'text', percent: false } as const;
      const { value, problem } = readCell(dollars, cell, PLAIN_STYLE, {
        bookCurrency: 'USD',
        lists: new Map(),
        terms: new Map(),
      });
      return problem?.message ?? value;
    };
    expect(rate('$1.0832')).toBe('1.0832');
    expect(rate('USD 1.0832')).toBe('1.0832');
    for (const text of ['0.92 EUR', '\u20ac0.92', '1.08x', '108%', '1.2m'])
      expect(rate(text), text).toMatch(
        /is not what one unit was worth in US dollars this can read/,
      );
    expect(rate('0')).toMatch(/cannot be zero/);
    expect(rate('-1.08')).toMatch(/is negative/);
    expect(rate('n/a')).toBeNull();
  });

  it('takes the day from the title over the rates', () => {
    const reading = read(
      'FX',
      'Exchange rates as of 30 September 2026',
      '',
      'Currency | USD per unit',
      'EUR      | 1.0832',
      'GBP      | 1.2701',
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'exchange_rate', needs: [] });
    expect(ratesOf(reading)).toEqual(['2026-09-30 EUR 1.0832', '2026-09-30 GBP 1.2701']);
  });

  it.each([
    ['its day and its base', 'As of | 2026-09-30', 'Base currency | USD'],
    [
      'its day, its base and its source',
      'As of | 2026-09-30',
      'Base currency | USD',
      'Source | Desk',
    ],
    ['its day and its source', 'As of | 2026-09-30', 'Source | Desk'],
  ])('is a list under %s, and no page about one thing', (_, ...over) => {
    // "Currency | Rate" is two headings: beside the label "Currency" of a page stands a currency.
    const rates = ['EUR | 1.1741', 'GBP | 1.3441', 'JPY | 0.0067'];
    const taken = ['2026-09-30 EUR 1.1741', '2026-09-30 GBP 1.3441', '2026-09-30 JPY 0.0067'];
    for (const [under, count] of [
      [rates, 3],
      [rates.slice(0, 1), 1],
    ] as const) {
      const reading = read('FX rates', ...over, 'Currency | Rate', ...under);
      expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'exchange_rate', needs: [] });
      expect(ratesOf(reading)).toEqual(taken.slice(0, count));
    }
    const wide = read(
      'FX rates',
      ...over.map((line) => `${line} |`),
      'Currency | Rate | Comment',
      ...rates.map((line) => `${line} | from the desk`),
    );
    expect(ratesOf(wide)).toEqual(taken);
  });

  it('is no list where a page about one thing names its currency', () => {
    const reading = read(
      'Deal',
      'Trial Cedar Holdings |',
      'Vehicle | Sample Beach Co-Invest I',
      'As of | 2026-09-30',
      'Currency | EUR',
      'Invested capital | 25,000,000',
      'Fair value | 41,500,000',
    );
    expect(rowLines(reading)).toHaveLength(1);
    expect(reading.rows[0]).toMatchObject({ kind: 'holding', values: { currency: 'EUR' } });
  });

  it('reads rates in dollars out of a list that says so in a column', () => {
    const reading = read(
      'FX rates',
      'Date       | From currency | To currency | Rate',
      '2026-06-30 | EUR           | USD         | 1.0832',
      '2026-06-30 | EUR           | GBP         | 0.8528',
      '2026-06-30 | GBP           | USD         | 1.2701',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'exchange_rate' });
    const [first, second, third] = reading.rows;
    expect(first?.findings).toEqual([]);
    expect(third?.findings).toEqual([]);
    expect(second?.findings).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'other_currency',
        message:
          'Cell C3 says this rate is in GBP. The book keeps what one unit was worth in US dollars, so this row cannot be taken in.',
      }),
    ]);
  });

  it('leaves out how much of the currency one dollar bought', () => {
    const reading = read(
      'FX rates',
      'Date       | Currency | Units per USD | USD per unit',
      '2026-06-30 | EUR      | 0.92319       | 1.0832',
    );
    expect(columnLines(sheetOf(reading))).toContain('C Units per USD: none');
    expect(ratesOf(reading)).toEqual(['2026-06-30 EUR 1.0832']);
    const alone = read(
      'FX rates',
      'Date       | Currency | Units per USD',
      '2026-06-30 | EUR      | 0.92319',
    );
    expect(ratesOf(alone)).not.toContain('2026-06-30 EUR 0.92319');
    expect(sheetOf(alone)).toMatchObject({ use: false, kind: null });
    expect(saidLines(sheetOf(alone))).toEqual([
      'warning: It gives how much of each currency one US dollar bought, and the record keeps what one unit was worth in US dollars. Add a column headed "US dollars for one unit" with 1 divided by each rate to have this sheet read.',
    ]);
  });

  it.each([
    ['USD per 100', 'more than one unit'],
    ['US dollars per 100 yen', 'more than one unit'],
    ['USD / 1,000 units', 'more than one unit'],
    ['Rate per 100 units', 'more than one unit'],
    ['Exchange rate to EUR', 'another currency than the US dollar'],
    ['Closing rate in GBP', 'another currency than the US dollar'],
    ['Exchange rate USD to EUR', 'another currency than the US dollar'],
    ['FX rate vs the euro', 'another currency than the US dollar'],
    ['Exchange rate from USD', 'how much of each currency one US dollar bought'],
    ['Exchange rate (USD to local)', 'how much of each currency one US dollar bought'],
  ])(
    'takes no rate under "%s" for the dollars of one unit, and says what it is',
    (heading, what) => {
      const rows = ['2026-06-30 | JPY | 0.67', '2026-06-30 | EUR | 1.0832'];
      const alone = read('FX rates', `Date | Currency | ${heading}`, ...rows);
      expect(alone.rows).toEqual([]);
      expect(saidLines(sheetOf(alone))).toEqual([expect.stringContaining(what)]);
      // Beside the ones the record keeps it is left out, and those are read.
      const beside = read(
        'FX rates',
        `Date | Currency | ${heading} | US dollars for one unit`,
        '2026-06-30 | JPY | 0.67 | 0.0067',
      );
      expect(ratesOf(beside)).toEqual(['2026-06-30 JPY 0.0067']);
    },
  );

  it('still knows a day, a dollar and one unit in the heading of a rate', () => {
    for (const heading of [
      'Exchange rate to USD',
      'Exchange rate EUR to USD',
      'Exchange rate (local to USD)',
      'USD per 1.00',
      'Exchange rate for 10 June 2026',
    ]) {
      const reading = read(
        'FX rates',
        `Date | Currency | ${heading}`,
        '2026-06-30 | EUR | 1.0832',
        '2026-06-30 | GBP | 1.2701',
      );
      expect(ratesOf(reading), heading).toEqual(['2026-06-30 EUR 1.0832', '2026-06-30 GBP 1.2701']);
    }
  });

  it('takes a heading that names one currency for the rates of that one alone', () => {
    // Of euros, or in euros: over a row of euros it can only be the first.
    const reading = read(
      'FX rates',
      'Date       | Currency | Closing rate (EUR)',
      '2026-06-30 | EUR      | 1.0832',
      '2026-06-30 | GBP      | 1.1725',
    );
    const [euro, pound] = reading.rows;
    expect(euro).toMatchObject({ values: { currency: 'EUR', dollars: '1.0832' }, findings: [] });
    expect(pound?.findings).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'other_currency',
        message:
          'The rates are headed "Closing rate (EUR)" and this row is of GBP. The book keeps what one unit was worth in US dollars, so this row cannot be taken in.',
      }),
    ]);
  });

  it('sets a day aside until somebody gives its rate, on a sheet of the entry workbook', () => {
    const reading = readSheets(
      drawnSheet(
        'Exchange rates',
        `

        Date       | Currency | US dollars for one unit | Note
        2026-06-30 | EUR      | 1.0832                  | Custodian
        2026-09-30 | EUR      |                         |
        `,
      ),
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'exchange_rate', rowCount: 1, needs: [] });
    expect(skippedLines(sheetOf(reading)).at(-1)).toMatch(
      /^\d+: It is not filled in yet: it gives no rate\.$/,
    );
  });

  it('is left alone where nothing calls them exchange rates, until a person does', () => {
    const lines = ['Currency | Date | Rate', 'EUR | 2026-06-30 | 1.17', 'GBP | 2026-09-30 | 1.34'];
    const reading = read('Rates', ...lines);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading)).join()).toContain(
      'this is a list of exchange rates. Rates of interest can look the same, so nothing on it is read. If its rows are a record all the same, say what they are.',
    );
    const said = readSheets(drawnSheet('Rates', `\n${lines.join('\n')}\n`), [
      { sheet: 'Rates', use: true, kind: 'exchange_rate' },
    ]);
    expect(ratesOf(said)).toEqual(['2026-06-30 EUR 1.17', '2026-09-30 GBP 1.34']);
    const undated = read('Rates', 'Currency | Rate', 'EUR | 1.17', 'GBP | 1.34');
    expect(saidLines(sheetOf(undated)).join()).toContain(
      'Exchange rates are read only from rows that each have a day, a currency and a rate, so nothing on it is read.',
    );
  });
});

describe('a sheet with a rate beside other figures', () => {
  it('stays the ledger or the schedule it is', () => {
    const ledger = read(
      'Cash flows',
      'Date       | Company         | Vehicle                  | Type         | Amount    | Currency | FX rate',
      '2026-06-30 | Trial Oak Group | Sample Beach Co-Invest I | Contribution | 1,000,000 | EUR      | 1.0832',
    );
    expect(sheetOf(ledger).kind).toBe('cash_flow');
    expect(columnLines(sheetOf(ledger))).toContain('G FX rate: none');
    const schedule = read(
      'Portfolio',
      'Company         | Fund                     | As of      | Currency | Exchange rate | Cost      | Value',
      'Trial Oak Group | Sample Beach Co-Invest I | 2026-06-30 | EUR      | 1.0832        | 1,000,000 | 1,500,000',
    );
    expect(sheetOf(schedule).kind).toBe('holding');
    // Whether it is one to use or one that was used is asked (one-currency.test.ts).
    expect(sheetOf(schedule).needs.map(({ field }) => field)).toEqual(['amountsIn']);
  });

  it('is told nothing of rates where a list only gives amounts in a currency', () => {
    const list = read(
      'Accounts',
      'Bank         | Currency | Held in EUR | Limit per 100',
      'Example Bank | GBP      | 1,000,000   | 25',
    );
    expect(saidLines(sheetOf(list)).join()).not.toMatch(/rate/);
  });

  it('is no sheet of rates for a list of money by day and currency', () => {
    const cash = read(
      'Balances',
      'Date       | Currency | FX rate | Balance   | Balance (USD)',
      '2026-06-30 | EUR      | 1.0832  | 1,000,000 | 1,083,200',
    );
    expect(sheetOf(cash).kind).not.toBe('exchange_rate');
  });
});

describe('a rate the other way round', () => {
  it('is told by what the currency has been worth, for those that never came near a dollar', () => {
    for (const [currency, given] of [
      ['EUR', '0.8'],
      ['EUR', '0.86'],
      ['GBP', '0.79'],
      ['JPY', '149.5'],
      ['SEK', '10.4'],
      ['CAD', '1.36'],
    ] as const)
      expect(isWrongWayRound(currency, given, '2026-09-30'), `${currency} ${given}`).toBe(true);
    for (const [currency, given] of [
      ['EUR', '1.0832'],
      ['EUR', '1.6'],
      ['EUR', '0.97'],
      ['GBP', '1.27'],
      ['JPY', '0.0067'],
      ['SEK', '0.096'],
      ['CAD', '0.73'],
      ['CAD', '1.01'],
      ['CHF', '0.99'],
      ['CHF', '1.12'],
      ['XXX', '7'],
    ] as const)
      expect(isWrongWayRound(currency, given, '2026-09-30'), `${currency} ${given}`).toBe(false);
    // A euro was worth less than a dollar in its first years.
    expect(isWrongWayRound('EUR', '0.86', '2001-06-30')).toBe(false);
  });
});

describe('a rate no currency has reached', () => {
  it('is told by the most that a unit of any was worth', () => {
    for (const given of ['5.01', '10.832', '1293'])
      expect(isMoreThanAny('EUR', given), given).toBe(true);
    for (const given of ['5', '3.8', '0.0067'])
      expect(isMoreThanAny('KWD', given), given).toBe(false);
    expect(isMoreThanAny('XXX', '1293')).toBe(false);
  });
});

describe('the heading over a rate', () => {
  it.each([
    ['USD per unit', 'sure'],
    ['US dollars for one unit', 'sure'],
    ['US$ per 1 unit of currency', 'sure'],
    ['$ per EUR 1', null],
    ['USD/unit', 'sure'],
    ['USD equivalent', 'sure'],
    ['USD', 'not sure'],
    ['In US dollars', 'not sure'],
    ['Exchange rate', null],
    ['Units per USD', 'left out'],
    ['Units per US dollar', 'left out'],
    ['EUR per 1 USD', 'left out'],
    ['Currency for one dollar', 'left out'],
    ['1 USD =', 'left out'],
    ['Indirect rate', 'left out'],
    ['Average rate', 'left out'],
    ['To currency', 'left out'],
    ['Quote ccy', 'left out'],
    ['Quarter end', null],
  ])('"%s" says %s', (text, said) => {
    const heading = rateHeading(text);
    expect(
      heading === null
        ? null
        : heading.is === 'left out'
          ? heading.is
          : heading.isSure
            ? 'sure'
            : 'not sure',
    ).toBe(said);
  });
});
