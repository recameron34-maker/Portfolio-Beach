import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets } from './fixtures.js';

/* The day a sale closed beside the day of the investment. Every name is made up. */

const TITLE = 'Co-investments ($m) as of 30 September 2026';
const days = (lines: string): (string | null | undefined)[][] =>
  readSheets([drawnSheet('Holdings', `\n${TITLE}\n${lines.trim()}\n`)]).rows.map(({ values }) => [
    values.entryDate,
    values.exitDate,
  ]);

describe('the day a sale closed', () => {
  it.each([
    ['Invested on | Signed | Closed', '2018-05-31 | 2022-08-04 | 2022-10-14'],
    ['Invested on | Sale signed | Sale closed', '2018-05-31 | 2022-08-04 | 2022-10-14'],
    ['Investment date | Signed | Closing date', '2018-05-31 | 2022-08-04 | 2022-10-14'],
    ['Bought | Agreed | Sold', '2018-05-31 | 2022-08-04 | 2022-10-14'],
    ['Acquired | Signed | Realized on', '2018-05-31 | 2022-08-04 | 2022-10-14'],
    ['Entry date | Signed | Exit closed', '2018-05-31 | 2022-08-04 | 2022-10-14'],
    ['First invested | Signed | Closing of sale', '2018-05-31 | 2022-08-04 | 2022-10-14'],
  ])('is "%s"', (headings, cells) => {
    expect(
      days(`
Company | Vehicle | ${headings} | Invested | Proceeds
Trial Cedar Holdings | Sample Beach Co-Invest I | ${cells} | 12.0 | 29.4`),
    ).toEqual([['2018-05-31', '2022-10-14']]);
  });

  it('is found on the left of the day of the investment too', () => {
    expect(
      days(`
Company | Vehicle | Closed | Invested on | Invested | Proceeds
Trial Cedar Holdings | Sample Beach Co-Invest I | 2022-10-14 | 2018-05-31 | 12.0 | 29.4`),
    ).toEqual([['2018-05-31', '2022-10-14']]);
  });
});

describe('the day a purchase closed stays that', () => {
  it.each([
    ['Closed', '2018-06-29', '2018-06-29', undefined],
    ['Date closed', '2018-06-29', '2018-06-29', undefined],
    ['Closing date | Exit date', '2018-06-29 | 2022-10-14', '2018-06-29', '2022-10-14'],
    ['Closing date | Exit', '2018-06-29 | 2022-10-14', '2018-06-29', '2022-10-14'],
    ['Invested on | Closed', '2018-05-31 | 2018-06-29', '2018-06-29', undefined],
    ['Investment date | Closing date', '2018-05-31 | 2018-06-29', '2018-05-31', undefined],
    ['Entry date | Closed', '2018-05-31 | -', '2018-05-31', undefined],
    ['Signed | Closed', '2018-05-31 | 2018-06-29', '2018-06-29', undefined],
    ['Investment date | Sold', '2018-05-31 | No', '2018-05-31', undefined],
    ['Investment date | Status', '2018-05-31 | Closed', '2018-05-31', undefined],
  ])('under "%s"', (headings, cells, entry, exit) => {
    expect(
      days(`
Company | Vehicle | ${headings} | Cost | Value
Trial Cedar Holdings | Sample Beach Co-Invest I | ${cells} | 12.0 | 29.4`),
    ).toEqual([[entry, exit]]);
  });

  it('where one of the rows closed within weeks', () => {
    expect(
      days(`
Company | Vehicle | Investment date | Closed | Cost | Value
Trial Cedar Holdings | Sample Beach Co-Invest I | 2018-05-31 | 2018-06-29 | 12.0 | 29.4
Sample Clinic Software | Sample Beach Co-Invest I | 2018-05-31 | 2019-06-29 | 12.0 | 29.4`),
    ).toEqual([
      ['2018-05-31', undefined],
      ['2018-05-31', undefined],
    ]);
  });
});
