import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OpenNextStep } from '@pb/contracts';
import { noticeFixture } from '../../test/fixtures.js';
import { DEAL_IDS, valuationRowFixture } from '../../test/fixtures-deal.js';
import { diligenceTaskFixture, OPP_ID, PIPE_ID } from '../../test/fixtures-pipeline.js';
import { suggestionFixture, SUGGESTION_ID } from '../../test/fixtures-suggestions.js';
import { changeRequestRowFixture, CR_ID, USER_ID } from '../../test/fixtures-valuations.js';
import { COLLEAGUE, NOTE_SPONSOR, noteFixture, stepFixture } from '../../test/notes-api.js';
import { openItems } from './tasks.js';
import type { OpenWorkInput } from './tasks.js';

const env = vi.hoisted(() => ({ previewMode: false, privateMode: false }));
vi.mock('../../app/env.js', () => env);

const DEAL_TEAM = { userId: USER_ID.deal, roles: ['deal_team'] } as const;
const OPERATIONS = { userId: USER_ID.ops, roles: ['operations'] } as const;

const nothing: OpenWorkInput = {
  valuations: [],
  suggestions: [],
  notices: [],
  payments: { toConfirm: [], otherAmounts: [] },
  requests: [],
  opportunityId: null,
  diligenceTasks: [],
  nextSteps: [],
};

/** One record in every state that matters: open ones and the ones already at rest. */
function world(): OpenWorkInput {
  return {
    valuations: [
      valuationRowFixture(),
      valuationRowFixture({ id: DEAL_IDS.valuation2, periodEnd: '2025-03-31', state: 'Reopened' }),
      valuationRowFixture({
        id: DEAL_IDS.valuation4,
        periodEnd: '2025-06-30',
        state: 'OpsPrepared',
      }),
    ],
    suggestions: [
      suggestionFixture(),
      suggestionFixture({ id: SUGGESTION_ID.report, state: 'Dismissed' }),
    ],
    notices: [
      noticeFixture({ id: DEAL_IDS.notice2, state: 'Reconciled', daysToDue: -335 }),
      noticeFixture({
        id: DEAL_IDS.notice3,
        state: 'TicketApproved',
        dueDate: '2025-07-02',
        amount: '1250000.00',
        daysToDue: 2,
      }),
      noticeFixture({ state: 'Received' }),
    ],
    payments: { toConfirm: [], otherAmounts: [] },
    requests: [
      changeRequestRowFixture(),
      changeRequestRowFixture({ id: CR_ID.applied, state: 'Applied' }),
      changeRequestRowFixture({ id: CR_ID.rejected, state: 'Rejected' }),
    ],
    opportunityId: OPP_ID.closed,
    diligenceTasks: [
      diligenceTaskFixture(),
      diligenceTaskFixture({ id: PIPE_ID.taskFinancial, status: 'waived' }),
      diligenceTaskFixture({ id: PIPE_ID.taskLegal, title: 'Legal summary', status: 'open' }),
    ],
    nextSteps: [],
  };
}

