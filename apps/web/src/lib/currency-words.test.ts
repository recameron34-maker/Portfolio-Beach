import { describe, expect, it } from 'vitest';
import {
  anyConverted,
  BOOK_CURRENCY,
  currencyName,
  inBookCurrency,
  keptIn,
  noRateWords,
  poolLacks,
  ratesWords,
  rateUsedWords,
  rowLacks,
  setLacks,
  unconverted,
} from './currency-words.js';

describe('the currency of what covers more than one vehicle', () => {
  it('is the one the settings name', () => {
    expect(BOOK_CURRENCY).toBe('USD');
    expect(currencyName('USD')).toBe('US dollars');
    expect(currencyName('EUR')).toBe('EUR');
  });

  it('is not the one of a row that names its own', () => {
    expect(keptIn(undefined)).toBeNull();
    expect(keptIn({ from: 'EUR' })).toBe('Kept in EUR');
  });

  it('is said once over a list, and only where something in it is kept in another', () => {
    const rows = [{}, { converted: { from: 'EUR' } }];
    expect(inBookCurrency(anyConverted(rows))).toEqual(['In US dollars']);
    expect(inBookCurrency(anyConverted(rows.slice(0, 1)))).toEqual([]);
    expect(inBookCurrency(anyConverted([]))).toEqual([]);
  });
});

describe('the exchange rates that figures wait for', () => {
  it('names each currency with its days', () => {
    expect(ratesWords([{ currency: 'EUR', days: ['2022-06-30'] }])).toBe('EUR on Jun 30, 2022');
    expect(
      ratesWords([
        { currency: 'EUR', days: ['2021-03-15', '2022-06-30'] },
        { currency: 'GBP', days: ['2023-12-31'] },
      ]),
    ).toBe('EUR on Mar 15, 2021 and Jun 30, 2022 and GBP on Dec 31, 2023');
  });

  it('counts the days of a currency past the third', () => {
    const days = ['2021-03-15', '2021-06-30', '2021-09-30', '2021-12-31', '2022-03-31'];
    expect(ratesWords([{ currency: 'EUR', days: days.slice(0, 3) }])).toBe(
      'EUR on Mar 15, 2021, Jun 30, 2021 and Sep 30, 2021',
    );
    expect(ratesWords([{ currency: 'EUR', days: days.slice(0, 4) }])).toBe(
      'EUR on Mar 15, 2021, Jun 30, 2021, Sep 30, 2021 and 1 other day',
    );
    expect(ratesWords([{ currency: 'EUR', days }])).toBe(
      'EUR on Mar 15, 2021, Jun 30, 2021, Sep 30, 2021 and 2 other days',
    );
  });

  it('says a day once, however many figures wait for it', () => {
    expect(
      ratesWords([
        { currency: 'GBP', days: ['2023-12-31'] },
        { currency: 'EUR', days: ['2023-12-31'] },
        { currency: 'EUR', days: ['2023-09-30', '2023-12-31'] },
      ]),
    ).toBe('EUR on Sep 30, 2023 and Dec 31, 2023 and GBP on Dec 31, 2023');
  });

  it('is the reason of the figure', () => {
    expect(noRateWords([{ currency: 'EUR', days: ['2022-06-30'] }])).toBe(
      'No exchange rate for EUR on Jun 30, 2022',
    );
  });
});

describe('why a figure is open that is known in its own currency', () => {
  const ratesMissing = [{ currency: 'EUR', days: ['2022-06-30'] }];

  it('says nothing where nothing was converted, or of a figure that is there', () => {
    expect(unconverted(undefined, 'value')).toBeUndefined();
    expect(unconverted({ from: 'EUR' }, 'value')).toBeUndefined();
    expect(
      unconverted({ from: 'EUR', open: ['received', 'irr'], ratesMissing }, 'value'),
    ).toBeUndefined();
  });

  it('names the rate', () => {
    expect(unconverted({ from: 'EUR', open: ['value', 'irr'], ratesMissing }, 'value')).toBe(
      'No exchange rate for EUR on Jun 30, 2022',
    );
  });

  it('says that no rate fits a total without its dates, and still names the one of its value', () => {
    const stated = { from: 'EUR', open: ['paid_in', 'received'], withoutDay: true } as const;
    const words = 'Known in EUR only, as a total without its dates';
    expect(unconverted({ ...stated, open: [...stated.open] }, 'paid_in')).toBe(words);
    const both = { ...stated, open: [...stated.open, 'value' as const], ratesMissing };
    expect(unconverted(both, 'received')).toBe(words);
    expect(unconverted(both, 'value')).toBe('No exchange rate for EUR on Jun 30, 2022');
  });
});

