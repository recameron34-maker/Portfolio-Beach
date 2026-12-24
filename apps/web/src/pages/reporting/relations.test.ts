import { describe, expect, it } from 'vitest';
import type { BookRecord, BookValues, RelationKind } from '@pb/contracts';
import { dueOf, inOrder, lastContacts, nameBeside, nextOn } from './relations.js';

const TODAY = '2026-12-24';
const CLIENT = 'Example Pension Plan';
let n = 0;
const record = (title: string, values: BookValues): BookRecord => {
  n += 1;
  return {
    id: `0197b000-0000-7000-8000-${String(n).padStart(12, '0')}`,
    title: `${title}, ${CLIENT}`,
    values: { client: CLIENT, ...values },
    source: null,
    updatedAt: null,
  };
};
const due = (records: Partial<Record<RelationKind, readonly BookRecord[]>>): unknown[] =>
  dueOf(records, TODAY).map(({ on, what, text }) => [on, what, text]);

describe('the next day of a date that comes back', () => {
  it.each([
    ['2024-03-31', 'never', '2024-03-31'],
    ['2024-03-31', null, '2024-03-31'],
    ['2027-02-01', 'yearly', '2027-02-01'],
    ['2020-06-30', 'yearly', '2027-06-30'],
    ['2020-12-24', 'yearly', '2026-12-24'],
    ['2026-10-31', 'monthly', '2026-12-31'],
    ['2026-08-31', 'quarterly', '2027-02-28'],
    ['2024-02-29', 'yearly', '2027-02-28'],
  ])('%s, %s: %s', (date, repeats, next) => {
    expect(nextOn(date, repeats === null ? null : `client_date_repeats.${repeats}`, TODAY)).toBe(
      next,
    );
  });
});

describe('what is due', () => {
  it('has every open request, the ones without a day last, and none that was answered', () => {
    const request = (subject: string, status: string, day: string | null): BookRecord =>
      record(subject, { subject, status: `client_request_status.${status}`, due: day });
    expect(
      due({
        client_request: [
          request('The fee table', 'open', null),
          request('The audit file', 'open', '2026-03-01'),
          request('The board paper', 'answered', '2026-12-20'),
          request('Next year', 'open', '2027-11-01'),
        ],
      }),
    ).toEqual([
      ['2026-03-01', 'Request', 'The audit file'],
      ['2027-11-01', 'Request', 'Next year'],
      [null, 'Request', 'The fee table'],
    ]);
  });

  it('has a next step until thirty days after its day, and not the steps of long ago', () => {
    const meeting = (nextStep: string | null, nextStepDue: string | null): BookRecord =>
      record('Annual review', { subject: 'Annual review', nextStep, nextStepDue });
    expect(
      due({
        client_meeting: [
          meeting('Send the deck', '2026-11-24'),
          meeting('Send the memo', '2026-11-23'),
          meeting('Call them', '2027-03-24'),
          meeting('Visit them', '2027-03-25'),
          meeting('Think about it', null),
          meeting(null, '2027-01-05'),
        ],
      }),
    ).toEqual([
      ['2026-11-24', 'Next step', 'Send the deck'],
      ['2027-01-05', 'Next step', 'Annual review'],
      ['2027-03-24', 'Next step', 'Call them'],
    ]);
  });

  it('has the days of an interest that is still open', () => {
    const interest = (stage: string): BookRecord =>
      record('Fund II', {
        about: 'Fund II',
        stage: `client_interest_stage.${stage}`,
        nextStep: 'Send the papers',
        nextStepDue: '2027-01-10',
        decisionExpected: '2027-01-31',
      });
    expect(due({ client_interest: [interest('reviewing'), interest('declined')] })).toEqual([
      ['2027-01-10', 'Next step', 'Send the papers'],
      ['2027-01-31', 'Decision expected', 'Fund II'],
    ]);
  });

  it('has what a special term asks of us, a date to keep in mind and an answer to look at again', () => {
    expect(
      due({
        client_term: [
          record('Fees', { subject: 'A lower fee', toDo: 'Tell them', due: '2027-01-15' }),
        ],
        client_date: [
          record('Board', {
            subject: 'Board',
            date: '2020-02-10',
            repeats: 'client_date_repeats.yearly',
          }),
          record('Over', { subject: 'Over', date: '2026-12-23', repeats: null }),
        ],
        client_answer: [
          record('How do you value?', { question: 'How do you value?', lookAgainOn: '2026-06-30' }),
        ],
      }),
    ).toEqual([
      ['2026-06-30', 'Answer to look at again', 'How do you value?'],
      ['2027-01-15', 'Special term', 'Tell them'],
      ['2027-02-10', 'Key date', 'Board'],
    ]);
  });
});

describe('the records of a client', () => {
  it('stand with the newest talk first, the open request first, and those who left last', () => {
    const on = (date: string): BookRecord => record(date, { date });
    expect(
      inOrder('client_meeting', [on('2026-01-05'), on('2026-09-30')]).map((r) => r.values.date),
    ).toEqual(['2026-09-30', '2026-01-05']);
    const request = (askedOn: string, status: string, day: string | null): BookRecord =>
      record(askedOn, { askedOn, due: day, status: `client_request_status.${status}` });
    expect(
      inOrder('client_request', [
        request('2026-05-01', 'answered', '2026-05-10'),
        request('2026-07-01', 'answered', null),
        request('2026-08-01', 'open', null),
        request('2026-06-01', 'open', '2026-12-31'),
      ]).map((r) => r.values.askedOn),
    ).toEqual(['2026-06-01', '2026-08-01', '2026-07-01', '2026-05-01']);
    const person = (fullName: string, stillThere: string | null): BookRecord =>
      record(fullName, { fullName, stillThere });
    expect(
      inOrder('client_person', [
        person('Alex', 'false'),
        person('Blair', null),
        person('Casey', 'true'),
      ]).map((r) => r.values.fullName),
    ).toEqual(['Blair', 'Casey', 'Alex']);
  });

  it.each([
    ['client_person', { fullName: 'Jordan Vale' }, 'Jordan Vale'],
    ['client_meeting', { subject: 'Went through the quarter.' }, 'Went through the quarter.'],
    ['client_request', { subject: 'The fee table' }, 'The fee table'],
    [
      'client_report',
      { reportKind: 'client_report_kind.quarterly_report', about: 'Sample Beach III' },
      'Quarterly report',
    ],
    ['client_term', { subject: 'A lower fee' }, 'A lower fee'],
    ['client_interest', { about: 'Sample Beach III' }, 'Sample Beach III'],
    ['client_date', { subject: 'Their board meets' }, 'Their board meets'],
    // One without its words keeps the name it has everywhere.
    ['client_meeting', { subject: null }, 'x, Call, Dec 1, 2026'],
  ] as const)(
    'are called by their own words where the page says whose they are and when: %s',
    (kind, values, name) => {
      const one = { ...record('x', values), title: 'x, Call, Dec 1, 2026' };
      expect(nameBeside(kind, one)).toBe(name);
    },
  );

  it('say when somebody last spoke with each client, and not when they will', () => {
    const talk = (client: string, date: string): BookRecord => record('Call', { client, date });
    expect([
      ...lastContacts(
        [
          talk('A', '2026-01-05'),
          talk('A', '2026-10-01'),
          talk('A', '2027-01-01'),
          talk('B', '2025-01-01'),
        ],
        TODAY,
      ),
    ]).toEqual([
      ['A', '2026-10-01'],
      ['B', '2025-01-01'],
    ]);
  });
});
