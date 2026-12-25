import { describe, expect, it } from 'vitest';
import { calendarDay, calendarKind } from '@pb/contracts';
import type { CalendarDay, CalendarEntry } from '@pb/contracts';
import { PERSON } from '../../test/fixtures-valuations.js';
import { CLIENT, DEAL, MANAGER, POSITION } from '../work/fixtures.js';
import { calendarEntry } from './fixtures.js';
import { fileWords, kindWords, noteOf, placeOf, titleOf } from './words.js';

const QUARTER = '2025-06-30';
const VEHICLE = {
  entity: 'core.vehicle',
  id: '0197a000-0000-7000-8000-0000000000f1',
  name: 'Sample Beach Co-Invest I',
  under: null,
} as const;

/** What the team put on the schedule itself, about the manager. */
function ofTeam(what: CalendarDay, text: string): CalendarEntry {
  return calendarEntry({
    kind: 'team',
    what,
    about: MANAGER,
    outside: MANAGER.name,
    facts: { text },
  });
}

/** One entry of each day a calendar can hold. */
const ONE: Readonly<Record<CalendarDay, CalendarEntry>> = {
  notice_due: calendarEntry(),
  answer_by: calendarEntry({
    kind: 'deal',
    what: 'answer_by',
    about: DEAL,
    outside: 'Trial Maple',
  }),
  expected_close: calendarEntry({ kind: 'deal', what: 'expected_close', about: DEAL }),
  look_again: calendarEntry({ kind: 'deal', what: 'look_again', about: DEAL }),
  close: calendarEntry({ kind: 'deal', what: 'close', about: DEAL }),
  papers_due: calendarEntry({
    kind: 'documents',
    what: 'papers_due',
    id: null,
    about: null,
    outside: null,
    facts: { code: 'doc_type.quarterly_financials', periodEnd: QUARTER, open: 3, all: 16 },
  }),
  quarter_end: calendarEntry({
    kind: 'quarter',
    what: 'quarter_end',
    id: null,
    about: null,
    outside: null,
    facts: { periodEnd: QUARTER },
  }),
  values_due: calendarEntry({
    kind: 'quarter',
    what: 'values_due',
    id: null,
    about: null,
    outside: null,
    facts: { periodEnd: QUARTER, open: 4, all: 16 },
  }),
  client_reports_due: calendarEntry({
    kind: 'quarter',
    what: 'client_reports_due',
    id: null,
    about: null,
    outside: null,
    facts: { periodEnd: QUARTER, open: 1, all: 3 },
  }),
  planned_exit: calendarEntry({ kind: 'base_case', what: 'planned_exit', id: POSITION.id }),
  committed: calendarEntry({
    kind: 'commitment',
    what: 'committed',
    about: {
      ...MANAGER,
      entity: 'core.commitment',
      name: 'Example Growth Partners III, Sample Beach I',
    },
    outside: 'Example Growth Partners III',
  }),
  investment_period_end: calendarEntry({
    kind: 'term',
    what: 'investment_period_end',
    about: {
      entity: 'core.sponsor_fund',
      id: '0197a000-0000-7000-8000-0000000000f2',
      name: 'Example Growth Partners III',
      under: { entity: 'core.sponsor', id: MANAGER.id },
    },
    outside: 'Example Growth Partners III',
  }),
  term_end: calendarEntry({ kind: 'term', what: 'term_end', about: VEHICLE, outside: null }),
  loan_matures: calendarEntry({ kind: 'term', what: 'loan_matures', id: POSITION.id }),
  task_due: calendarEntry({
    kind: 'task',
    what: 'task_due',
    facts: { text: 'Send Example Pension Trust the table of $2.5M' },
  }),
  question_due: calendarEntry({
    kind: 'task',
    what: 'question_due',
    about: CLIENT,
    outside: null,
    facts: { text: 'What did we pay in fees?' },
  }),
  diligence_due: calendarEntry({
    kind: 'task',
    what: 'diligence_due',
    about: DEAL,
    outside: 'Trial Maple',
    facts: { text: 'Read the side letter' },
  }),
  step_due: calendarEntry({
    kind: 'task',
    what: 'step_due',
    facts: { text: 'Send them the questions' },
  }),
  meeting: ofTeam('meeting', 'Quarterly call'),
  annual_meeting: ofTeam('annual_meeting', 'Annual meeting in the south'),
  travel: ofTeam('travel', 'Two days on site'),
  away: ofTeam('away', 'A week off'),
  other: ofTeam('other', 'Papers for the committee'),
};
const done = (what: CalendarDay): CalendarEntry => ({ ...ONE[what], done: true });

