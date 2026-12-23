import { describe, expect, it } from 'vitest';
import { datesIn, dayOrderOf, periodIn, withoutDates } from './dates.js';

const EN = String.fromCharCode(0x2013);

const only = (text: string, order: 'month_first' | 'day_first' | null = null): string | null => {
  const [found] = datesIn(text, order);
  return found === undefined ? null : `${found.iso}${found.exact ? '' : ' about'}`;
};

describe('datesIn', () => {
  it.each([
    ['2026-06-30', '2026-06-30'],
    ['June 30, 2026', '2026-06-30'],
    ['June 30 2026', '2026-06-30'],
    ['Jun. 30, 2026', '2026-06-30'],
    ['JUNE 30, 2026', '2026-06-30'],
    ['June 30th, 2026', '2026-06-30'],
    ['30 June 2026', '2026-06-30'],
    ['30th June 2026', '2026-06-30'],
    ['30-Jun-26', '2026-06-30'],
    ['30-Jun-2026', '2026-06-30'],
    ['30/Jun/2026', '2026-06-30'],
    ['30.06.2026', '2026-06-30'],
    ['6/30/2026', '2026-06-30'],
    ['06/30/26', '2026-06-30'],
    ['30/06/2026', '2026-06-30'],
    ['06-30-2026', '2026-06-30'],
    ['Jun-30-2026', '2026-06-30'],
    ['Jun/30/26', '2026-06-30'],
    ['Sept 30, 2026', '2026-09-30'],
    ['3 March 2026', '2026-03-03'],
  ])('reads %s', (text, expected) => {
    expect(only(text)).toBe(expected);
  });

  it.each([
    ['Q2 2026', '2026-06-30 about'],
    ['Q2-26', '2026-06-30 about'],
    ['2Q26', '2026-06-30 about'],
    ['2026 Q2', '2026-06-30 about'],
    ['Second quarter 2026', '2026-06-30 about'],
    ['4th quarter of 2025', '2025-12-31 about'],
    ['June 2026', '2026-06-30 about'],
    ['Jun-26', '2026-06-30 about'],
    ["Jun '26", '2026-06-30 about'],
    ['FY2025', '2025-12-31 about'],
    ['FY25', '2025-12-31 about'],
    ['H1 2026', '2026-06-30 about'],
    ['H1 FY26', '2026-06-30 about'],
    ['1H26', '2026-06-30 about'],
    ['2H 2025', '2025-12-31 about'],
    ['First half of 2026', '2026-06-30 about'],
    ['9M 2026', '2026-09-30 about'],
    ['9M26', '2026-09-30 about'],
    ['Quarter 3, 2026', '2026-09-30 about'],
  ])('reads %s as the last day of what it names', (text, expected) => {
    expect(only(text)).toBe(expected);
  });

  it.each([
    ['Q2 ‘26', '2026-06-30 about'],
    ['2Q‘26', '2026-06-30 about'],
    ['Jun ‘26', '2026-06-30 about'],
    ['FY ‘25', '2025-12-31 about'],
    ['H1 ‘26', '2026-06-30 about'],
  ])('reads %s, with the quote a word processor sets before a word', (text, expected) => {
    expect(only(text)).toBe(expected);
  });

  it.each([
    '1,234',
    '31 February 2026',
    'Section 3.3',
    '12.50',
    'Fund III',
    '45/45/2026',
    '2026',
    '',
  ])('finds no date in "%s"', (text) => {
    expect(datesIn(text, null)).toEqual([]);
  });

  it('keeps both readings of a date that can be read two ways, until the paper settles it', () => {
    expect(datesIn('07/10/2026', null)[0]).toMatchObject({
      iso: '2026-07-10',
      other: '2026-10-07',
    });
    expect(datesIn('07/10/2026', 'day_first')[0]).toMatchObject({ iso: '2026-10-07', other: null });
    expect(datesIn('07/10/2026', 'month_first')[0]).toMatchObject({
      iso: '2026-07-10',
      other: null,
    });
    expect(datesIn('06/06/2026', null)[0]).toMatchObject({ iso: '2026-06-06', other: null });
    expect(datesIn('07.10.2026', null)[0]).toMatchObject({ iso: '2026-10-07', other: null });
  });

  it('finds every date of a line in order and where each stands', () => {
    const text = 'from April 1, 2026 to June 30, 2026';
    const found = datesIn(text, null);
    expect(found.map((d) => text.slice(d.from, d.end))).toEqual(['April 1, 2026', 'June 30, 2026']);
  });
});

