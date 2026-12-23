import { describe, expect, it } from 'vitest';
import type { ScheduleEntryRow } from '@pb/contracts';
import {
  awayWords,
  bodyOf,
  daysWords,
  draftFaults,
  draftOf,
  drafted,
  hourWords,
  monthsOf,
  newDraft,
  repeatWords,
  whomWords,
} from './entry.js';
import type { EntryDraft } from './entry.js';

const ME = '10000000-0000-4000-8000-000000000001';
const LEE = '10000000-0000-4000-8000-000000000002';
const draft = (over: Partial<EntryDraft> = {}): EntryDraft => ({
  ...newDraft(ME, '2026-03-10'),
  title: 'Weekly call',
  ...over,
});

describe('the form of an entry', () => {
  it('begins as something of the reader on that day, once', () => {
    expect(newDraft(ME, '2026-03-10')).toMatchObject({
      kind: 'meeting',
      firstDay: '2026-03-10',
      lastDay: '2026-03-10',
      whom: [ME],
      repeats: 'never',
    });
    expect(newDraft(null, '2026-03-10').whom).toBe('team');
  });

  it('moves the last day with the first while they are one, and never leaves it before the first', () => {
    const moved = drafted(draft(), { firstDay: '2026-03-12' });
    expect(moved.lastDay).toBe('2026-03-12');
    const trip = drafted(draft(), { lastDay: '2026-03-14' });
    expect(drafted(trip, { firstDay: '2026-03-12' }).lastDay).toBe('2026-03-14');
    expect(drafted(trip, { firstDay: '2026-03-20' }).lastDay).toBe('2026-03-20');
  });

  it('drops an hour of something over several days, and an end of what does not repeat', () => {
    const timed = draft({ startsAt: '09:30', endsAt: '10:30' });
    expect(drafted(timed, { lastDay: '2026-03-11' })).toMatchObject({ startsAt: '', endsAt: '' });
    expect(drafted(timed, { place: 'Room 2' })).toMatchObject({ startsAt: '09:30' });
    const weekly = draft({ repeats: 'weekly', repeatsUntil: '2026-06-30' });
    expect(drafted(weekly, { repeats: 'monthly' }).repeatsUntil).toBe('2026-06-30');
    expect(drafted(weekly, { repeats: 'never' }).repeatsUntil).toBe('');
  });

  it('sends what was said and nothing for what was left empty', () => {
    expect(bodyOf(draft({ title: '  Weekly call ', place: ' ', note: '' }))).toEqual({
      kind: 'meeting',
      title: 'Weekly call',
      firstDay: '2026-03-10',
      lastDay: '2026-03-10',
      startsAt: null,
      endsAt: null,
      place: null,
      note: null,
      people: [ME],
      repeats: 'never',
      repeatsUntil: null,
    });
    expect(bodyOf(draft({ whom: 'team' })).people).toEqual([]);
  });

  it('says what is wrong under the field it is about, by the rule the API runs', () => {
    expect(draftFaults(draft(), null)).toEqual({});
    const wrong = draftFaults(draft({ title: ' ', lastDay: '2026-03-09', whom: [] }), null);
    expect(wrong).toEqual({
      title: 'Say what it is.',
      lastDay: 'The last day is before the first.',
      people: 'Say whom it is for.',
    });
    // Time away asks for no reason.
    expect(draftFaults(draft({ kind: 'away', title: '' }), null)).toEqual({});
    expect(draftFaults(draft({ kind: 'away' }), { entity: 'core.vehicle', id: LEE }).about).toMatch(
      /^Time away is about no record/,
    );
  });

  it('reads back into its form what was saved', () => {
    const saved: ScheduleEntryRow = {
      id: LEE,
      kind: 'travel',
      title: null,
      firstDay: '2026-03-10',
      lastDay: '2026-03-12',
      startsAt: null,
      endsAt: null,
      place: 'Lisbon',
      note: null,
      about: null,
      people: [],
      repeats: 'monthly',
      repeatsUntil: null,
      leftOut: [],
      cancelled: null,
      createdOn: '2026-03-01',
      createdBy: null,
      changedOn: '2026-03-01',
      changedBy: null,
      rowVersion: 1,
    };
    expect(draftOf(saved)).toMatchObject({ title: '', place: 'Lisbon', whom: 'team', note: '' });
    expect(bodyOf(draftOf(saved))).toMatchObject({ title: null, people: [], repeatsUntil: null });
  });
});