describe('what an entry says', () => {
  it('is what the day is, for one that is open and for one that is done', () => {
    expect(
      calendarDay.options.map((what) => [what, titleOf(ONE[what]), titleOf(done(what))]),
    ).toEqual([
      ['notice_due', 'Capital call of $2.5M', 'Capital call of $2.5M'],
      ['answer_by', 'Answer due', 'Answer was due'],
      ['expected_close', 'Expected to close', 'Was expected to close'],
      ['look_again', 'To look at again', 'Was to be looked at again'],
      ['close', 'Closes', 'Closed'],
      [
        'papers_due',
        'Quarterly financials for Q2 2025 due',
        'Quarterly financials for Q2 2025 due',
      ],
      ['quarter_end', 'Q2 2025 ends', 'Q2 2025 ended'],
      ['values_due', 'Values for Q2 2025 due', 'Values for Q2 2025 due'],
      [
        'client_reports_due',
        'Reports to clients for Q2 2025 due',
        'Reports to clients for Q2 2025 due',
      ],
      ['planned_exit', 'Planned exit', 'Planned exit'],
      ['committed', 'Commitment to be made', 'Commitment made'],
      ['investment_period_end', 'Investment period ends', 'Investment period ended'],
      ['term_end', 'Term ends', 'Term ended'],
      ['loan_matures', 'Loan matures', 'Loan matured'],
      [
        'task_due',
        'Send Example Pension Trust the table of $2.5M',
        'Send Example Pension Trust the table of $2.5M',
      ],
      ['question_due', 'What did we pay in fees?', 'What did we pay in fees?'],
      ['diligence_due', 'Read the side letter', 'Read the side letter'],
      ['step_due', 'Send them the questions', 'Send them the questions'],
      ['meeting', 'Quarterly call', 'Quarterly call'],
      ['annual_meeting', 'Annual meeting in the south', 'Annual meeting in the south'],
      ['travel', 'Two days on site', 'Two days on site'],
      ['away', 'A week off', 'A week off'],
      ['other', 'Papers for the committee', 'Papers for the committee'],
    ]);
  });

  it('adds how many are still out, and that all of them came', () => {
    expect(noteOf(ONE.papers_due)).toBe('3 of 16 still to come');
    expect(noteOf({ ...done('papers_due'), facts: { ...ONE.papers_due.facts, open: 0 } })).toBe(
      'All 16 came',
    );
    expect(
      noteOf({ ...done('papers_due'), facts: { ...ONE.papers_due.facts, open: 0, all: 1 } }),
    ).toBe('It came');
    expect(noteOf(ONE.values_due)).toBe('4 of 16 still to be locked');
    expect(noteOf({ ...done('values_due'), facts: { ...ONE.values_due.facts, open: 0 } })).toBe(
      'All 16 are locked',
    );
    expect(noteOf(ONE.client_reports_due)).toBe('1 of 3 still to be released');
    expect(noteOf(ONE.question_due)).toBe('Question of a client');
    expect(noteOf(ONE.diligence_due)).toBe('Diligence');
    expect(noteOf(ONE.step_due)).toBe('Next step of a note');
    expect(noteOf(done('step_due'))).toBe('Next step of a note, done');
    expect(noteOf(ONE.meeting)).toBeNull();
    expect(noteOf(ONE.notice_due)).toBeNull();
    expect(noteOf(done('notice_due'))).toBe('Paid');
    expect(noteOf(done('task_due'))).toBe('Done');
    // A day that has passed says so itself.
    for (const what of ['quarter_end', 'term_end', 'close', 'committed'] as const)
      expect(noteOf(done(what)), what).toBeNull();
  });

  it('leads to the page its record is worked on', () => {
    const place = (what: CalendarDay) => placeOf(ONE[what])?.to;
    expect(place('notice_due')).toBe('/capital-activity/0197a000-0000-7000-8000-0000000000a1');
    expect(place('answer_by')).toBe(`/pipeline/${DEAL.id}`);
    expect(place('close')).toBe(`/pipeline/${DEAL.id}/closing`);
    expect(place('papers_due')).toBe('/documents/expected');
    expect(place('quarter_end')).toBeUndefined();
    expect(placeOf(ONE.values_due)).toEqual({
      to: '/work',
      search: { who: 'everyone', kind: 'value_to_propose' },
    });
    expect(place('client_reports_due')).toBe('/reporting/packages');
    expect(place('planned_exit')).toBe(`/portfolio/${POSITION.id}/performance`);
    expect(place('committed')).toBe('/capital-activity/commitments');
    expect(place('investment_period_end')).toBe(`/sponsors/${MANAGER.id}`);
    expect(place('term_end')).toBe(`/portfolio/vehicles/${VEHICLE.id}`);
    expect(place('loan_matures')).toBe(`/portfolio/${POSITION.id}/performance`);
    expect(place('task_due')).toBe(`/portfolio/${POSITION.id}`);
    expect(place('question_due')).toBe(`/reporting/clients/${CLIENT.id}`);
    // The notes of a position are on a part of its page; those of a deal on the page itself.
    expect(place('step_due')).toBe(`/portfolio/${POSITION.id}/activity`);
    expect(placeOf({ ...ONE.step_due, about: DEAL })?.to).toBe(`/pipeline/${DEAL.id}`);
    expect(place('meeting')).toBe(`/sponsors/${MANAGER.id}`);
    expect(placeOf({ ...ONE.away, about: null })).toBeNull();
    // A task about nothing on record is done on My work.
    expect(placeOf({ ...ONE.task_due, about: null })).toEqual({
      to: '/work',
      search: { who: 'everyone', kind: 'task' },
    });
  });

  it('has a word for every kind', () => {
    expect(new Set(calendarKind.options.map(kindWords)).size).toBe(calendarKind.options.length);
  });
});

