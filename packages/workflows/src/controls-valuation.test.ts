import { describe, expect, it } from 'vitest';
import { latestQuarterMarks } from './controls-valuation.js';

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
