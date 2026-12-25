import { describe, expect, it } from 'vitest';
import { workKind, workStep } from '@pb/contracts';
import type { WorkLine } from '@pb/contracts';
import { CLIENT, DEAL, MANAGER, POSITION, workLine } from './fixtures.js';
import { kindWord, kindWords, noteOf, placeOf, stepWords, titleOf, withWords } from './words.js';

const ID = '0197a000-0000-7000-8000-000000000abc';
const OTHER = '0197a000-0000-7000-8000-000000000abd';
/** Two records somebody asked about: the one that stays, and the other. */
const PAIR = {
  kind: 'sponsor' as const,
  stays: { id: ID, name: 'Kelpwood Capital Partners', sponsor: null },
  leaves: { id: OTHER, name: 'Kelpwood Capital', sponsor: null },
};

describe('the words of a line', () => {
  it('says each kind for one and for many, and each step as one action', () => {
    for (const kind of workKind.options) {
      expect(kindWord(kind)).not.toBe('');
      expect(kindWords(kind)).not.toBe('');
    }
    for (const step of workStep.options) expect(stepWords(step)).not.toBe('');
  });

  it.each([
    [
      workLine({
        kind: 'notice',
        step: 'review_notice',
        facts: {
          code: 'notice_type.capital_call',
          amount: '2500000.00',
          currency: 'USD',
          payment: 'none',
        },
      }),
      'Capital call of $2.5M',
      'No payment on record',
    ],
    [workLine(), 'Valuation for Jun 30, 2025, version 1', 'Fair value $31.5M'],
    [
      workLine({
        kind: 'value_to_propose',
        step: 'propose_value',
        facts: { periodEnd: '2025-03-31' },
      }),
      'No value for Mar 31, 2025 yet',
      null,
    ],
    [
      workLine({ kind: 'suggestion', facts: { periodEnd: '2025-06-30' } }),
      'Suggested mark for Jun 30, 2025',
      'The figures on record give no value',
    ],
    [
      workLine({
        kind: 'file',
        step: 'approve_rows',
        about: null,
        facts: { text: 'holdings.xlsx', code: 'book', count: 12 },
      }),
      'holdings.xlsx',
      '12 rows to approve',
    ],
    [
      workLine({
        kind: 'file',
        step: 'settle_rows',
        about: null,
        facts: { text: 'holdings.xlsx', code: 'book', count: 1 },
      }),
      'holdings.xlsx',
      '1 row to settle',
    ],
    [
      workLine({
        kind: 'extraction',
        facts: { text: 'Quarterly report', periodEnd: '2025-03-31' },
      }),
      'Figures read from Quarterly report',
      'For Mar 31, 2025',
    ],
    [
      workLine({ kind: 'document', facts: { text: 'Letter to investors' } }),
      'Letter to investors',
      'No type yet',
    ],
    [
      workLine({ kind: 'late_documents', about: MANAGER, facts: { count: 3 } }),
      '3 late documents to ask for',
      'Not asked for yet',
    ],
    [
      workLine({ kind: 'late_documents', about: MANAGER, facts: { count: 1, on: '2025-06-02' } }),
      '1 late document to ask for',
      'Last asked on Jun 2, 2025',
    ],
    [
      workLine({
        kind: 'change_request',
        facts: { code: 'change_type.add_on', text: 'A second plant' },
      }),
      'Add on: A second plant',
      null,
    ],
    ...(
      [
        ['answer_deal', { text: 'Ask for the model' }, 'The sponsor waits for our answer'],
        ['look_again', { text: 'Ask for the model' }, 'To look at again'],
        ['close_deal', { text: 'Ask for the model' }, 'Expected to close'],
      ] as const
    ).map(([step, facts, title]): [WorkLine, string, string | null] => [
      workLine({ kind: 'deal', step, about: DEAL, facts }),
      title,
      'Next step: Ask for the model',
    ]),
    ...(
      [
        ['answer_deal', {}, 'The sponsor waits for our answer', null],
        ['take_next_step', { text: 'Ask for the model' }, 'Ask for the model', null],
        ['look_for_conflict', {}, 'Is there a conflict?', null],
        ['cast_vote', {}, 'A vote on the deal', null],
        ['record_decision', {}, 'Decision of the committee', null],
        ['move_deal', { code: 'approved' }, 'The committee approved it', null],
        ['move_deal', { code: 'declined' }, 'The committee declined it', null],
        ['move_deal', { code: 'no_closing' }, 'Approved, with no closing yet', null],
        ['move_deal', { code: 'closing_confirmed' }, 'Its closing is confirmed', null],
        [
          'approve_split',
          { amount: '12500000.00', currency: 'USD' },
          'Shares between our vehicles',
          '$12.5M',
        ],
      ] as const
    ).map(([step, facts, title, note]): [WorkLine, string, string | null] => [
      workLine({ kind: 'deal', step, about: DEAL, facts }),
      title,
      note,
    ]),
    [
      workLine({
        kind: 'diligence',
        step: 'record_check',
        about: DEAL,
        facts: { text: 'Background check: sponsor' },
      }),
      'Background check: sponsor',
      null,
    ],
    [
      workLine({
        kind: 'closing',
        step: 'receive_paper',
        about: DEAL,
        facts: { text: 'Side letter' },
      }),
      'Side letter',
      null,
    ],
    [
      workLine({
        kind: 'correction',
        step: 'decide_correction',
        about: null,
        facts: { text: 'holdings.xlsx', code: 'take_back', by: 'Robin Sample' },
      }),
      'Take back holdings.xlsx',
      'Asked by Robin Sample',
    ],
    [
      workLine({
        kind: 'correction',
        step: 'decide_correction',
        about: null,
        facts: { code: 'join', pair: PAIR },
      }),
      'Join Kelpwood Capital with Kelpwood Capital Partners',
      null,
    ],
    [
      workLine({
        kind: 'correction',
        step: 'decide_correction',
        about: null,
        facts: { code: 'part', pair: PAIR },
      }),
      'Make Kelpwood Capital Partners and Kelpwood Capital two again',
      null,
    ],
    [
      workLine({ kind: 'closing', step: 'settle_allocations', about: DEAL, facts: {} }),
      'Allocations that do not add up to the commitment',
      null,
    ],
    [
      workLine({ kind: 'closing', step: 'confirm_closing', about: DEAL, facts: {} }),
      'Closing to confirm',
      null,
    ],
    [
      workLine({
        kind: 'package',
        step: 'correct_package',
        about: CLIENT,
        facts: { periodEnd: '2025-03-31', version: 2, count: 2 },
      }),
      'Package for Mar 31, 2025, version 2',
      '2 checks failed',
    ],
    [
      workLine({ kind: 'base_case', step: 'name_source', facts: { version: 1 } }),
      'Base case, version 1',
      'It names no source yet',
    ],
    [
      workLine({ kind: 'disclosure', about: null, facts: { code: 'net_returns', version: 2 } }),
      'Net returns, version 2',
      null,
    ],
    [
      workLine({
        kind: 'statistic',
        about: null,
        facts: { text: 'co_investments_completed', periodEnd: '2025-03-31' },
      }),
      'Co-investments completed as of Mar 31, 2025',
      null,
    ],
    [
      workLine({
        kind: 'exception',
        about: null,
        facts: { code: 'ACC-02', text: 'cash_flows.csv' },
      }),
      'Rule ACC-02',
      'cash_flows.csv',
    ],
    [
      workLine({
        kind: 'question',
        about: CLIENT,
        facts: { text: 'What did the sale bring?', by: 'Robin Sample', on: '2025-06-12' },
      }),
      'What did the sale bring?',
      'Asked by Robin Sample on Jun 12, 2025',
    ],
    [
      workLine({
        kind: 'mention',
        facts: { text: 'Is this the final figure?', by: 'Robin Sample', on: '2025-06-12' },
      }),
      'Is this the final figure?',
      'Robin Sample on Jun 12, 2025',
    ],
  ])('titles %#: %s', (line, title, note) => {
    expect(titleOf(line)).toBe(title);
    expect(noteOf(line)).toBe(note);
  });

  it('says whom a line waits for', () => {
    const person = { id: ID, name: 'Robin Sample' };
    expect(withWords(workLine())).toBe('Deal team (your role)');
    expect(withWords(workLine({ mine: null, with: { person: null, roles: ['operations'] } }))).toBe(
      'Operations',
    );
    expect(withWords(workLine({ mine: 'owner', with: { person, roles: [] } }))).toBe(
      'Robin Sample (you)',
    );
    expect(withWords(workLine({ mine: null, with: { person, roles: [] } }))).toBe('Robin Sample');
    // They left, or a wall stands before the record now: whoever reads it knows that it waits for nobody.
    expect(
      withWords(workLine({ mine: null, with: { person: { ...person, gone: true }, roles: [] } })),
    ).toBe('Robin Sample, who cannot open it any more');
    expect(withWords(workLine({ mine: null, with: { person: null, roles: [] } }))).toBe(
      'Nobody yet',
    );
    expect(
      withWords(workLine({ step: 'wait', mine: null, with: { person: null, roles: [] } })),
    ).toBe('The system');
    // Their role would take it, and they are the one person who may not.
    expect(withWords(workLine({ mine: null, barred: true }))).toBe(
      'A second person, because you worked on it',
    );
  });
});

