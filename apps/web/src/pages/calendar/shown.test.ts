import { describe, expect, it } from 'vitest';
import { PERSON } from '../../test/fixtures-valuations.js';
import { POSITION } from '../work/fixtures.js';
import { calendarEntry } from './fixtures.js';
import {
  firstOf,
  forWords,
  kindWord,
  lateWords,
  listedDays,
  longDay,
  nearestTo,
  nextWords,
  ofKinds,
  ofPerson,
  onEachDay,
  smallOf,
} from './shown.js';

const task = calendarEntry({
  kind: 'task',
  what: 'task_due',
  id: '0197a000-0000-7000-8000-0000000000b1',
  on: '2025-07-09',
  facts: { text: 'Call the manager' },
  people: [PERSON.deal.id],
});
const trip = calendarEntry({
  kind: 'team',
  what: 'travel',
  id: '0197a000-0000-7000-8000-0000000000b2',
  on: '2025-06-29',
  until: '2025-07-02',
  about: null,
  facts: { text: 'Visit in Trialville' },
  wholeTeam: true,
});
const notice = calendarEntry({ on: '2025-07-01' });
const JULY = { from: '2025-07-01', to: '2025-07-31' };

describe('whose days and which kinds', () => {
  const all = [trip, notice, task];
  it('are what names a person and what the whole team is at', () => {
    expect(ofPerson(all, PERSON.deal.id)).toEqual([trip, task]);
    // A notice nobody is named for is nobody's own, and stands with everybody's.
    expect(ofPerson(all, PERSON.ops.id)).toEqual([trip]);
    expect(ofPerson(all, null)).toEqual(all);
  });
  it('are every kind until some are chosen', () => {
    expect(ofKinds(all, [])).toEqual(all);
    expect(ofKinds(all, ['task', 'deal'])).toEqual([task]);
  });
});

describe('the days things stand on', () => {
  it('are in the month every day of something longer, as far as the month goes', () => {
    const days = onEachDay([trip, notice, task], JULY);
    expect([...days.keys()].sort()).toEqual(['2025-07-01', '2025-07-02', '2025-07-09']);
    expect(days.get('2025-07-01')).toEqual([trip, notice]);
    expect(days.get('2025-07-02')).toEqual([trip]);
    // One that goes on past the month stops with it.
    const long = calendarEntry({ on: '2025-07-30', until: '2025-08-04' });
    expect([...onEachDay([long], JULY).keys()]).toEqual(['2025-07-30', '2025-07-31']);
  });

  it('show the first of a full day, what is still to come before what is done', () => {
    const paid = calendarEntry({ id: '0197a000-0000-7000-8000-0000000000b4', done: true });
    expect(firstOf([paid, notice, task, trip], 3)).toEqual([notice, task, trip]);
    // They stay in the order of the day, and what is done fills the room that is left.
    expect(firstOf([paid, notice, task], 3)).toEqual([paid, notice, task]);
    expect(firstOf([paid, notice, { ...paid }, task], 3)).toEqual([paid, notice, task]);
  });

  it('are in the list the first one in sight, and today for what is going on', () => {
    const listed = (today: string) =>
      listedDays([trip, notice, task], JULY.from, today).map(({ on, entries }) => [
        on,
        entries.length,
      ]);
    expect(listed('2025-06-15')).toEqual([
      ['2025-07-01', 2],
      ['2025-07-09', 1],
    ]);
    expect(listed('2025-07-02')).toEqual([
      ['2025-07-01', 1],
      ['2025-07-02', 1],
      ['2025-07-09', 1],
    ]);
    expect(listedDays([], JULY.from, '2025-07-02')).toEqual([]);
    // Several days that begin in another order than they are listed stay in the order of the days.
    const long = calendarEntry({ on: '2025-07-03', until: '2025-07-20' });
    const short = calendarEntry({ on: '2025-07-05', id: '0197a000-0000-7000-8000-0000000000b3' });
    expect(listedDays([long, short], JULY.from, '2025-07-10').map(({ on }) => on)).toEqual([
      '2025-07-05',
      '2025-07-10',
    ]);
  });
});