describe('open work on a position', () => {
  it("lists only what is still open, the reader's own first, then by due date", () => {
    const items = openItems(world(), DEAL_TEAM);
    expect(items.map((i) => [i.kind, i.title, i.yours])).toEqual([
      ['Diligence task', 'Legal summary', 'owner'],
      ['Valuation', 'Valuation for Jun 30, 2025, version 1', 'role'],
      [
        'Change request',
        'Add on acquisition: Add-on acquisition of a regional competitor closed',
        'role',
      ],
      ['Capital notice', 'Capital call of $2.5M', null],
      ['Capital notice', 'Capital call of $1.3M', null],
      ['Suggested mark', 'Suggested mark for Jun 30, 2025', null],
    ]);
  });

  it('names who the next step is with from the transition table, never from a send-back', () => {
    const withWhom = (input: Partial<OpenWorkInput>): (string | null)[] =>
      openItems({ ...nothing, ...input }, DEAL_TEAM).map((i) => i.nextWith);
    expect(
      withWhom({
        valuations: [
          valuationRowFixture({ state: 'Draft' }),
          valuationRowFixture({ id: DEAL_IDS.valuation2, state: 'OpsPrepared' }),
          valuationRowFixture({ id: DEAL_IDS.valuation3, state: 'DealTeamApproved' }),
        ],
      }).sort(),
    ).toEqual(['Approver', 'Deal team', 'Operations']);
    expect(withWhom({ notices: [noticeFixture({ state: 'TicketDrafted' })] })).toEqual([
      'Approver or operations',
    ]);
    // A wire that changed sends an approved ticket back: the step ahead is the funding.
    expect(withWhom({ notices: [noticeFixture({ state: 'TicketApproved' })] })).toEqual([
      'Operations',
    ]);
    expect(withWhom({ requests: [changeRequestRowFixture()] })).toEqual(['Deal team']);
    // Operations decides a suggested mark; the system superseding it is nobody's step.
    expect(withWhom({ suggestions: [suggestionFixture()] })).toEqual(['Operations']);
  });

  it('gives a step only the system takes to nobody', () => {
    const [item] = openItems(
      { ...nothing, notices: [noticeFixture({ state: 'Received' })] },
      OPERATIONS,
    );
    expect(item?.nextWith).toBe('The system');
    expect(item?.yours).toBeNull();
  });

  it("marks a record as the reader's only when the table gives their role the step ahead", () => {
    const input = {
      ...nothing,
      valuations: [valuationRowFixture({ state: 'OpsPrepared' })],
      notices: [noticeFixture({ state: 'Extracted' })],
    };
    expect(openItems(input, DEAL_TEAM).map((i) => [i.kind, i.yours])).toEqual([
      ['Valuation', 'role'],
      ['Capital notice', null],
    ]);
    // Operations may send a prepared valuation back, which is not the step ahead.
    expect(openItems(input, OPERATIONS).map((i) => [i.kind, i.yours])).toEqual([
      ['Capital notice', 'role'],
      ['Valuation', null],
    ]);
    expect(
      openItems(input, { userId: USER_ID.deal, roles: ['auditor'] }).map((i) => i.yours),
    ).toEqual([null, null]);
  });

  it('keeps the due date of a funded notice and drops its count of days', () => {
    const [funded] = openItems(
      { ...nothing, notices: [noticeFixture({ state: 'Funded', daysToDue: -40 })] },
      OPERATIONS,
    );
    expect(funded).toMatchObject({ dueDate: '2025-06-28', daysToDue: null, yours: 'role' });
    const [reviewed] = openItems({ ...nothing, notices: [noticeFixture()] }, OPERATIONS);
    expect(reviewed).toMatchObject({ dueDate: '2025-06-28', daysToDue: -2 });
  });

  it('says of an overdue notice what is on record of its payment, and who can say more', () => {
    const itemOf = (input: Partial<OpenWorkInput>): unknown => {
      const [item] = openItems({ ...nothing, ...input }, DEAL_TEAM);
      return [item?.payment, item?.nextWith, item?.yours];
    };
    const overdue = noticeFixture({ state: 'TicketDrafted' });
    expect(itemOf({ notices: [overdue] })).toEqual([
      'No payment on record',
      'Approver or operations',
      null,
    ]);
    // A payment on record that may be its own is told apart by operations, before any other step.
    const page = { toConfirm: [overdue.id], otherAmounts: [] };
    expect(itemOf({ notices: [overdue], payments: page })).toEqual([
      'Payment to confirm',
      'Operations',
      null,
    ]);
    // One of another amount may have nothing to do with it: the notice keeps its own next step.
    const another = { toConfirm: [], otherAmounts: [overdue.id] };
    expect(itemOf({ notices: [overdue], payments: another })).toEqual([
      'Another amount on record',
      'Approver or operations',
      null,
    ]);
    expect(itemOf({ notices: [noticeFixture({ daysToDue: 4 })] })).toEqual([
      null,
      'Operations',
      null,
    ]);
    // Money has moved, or the item is no notice at all: nothing is said of a payment.
    expect(itemOf({ notices: [noticeFixture({ state: 'Funded' })] })).toEqual([
      null,
      'Operations',
      null,
    ]);
    expect(itemOf({ valuations: [valuationRowFixture({ state: 'Draft' })] })).toEqual([
      null,
      'Operations',
      null,
    ]);
  });

  it('carries no owner and no date for a diligence task that has neither, and none for a version', () => {
    const items = openItems(
      {
        ...nothing,
        valuations: [valuationRowFixture({ state: 'Draft' })],
        opportunityId: OPP_ID.closed,
        diligenceTasks: [diligenceTaskFixture({ status: 'open', owner: null, dueDate: null })],
      },
      DEAL_TEAM,
    );
    expect(items.map((i) => [i.kind, i.nextWith, i.dueDate, i.yours])).toEqual([
      ['Valuation', 'Operations', null, null],
      ['Diligence task', null, null, null],
    ]);
  });

  it('lists a next step from a note with whoever it was given to, by the day it is due', () => {
    const step = (n: number, owner: OpenNextStep['owner'], dueDate: string): OpenNextStep => ({
      ...stepFixture(n, { owner, dueDate }),
      noteId: noteFixture(n).id,
      noteType: 'call',
      occurredOn: '2025-08-19',
      sponsor: NOTE_SPONSOR,
      about: null,
    });
    const items = openItems(
      {
        ...nothing,
        nextSteps: [
          step(1, COLLEAGUE, '2025-08-22'),
          step(2, { id: USER_ID.deal, name: 'Emerson Marchetti' }, '2025-08-27'),
        ],
      },
      DEAL_TEAM,
    );
    expect(
      items.map((i) => [i.kind, i.title, i.dueDate, i.daysToDue, i.nextWith, i.yours]),
    ).toEqual([
      ['Next step', stepFixture(2).title, '2025-08-27', 7, 'Emerson Marchetti', 'owner'],
      ['Next step', stepFixture(1).title, '2025-08-22', 2, 'Dana Whitlock', null],
    ]);
  });

  it('counts a task made of an IC condition like any other open diligence task', () => {
    const items = openItems(
      {
        ...nothing,
        opportunityId: OPP_ID.closed,
        diligenceTasks: [
          diligenceTaskFixture({
            title: 'IC condition: Key person clause confirmed',
            workstream: 'diligence_workstream.legal',
            status: 'open',
            requiredForIc: false,
            dueDate: null,
          }),
          diligenceTaskFixture({ title: 'IC condition: Side letter agreed', status: 'done' }),
        ],
      },
      DEAL_TEAM,
    );
    expect(items.map((i) => [i.kind, i.title, i.state])).toEqual([
      [
        'Diligence task',
        expect.stringContaining('IC condition: Key person clause confirmed'),
        'open',
      ],
    ]);
  });

  describe('in the private portal', () => {
    afterEach(() => {
      env.privateMode = false;
    });

    it('leaves a reviewed notice with whoever puts its payment on record', () => {
      env.privateMode = true;
      const withWhom = (state: 'Extracted' | 'Reviewed' | 'Reconciled', toConfirm = false) => {
        const notice = noticeFixture({ state });
        const payments = { toConfirm: toConfirm ? [notice.id] : [], otherAmounts: [] };
        const input = { ...nothing, notices: [notice], payments };
        return openItems(input, DEAL_TEAM).map((i) => [i.nextWith, i.yours]);
      };
      expect(withWhom('Extracted')).toEqual([['Operations', null]]);
      // No ticket is drafted there: what a reviewed notice waits for is its payment.
      expect(withWhom('Reviewed')).toEqual([['Operations or deal team or approver', 'role']]);
      expect(withWhom('Reviewed', true)).toEqual([['Operations', null]]);
      expect(withWhom('Reconciled')).toEqual([]);
    });
  });

  it('says where each record is opened', () => {
    const items = openItems(world(), DEAL_TEAM);
    expect(items.map((i) => [i.kind, i.recordId])).toEqual([
      ['Diligence task', OPP_ID.closed],
      ['Valuation', DEAL_IDS.valuation4],
      ['Change request', CR_ID.submitted],
      ['Capital notice', noticeFixture().id],
      ['Capital notice', DEAL_IDS.notice3],
      ['Suggested mark', SUGGESTION_ID.statement],
    ]);
  });
});
