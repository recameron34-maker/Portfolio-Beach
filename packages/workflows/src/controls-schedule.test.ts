import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, daysInMonth, parseIso } from '@pb/calc';
import {
  SCHEDULE_REPEATS,
  awayDuring,
  beginsThen,
  leaveOutFault,
  putBackFault,
  scheduleFaults,
  scheduleTimes,
  stillLeftOut,
} from './controls-schedule.js';
import type { OnSchedule, ScheduleDays, ScheduleFacts } from './controls-schedule.js';

const days = (firstDay: string, over: Partial<ScheduleDays> = {}): ScheduleDays => ({
  firstDay,
  lastDay: firstDay,
  repeats: 'never',
  repeatsUntil: null,
  leftOut: [],
  ...over,
});
const window = (from: string, to: string) => ({ from, to });
const YEAR = window('2026-01-01', '2026-12-31');
const begins = (entry: ScheduleDays, over = YEAR): string[] =>
  scheduleTimes(entry, over).map(({ on }) => on);

describe('the days an entry falls on', () => {
  it('is one time, from its first day to its last', () => {
    expect(scheduleTimes(days('2026-03-10'), YEAR)).toEqual([
      { on: '2026-03-10', until: '2026-03-10' },
    ]);
    expect(scheduleTimes(days('2026-03-10', { lastDay: '2026-03-12' }), YEAR)).toEqual([
      { on: '2026-03-10', until: '2026-03-12' },
    ]);
  });

  it('is there for as long as one of its days is in what is looked at', () => {
    const holidays = days('2025-12-29', { lastDay: '2026-01-02' });
    const whole = [{ on: '2025-12-29', until: '2026-01-02' }];
    expect(scheduleTimes(holidays, window('2026-01-01', '2026-01-31'))).toEqual(whole);
    expect(scheduleTimes(holidays, window('2025-12-01', '2025-12-31'))).toEqual(whole);
    expect(scheduleTimes(holidays, window('2025-12-31', '2025-12-31'))).toEqual(whole);
    expect(scheduleTimes(holidays, window('2026-01-03', '2026-01-31'))).toEqual([]);
    expect(scheduleTimes(holidays, window('2025-12-01', '2025-12-28'))).toEqual([]);
  });

  it('comes again every week and every two weeks on its own weekday', () => {
    // By hand: Mar 2, 2026 is a Monday.
    expect(
      begins(days('2026-03-02', { repeats: 'weekly' }), window('2026-03-01', '2026-03-31')),
    ).toEqual(['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23', '2026-03-30']);
    expect(
      begins(days('2026-03-02', { repeats: 'two_weekly' }), window('2026-03-01', '2026-04-15')),
    ).toEqual(['2026-03-02', '2026-03-16', '2026-03-30', '2026-04-13']);
  });

  it('comes on the last day of a month that has no 31st, and on the 31st again after it', () => {
    expect(
      begins(days('2026-01-31', { repeats: 'monthly' }), window('2026-01-01', '2026-07-31')),
    ).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
      '2026-06-30',
      '2026-07-31',
    ]);
    const leap = days('2027-08-29', { repeats: 'monthly' });
    expect(begins(leap, window('2028-02-01', '2028-03-31'))).toEqual(['2028-02-29', '2028-03-29']);
    expect(begins(leap, window('2029-02-01', '2029-03-31'))).toEqual(['2029-02-28', '2029-03-29']);
  });

  it('stops at the day it repeats until, that day among them', () => {
    const weekly = days('2026-03-02', { repeats: 'weekly' });
    expect(begins({ ...weekly, repeatsUntil: '2026-03-16' })).toEqual([
      '2026-03-02',
      '2026-03-09',
      '2026-03-16',
    ]);
    expect(begins({ ...weekly, repeatsUntil: '2026-03-15' })).toEqual(['2026-03-02', '2026-03-09']);
  });

  it('leaves out what was left out, by the day it would have begun', () => {
    const trips = days('2026-03-02', {
      lastDay: '2026-03-03',
      repeats: 'weekly',
      repeatsUntil: '2026-03-23',
      leftOut: ['2026-03-09'],
    });
    expect(scheduleTimes(trips, YEAR)).toEqual([
      { on: '2026-03-02', until: '2026-03-03' },
      { on: '2026-03-16', until: '2026-03-17' },
      { on: '2026-03-23', until: '2026-03-24' },
    ]);
  });

  /** The days one of its times begins on, told day by day from the first and without the rule. */
  const byHand = (entry: ScheduleDays, day: string): boolean => {
    if (day < entry.firstDay || entry.leftOut.includes(day)) return false;
    if (day === entry.firstDay) return true;
    if (entry.repeatsUntil !== null && day > entry.repeatsUntil) return false;
    const [first, now] = [parseIso(entry.firstDay), parseIso(day)];
    switch (entry.repeats) {
      case 'never':
        return false;
      case 'weekly':
        return daysBetween(entry.firstDay, day) % 7 === 0;
      case 'two_weekly':
        return daysBetween(entry.firstDay, day) % 14 === 0;
      case 'monthly':
        return now.day === Math.min(first.day, daysInMonth(now.year, now.month));
    }
  };

  it('holds for every way of repeating, from many first days, whichever days are looked at', () => {
    const END = '2029-06-30';
    let looked = 0;
    for (const repeats of SCHEDULE_REPEATS)
      for (const firstDay of ['2027-01-29', '2027-01-31', '2027-08-30', '2027-12-26', '2028-02-29'])
        for (const longer of [0, 1, 6])
          for (const repeatsUntil of repeats === 'never' ? [null] : [null, '2028-03-31'])
            for (const skipped of repeats === 'never' ? [0] : [0, 3]) {
              const plain = days(firstDay, {
                lastDay: addDays(firstDay, longer),
                repeats,
                repeatsUntil,
              });
              const all = scheduleTimes(plain, window(firstDay, END));
              const leftOut = all.slice(1, 1 + skipped).map(({ on }) => on);
              const entry = { ...plain, leftOut };
              const expected: string[] = [];
              for (let day = addDays(firstDay, -40); day <= END; day = addDays(day, 1))
                if (byHand(entry, day)) expected.push(day);
              const whole = scheduleTimes(entry, window('2026-12-01', END));
              const name = JSON.stringify(entry);
              expect(
                whole.map(({ on }) => on),
                name,
              ).toEqual(expected);
              // Never twice on one day, and none begins before the one before it is over.
              for (const [at, time] of whole.entries()) {
                expect(daysBetween(time.on, time.until), name).toBe(longer);
                expect(at === 0 || time.on > whole[at - 1]!.until, name).toBe(true);
                expect(leftOut).not.toContain(time.on);
              }
              // What is seen of it does not depend on where one looks from, or for how long.
              for (let from = '2026-12-01'; from < END; from = addDays(from, 11))
                for (const length of [0, 6, 45]) {
                  const to = addDays(from, length);
                  // Past the end nothing was counted by hand.
                  if (to > END) continue;
                  looked += 1;
                  expect(scheduleTimes(entry, window(from, to)), `${name} ${from} ${to}`).toEqual(
                    whole.filter(({ on, until }) => on <= to && until >= from),
                  );
                }
            }
    expect(looked).toBeGreaterThan(40_000);
  });

  it('knows its own days, left out or not', () => {
    const weekly = days('2026-03-02', { repeats: 'weekly', leftOut: ['2026-03-09'] });
    expect(['2026-03-02', '2026-03-09', '2026-03-16'].every((d) => beginsThen(weekly, d))).toBe(
      true,
    );
    expect(beginsThen(weekly, '2026-03-10')).toBe(false);
    expect(beginsThen(weekly, '2026-02-23')).toBe(false);
  });

  it('forgets a day that was left out once it is no day of the entry any more', () => {
    const leftOut = ['2026-03-16', '2026-03-09', '2026-03-09'];
    const weekly = days('2026-03-02', { repeats: 'weekly', leftOut });
    expect(stillLeftOut(weekly)).toEqual(['2026-03-09', '2026-03-16']);
    expect(stillLeftOut({ ...weekly, repeats: 'two_weekly' })).toEqual(['2026-03-16']);
    expect(stillLeftOut({ ...weekly, firstDay: '2026-03-03', lastDay: '2026-03-03' })).toEqual([]);
    expect(stillLeftOut({ ...weekly, firstDay: '2026-03-09', repeats: 'never' })).toEqual([]);
  });
});

