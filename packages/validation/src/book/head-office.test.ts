import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/* The head office of a company, however a list of companies gives it (decision 0041, D22). */

const read = (...lines: string[]): BookFileReading =>
  readSheets(drawnSheet('Portfolio companies', ['', ...lines, ''].join('\n')));

describe('the head office of a company', () => {
  it('is a city and a country, and the country says the region where no column does', () => {
    const reading = read(
      'Company            | Industry   | HQ City    | HQ Country',
      'Trial Cedar        | Software   | Austin, TX | United States',
      'Trial Birch Ltd    | Healthcare | Leeds      | UK',
      'Trial Ulme GmbH    | Software   |            | DE',
      'Trial Elm Foods    | Consumer   | Lagos      | Nigeria',
      'Trial Oak Group    | Consumer   | Denver     |',
    );
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Company: company',
      'B Industry: sector',
      'C HQ City: headOfficeCity',
      'D HQ Country: headOfficeCountry',
    ]);
    expect(
      reading.rows.map(({ values }) => [
        values.headOfficeCity,
        values.headOfficeCountry,
        values.geography ?? null,
      ]),
    ).toEqual([
      ['Austin, TX', 'US', 'geography.north_america'],
      ['Leeds', 'GB', 'geography.europe'],
      [null, 'DE', 'geography.europe'],
      ['Lagos', 'NG', null],
      ['Denver', null, null],
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note: No column gives the geography, so it is the region of the head office\u2019s country in 3 rows.',
    );
  });

  it('leaves a region a column gives as it is', () => {
    const reading = read(
      'Company         | Region | Country',
      'Trial Cedar     | Europe | United States',
      'Trial Birch Ltd |        | United Kingdom',
    );
    expect(rowLines(reading)).toEqual([
      '2 company: company Trial Cedar A2, geography geography.europe B2, headOfficeCountry US C2',
      '3 company: company Trial Birch Ltd A3, geography none, headOfficeCountry GB C3',
    ]);
  });

  it('takes "Country" over regions for the region, as it always did', () => {
    const reading = read(
      'Company         | Industry   | Country',
      'Trial Cedar     | Software   | North America',
      'Trial Birch Ltd | Healthcare | Europe',
    );
    expect(columnLines(sheetOf(reading))[2]).toBe('C Country: geography');
  });

  it.each([
    ['Headquarters', 'US', { headOfficeCountry: 'US', geography: 'geography.north_america' }],
    ['HQ', 'Germany', { headOfficeCountry: 'DE', geography: 'geography.europe' }],
    ['HQ', 'Austin, TX', { headOfficeCity: 'Austin, TX' }],
    ['Location', 'Austin, TX, USA', { headOfficeCity: 'Austin, TX', headOfficeCountry: 'US' }],
    ['Head office', 'Paris, France', { headOfficeCity: 'Paris', headOfficeCountry: 'FR' }],
    ['HQ', 'Paris (France)', { headOfficeCity: 'Paris', headOfficeCountry: 'FR' }],
    ['HQ', 'Luxembourg', { headOfficeCountry: 'LU', geography: 'geography.europe' }],
  ])('one column "%s" with %s', (heading, text, expected) => {
    const reading = read(`Company     | Industry | ${heading}`, `Trial Cedar | Software | ${text}`);
    expect(reading.rows[0]?.values).toMatchObject(expected);
  });

  it('leaves a country it does not know empty, and says how one is written', () => {
    const reading = read(
      'Company         | HQ City | HQ Country',
      'Trial Cedar     | Austin  | Head office',
      'Trial Birch Ltd | Leeds   | England',
      'Trial Elm Foods | Denver  | US',
    );
    expect(reading.rows.map(({ values }) => values.headOfficeCountry)).toEqual([null, 'GB', 'US']);
    expect(reading.rows[0]?.findings).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'unknown_country',
        field: 'headOfficeCountry',
        cell: 'C2',
        message:
          '"Head office" is not a country this portal knows, so it is left empty. Write its name or its two-letter code, such as Germany or DE.',
      }),
    ]);
    // England is part of a country, and the note says which.
    expect(saidLines(sheetOf(reading))).toContain(
      'note: Column C: "England" is read as United Kingdom.',
    );
  });

  it('takes a state for its country, and asks about one that is a country as well', () => {
    const reading = read(
      'Company         | HQ City | HQ Country',
      'Trial Cedar     | Austin  | Texas',
      'Trial Birch Ltd | Atlanta | Georgia',
      'Trial Elm Foods | Denver  | US',
    );
    expect(reading.rows.map(({ values }) => values.headOfficeCountry)).toEqual(['US', null, 'US']);
    expect(reading.rows[1]?.findings.map(({ message }) => message)).toEqual([
      '"Georgia" can be the country Georgia or a state, so it is left empty. Write the country as well, such as "Georgia, US".',
    ]);
    // Among countries it is one.
    const countries = read(
      'Company         | HQ Country',
      'Trial Cedar     | Georgia',
      'Trial Birch Ltd | Armenia',
    );
    expect(countries.rows.map(({ values }) => values.headOfficeCountry)).toEqual(['GE', 'AM']);
  });
});