describe('what an entry says in a file that leaves the portal', () => {
  it('names the company, the fund or the manager and nobody else', () => {
    expect(calendarDay.options.map((what) => fileWords(ONE[what], []))).toEqual([
      'Capital call due: Trial Cedar Holdings',
      'Answer due: Trial Maple',
      'Expected to close: Trial Cedar Holdings',
      'To look at again: Trial Cedar Holdings',
      'Closes: Trial Cedar Holdings',
      'Quarterly financials for Q2 2025 due',
      'Q2 2025 ends',
      'Values for Q2 2025 due',
      'Reports to clients for Q2 2025 due',
      'Planned exit: Trial Cedar Holdings',
      'Commitment to be made: Example Growth Partners III',
      'Investment period ends: Example Growth Partners III',
      'Term of one of our vehicles ends',
      'Loan matures: Trial Cedar Holdings',
      'Task due: Trial Cedar Holdings',
      'Answer to a client due',
      'Diligence task due: Trial Maple',
      'Next step due: Trial Cedar Holdings',
      `Quarterly call: ${MANAGER.name}`,
      `Annual meeting in the south: ${MANAGER.name}`,
      `Two days on site: ${MANAGER.name}`,
      `A week off: ${MANAGER.name}`,
      `Papers for the committee: ${MANAGER.name}`,
    ]);
  });

  it('says who is on the way and who is away, by the names there still are', () => {
    const team = [PERSON.ops, PERSON.deal];
    const away = {
      ...ONE.away,
      about: null,
      outside: null,
      facts: { ...ONE.away.facts, text: null },
    };
    const gone = '0197a000-0000-7000-8000-0000000000ff';
    expect(fileWords({ ...away, people: [PERSON.ops.id, PERSON.deal.id] }, team)).toBe(
      'Away (Avery Mbeki and Blake Okafor)',
    );
    expect(fileWords({ ...away, people: [gone, PERSON.deal.id] }, team)).toBe(
      'Away (Blake Okafor)',
    );
    expect(fileWords({ ...away, people: [gone] }, team)).toBe('Away');
    expect(fileWords({ ...away, wholeTeam: true }, team)).toBe('Away (the whole team)');
    expect(fileWords({ ...ONE.travel, people: [PERSON.deal.id] }, team)).toBe(
      `Two days on site: ${MANAGER.name} (Blake Okafor)`,
    );
    // A meeting says what it is, and a task never whose it is.
    for (const what of ['meeting', 'other', 'task_due'] as const)
      expect(fileWords({ ...ONE[what], people: [PERSON.deal.id] }, team), what).not.toContain(
        'Okafor',
      );
  });

  it('holds no amount, no name of a client or of a vehicle, and nothing somebody typed elsewhere', () => {
    for (const what of calendarDay.options)
      for (const entry of [ONE[what], { ...ONE[what], outside: null }]) {
        const words = fileWords(entry, []);
        expect(words, what).not.toMatch(/\$|\d[.,]\d|2\.5/);
        for (const kept of [CLIENT.name, VEHICLE.name, DEAL.name, POSITION.name])
          expect(words, what).not.toContain(kept);
        // The title of the team's own entry was written for a calendar, and its form says so.
        if (entry.facts.text !== null && entry.kind !== 'team')
          expect(words, what).not.toContain(entry.facts.text);
      }
  });
});