describe('what is wrong with an entry', () => {
  const entry = (over: Partial<ScheduleFacts> = {}): ScheduleFacts => ({
    ...days('2026-03-10'),
    kind: 'meeting',
    title: 'Weekly call of the team',
    startsAt: null,
    endsAt: null,
    about: false,
    ...over,
  });

  it.each<[string, Partial<ScheduleFacts>]>([
    ['a day', {}],
    ['an hour of a day', { startsAt: '09:30', endsAt: '10:30' }],
    ['a start without an end', { startsAt: '09:30' }],
    ['time away without a title', { kind: 'away', title: null, lastDay: '2026-03-20' }],
    ['a whole leap year', { firstDay: '2028-01-01', lastDay: '2028-12-31' }],
    ['every week for a week', { lastDay: '2026-03-16', repeats: 'weekly' }],
    ['every month until its own first day', { repeats: 'monthly', repeatsUntil: '2026-03-10' }],
    ['about a record', { about: true }],
  ])('is nothing for %s', (_what, over) => {
    expect(scheduleFaults(entry(over))).toEqual([]);
  });

  it.each<[string, Partial<ScheduleFacts>, string, string]>([
    ['no title', { title: null }, 'title', 'Say what it is.'],
    [
      'time away about a record',
      { kind: 'away', about: true },
      'about',
      'Time away is about no record: everybody on the team can see it.',
    ],
    ['no first day', { firstDay: '' }, 'firstDay', 'Give the first day.'],
    ['no last day', { lastDay: '' }, 'lastDay', 'Give the last day.'],
    [
      'a year typed short',
      { firstDay: '0026-03-10', lastDay: '2026-03-10' },
      'firstDay',
      'This is no day of the years 2000 to 2099.',
    ],
    [
      'a day that does not exist',
      { lastDay: '2026-02-30' },
      'lastDay',
      'This is no day of the years 2000 to 2099.',
    ],
    [
      'an end before the start',
      { lastDay: '2026-03-09' },
      'lastDay',
      'The last day is before the first.',
    ],
    [
      'more than a year',
      { lastDay: '2027-03-11' },
      'lastDay',
      'This takes more than a year. Add it in two parts.',
    ],
    [
      'a time over several days',
      { lastDay: '2026-03-11', startsAt: '09:00' },
      'startsAt',
      'A time is for something on one day. Leave it out, or give one day only.',
    ],
    ['an end without a start', { endsAt: '10:00' }, 'startsAt', 'Say when it starts as well.'],
    [
      'an end at the start',
      { startsAt: '10:00', endsAt: '10:00' },
      'endsAt',
      'It has to end after it starts.',
    ],
    [
      'an end to what never repeats',
      { repeatsUntil: '2026-04-10' },
      'repeats',
      'Say how often it comes again, or take out the day it does so until.',
    ],
    [
      'something longer than its own week',
      { lastDay: '2026-03-17', repeats: 'weekly' },
      'repeats',
      'It takes longer than the time until it comes again.',
    ],
    [
      'something longer than the shortest month',
      { lastDay: '2026-04-07', repeats: 'monthly' },
      'repeats',
      'It takes longer than the time until it comes again.',
    ],
    [
      'an end of repeating before it began',
      { repeats: 'weekly', repeatsUntil: '2026-03-09' },
      'repeatsUntil',
      'This is before its first day.',
    ],
    [
      'an end of repeating that is no day',
      { repeats: 'weekly', repeatsUntil: '2026-13-01' },
      'repeatsUntil',
      'This is no day of the years 2000 to 2099.',
    ],
    [
      'nothing left of it',
      {
        repeats: 'weekly',
        repeatsUntil: '2026-03-20',
        leftOut: ['2026-03-10', '2026-03-17'],
      },
      'leftOut',
      'Every one of its days is left out, so nothing would be left of it.',
    ],
  ])('is said for %s, under the field it is about', (_what, over, field, says) => {
    expect(scheduleFaults(entry(over))).toEqual([{ field, says }]);
  });

  it('is said all at once', () => {
    const wrong = entry({ title: null, lastDay: '2026-03-09', endsAt: '10:00' });
    expect(scheduleFaults(wrong).map(({ field }) => field)).toEqual([
      'title',
      'lastDay',
      'startsAt',
    ]);
  });
});

