import { describe, expect, it } from 'vitest';
import {
  daysOf,
  hiddenWords,
  kindsIn,
  kindsOf,
  monthsFrom,
  parseCalendarSearch,
  periodWords,
  summaryOf,
  weeksOf,
} from './calendar.js';
import { calendarEntry, calendarPage } from './fixtures.js';

describe('the address of the calendar', () => {
  it('keeps what it knows and drops the rest, never an error page', () => {
    expect(parseCalendarSearch({})).toEqual({});
    expect(
      parseCalendarSearch({ view: 'list', month: '2025-07', months: 3, kinds: 'deal,task' }),
    ).toEqual({ view: 'list', month: '2025-07', months: 3, kinds: 'deal,task' });
    // The address holds text: a number typed into it is one as well.
    expect(parseCalendarSearch({ months: '12' })).toEqual({ months: 12 });
    expect(
      parseCalendarSearch({ view: 'week', month: '2025-13', months: 5, kinds: 'invoice', x: 1 }),
    ).toEqual({});
    expect(parseCalendarSearch({ kinds: 'invoice,task,task' })).toEqual({ kinds: 'task' });
    // Every kind is what it shows when none is named.
    expect(kindsOf({ kinds: 'task,deal' })).toEqual(['deal', 'task']);
    expect(kindsOf({})).toEqual([]);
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
    expect(summaryOf([])).toBe('Nothing on record');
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
        'close',
        'client_reports_due',
        'diligence_due',
      ]),
    ).toBe(
      'Not shown, because your role does not open them: deals and their tasks and reports to clients.',
    );
  });
});
