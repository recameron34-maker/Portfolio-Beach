import { describe, expect, it } from 'vitest';
import { addDays } from '@pb/calc';
import type { CalendarEntry } from '@pb/contracts';
import { calendarEntry } from './fixtures.js';
import { daysFrom, mondayOf, weekRows, weekWords, weekdayName } from './week.js';
import type { WeekRow } from './week.js';

const KIM = { id: '10000000-0000-4000-8000-000000000001', name: 'Kim Example' };
const LEE = { id: '10000000-0000-4000-8000-000000000002', name: 'Lee Sample' };
/** By hand: Jul 7, 2025 is a Monday. */
const MONDAY = '2025-07-07';

const team = (key: string, over: Partial<CalendarEntry>): CalendarEntry =>
  calendarEntry({
    kind: 'team',
    what: 'meeting',
    about: null,
    outside: null,
    people: [KIM.id],
    ...over,
    key,
    facts: { text: key },
  });

/** A row told in letters: each lane as its seven columns, and what each single day holds. */
const drawn = ({ person, lanes, days }: WeekRow) => ({
  who: person?.name ?? 'team',
  lanes: lanes.map((lane) => {
    const columns = Array.from({ length: 7 }, () => '.');
    for (const { entry, from, span, before, after } of lane)
      for (let at = from; at < from + span; at += 1) {
        const mark = entry.key.charAt(0);
        columns[at] = columns[at] === '.' ? mark : '!';
        if ((before && at === 0) || (after && at === 6)) columns[at] = mark.toUpperCase();
      }
    return columns.join('');
  }),
  days: days.map((of) => of.map(({ key }) => key).join(' ')),
});
const NONE = ['', '', '', '', '', '', ''];

describe('the week', () => {
  it('begins on a Monday, whichever of its days it is asked for', () => {
    for (const day of daysFrom(MONDAY)) expect(mondayOf(day)).toBe(MONDAY);
    expect(mondayOf('2025-07-06')).toBe('2025-06-30');
    expect(mondayOf('2025-07-14')).toBe('2025-07-14');
    expect(daysFrom(MONDAY).map(weekdayName)).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);
  });

  it('is named by its first and its last day', () => {
    expect(weekWords(MONDAY)).toBe('Jul 7 to Jul 13, 2025');
    expect(weekWords('2025-06-30')).toBe('Jun 30 to Jul 6, 2025');
    expect(weekWords('2025-12-29')).toBe('Dec 29, 2025 to Jan 4, 2026');
  });

  it('has a row for the whole team and what is due, then the reader, then everybody else', () => {
    const rows = weekRows(
      [
        calendarEntry({ on: '2025-07-08' }),
        team('lunch', { on: '2025-07-09', people: [], wholeTeam: true }),
        team('call', { on: '2025-07-09', people: [KIM.id, LEE.id] }),
      ],
      MONDAY,
      [KIM, LEE],
      LEE.id,
    );
    expect(rows.map(drawn)).toEqual([
      {
        who: 'team',
        lanes: [],
        days: ['', 'notice_due:0197a000-0000-7000-8000-0000000000a1', 'lunch', '', '', '', ''],
      },
      { who: 'Lee Sample', lanes: [], days: ['', '', 'call', '', '', '', ''] },
      { who: 'Kim Example', lanes: [], days: ['', '', 'call', '', '', '', ''] },
    ]);
  });

  it('draws what takes several days as a bar, cut at the ends of the week', () => {
    const rows = weekRows(
      [
        team('away', { what: 'away', on: '2025-07-03', until: '2025-07-08' }),
        team('trip', { what: 'travel', on: '2025-07-10', until: '2025-07-20' }),
        team('over', { on: '2025-07-01', until: '2025-07-06' }),
      ],
      MONDAY,
      [KIM],
      null,
    );
    expect(drawn(rows[1]!)).toEqual({ who: 'Kim Example', lanes: ['Aa.tttT'], days: NONE });
  });

  it('draws one day away as a bar too, and a morning away among the rest of that day', () => {
    const rows = weekRows(
      [
        team('away', { what: 'away', on: '2025-07-09' }),
        team('morning', { what: 'away', on: '2025-07-10', startsAt: '09:00', endsAt: '12:00' }),
      ],
      MONDAY,
      [KIM],
      null,
    );
    expect(drawn(rows[1]!)).toEqual({
      who: 'Kim Example',
      lanes: ['..a....'],
      days: ['', '', '', 'morning', '', '', ''],
    });
  });

  it('puts bars that meet under each other, and fills a line before it begins another', () => {
    const rows = weekRows(
      [
        team('a', { on: '2025-07-07', until: '2025-07-08' }),
        team('b', { on: '2025-07-08', until: '2025-07-10' }),
        team('c', { on: '2025-07-09', until: '2025-07-11' }),
        team('d', { on: '2025-07-11', until: '2025-07-12' }),
      ],
      MONDAY,
      [KIM],
      null,
    );
    expect(drawn(rows[1]!).lanes).toEqual(['aaccc..', '.bbbdd.']);
  });

  it('never draws two bars of a line on one day, whatever there is', () => {
    const entries: CalendarEntry[] = [];
    for (let first = -9; first < 8; first += 1)
      for (const length of [1, 2, 5, 12])
        entries.push(
          team(`x${String(first)}:${String(length)}`, {
            what: 'travel',
            on: addDays(MONDAY, first),
            until: addDays(MONDAY, first + length),
          }),
        );
    const row = weekRows(entries, MONDAY, [KIM], null)[1]!;
    expect(row.lanes.flat()).toHaveLength(
      entries.filter(({ on, until }) => on <= '2025-07-13' && until! >= MONDAY).length,
    );
    for (const lane of row.lanes)
      for (const [at, bar] of lane.entries()) {
        const before = lane[at - 1];
        expect(before === undefined || before.from + before.span <= bar.from).toBe(true);
        expect(bar.from + bar.span).toBeLessThanOrEqual(7);
        expect(bar.span).toBeGreaterThan(0);
      }
  });

  it('keeps what names somebody who has left, in a row that says so', () => {
    const rows = weekRows(
      [team('call', { on: '2025-07-09', people: [LEE.id] })],
      MONDAY,
      [KIM],
      null,
    );
    expect(rows.map(({ person }) => person?.name)).toEqual([
      undefined,
      'Kim Example',
      'Somebody no longer on the team',
    ]);
    // Once there is nothing of theirs in the week, nor is there a row.
    expect(
      weekRows([team('call', { on: '2025-07-19', people: [LEE.id] })], MONDAY, [KIM], null),
    ).toHaveLength(2);
  });
});