describe('leaving one day out', () => {
  const weekly = days('2026-03-02', {
    repeats: 'weekly',
    repeatsUntil: '2026-03-16',
    leftOut: ['2026-03-09'],
  });

  it('is for a day it begins on, once, and while another one is left', () => {
    expect(leaveOutFault(weekly, '2026-03-02')).toBeNull();
    expect(leaveOutFault(weekly, '2026-03-16')).toBeNull();
    expect(leaveOutFault(weekly, '2026-03-09')).toBe('That day is left out already.');
    expect(leaveOutFault(weekly, '2026-03-10')).toBe('It does not begin on that day.');
    expect(leaveOutFault(weekly, '2026-03-23')).toBe('It does not begin on that day.');
    const last = { ...weekly, leftOut: ['2026-03-02', '2026-03-09'] };
    expect(leaveOutFault(last, '2026-03-16')).toMatch(/^It comes on no other day any more/);
    expect(leaveOutFault({ ...last, repeatsUntil: null }, '2026-03-16')).toBeNull();
    expect(leaveOutFault(days('2026-03-02'), '2026-03-02')).toMatch(/^It comes only once/);
  });
});

describe('putting a day back', () => {
  it('is for a day that was left out, and only for one', () => {
    const weekly = days('2026-03-02', { repeats: 'weekly', leftOut: ['2026-03-09'] });
    expect(putBackFault(weekly, '2026-03-09')).toBeNull();
    expect(putBackFault(weekly, '2026-03-02')).toBe('That day is not left out.');
    expect(putBackFault(days('2026-03-02'), '2026-03-02')).toBe('That day is not left out.');
  });
});

