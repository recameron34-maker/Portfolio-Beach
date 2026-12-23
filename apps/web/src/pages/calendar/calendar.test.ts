import { describe, expect, it } from 'vitest';
import {
  aroundOf,
  daysOf,
  duringWords,
  entriesIn,
  hiddenWords,
  kindsIn,
  kindsOf,
  monthsFrom,
  parseCalendarSearch,
  periodOf,
  periodWords,
  stepped,
  summaryOf,
  turned,
  weeksOf,
} from './calendar.js';
import { PERSON } from '../../test/fixtures-valuations.js';
import { calendarEntry, calendarPage } from './fixtures.js';

describe('the address of the calendar', () => {
  it('keeps what it knows and drops the rest, never an error page', () => {
    expect(parseCalendarSearch({})).toEqual({});
    expect(
      parseCalendarSearch({ view: 'list', month: '2025-07', months: 1, kinds: 'deal,task' }),
    ).toEqual({ view: 'list', month: '2025-07', months: 1, kinds: 'deal,task' });
    // Three months are the usual, and what is the usual is left out.
    expect(parseCalendarSearch({ months: 3 })).toEqual({});
    // The address holds text: a number typed into it is one as well.
    expect(parseCalendarSearch({ months: '12' })).toEqual({ months: 12 });
    expect(
      parseCalendarSearch({ view: 'day', month: '2025-13', months: 5, kinds: 'invoice', x: 1 }),
    ).toEqual({});
    // A week is known by its Monday, whichever day of it the address names.
    expect(parseCalendarSearch({ view: 'week', week: '2025-07-06' })).toEqual({
      view: 'week',
      week: '2025-06-30',
    });
    for (const week of ['2025-02-30', '1850-01-01', 'July', 7])
      expect(parseCalendarSearch({ week })).toEqual({});
    expect(parseCalendarSearch({ kinds: 'invoice,task,task' })).toEqual({ kinds: 'task' });
    // Every kind is what it shows when none is named.
    expect(kindsOf({ kinds: 'task,deal' })).toEqual(['deal', 'task']);
    expect(kindsOf({})).toEqual([]);
  });

  it('says whose days are shown, and drops what is nobody', () => {
    expect(parseCalendarSearch({ who: 'mine', view: 'list' })).toEqual({
      who: 'mine',
      view: 'list',
    });
    expect(parseCalendarSearch({ who: PERSON.deal.id })).toEqual({ who: PERSON.deal.id });
    for (const who of ['everyone', 'Blake', 7, '', null, undefined])
      expect(parseCalendarSearch({ who }), String(who)).toEqual({});
  });
});

describe('the weeks of a month', () => {
  it('run from Monday to Sunday and hold every day of it', () => {
    // June 1, 2025 is a Sunday: the last day of its week.
    const june = weeksOf('2025-06');
    expect(june).toHaveLength(6);
    expect(june[0]).toEqual([
      '2025-05-26',
      '2025-05-27',
      '2025-05-28',
      '2025-05-29',
      '2025-05-30',
      '2025-05-31',
      '2025-06-01',
    ]);
    expect(june.at(-1)).toEqual([
      '2025-06-30',
      '2025-07-01',
      '2025-07-02',
      '2025-07-03',
      '2025-07-04',
      '2025-07-05',
      '2025-07-06',
    ]);
    // A February that begins on a Monday fills four weeks and no more.
    expect(weeksOf('2027-02')).toHaveLength(4);
    expect(weeksOf('2027-02')[0]?.[0]).toBe('2027-02-01');
    // Over the end of a year.
    expect(weeksOf('2025-12').at(-1)?.at(-1)).toBe('2026-01-04');
    for (const month of ['2025-06', '2027-02', '2025-12', '2028-02'])
      for (const week of weeksOf(month)) expect(week).toHaveLength(7);
  });
});

describe('the months around', () => {
  it('step by as many months as are shown', () => {
    expect(monthsFrom('2025-06', 1)).toBe('2025-07');
    expect(monthsFrom('2025-01', -1)).toBe('2024-12');
    expect(monthsFrom('2025-06', 12)).toBe('2026-06');
    expect(periodWords({ from: '2025-07-01', to: '2025-07-31' })).toBe('July 2025');
    expect(periodWords({ from: '2025-11-01', to: '2026-01-31' })).toBe(
      'November 2025 to January 2026',
    );
    expect(periodWords({ from: '2025-06-30', to: '2025-07-06' })).toBe('Jun 30 to Jul 6, 2025');
    expect(periodWords({ from: '2025-09-01', to: '2025-09-07' })).toBe('Sep 1 to Sep 7, 2025');
    // In the middle of a sentence.
    expect(duringWords({ from: '2025-07-01', to: '2025-07-31' })).toBe('in July 2025');
    expect(duringWords({ from: '2025-11-01', to: '2026-01-31' })).toBe(
      'from November 2025 to January 2026',
    );
    expect(duringWords({ from: '2025-06-30', to: '2025-07-06' })).toBe(
      'from Jun 30 to Jul 6, 2025',
    );
  });
});

