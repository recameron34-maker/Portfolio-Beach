import { describe, expect, it } from 'vitest';
import { latestQuarterMarks, latestQuarterOf, periodOfValue } from './controls-valuation.js';

const v = (periodEnd: string, state: string) => ({ periodEnd, state });

describe('latestQuarterMarks: the Locked marks of the latest quarter, one rule for the board and data health', () => {
  it('counts a sponsor that closes its books a few days early in the quarter it reports for (period_end_shift)', () => {
    const versions = [
      v('2025-06-30', 'Locked'),
      v('2025-06-30', 'Locked'),
      // The synthetic period_end_shift position: its mark is dated three days before the quarter end.
      v('2025-06-27', 'Locked'),
      v('2025-03-31', 'Locked'),
      v('2025-03-28', 'Locked'),
    ];
    expect(latestQuarterMarks(versions, '2025-08-15', 7)).toEqual({
      quarterEnd: '2025-06-30',
      versions: 3,
      locked: 3,
    });
    // With no tolerance the early mark is its own period, as the board would list it.
    expect(latestQuarterMarks(versions, '2025-08-15', 0)).toEqual({
      quarterEnd: '2025-06-30',
      versions: 2,
      locked: 2,
    });
  });

  it('counts a mark dated a few days after the quarter end too, and only the Locked versions', () => {
    const versions = [
      v('2025-07-02', 'Locked'),
      v('2025-06-30', 'Reopened'),
      v('2025-06-30', 'Locked'),
      v('2025-06-30', 'Draft'),
      v('2025-06-20', 'Locked'),
    ];
    // Jun 20 is ten days off: it reports for its own date, which is an earlier period.
    expect(latestQuarterMarks(versions, '2025-08-15', 7)).toEqual({
      quarterEnd: '2025-06-30',
      versions: 4,
      locked: 2,
    });
  });

  it('reads no version dated after the as-of date', () => {
    const versions = [
      v('2025-09-30', 'Locked'),
      v('2025-06-27', 'Locked'),
      v('2025-06-30', 'Draft'),
    ];
    expect(latestQuarterMarks(versions, '2025-08-15', 7)).toEqual({
      quarterEnd: '2025-06-30',
      versions: 2,
      locked: 1,
    });
    // The mark dated Jun 27 is known on Jun 28, and the quarter it reports for is the latest.
    expect(latestQuarterMarks(versions, '2025-06-28', 7)).toEqual({
      quarterEnd: '2025-06-30',
      versions: 1,
      locked: 1,
    });
  });

  it('takes the latest quarter any version reports for, as the board opens on it, Locked or not', () => {
    const versions = [
      v('2025-09-30', 'Draft'),
      v('2025-06-30', 'Locked'),
      v('2025-06-27', 'Locked'),
    ];
    expect(latestQuarterMarks(versions, '2025-10-10', 7)).toEqual({
      quarterEnd: '2025-09-30',
      versions: 1,
      locked: 0,
    });
  });

  it('names the quarter that ended, not the day a new deal was valued on after it', () => {
    // The whole book is marked for June; one deal bought in August is on record at its cost on
    // the day it was bought, which is no quarter end and speaks for no other position.
    const versions = [
      v('2025-08-15', 'Locked'),
      v('2025-06-30', 'Locked'),
      v('2025-06-27', 'Locked'),
      v('2025-06-30', 'Draft'),
      v('2025-03-31', 'Locked'),
    ];
    expect(latestQuarterMarks(versions, '2025-08-31', 7)).toEqual({
      quarterEnd: '2025-06-30',
      versions: 3,
      locked: 2,
    });
    // The same in any order.
    expect(latestQuarterMarks([...versions].reverse(), '2025-08-31', 7)).toEqual({
      quarterEnd: '2025-06-30',
      versions: 3,
      locked: 2,
    });
    // With nothing dated near a quarter end, the latest day there is.
    expect(
      latestQuarterMarks([v('2025-08-15', 'Locked'), v('2025-05-12', 'Locked')], '2025-08-31', 7),
    ).toEqual({ quarterEnd: '2025-08-15', versions: 1, locked: 1 });
  });

  it('answers no quarter and zero with no version on or before the as-of date', () => {
    expect(latestQuarterMarks([], '2025-08-15', 7)).toEqual({
      quarterEnd: null,
      versions: 0,
      locked: 0,
    });
    expect(latestQuarterMarks([v('2025-09-30', 'Locked')], '2025-08-15', 7)).toEqual({
      quarterEnd: null,
      versions: 0,
      locked: 0,
    });
  });
});

describe('latestQuarterOf: the period a page opens on', () => {
  it('is the latest quarter end, and a day of its own only where no quarter end is there', () => {
    expect(latestQuarterOf(['2025-08-15', '2025-03-31', '2025-06-30'])).toBe('2025-06-30');
    expect(latestQuarterOf(['2025-05-12', '2025-08-15'])).toBe('2025-08-15');
    expect(latestQuarterOf([])).toBeNull();
  });
});

describe('periodOfValue: what there is one value of', () => {
  const of = (day: string, ...saleDays: string[]) => periodOfValue(day, new Set(saleDays), 7);

  it('is the quarter a day reports for, and the day itself when it is off every quarter end', () => {
    expect(of('2025-06-27')).toBe(of('2025-06-30'));
    expect(of('2025-07-07')).toBe(of('2025-06-30'));
    expect(of('2025-07-08')).not.toBe(of('2025-06-30'));
    expect(of('2025-05-20')).not.toBe(of('2025-05-21'));
  });

  it('is the day alone when the position was sold on it, so the quarter keeps its own beside it', () => {
    // Sold on 3 July: the value of 30 June stands, and so does what was still owed on 3 July.
    expect(of('2025-07-03', '2025-07-03')).not.toBe(of('2025-06-30', '2025-07-03'));
    expect(of('2025-07-03', '2025-07-03')).toBe(of('2025-07-03', '2025-07-03'));
    // Another day of the same quarter is still the quarter's.
    expect(of('2025-06-28', '2025-07-03')).toBe(of('2025-06-30', '2025-07-03'));
    // Sold on the last day of the quarter: a value of a day before it is the quarter's own.
    expect(of('2025-06-30', '2025-06-30')).not.toBe(of('2025-06-28', '2025-06-30'));
  });
});