describe('who is away', () => {
  const KIM = 'kim';
  const LEE = 'lee';
  const away = (on: string, over: Partial<OnSchedule> = {}): OnSchedule => ({
    what: 'away',
    on,
    until: null,
    startsAt: null,
    endsAt: null,
    people: [KIM],
    wholeTeam: false,
    ...over,
  });
  const meeting = (over: Partial<ScheduleFacts & { people: string[] }> = {}) => ({
    ...days('2026-03-10'),
    kind: 'meeting' as const,
    title: 'Trial Cedar Holdings, first call',
    startsAt: null,
    endsAt: null,
    about: false,
    people: [KIM, LEE],
    ...over,
  });
  const says = (entry: ReturnType<typeof meeting>, ...schedule: OnSchedule[]) =>
    awayDuring(entry, schedule, YEAR).map(({ person, on }) => [person, on]);

  it('is said of each person it names, with the first day of it', () => {
    expect(says(meeting(), away('2026-03-09', { until: '2026-03-13' }))).toEqual([
      [KIM, '2026-03-10'],
    ]);
    expect(says(meeting(), away('2026-03-11'), away('2026-03-09'))).toEqual([]);
    expect(says(meeting({ people: [LEE] }), away('2026-03-10'))).toEqual([]);
    const trip = meeting({ lastDay: '2026-03-14' });
    expect(
      says(trip, away('2026-03-13'), away('2026-03-12'), away('2026-03-11', { people: [LEE] })),
    ).toEqual([
      [LEE, '2026-03-11'],
      [KIM, '2026-03-12'],
    ]);
  });

  it('is asked of everybody for what is for the whole team, and said once when all are away', () => {
    expect(says(meeting({ people: [] }), away('2026-03-10', { people: [LEE, KIM] }))).toEqual([
      [LEE, '2026-03-10'],
      [KIM, '2026-03-10'],
    ]);
    const closed = away('2026-03-10', { people: [], wholeTeam: true });
    expect(says(meeting(), closed)).toEqual([[null, '2026-03-10']]);
  });

  it('looks at every time it comes again, and not at one that was left out', () => {
    const weekly = meeting({ repeats: 'weekly', leftOut: ['2026-03-17'] });
    expect(says(weekly, away('2026-03-17'))).toEqual([]);
    expect(says(weekly, away('2026-03-17'), away('2026-03-24'))).toEqual([[KIM, '2026-03-24']]);
  });

  it('is said of a time of day only when the two can be at once', () => {
    const at = (startsAt: string | null, endsAt: string | null) => ({ startsAt, endsAt });
    const morning = away('2026-03-10', at('09:00', '12:00'));
    expect(says(meeting(at('12:00', '13:00')), morning)).toEqual([]);
    expect(says(meeting(at('08:00', '09:00')), morning)).toEqual([]);
    expect(says(meeting(at('11:30', '13:00')), morning)).toEqual([[KIM, '2026-03-10']]);
    // Nobody said how long it takes, so nobody can say that it is over by then.
    expect(says(meeting(at('08:00', null)), morning)).toEqual([[KIM, '2026-03-10']]);
    expect(says(meeting(at(null, null)), morning)).toEqual([[KIM, '2026-03-10']]);
    expect(awayDuring(meeting(at('11:30', '13:00')), [morning], YEAR)).toEqual([
      { person: KIM, on: '2026-03-10', startsAt: '09:00', endsAt: '12:00' },
    ]);
  });

  it('is nothing to say of time away itself, nor of anything else that is on the schedule', () => {
    expect(says(meeting({ kind: 'away' as 'meeting' }), away('2026-03-10'))).toEqual([]);
    expect(says(meeting(), away('2026-03-10', { what: 'travel' }))).toEqual([]);
  });
});
