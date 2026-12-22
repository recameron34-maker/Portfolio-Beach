import { describe, expect, it } from 'vitest';
import { CalcError, addDays, isQuarterEnd } from '@pb/calc';
import type { QuarterlyRecord } from './controls-due.js';
import { dueQuarter, quarterlyStanding } from './controls-due.js';
import { FUND_COMMITMENT_DEAL_TYPE } from './controls-suggestion.js';

/** The days a quarter's figures and values are given (config `watchlist`), and the period tolerance. */
const DAYS = 75;
const TOLERANCE = 7;

describe('dueQuarter: the latest quarter whose figures are expected by a day', () => {
  // By hand: Dec 31 + 75 days is Mar 16 (Mar 15 in a leap year), Mar 31 + 75 is Jun 14,
  // Jun 30 + 75 is Sep 13 and Sep 30 + 75 is Dec 14.
  it.each([
    ['2026-01-01', '2025-09-30', '2025-12-14'],
    ['2026-02-15', '2025-09-30', '2025-12-14'],
    ['2026-03-15', '2025-09-30', '2025-12-14'],
    ['2026-03-16', '2025-12-31', '2026-03-16'],
    ['2026-03-31', '2025-12-31', '2026-03-16'],
    ['2026-04-01', '2025-12-31', '2026-03-16'],
    ['2026-06-13', '2025-12-31', '2026-03-16'],
    ['2026-06-14', '2026-03-31', '2026-06-14'],
    ['2026-06-15', '2026-03-31', '2026-06-14'],
    ['2026-09-12', '2026-03-31', '2026-06-14'],
    ['2026-09-13', '2026-06-30', '2026-09-13'],
    ['2026-12-13', '2026-06-30', '2026-09-13'],
    ['2026-12-14', '2026-09-30', '2026-12-14'],
    ['2026-12-22', '2026-09-30', '2026-12-14'],
    ['2026-12-31', '2026-09-30', '2026-12-14'],
    // February 29 brings the year end's figures one day forward on the calendar.
    ['2028-02-29', '2027-09-30', '2027-12-14'],
    ['2028-03-14', '2027-09-30', '2027-12-14'],
    ['2028-03-15', '2027-12-31', '2028-03-15'],
    ['2028-06-13', '2027-12-31', '2028-03-15'],
    ['2028-06-14', '2028-03-31', '2028-06-14'],
  ])('on %s it is the quarter to %s, due since %s', (asOf, quarterEnd, since) => {
    expect(dueQuarter(asOf, DAYS)).toEqual({ quarterEnd, since, days: DAYS });
  });

  it('is a quarter end that long gone, and never the next one, on every day of four years', () => {
    for (let day = '2025-01-01'; day < '2029-01-01'; day = addDays(day, 1)) {
      const due = dueQuarter(day, DAYS);
      expect(isQuarterEnd(due.quarterEnd), day).toBe(true);
      expect(due.since <= day, day).toBe(true);
      // The day before, the quarter was not due; and the quarter after it is not due yet. No two
      // quarter ends are more than 92 days apart, so 93 days later the next one is.
      expect(dueQuarter(addDays(due.since, -1), DAYS).quarterEnd < due.quarterEnd, day).toBe(true);
      const next = dueQuarter(addDays(due.since, 93), DAYS);
      expect(next.quarterEnd > due.quarterEnd, day).toBe(true);
      expect(day < next.since, day).toBe(true);
    }
  });

  it('takes the days from its caller: none allowed is the quarter end just passed', () => {
    expect(dueQuarter('2026-12-31', 0)).toEqual({
      quarterEnd: '2026-12-31',
      since: '2026-12-31',
      days: 0,
    });
    // At 120 days the September quarter is due on Jan 28.
    expect(dueQuarter('2027-01-27', 120).quarterEnd).toBe('2026-06-30');
    expect(dueQuarter('2027-01-28', 120).quarterEnd).toBe('2026-09-30');
  });

  it('refuses a day that is not on the calendar', () => {
    expect(() => dueQuarter('2026-02-30', DAYS)).toThrow(CalcError);
  });
});