describe('what is nearest to days with nothing on them', () => {
  const WEEK = { from: '2025-07-21', to: '2025-07-27' };
  const before = (on: string, more: object = {}) => calendarEntry({ key: on, on, ...more });
  it('is the first entry after them, and what of the twelve weeks before is still open', () => {
    const old = before('2025-04-27');
    const first = before('2025-04-28');
    const long = before('2025-06-01', { until: '2025-07-20' });
    const done = before('2025-07-01', { done: true });
    const [next, later] = [before('2025-07-28'), before('2025-07-29')];
    expect(nearestTo([old, first, long, done, next, later], WEEK)).toEqual({
      next,
      open: [first, long],
    });
    expect(nearestTo([old, done], WEEK)).toEqual({ next: null, open: [] });
  });

  it('goes on to what is still to come, not to a notice that was paid early', () => {
    const paid = before('2025-07-29', { done: true });
    const coming = before('2025-08-15');
    expect(nearestTo([paid, coming], WEEK).next).toEqual(coming);
    // Where everything after them is done, as after days long gone, that is what comes next.
    expect(nearestTo([paid], WEEK).next).toEqual(paid);
  });

  it('is said with its record or whom it is for, and its day', () => {
    expect(nextWords(calendarEntry({ on: '2025-07-05' }), [], null)).toBe(
      `Capital call of $2.5M, ${POSITION.name}, Saturday, Jul 5, 2025`,
    );
    const away = calendarEntry({
      kind: 'team',
      what: 'away',
      on: '2025-07-08',
      about: null,
      people: [PERSON.deal.id],
    });
    expect(nextWords(away, [PERSON.deal], null)).toBe(
      `Away, ${PERSON.deal.name}, Tuesday, Jul 8, 2025`,
    );
    expect(nextWords(trip, [], null)).toBe('Visit in Trialville, Sunday, Jun 29, 2025');
  });
});

describe('the words of a line', () => {
  it('say what it is, and which of its kinds what the team wrote is', () => {
    expect(kindWord(notice)).toBe('Capital notice');
    expect(kindWord(task)).toBe('Task');
    expect(kindWord(trip)).toBe('Travel');
    expect(kindWord({ kind: 'team', what: 'away' })).toBe('Time away');
    expect(kindWord({ kind: 'team', what: 'other' })).toBe('Team');
  });

  it('name the day with its weekday', () => {
    expect(longDay('2025-07-05')).toBe('Saturday, Jul 5, 2025');
    expect(longDay('2024-02-29')).toBe('Thursday, Feb 29, 2024');
  });

  it('name the record, how long it goes on and how it stands', () => {
    expect(smallOf(calendarEntry(), '2025-07-05')).toBe(
      'Trial Cedar Holdings, Sample Beach Co-Invest I',
    );
    expect(smallOf(calendarEntry({ done: true }), '2025-07-05')).toBe(
      'Trial Cedar Holdings, Sample Beach Co-Invest I. Paid',
    );
    expect(smallOf(trip, '2025-06-29')).toBe('Until Jul 2, 2025');
    expect(smallOf(trip, '2025-07-01')).toBe('Since Jun 29, 2025. Until Jul 2, 2025');
    expect(smallOf(trip, '2025-07-02')).toBe('Since Jun 29, 2025');
    // When and where, for what the team wrote: the title does not say it.
    const call = calendarEntry({
      kind: 'team',
      what: 'meeting',
      startsAt: '09:30',
      endsAt: '10:15',
      place: 'Room 2',
    });
    expect(smallOf(call, '2025-07-05')).toBe(
      '9:30 to 10:15 AM. Room 2. Trial Cedar Holdings, Sample Beach Co-Invest I',
    );
  });

  it('say for whom it is: the names, the whole team, or nothing', () => {
    const team = [PERSON.ops, PERSON.deal];
    const said = (entry: Parameters<typeof forWords>[0]) => forWords(entry, team, PERSON.deal.id);
    expect(said(trip)).toBe('The whole team');
    expect(said(notice)).toBeNull();
    expect(said(task)).toBe(`${PERSON.deal.name} (you)`);
    expect(said({ people: [PERSON.ops.id, PERSON.deal.id], wholeTeam: false })).toBe(
      `${PERSON.ops.name} and ${PERSON.deal.name} (you)`,
    );
    expect(said({ people: ['0197a000-0000-7000-8000-0000000000ff'], wholeTeam: false })).toBe(
      'Somebody no longer on the team',
    );
  });

  it('say what is still open after its day, and never of a day that is ahead', () => {
    expect(lateWords(notice, '2025-07-01')).toBeNull();
    expect(lateWords(notice, '2025-07-02')).toBe('Still open');
    expect(lateWords(calendarEntry({ done: true }), '2026-01-01')).toBeNull();
    expect(
      lateWords(calendarEntry({ kind: 'base_case', what: 'planned_exit' }), '2026-01-01'),
    ).toBe('Still held');
    expect(lateWords(calendarEntry({ kind: 'term', what: 'loan_matures' }), '2026-01-01')).toBe(
      'Still held',
    );
    // Something longer is late once its last day has passed.
    expect(lateWords(trip, '2025-07-02')).toBeNull();
    expect(lateWords(trip, '2025-07-03')).toBe('Still open');
  });
});