describe('dayOrderOf', () => {
  it('is settled by a date that can be read only one way', () => {
    expect(dayOrderOf(['07/10/2026', '06/30/2026'])).toBe('month_first');
    expect(dayOrderOf(['07/10/2026', '30/06/2026'])).toBe('day_first');
    expect(dayOrderOf(['07/10/2026'])).toBeNull();
    expect(dayOrderOf(['30/06/2026', '06/30/2026'])).toBeNull();
  });
});

describe('periodIn', () => {
  const said = (text: string): string | null => {
    const period = periodIn(text, null);
    return period === null ? null : `${period.start ?? 'open'} to ${period.end}`;
  };
  it.each([
    ['For the quarter ended June 30, 2026', '2026-04-01 to 2026-06-30'],
    ['Three months ended 30 June 2026', '2026-04-01 to 2026-06-30'],
    ['Quarter ending 6/30/2026', '2026-04-01 to 2026-06-30'],
    ['Six months ended June 30, 2026', '2026-01-01 to 2026-06-30'],
    ['For the year ended December 31, 2025', '2025-01-01 to 2025-12-31'],
    ['12 months ended 30 June 2026', '2025-07-01 to 2026-06-30'],
    ['April 1, 2026 to June 30, 2026', '2026-04-01 to 2026-06-30'],
    ['April 1 through June 30, 2026', '2026-04-01 to 2026-06-30'],
    ['1 April to 30 June 2026', '2026-04-01 to 2026-06-30'],
    [`04/01/2026 ${EN} 06/30/2026`, '2026-04-01 to 2026-06-30'],
    ['(Apr-26 - Jun-26)', '2026-04-01 to 2026-06-30'],
    ['July - September 2026', '2026-07-01 to 2026-09-30'],
    ['Oct to Mar 2026', '2025-10-01 to 2026-03-31'],
    ['1H26', '2026-01-01 to 2026-06-30'],
    ['9M 2026', '2026-01-01 to 2026-09-30'],
    ['October 1 to January 31, 2026', '2025-10-01 to 2026-01-31'],
    ['Q2 2026', '2026-04-01 to 2026-06-30'],
    ['Q2 2026 | June 30, 2026', '2026-04-01 to 2026-06-30'],
    ['June 30, 2026 (Q2 2026)', '2026-04-01 to 2026-06-30'],
    ['Q/E June 30, 2026', '2026-04-01 to 2026-06-30'],
    ['As of June 30, 2026', 'open to 2026-06-30'],
    // The year to 30 September is twelve months of it, and the year to date is what has gone of it.
    ['Year to September 30, 2026', '2025-10-01 to 2026-09-30'],
    ['Year to date September 30, 2026', 'open to 2026-09-30'],
    ['Year-to-date ended September 30, 2026', 'open to 2026-09-30'],
    ['Quarter to date September 30, 2026', 'open to 2026-09-30'],
    // A month or a quarter behind such words is the end of a time, and not the whole of it.
    ['Year to date September 2026', 'open to 2026-09-30'],
    ['YTD Sep-26', 'open to 2026-09-30'],
    ['YTD Q3 2026', 'open to 2026-09-30'],
    ['LTM Q3 2026', 'open to 2026-09-30'],
    ['As of September 2026', 'open to 2026-09-30'],
    ['Inception to September 2026', 'open to 2026-09-30'],
    ['For the period from inception (March 4, 2021) to June 30, 2026', '2021-03-04 to 2026-06-30'],
  ])('reads "%s"', (text, expected) => {
    expect(said(text)).toBe(expected);
  });

  it('answers nothing for a text that names no time', () => {
    expect(periodIn('Capital account statement', null)).toBeNull();
  });
});

describe('withoutDates', () => {
  it('takes the dates out of a label', () => {
    const text = "Partners' capital, June 30, 2026";
    expect(withoutDates(text, datesIn(text, null)).trim()).toBe("Partners' capital,");
  });
});