describe('where a line leads', () => {
  const place = (line: Parameters<typeof workLine>[0]) => placeOf(workLine({ id: ID, ...line }));

  it.each([
    [{ kind: 'notice' as const }, `/capital-activity/${ID}`],
    [{ kind: 'valuation' as const }, `/valuations/${ID}`],
    [{ kind: 'value_to_propose' as const }, `/portfolio/${ID}/valuations`],
    [{ kind: 'extraction' as const }, `/documents/extraction/${ID}`],
    [{ kind: 'document' as const }, `/documents/${ID}`],
    [{ kind: 'change_request' as const }, '/valuations/changes'],
    [{ kind: 'closing' as const, about: DEAL }, `/pipeline/${DEAL.id}/closing`],
    [{ kind: 'closing' as const }, `/portfolio/${POSITION.id}/closing`],
    [{ kind: 'diligence' as const, about: DEAL }, `/pipeline/${DEAL.id}`],
    [{ kind: 'package' as const, about: CLIENT }, `/reporting/packages/${ID}`],
    [{ kind: 'base_case' as const }, `/portfolio/${POSITION.id}/performance`],
    [{ kind: 'disclosure' as const, about: null }, '/reporting/disclosures'],
    [{ kind: 'wire' as const }, `/capital-activity/wires/${ID}`],
    [{ kind: 'exception' as const, about: null }, `/data/exceptions/${ID}`],
    [{ kind: 'question' as const, about: CLIENT }, `/reporting/clients/${CLIENT.id}`],
    [{ kind: 'task' as const }, `/portfolio/${POSITION.id}`],
  ])('%#: %o', (line, to) => {
    expect(place(line)).toEqual({ to });
  });

  it.each([
    ['answer_deal', undefined],
    ['take_next_step', undefined],
    ['move_deal', undefined],
    ['look_for_conflict', 'deal-conflict'],
    ['cast_vote', 'deal-decision'],
    ['record_decision', 'deal-decision'],
    ['approve_split', 'deal-split'],
    ['record_check', 'deal-background'],
  ] as const)('leads the step %s of a deal to its part of the page: %s', (step, hash) => {
    const kind = step === 'record_check' ? 'diligence' : 'deal';
    expect(place({ kind, step, about: DEAL })).toEqual({
      to: `/pipeline/${DEAL.id}`,
      ...(hash === undefined ? {} : { hash }),
    });
  });

  it('leads whom a comment names to what was said, and not to the top of a long page', () => {
    expect(place({ kind: 'mention' })).toEqual({
      to: `/portfolio/${POSITION.id}`,
      hash: 'comments',
    });
    // A diligence task has no page: the deal opens with what was said about that task.
    const task = { entity: 'deal.diligence_task' as const, id: OTHER, name: 'Legal', under: DEAL };
    expect(place({ kind: 'mention', about: task })).toEqual({
      to: `/pipeline/${DEAL.id}`,
      hash: `comments-${OTHER}`,
    });
  });

  it('opens a file on the page that decides on its source', () => {
    const of = (code: string) => place({ kind: 'file', about: null, facts: { code } })?.to;
    expect(of('book')).toBe(`/data/files/${ID}`);
    expect(of('entry')).toBe(`/data/files/${ID}`);
    expect(of('weekly')).toBe(`/data/weekly/${ID}`);
    expect(of('accounting')).toBe(`/data/intake/${ID}`);
    expect(of('ops_drop')).toBe(`/data/intake/${ID}`);
  });

  it('opens a correction where it is decided on: the page of the file, or of the two records', () => {
    expect(place({ kind: 'correction', about: null, facts: { code: 'take_back' } })).toEqual({
      to: `/data/files/${ID}`,
    });
    expect(place({ kind: 'correction', about: null, facts: { code: 'join', pair: PAIR } })).toEqual(
      { to: `/data/doubles/sponsor/${ID}/${OTHER}` },
    );
  });

  it('opens the reminder to the manager it names, on the page of all that is late', () => {
    expect(place({ kind: 'late_documents', about: MANAGER })).toEqual({
      to: '/documents/expected',
      search: { manager: MANAGER.id },
    });
  });

  it('names the suggestion its page opens on, and leads nowhere for a task about nothing', () => {
    expect(place({ kind: 'suggestion' })).toEqual({
      to: '/valuations/suggestions',
      search: { id: ID },
    });
    expect(place({ kind: 'task', about: null })).toBeNull();
  });
});
