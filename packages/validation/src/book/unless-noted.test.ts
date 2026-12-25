import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import { allowsAnother, measureIn } from './measures.js';
import type { BookFileReading } from './reading.js';

/*
 * A title that says itself that not all is in one currency (decision 0041, D51): "USD 000s unless
 * noted" over a fund that is noted as "(EUR 000s)", and "millions of each fund's currency" beside a
 * column that gives it. Neither is two places that say different things. Every name is invented.
 */

const holdings = (title: string, note = 'EUR 000s'): BookFileReading =>
  readSheets(
    drawnSheet(
      'Holdings',
      `
      Underlying portfolio companies at 30 June 2026
      ${title}
      Company                 | Sector      | Cost    | Fair value
      Example Ridgeline Fund VI |           |         |
      Sample Cedar Dental     | Healthcare  | 84,500  | 161,200
      Trial Falcon Logistics  | Industrials | 120,000 | 138,400
      Trial Northgate Buyout IV (${note}) | | |
      Example Pike Packaging  | Industrials | 47,000  | 61,200
      Mock Juniper Foods      | Consumer    | 40,000  | 18,800
      `,
    ),
  );
const currenciesOf = (reading: BookFileReading): unknown[] =>
  reading.rows.map(({ values }) => values.currency ?? null);
const askedOf = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field }) => field);

describe('a title that holds unless something else is noted', () => {
  it.each([
    'USD 000s unless noted; 100% of each fund',
    'USD 000s unless otherwise stated',
    'All amounts in USD thousands, except where noted',
    'In USD thousands (except as shown)',
  ])('gives way to the note over some of the rows, and it is said: %s', (title) => {
    const reading = holdings(title);
    expect(currenciesOf(reading)).toEqual(['USD', 'USD', 'EUR', 'EUR']);
    expect(askedOf(reading)).not.toContain('currency');
    expect(sheetOf(reading).findings.map(({ message }) => message)).toContain(
      '2 rows are read in EUR, as the heading over them in A7 says.',
    );
  });

  it.each([
    'USD 000s; 100% of each fund',
    'All amounts in USD thousands',
    'USD thousands, except per share data',
  ])('does not where it holds for all: %s', (title) => {
    const reading = holdings(title);
    expect(currenciesOf(reading)).toEqual(['USD', 'USD', null, null]);
    // Whether they are all in the one of the title already, or each in its own.
    expect(askedOf(reading)).toEqual(['amountsIn']);
  });

  it('is told by its words', () => {
    for (const text of ['USD unless noted', 'USD except where stated', 'USD, except if shown'])
      expect(allowsAnother(text), text).toBe(true);
    for (const text of ['USD', 'USD, except per share data', 'USD excluding fees', 'Exceptions'])
      expect(allowsAnother(text), text).toBe(false);
  });
});

describe('the currency of each fund', () => {
  it.each([
    "Commitments by vehicle, millions of each fund's currency",
    "in millions of each fund's own currency",
    'Commitments, in millions of the fund currency',
    'Commitments in millions of their currency',
    'NAV in millions of its own currency',
    "NAV, in millions of the fund's currency",
  ])('is said beside the unit, and is no one currency: %s', (text) => {
    const { unit, currency, noCurrency } = measureIn(text);
    expect([unit, currency]).toEqual(['1000000', null]);
    expect(noCurrency).not.toBeNull();
  });

  it.each([
    'Funds by currency',
    'Currency of the fund',
    'Millions of members',
    'One of each fund',
    'In the money',
  ])('is none of a unit where no unit stands: %s', (text) => {
    expect(measureIn(text).unit).toBeNull();
  });

  const COMMITMENTS = `
    Fund                       | Vintage | Currency | Commitment
    Example Ridge Fund VI      | 2019    | USD      | 30.0
    Mock Lantern Europe Fund V | 2021    | EUR      | 20.0
  `;
  it('settles the unit where a column gives the currency', () => {
    const reading = readSheets(
      drawnSheet(
        'Commitments',
        `\nSample Beach Primaries III, commitments at 30 June 2026, millions of each fund's currency${COMMITMENTS}`,
      ),
    );
    expect(askedOf(reading)).toEqual([]);
    expect(reading.rows.map(({ values }) => [values.committed, values.currency])).toEqual([
      ['30000000.00', 'USD'],
      ['20000000.00', 'EUR'],
    ]);
  });

  it('is asked for where no column does', () => {
    const reading = readSheets(
      drawnSheet(
        'Commitments',
        `
        Sample Beach Primaries III, commitments at 30 June 2026, millions of each fund's currency
        Fund                       | Vintage | Commitment
        Example Ridge Fund VI      | 2019    | 30.0
        Mock Lantern Europe Fund V | 2021    | 20.0
        `,
      ),
    );
    expect(askedOf(reading)).toEqual(['currency']);
    expect(currenciesOf(reading)).toEqual([null, null]);
  });
});
