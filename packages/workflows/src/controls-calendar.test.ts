import { describe, expect, it } from 'vitest';
import {
  calendarList,
  calendarQuarters,
  calendarWindow,
  closeDay,
  committedDay,
  dealDays,
  diligenceDay,
  loanDay,
  noticeDay,
  paperDays,
  plannedExitDay,
  quarterDays,
  reportDueDay,
  stepDay,
  taskDay,
  teamDays,
  termDays,
} from './controls-calendar.js';
import type { CalendarAbout, CalendarEntry } from './controls-calendar.js';

const about = (name: string): CalendarAbout => ({ id: `id of ${name}`, name });
const DAYS = { valueDays: 75, reportDays: { quarter: 90, yearEnd: 120 } };
const TODAY = '2025-06-30';

/** An entry in one line: the day, what it is, whose, and whether anything is left to do. */
const brief = (entry: CalendarEntry<CalendarAbout> | null): string | null =>
  entry === null
    ? null
    : [
        entry.on,
        entry.what,
        entry.about?.name ?? '-',
        entry.done ? 'done' : 'open',
        ...(entry.facts.all === null
          ? []
          : [`${String(entry.facts.open)} of ${String(entry.facts.all)}`]),
      ].join(' ');

describe('calendarWindow: the months somebody looks at', () => {
  it('is the month of the day it is read on when no month is asked for', () => {
    expect(calendarWindow(undefined, 1, '2025-06-30')).toEqual({
      from: '2025-06-01',
      to: '2025-06-30',
    });
    // Just after midnight it is the next month's, for a reader whose day it is.
    expect(calendarWindow(undefined, 1, '2025-07-01')).toEqual({
      from: '2025-07-01',
      to: '2025-07-31',
    });
  });

  it('is as many whole months as were asked for, across the end of a year and a leap day', () => {
    expect(calendarWindow('2025-11', 3, TODAY)).toEqual({ from: '2025-11-01', to: '2026-01-31' });
    expect(calendarWindow('2028-02', 1, TODAY)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(calendarWindow('2025-07', 12, TODAY)).toEqual({ from: '2025-07-01', to: '2026-06-30' });
  });
});

describe('calendarQuarters: the quarters with a day in the months', () => {
  it('is every quarter that ends in them, or of which something is due in them', () => {
    // September holds the end of the third quarter and what is due 75 and 90 days after the second.
    expect(calendarQuarters({ from: '2025-09-01', to: '2025-09-30' }, 120)).toEqual([
      '2025-06-30',
      '2025-09-30',
    ]);
    expect(calendarQuarters({ from: '2025-05-01', to: '2025-05-31' }, 120)).toEqual(['2025-03-31']);
  });

  it('misses no due day of any quarter over three years', () => {
    for (let year = 2024; year < 2027; year += 1)
      for (let month = 1; month <= 12; month += 1) {
        const window = calendarWindow(
          `${String(year)}-${String(month).padStart(2, '0')}`,
          1,
          TODAY,
        );
        const found = calendarQuarters(window, 180);
        for (const end of ['03-31', '06-30', '09-30', '12-31'])
          for (const of of [year - 1, year]) {
            const quarterEnd = `${String(of)}-${end}`;
            const days = quarterDays(
              quarterEnd,
              { values: { open: 1, all: 1 }, reports: { open: 1, all: 1 } },
              DAYS,
              TODAY,
            );
            const falls = days.some(({ on }) => on >= window.from && on <= window.to);
            if (falls) expect(found, `${quarterEnd} in ${window.from}`).toContain(quarterEnd);
          }
      }
  });
});

describe('what stands on a day', () => {
  it('is a notice on its due date, with its amount for the page and settled once it is paid', () => {
    const notice = {
      id: 'n',
      about: about('Trial Cedar Holdings, Sample Beach Co-Invest I'),
      noticeType: 'notice_type.capital_call',
      dueDate: '2025-07-05',
      amount: '2500000.00',
      currency: 'USD',
    };
    expect(noticeDay({ ...notice, state: 'Reviewed' })).toEqual({
      key: 'notice_due:n',
      kind: 'notice',
      what: 'notice_due',
      // A Saturday stays the day the notice says.
      on: '2025-07-05',
      until: null,
      startsAt: null,
      endsAt: null,
      place: null,
      people: [],
      wholeTeam: false,
      id: 'n',
      about: notice.about,
      facts: {
        text: null,
        code: 'notice_type.capital_call',
        periodEnd: null,
        amount: '2500000.00',
        currency: 'USD',
        open: null,
        all: null,
      },
      done: false,
    });
    for (const state of ['Funded', 'Reconciled'] as const)
      expect(noticeDay({ ...notice, state }).done, state).toBe(true);
  });

  it('is the close date of a deal while it is at stake, and none of a deal that was passed', () => {
    const closing = { id: 'c', about: about('Project Sample'), closeDate: '2025-07-31' };
    expect(brief(closeDay({ ...closing, state: 'Open', dealStage: 'Closing' }))).toBe(
      '2025-07-31 close Project Sample open',
    );
    expect(brief(closeDay({ ...closing, state: 'OpsConfirmed', dealStage: 'Closed' }))).toBe(
      '2025-07-31 close Project Sample done',
    );
    expect(brief(closeDay({ ...closing, state: 'Open', dealStage: null }))).toContain('open');
    // One that was passed, or begins again at an earlier stage, keeps it on record and closes on no day of it.
    for (const dealStage of ['Passed', 'Diligence', 'Approved'] as const)
      expect(closeDay({ ...closing, state: 'Open', dealStage }), dealStage).toBeNull();
  });

  it('is when a deal has to be answered and is expected to close, where somebody said so', () => {
    const deal = {
      id: 'd',
      about: about('Project Sample'),
      stageEnteredOn: '2025-06-02',
      answerBy: '2025-07-10',
      expectedClose: '2025-08-29',
      parkedUntil: null,
      closeDate: null,
    };
    const days = (over: Partial<Parameters<typeof dealDays>[0]>): (string | null)[] =>
      dealDays({ ...deal, stage: 'Diligence', ...over }, '2025-06-30').map(brief);
    expect(days({})).toEqual([
      '2025-07-10 answer_by Project Sample open',
      '2025-08-29 expected_close Project Sample open',
    ]);
    // Once the committee said yes the answer is given, and a closing has a date of its own.
    expect(days({ stage: 'Approved' })).toEqual([
      '2025-07-10 answer_by Project Sample done',
      '2025-08-29 expected_close Project Sample open',
    ]);
    expect(days({ stage: 'Closing', closeDate: '2025-09-12' })).toEqual([
      '2025-07-10 answer_by Project Sample done',
    ]);
    // The closing of a round before says nothing of this one.
    expect(days({ closeDate: '2025-03-14' })).toEqual(days({}));
    expect(days({ stage: 'Passed' })).toEqual([]);
    expect(days({ answerBy: null, expectedClose: null })).toEqual([]);
  });

  it('is when a deal that was set aside is looked at again, until its stage has moved since', () => {
    const deal = {
      id: 'd',
      about: about('Project Sample'),
      stageEnteredOn: '2025-06-02',
      answerBy: null,
      expectedClose: null,
      parkedUntil: '2025-09-15',
      closeDate: null,
    };
    const days = (over: Partial<Parameters<typeof dealDays>[0]>, today = '2025-09-20') =>
      dealDays({ ...deal, stage: 'Screening', ...over }, today).map(brief);
    expect(days({})).toEqual(['2025-09-15 look_again Project Sample open']);
    const moved = { stage: 'Diligence', stageEnteredOn: '2025-09-15' } as const;
    expect(days(moved)).toEqual(['2025-09-15 look_again Project Sample done']);
    expect(days(moved, '2025-09-10')).toEqual(['2025-09-15 look_again Project Sample open']);
    expect(days({ stage: 'Closed', stageEnteredOn: '2025-08-01' })).toEqual([
      '2025-09-15 look_again Project Sample done',
    ]);
    expect(days({ stage: 'Passed' })).toEqual([]);
  });

  it('is the papers of a quarter by the day and the kind they are due, how many and how many are out', () => {
    const paper = (dueDate: string, docType: string, status: string, periodEnd = '2025-06-30') => ({
      dueDate,
      docType,
      periodEnd,
      status,
    });
    const REPORT = 'doc_type.quarterly_financials';
    const STATEMENT = 'doc_type.capital_account_statement';
    const days = paperDays<CalendarAbout>([
      paper('2025-08-14', REPORT, 'expected'),
      paper('2025-08-14', REPORT, 'received'),
      paper('2025-08-14', REPORT, 'late'),
      paper('2025-08-29', STATEMENT, 'received'),
      paper('2025-10-28', STATEMENT, 'missing'),
    ]);
    expect(days.map((day) => [brief(day), day.facts.code, day.facts.periodEnd])).toEqual([
      ['2025-08-14 papers_due - open 2 of 3', REPORT, '2025-06-30'],
      ['2025-08-29 papers_due - done 0 of 1', STATEMENT, '2025-06-30'],
      ['2025-10-28 papers_due - open 1 of 1', STATEMENT, '2025-06-30'],
    ]);
    expect(new Set(days.map(({ key }) => key)).size).toBe(3);
  });

  it('is the end of a quarter, and when its values and the reports to clients are due', () => {
    const days = (quarterEnd: string, today = TODAY): (string | null)[] =>
      quarterDays<CalendarAbout>(
        quarterEnd,
        { values: { open: 4, all: 16 }, reports: { open: 0, all: 3 } },
        DAYS,
        today,
      ).map(brief);
    expect(days('2025-06-30')).toEqual([
      '2025-06-30 quarter_end - open',
      '2025-09-13 values_due - open 4 of 16',
      '2025-09-28 client_reports_due - done 0 of 3',
    ]);
    // The day after, the quarter has ended; its last quarter of a year has longer.
    expect(days('2025-06-30', '2025-07-01')[0]).toBe('2025-06-30 quarter_end - done');
    expect(days('2025-12-31')[2]).toBe('2026-04-30 client_reports_due - done 0 of 3');
    // Nothing is due where nothing is held, and nobody is told of reports their role does not open.
    expect(
      quarterDays('2025-06-30', { values: { open: 0, all: 0 }, reports: null }, DAYS, TODAY).map(
        brief,
      ),
    ).toEqual(['2025-06-30 quarter_end - open']);
  });

  it('gives a report to a client the day the calendar shows', () => {
    expect(reportDueDay('2025-06-30', DAYS.reportDays)).toBe('2025-09-28');
    expect(reportDueDay('2025-12-31', DAYS.reportDays)).toBe('2026-04-30');
  });

  it('is the planned exit of a base case, the day a commitment was made, and the end of a term', () => {
    expect(
      brief(
        plannedExitDay({
          id: 'p',
          about: about('Trial Cedar Holdings'),
          plannedExitDate: '2029-12-31',
        }),
      ),
    ).toBe('2029-12-31 planned_exit Trial Cedar Holdings open');
    expect(
      brief(
        committedDay(
          { id: 'k', about: about('Example Growth Partners III'), committedOn: '2024-02-01' },
          TODAY,
        ),
      ),
    ).toBe('2024-02-01 committed Example Growth Partners III done');
    // Somebody may record one that is still to be signed.
    expect(
      committedDay({ id: 'k', about: about('A fund'), committedOn: '2025-07-15' }, TODAY).done,
    ).toBe(false);
    const terms = { id: 'v', about: about('Sample Beach Co-Invest I') };
    expect(
      termDays({ ...terms, investmentPeriodEnd: '2025-09-30', termEnd: '2030-09-30' }, TODAY).map(
        brief,
      ),
    ).toEqual([
      '2025-09-30 investment_period_end Sample Beach Co-Invest I open',
      '2030-09-30 term_end Sample Beach Co-Invest I open',
    ]);
    expect(termDays({ ...terms, investmentPeriodEnd: null, termEnd: null }, TODAY)).toEqual([]);
    // A loan that is still held after its day has not been repaid: that stands open until it is.
    const loan = { id: 'l', about: about('Trial Cedar Holdings') };
    expect(['2025-06-29', '2027-03-31'].map((on) => brief(loanDay({ ...loan, on })))).toEqual([
      '2025-06-29 loan_matures Trial Cedar Holdings open',
      '2027-03-31 loan_matures Trial Cedar Holdings open',
    ]);
    expect(
      termDays({ ...terms, investmentPeriodEnd: '2025-06-29', termEnd: null }, TODAY).map(brief),
    ).toEqual(['2025-06-29 investment_period_end Sample Beach Co-Invest I done']);
  });

  it('is a task with a due date, a question of a client, and a diligence task of a live deal', () => {
    const task = {
      id: 't',
      about: null,
      title: 'Call the bank',
      dueDate: '2025-07-02',
      owner: { id: 'u' },
    };
    expect(brief(taskDay({ ...task, state: 'open', question: null }))).toBe(
      '2025-07-02 task_due - open',
    );
    expect(brief(taskDay({ ...task, state: 'done', question: null }))).toBe(
      '2025-07-02 task_due - done',
    );
    expect(
      taskDay({ ...task, state: 'open', question: { askedBy: 'Their controller' } })?.what,
    ).toBe('question_due');
    expect(taskDay({ ...task, state: 'open', question: null })?.facts.text).toBe('Call the bank');
    expect(taskDay({ ...task, dueDate: null, state: 'open', question: null })).toBeNull();
    // Whoever has it is whom the day is for, and nobody until somebody has.
    expect(taskDay({ ...task, state: 'open', question: null })?.people).toEqual(['u']);
    expect(taskDay({ ...task, owner: null, state: 'open', question: null })?.people).toEqual([]);

    const diligence = {
      id: 'q',
      about: about('Project Sample'),
      title: 'Read the side letter',
      dueDate: '2025-07-03',
      owner: { id: 'u' },
      dealStage: 'Diligence',
      open: true,
    };
    expect(brief(diligenceDay(diligence))).toBe('2025-07-03 diligence_due Project Sample open');
    expect(brief(diligenceDay({ ...diligence, open: false }))).toContain('done');
    expect(diligenceDay({ ...diligence, dealStage: 'Passed' })).toBeNull();
    expect(diligenceDay({ ...diligence, dueDate: null })).toBeNull();
    expect(diligenceDay(diligence)?.people).toEqual(['u']);
    expect(diligenceDay({ ...diligence, owner: null })?.people).toEqual([]);
  });

  it('is what a note asks for next, until it is dropped', () => {
    const step = {
      id: 's',
      about: about('Example Growth Partners III'),
      title: 'Send the questions',
      dueDate: '2025-07-04',
      owner: { id: 'u' },
    };
    expect(brief(stepDay({ ...step, state: 'open' }))).toBe(
      '2025-07-04 step_due Example Growth Partners III open',
    );
    expect(stepDay({ ...step, state: 'open' })).toMatchObject({
      kind: 'task',
      facts: { text: 'Send the questions' },
      people: ['u'],
    });
    expect(brief(stepDay({ ...step, state: 'done' }))).toContain('done');
    // One that was dropped is nothing to do and was not done.
    expect(stepDay({ ...step, state: 'cancelled' })).toBeNull();
    expect(stepDay({ ...step, state: 'open', dueDate: null })).toBeNull();
  });

  it('is what the team wrote down, once for each time it comes on', () => {
    const call = {
      id: 'e',
      about: null,
      kind: 'meeting' as const,
      title: 'Weekly call',
      firstDay: '2025-06-02',
      lastDay: '2025-06-02',
      startsAt: '09:30',
      endsAt: '10:00',
      place: 'Room 2',
      people: [],
      repeats: 'weekly' as const,
      repeatsUntil: null,
      leftOut: ['2025-07-07'],
    };
    const july = { from: '2025-07-01', to: '2025-07-31' };
    const days = teamDays(call, july, TODAY);
    expect(days.map(({ key, on }) => [key, on])).toEqual([
      ['team:e:2025-07-14', '2025-07-14'],
      ['team:e:2025-07-21', '2025-07-21'],
      ['team:e:2025-07-28', '2025-07-28'],
    ]);
    expect(days[0]).toMatchObject({
      kind: 'team',
      what: 'meeting',
      id: 'e',
      until: null,
      startsAt: '09:30',
      endsAt: '10:00',
      place: 'Room 2',
      people: [],
      wholeTeam: true,
      facts: { text: 'Weekly call', code: null },
      done: false,
    });

    // Over several days it says its last one, and it is behind once that one is.
    const away = {
      ...call,
      kind: 'away' as const,
      title: null,
      firstDay: '2025-06-27',
      lastDay: '2025-07-02',
      startsAt: null,
      endsAt: null,
      place: null,
      people: ['u'],
      repeats: 'never' as const,
      leftOut: [],
    };
    expect(teamDays(away, july, '2025-07-02')).toMatchObject([
      {
        what: 'away',
        on: '2025-06-27',
        until: '2025-07-02',
        people: ['u'],
        wholeTeam: false,
        facts: { text: null },
        done: false,
      },
    ]);
    expect(teamDays(away, july, '2025-07-03')[0]?.done).toBe(true);
    expect(teamDays(away, { from: '2025-07-03', to: '2025-07-31' }, TODAY)).toEqual([]);
  });
});

describe('calendarList: the entries of the months, in the order of their days', () => {
  const task = (id: string, dueDate: string, title = id): CalendarEntry<CalendarAbout> =>
    taskDay({ id, about: null, title, dueDate, owner: null, state: 'open', question: null })!;

  it('keeps the first and the last day and leaves out the days before and after', () => {
    const window = { from: '2025-07-01', to: '2025-07-31' };
    expect(
      calendarList(
        [
          task('after', '2025-08-01'),
          task('last', '2025-07-31'),
          task('before', '2025-06-30'),
          task('first', '2025-07-01'),
        ],
        window,
      ).map(({ id }) => id),
    ).toEqual(['first', 'last']);
  });

  it('keeps one of several days while any of them is in the months', () => {
    const window = { from: '2025-07-01', to: '2025-07-31' };
    const trip = (id: string, on: string, until: string | null): CalendarEntry<CalendarAbout> => ({
      ...task(id, on),
      kind: 'team',
      what: 'travel',
      until,
    });
    expect(
      calendarList(
        [
          trip('ends before', '2025-06-20', '2025-06-30'),
          trip('ends on the first', '2025-06-28', '2025-07-01'),
          trip('all of it', '2025-05-01', '2025-09-01'),
          trip('begins on the last', '2025-07-31', '2025-08-04'),
          trip('begins after', '2025-08-01', '2025-08-04'),
          trip('one day', '2025-07-15', null),
        ],
        window,
      ).map(({ id }) => id),
    ).toEqual(['all of it', 'ends on the first', 'one day', 'begins on the last']);
  });

  it('lists the team’s own by the hour they begin, one of the whole day first', () => {
    const day = '2025-07-10';
    const meeting = (id: string, startsAt: string | null): CalendarEntry<CalendarAbout> => ({
      ...task(id, day),
      kind: 'team',
      what: 'meeting',
      startsAt,
    });
    expect(
      calendarList(
        [meeting('late', '15:00'), meeting('early', '09:30'), meeting('all day', null)],
        {
          from: day,
          to: day,
        },
      ).map(({ id }) => id),
    ).toEqual(['all day', 'early', 'late']);
  });

  it('lists a day by kind and then by name', () => {
    const day = '2025-07-10';
    const deal = { id: 'd', about: about('B deal'), closeDate: day, dealStage: 'Closing' as const };
    const list = calendarList(
      [
        task('z', day),
        closeDay({ ...deal, state: 'Open' }),
        closeDay({ ...deal, id: 'e', about: about('A deal'), state: 'Open' }),
        null,
      ],
      { from: day, to: day },
    );
    expect(list.map(({ kind, about: a }) => `${kind} ${a?.name ?? ''}`)).toEqual([
      'deal A deal',
      'deal B deal',
      'task ',
    ]);
  });

  it('refuses the same entry twice: a day would count one thing as two', () => {
    expect(() =>
      calendarList([task('t', '2025-07-01'), task('t', '2025-07-01')], {
        from: '2025-07-01',
        to: '2025-07-31',
      }),
    ).toThrow('task_due:t');
  });
});