describe('what the positions of a pool lack to be added up in one currency', () => {
  const coverage = {
    withoutValue: 0,
    withoutPayments: 0,
    withoutDistributions: 0,
    withoutDates: 0,
    multiplesOver: null,
    irrOver: null,
  };

  it('is nothing in a pool of one currency', () => {
    expect(poolLacks(null)).toMatchObject({ day: { n: 0 }, rate: { n: 0 } });
    expect(poolLacks(coverage)).toMatchObject({ day: { n: 0 }, rate: { n: 0 } });
  });

  it('is a rate, which is named, or the days of a total', () => {
    const ratesMissing = [{ currency: 'GBP', days: ['2023-12-31'] }];
    expect(poolLacks({ ...coverage, withoutRate: 2, withoutDay: 1, ratesMissing })).toEqual({
      rate: { n: 2, what: 'no exchange rate for GBP on Dec 31, 2023' },
      day: { n: 1, what: 'totals in another currency without their dates' },
    });
  });

  const day = (currency: string, ...days: string[]) => [{ currency, days }];
  const rows = [
    {},
    { converted: { from: 'EUR' } },
    {
      converted: { from: 'EUR', open: ['value' as const], ratesMissing: day('EUR', '2023-12-31') },
    },
    {
      converted: {
        from: 'GBP',
        open: ['paid_in' as const],
        ratesMissing: day('GBP', '2021-03-15'),
      },
    },
    // What was paid in is a total without its dates, and the value waits for a rate of its own.
    {
      converted: {
        from: 'EUR',
        open: ['paid_in' as const, 'value' as const],
        withoutDay: true as const,
        ratesMissing: day('EUR', '2023-12-31'),
      },
    },
  ];
  const undated = 'totals in another currency without their dates';

  it('is counted from the rows of a list, whichever figure waits', () => {
    expect(setLacks(rows)).toEqual({
      rate: { n: 3, what: 'no exchange rate for EUR on Dec 31, 2023 and GBP on Mar 15, 2021' },
      day: { n: 1, what: undated },
    });
    expect(setLacks(rows.slice(0, 2))).toMatchObject({ day: { n: 0 }, rate: { n: 0 } });
  });

  it('is counted for one of their figures, each row by what that figure waits for', () => {
    expect(rowLacks(rows, 'value')).toMatchObject({
      rate: { n: 2, what: 'no exchange rate for EUR on Dec 31, 2023' },
      day: { n: 0 },
    });
    expect(rowLacks(rows, 'paid_in')).toEqual({
      rate: { n: 1, what: 'no exchange rate for GBP on Mar 15, 2021' },
      day: { n: 1, what: undated },
    });
    expect(rowLacks(rows, 'received')).toMatchObject({ day: { n: 0 }, rate: { n: 0 } });
  });
});

describe('the exchange rate a figure was put into another currency at', () => {
  const used = { currency: 'EUR', day: '2025-03-31', date: '2025-03-31', dollars: '1.0850000000' };

  it('is written with four places, and with every one it has beyond them', () => {
    expect(rateUsedWords(used)).toBe('1.0850 US dollars for 1 EUR on Mar 31, 2025');
    expect(rateUsedWords({ ...used, currency: 'SEK', dollars: '0.0912345000' })).toBe(
      '0.0912345 US dollars for 1 SEK on Mar 31, 2025',
    );
    expect(rateUsedWords({ ...used, currency: 'KWD', dollars: '3' })).toBe(
      '3.0000 US dollars for 1 KWD on Mar 31, 2025',
    );
  });

  it('names the day it stands for where it is the last one before it', () => {
    expect(rateUsedWords({ ...used, day: '2023-12-31', date: '2023-12-29' })).toBe(
      '1.0850 US dollars for 1 EUR on Dec 29, 2023, the last before Dec 31, 2023',
    );
  });
});