describe('quarterlyStanding: whether what a position owes by quarter is late', () => {
  const HELD_FOR_YEARS = '2021-05-17';
  const company = (over: Partial<QuarterlyRecord> = {}): QuarterlyRecord => ({
    item: 'financials',
    dealType: 'deal_type.co_invest_equity',
    entryDate: HELD_FOR_YEARS,
    newest: '2026-09-30',
    ...over,
  });
  const standing = (asOf: string, record: QuarterlyRecord): string =>
    quarterlyStanding(record, dueQuarter(asOf, DAYS), TOLERANCE);

  it.each([
    ['2026-10-01', 'on_time'],
    ['2026-12-13', 'on_time'],
    ['2026-12-14', 'on_time'],
    ['2026-12-22', 'on_time'],
    ['2027-01-01', 'on_time'],
    ['2027-02-15', 'on_time'],
    ['2027-03-15', 'on_time'],
    // The year end's figures are expected from this day on, and nothing newer than September is here.
    ['2027-03-16', 'late'],
    ['2027-03-31', 'late'],
    ['2027-04-01', 'late'],
    ['2027-06-14', 'late'],
    ['2027-06-15', 'late'],
    ['2027-12-22', 'late'],
  ])('reads a book whose newest quarter is Sep 30, 2026 on %s: %s', (asOf, expected) => {
    expect(standing(asOf, company())).toBe(expected);
    expect(standing(asOf, company({ item: 'valuation' }))).toBe(expected);
  });

  it('takes a sponsor that closes its books three days early as having reported the quarter', () => {
    const early = company({ newest: '2026-09-27' });
    expect(standing('2026-12-22', early)).toBe('on_time');
    expect(standing('2027-03-15', early)).toBe('on_time');
    expect(standing('2027-03-16', early)).toBe('late');
    // Seven days off is the tolerance; eight is another period, so September is still owed.
    expect(standing('2026-12-22', company({ newest: '2026-09-23' }))).toBe('on_time');
    expect(standing('2026-12-22', company({ newest: '2026-09-22' }))).toBe('late');
  });

  it('counts anything newer than the quarter that is due as on time', () => {
    expect(standing('2026-12-22', company({ newest: '2026-10-02' }))).toBe('on_time');
    expect(standing('2026-12-22', company({ newest: '2026-11-30' }))).toBe('on_time');
  });

  it('asks for figures from the first full quarter a position was held', () => {
    // Bought inside the quarter that is due, with the figures the deal was bought on.
    const bought = company({ entryDate: '2026-08-12', newest: '2026-06-30' });
    expect(standing('2026-12-22', bought)).toBe('not_owed');
    // The quarter after it is the first it owes.
    expect(standing('2027-03-16', bought)).toBe('late');
    // Held from the quarter's first day it owes that quarter, a day later it does not.
    expect(standing('2026-12-22', company({ entryDate: '2026-07-01', newest: '2026-06-30' }))).toBe(
      'late',
    );
    expect(standing('2026-12-22', company({ entryDate: '2026-07-02', newest: '2026-06-30' }))).toBe(
      'not_owed',
    );
    // Figures given early are on time all the same.
    expect(standing('2026-12-22', company({ entryDate: '2026-08-12' }))).toBe('on_time');
  });

  it('excuses no quarter by an investment date that nobody gave', () => {
    // A book of September's values with no investment dates knows each position from September 30
    // on. That is not when it was bought, so June's figures are late for September all the same.
    const undated = company({ entryDate: null, newest: '2026-06-30' });
    expect(standing('2026-12-22', undated)).toBe('late');
    expect(standing('2026-12-22', { ...undated, item: 'valuation' })).toBe('late');
    expect(standing('2026-12-22', { ...undated, newest: '2026-09-30' })).toBe('on_time');
    expect(standing('2026-12-22', { ...undated, newest: null })).toBe('none_on_record');
    // A fund commitment owes no figures of a company, however long it was held.
    const fund = { ...undated, dealType: FUND_COMMITMENT_DEAL_TYPE };
    expect(standing('2026-12-22', fund)).toBe('not_owed');
  });

  it('asks for a value from the first quarter end a position was held on', () => {
    // The day-one value at cost is not a value for Sep 30, and it was held on that day.
    const bought = company({ item: 'valuation', entryDate: '2026-08-12', newest: '2026-08-12' });
    expect(standing('2026-12-22', bought)).toBe('late');
    const boughtOnTheDay = { ...bought, entryDate: '2026-09-30', newest: '2026-06-30' };
    expect(standing('2026-12-22', boughtOnTheDay)).toBe('late');
    // Bought after the quarter ended: there is no value of ours for it to be late with.
    const boughtAfter = { ...bought, entryDate: '2026-10-01', newest: '2026-06-30' };
    expect(standing('2026-12-22', boughtAfter)).toBe('not_owed');
  });

  it('says nothing is on record apart from late, because it is a gap and not a delay', () => {
    expect(standing('2026-12-22', company({ newest: null }))).toBe('none_on_record');
    expect(standing('2026-12-22', company({ item: 'valuation', newest: null }))).toBe(
      'none_on_record',
    );
    // Nothing is on record, and nothing is owed yet.
    expect(standing('2026-12-22', company({ entryDate: '2026-08-12', newest: null }))).toBe(
      'not_owed',
    );
  });

  it('asks a fund commitment for its value and never for the figures of a company', () => {
    const fund = company({ dealType: FUND_COMMITMENT_DEAL_TYPE, newest: '2026-06-30' });
    expect(standing('2026-12-22', { ...fund, item: 'valuation' })).toBe('late');
    expect(standing('2026-12-22', fund)).toBe('not_owed');
    expect(standing('2026-12-22', { ...fund, newest: null })).toBe('not_owed');
  });
});