describe('the days on screen', () => {
  const TODAY = '2025-06-30';

  it('are a week from Monday to Sunday, a month, or the months of the list', () => {
    expect(periodOf({}, 'week', '2025-07-02')).toEqual({
      from: '2025-06-30',
      to: '2025-07-06',
      month: '2025-06',
      months: 2,
    });
    expect(periodOf({ week: '2025-07-07' }, 'week', TODAY)).toEqual({
      from: '2025-07-07',
      to: '2025-07-13',
      month: '2025-07',
      months: 1,
    });
    expect(periodOf({}, 'month', TODAY)).toMatchObject({ from: '2025-06-01', to: '2025-06-30' });
    // How far the list goes is of the list alone.
    const far = { month: '2025-11' };
    expect(periodOf(far, 'list', TODAY)).toMatchObject({ from: '2025-11-01', to: '2026-01-31' });
    expect(periodOf({ ...far, months: 1 }, 'list', TODAY)).toMatchObject({ to: '2025-11-30' });
    expect(periodOf(far, 'month', TODAY)).toMatchObject({ to: '2025-11-30', months: 1 });
  });

  it('step by as much as is shown', () => {
    expect(stepped({}, 'week', TODAY, 1)).toEqual({ week: '2025-07-07' });
    expect(stepped({ week: '2025-12-29' }, 'week', TODAY, -1)).toEqual({ week: '2025-12-22' });
    expect(stepped({}, 'month', TODAY, 1)).toEqual({ month: '2025-07' });
    expect(stepped({ months: 12 }, 'list', TODAY, -1)).toEqual({ month: '2024-06' });
  });

  it('stay the same time when they are looked at another way', () => {
    const at = { week: undefined, month: undefined };
    // Today is on screen: it stays there.
    expect(turned({}, 'month', 'week', TODAY)).toEqual({ ...at, view: 'week' });
    expect(turned({ week: '2025-06-30' }, 'week', 'month', TODAY)).toEqual({
      ...at,
      view: 'month',
    });
    // A month ahead: the week its first day is in. A week ahead: the month most of it is in.
    expect(turned({ month: '2025-09' }, 'month', 'week', TODAY)).toEqual({
      ...at,
      view: 'week',
      week: '2025-09-01',
    });
    expect(turned({ week: '2025-07-28' }, 'week', 'list', TODAY)).toEqual({
      ...at,
      view: 'list',
      month: '2025-07',
    });
    expect(turned({ week: '2025-09-29' }, 'week', 'month', TODAY)).toEqual({
      ...at,
      view: 'month',
      month: '2025-10',
    });
    expect(turned({ month: '2025-09' }, 'month', 'list', TODAY)).toEqual({
      ...at,
      view: 'list',
      month: '2025-09',
    });
  });

  it('hold what has one of its days there', () => {
    const [before, over, after] = [
      calendarEntry({ on: '2025-06-29' }),
      calendarEntry({ on: '2025-06-27', until: '2025-06-30' }),
      calendarEntry({ on: '2025-07-07' }),
    ];
    expect(entriesIn([before, over, after], periodOf({}, 'week', TODAY))).toEqual([over]);
  });
});

describe('what is shown', () => {
  const entries = [
    calendarEntry({ id: '0197a000-0000-7000-8000-0000000000a1', on: '2025-07-05' }),
    calendarEntry({ id: '0197a000-0000-7000-8000-0000000000a2', on: '2025-07-05', done: true }),
    calendarEntry({
      kind: 'task',
      what: 'task_due',
      id: '0197a000-0000-7000-8000-0000000000a3',
      on: '2025-07-09',
      facts: { text: 'Call the manager' },
    }),
  ];

  it('is a list of days, each with its entries in the order they came', () => {
    expect(daysOf(entries).map(({ on, entries: of }) => [on, of.length])).toEqual([
      ['2025-07-05', 2],
      ['2025-07-09', 1],
    ]);
    expect(daysOf([])).toEqual([]);
  });

  it('counts each kind there is something of', () => {
    expect(kindsIn(entries, [])).toEqual([
      { kind: 'notice', count: 2 },
      { kind: 'task', count: 1 },
    ]);
    // A kind that was chosen stays to be chosen off again, though the month has none of it.
    expect(kindsIn(entries, ['deal'])).toEqual([
      { kind: 'notice', count: 2 },
      { kind: 'deal', count: 0 },
      { kind: 'task', count: 1 },
    ]);
  });

  it('says how much there is and how much of it is open', () => {
    expect(summaryOf(entries)).toBe('3 entries, 2 still open');
    expect(summaryOf(entries.slice(0, 1))).toBe('1 entry, 1 still open');
    expect(summaryOf(entries.slice(1, 2))).toBe('1 entry, none still open');
    // Of the days on screen it speaks, never of the record: there can be a lot on other days.
    expect(summaryOf([])).toBe('Nothing on these days');
  });

  it('looks around days with nothing on them: twelve weeks back, and the rest of a year on', () => {
    const { period, year } = {
      period: periodOf({ week: '2026-12-21' }, 'week', '2026-12-23'),
      year: periodOf({ months: 12 }, 'list', '2026-12-23'),
    };
    expect(aroundOf(period)).toEqual({ month: '2026-09', months: 12 });
    // With a year on screen there is no room for both: what comes after it is asked for.
    expect(aroundOf(year)).toEqual({ month: '2027-12', months: 12 });
  });

  it('names what the role of the reader does not open', () => {
    expect(hiddenWords(calendarPage([]).hidden)).toBeNull();
    expect(hiddenWords(['client_reports_due'])).toBe(
      'Not shown, because your role does not open them: reports to clients.',
    );
    expect(
      hiddenWords([
        'answer_by',
        'expected_close',
        'look_again',
        'close',
        'client_reports_due',
        'diligence_due',
      ]),
    ).toBe(
      'Not shown, because your role does not open them: deals and their tasks and reports to clients.',
    );
  });
});