describe('the months it is asked for who is away', () => {
  it('are the months an entry has days in', () => {
    expect(monthsOf(draft())).toEqual({ month: '2026-03', months: 1 });
    expect(monthsOf(draft({ firstDay: '2026-03-30', lastDay: '2026-04-02' }))).toEqual({
      month: '2026-03',
      months: 2,
    });
    expect(monthsOf(draft({ firstDay: '2025-12-30', lastDay: '2026-01-02' }))).toEqual({
      month: '2025-12',
      months: 2,
    });
  });

  it('are those up to its end when it repeats, and a year at the most', () => {
    expect(monthsOf(draft({ repeats: 'weekly', repeatsUntil: '2026-05-31' }))).toEqual({
      month: '2026-03',
      months: 3,
    });
    expect(monthsOf(draft({ repeats: 'weekly' }))).toEqual({ month: '2026-03', months: 12 });
  });

  it('are none while its days are not whole, whatever else is missing', () => {
    expect(monthsOf(draft({ title: '' }))).toEqual({ month: '2026-03', months: 1 });
    expect(monthsOf(draft({ firstDay: '', lastDay: '' }))).toBeNull();
    expect(monthsOf(draft({ lastDay: '2026-03-09' }))).toBeNull();
  });
});

describe('the words of an entry', () => {
  it('says an hour as a person here does', () => {
    expect(['00:05', '09:30', '12:00', '13:45', '23:59'].map(hourWords)).toEqual([
      '12:05 AM',
      '9:30 AM',
      '12:00 PM',
      '1:45 PM',
      '11:59 PM',
    ]);
  });

  it('says when it is', () => {
    const on = { on: '2026-03-10', until: null, startsAt: null, endsAt: null };
    expect(daysWords(on)).toBe('Mar 10, 2026');
    expect(daysWords({ ...on, until: '2026-03-10' })).toBe('Mar 10, 2026');
    expect(daysWords({ ...on, until: '2026-03-12' })).toBe('Mar 10, 2026 to Mar 12, 2026');
    expect(daysWords({ ...on, startsAt: '09:30' })).toBe('Mar 10, 2026, 9:30 AM');
    expect(daysWords({ ...on, startsAt: '09:30', endsAt: '10:30' })).toBe(
      'Mar 10, 2026, 9:30 to 10:30 AM',
    );
    // Over noon both halves of the day are said.
    expect(daysWords({ ...on, startsAt: '11:15', endsAt: '12:00' })).toBe(
      'Mar 10, 2026, 11:15 AM to 12:00 PM',
    );
    expect(daysWords({ ...on, startsAt: '12:15', endsAt: '13:00' })).toBe(
      'Mar 10, 2026, 12:15 to 1:00 PM',
    );
  });

  it('says how often it comes again, and for whom it is', () => {
    expect(repeatWords({ repeats: 'never', repeatsUntil: null })).toBeNull();
    expect(repeatWords({ repeats: 'weekly', repeatsUntil: null })).toBe('Every week');
    expect(repeatWords({ repeats: 'two_weekly', repeatsUntil: '2026-06-30' })).toBe(
      'Every two weeks until Jun 30, 2026',
    );
    expect(whomWords([], ME)).toBe('The whole team');
    expect(
      whomWords(
        [
          { id: ME, name: 'Alex Example' },
          { id: LEE, name: 'Lee Sample' },
        ],
        ME,
      ),
    ).toBe('Alex Example (you) and Lee Sample');
  });

  it('says who is away, plainly', () => {
    const away = { on: '2026-03-10', startsAt: null, endsAt: null };
    const names = (id: string): string | null => (id === LEE ? 'Lee Sample' : null);
    expect(
      awayWords(
        [
          { person: LEE, ...away },
          { person: ME, ...away, startsAt: '09:00', endsAt: '12:00' },
          { person: LEE, ...away, startsAt: '09:00' },
          { person: null, ...away },
          { person: 'gone', ...away },
        ],
        names,
        ME,
      ),
    ).toEqual([
      'Lee Sample is away on Mar 10, 2026.',
      'You are away on Mar 10, 2026, 9:00 AM to 12:00 PM.',
      'Lee Sample is away on Mar 10, 2026, from 9:00 AM.',
      'The whole team is away on Mar 10, 2026.',
      'Somebody named here is away on Mar 10, 2026.',
    ]);
  });
});
