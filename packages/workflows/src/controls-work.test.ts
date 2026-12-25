import { describe, expect, it } from 'vitest';
import { addDays } from '@pb/calc';
import {
  caseWork,
  changeRequestWork,
  checkWork,
  closingWork,
  correctionWork,
  dealWork,
  diligenceWork,
  disclosureWork,
  documentWork,
  exceptionWork,
  fileWork,
  lateWork,
  mentionWork,
  nextStepWork,
  noticePayment,
  noticeWork,
  packageWork,
  runWork,
  splitWork,
  statisticWork,
  suggestionWork,
  taskWork,
  valuationWork,
  valuesToPropose,
  wireWork,
  readersDay,
  weekEnd,
  WORK_GROUPS,
  WORK_KINDS,
  WORK_STEPS,
  workGroup,
  workList,
  workShown,
} from './controls-work.js';
import type { WaitingDeal, WaitingRows, WorkDesk, WorkItem } from './controls-work.js';
import {
  capitalNoticeMachine,
  dealChangeRequestMachine,
  dealStageMachine,
  exceptionMachine,
  nextStepMachine,
  reportingPackageMachine,
  valuationMachine,
  valuationSuggestionMachine,
} from './machines.js';
import type { CapitalNoticeState } from './machines.js';

/* Made-up people and records: what each kind of line asks, of whom, and by when. */

const ANA = { id: 'ana', name: 'Ana Field' };
const BEN = { id: 'ben', name: 'Ben Moss' };
const COMPANY = { id: 'pos-1', name: 'Trial Cedar Holdings' };
const TODAY = '2025-08-20'; // a Wednesday
const DESK: WorkDesk = { tradeTickets: true, recordPayment: ['operations', 'deal_team'] };
const PRIVATE_DESK: WorkDesk = { ...DESK, tradeTickets: false };
const DAYS = { days: 75, toleranceDays: 7, roles: ['operations'] };

const reader = (roles: string[], id = 'ana') => ({ is: [id], roles });
type Item = WorkItem<{ id: string; name: string }>;
const listFor = (items: readonly (Item | null)[], roles: string[], id = 'ana', today = TODAY) =>
  workList(
    items.filter((item) => item !== null),
    reader(roles, id),
    today,
  );

const REPORT_DAYS = { quarter: 90, yearEnd: 120 };
const notice = (state: CapitalNoticeState, over: object = {}) => ({
  id: 'n-1',
  about: COMPANY,
  state,
  noticeType: 'notice_type.capital_call',
  issueDate: '2025-08-04',
  dueDate: '2025-08-18',
  amount: '1250000',
  currency: 'USD',
  payment: null,
  rowVersion: 1,
  ...over,
});
const valuation = (over: object = {}) => ({
  id: 'v-1',
  about: COMPANY,
  state: 'OpsPrepared' as const,
  quarterEnd: '2025-06-30',
  version: 1,
  fairValue: '4200000',
  currency: 'USD',
  preparedBy: BEN.id,
  sourceReviewers: [] as string[],
  since: '2025-08-12',
  rowVersion: 3,
  ...over,
});

describe('the week and the day a line is judged by', () => {
  it('ends the week on its Sunday, and on a weekend with the week that comes', () => {
    expect(weekEnd('2025-08-18')).toBe('2025-08-24'); // Monday
    expect(weekEnd('2025-08-22')).toBe('2025-08-24'); // Friday
    expect(weekEnd('2025-08-23')).toBe('2025-08-31'); // Saturday
    expect(weekEnd('2025-08-24')).toBe('2025-08-31'); // Sunday
    expect(weekEnd('2025-12-31')).toBe('2026-01-04'); // over the end of a year
  });

  it('is overdue only once the day has passed, whatever the hour', () => {
    expect(workGroup('2025-08-19', TODAY)).toBe('overdue');
    expect(workGroup(TODAY, TODAY)).toBe('this_week');
    expect(workGroup('2025-08-24', TODAY)).toBe('this_week');
    expect(workGroup('2025-08-25', TODAY)).toBe('later');
    expect(workGroup(null, TODAY)).toBe('no_date');
    // Friday evening and Saturday morning: what is due on Monday comes into the week to come.
    expect(workGroup('2025-08-25', '2025-08-22')).toBe('later');
    expect(workGroup('2025-08-25', '2025-08-23')).toBe('this_week');
  });

  it("takes the reader's own day while it can be one, and else the clock's", () => {
    expect(readersDay(undefined, TODAY)).toBe(TODAY);
    // A quarter to midnight in New York is the next day by the clock, and noon in Auckland the day before.
    expect(readersDay('2025-08-19', TODAY)).toBe('2025-08-19');
    expect(readersDay('2025-08-21', TODAY)).toBe('2025-08-21');
    expect(readersDay('2025-08-22', TODAY)).toBe(TODAY);
    expect(readersDay('2024-08-20', TODAY)).toBe(TODAY);
  });
});

describe('a capital notice', () => {
  const step = (state: CapitalNoticeState, desk = DESK, over: object = {}) => {
    const item = noticeWork(notice(state, over), desk);
    return item === null ? null : [item.step, [...item.with.roles]];
  };

  it('asks for the next step of its ticket, from whoever takes it', () => {
    expect(step('Extracted')).toEqual(['review_notice', ['operations']]);
    expect(step('Reviewed')).toEqual(['draft_ticket', ['operations']]);
    expect(step('TicketDrafted')).toEqual(['approve_ticket', ['approver', 'operations']]);
    expect(step('TicketApproved')).toEqual(['confirm_funding', ['operations']]);
    expect(step('Funded')).toEqual(['reconcile_notice', ['operations']]);
    expect(step('Received')).toEqual(['wait', []]);
    expect(step('Reconciled')).toBeNull();
  });

  it('asks whether a payment on record is its own first', () => {
    for (const state of ['Extracted', 'Reviewed', 'TicketDrafted'] as const)
      expect(step(state, DESK, { payment: 'to_confirm' })).toEqual([
        'settle_notice',
        ['operations'],
      ]);
    // From the approval of its ticket on, our own release is under way.
    expect(step('TicketApproved', DESK, { payment: 'to_confirm' })).toEqual([
      'confirm_funding',
      ['operations'],
    ]);
  });

  it('waits for its payment once it was reviewed where no ticket is drafted', () => {
    expect(step('Extracted', PRIVATE_DESK)).toEqual(['review_notice', ['operations']]);
    for (const state of ['Reviewed', 'TicketDrafted', 'TicketApproved'] as const)
      expect(step(state, PRIVATE_DESK)).toEqual(['record_payment', ['operations', 'deal_team']]);
    for (const state of ['Funded', 'Reconciled'] as const)
      expect(step(state, PRIVATE_DESK)).toBeNull();
  });

  it('gives every state of the table a step or none, never one the list does not know', () => {
    for (const desk of [DESK, PRIVATE_DESK])
      for (const state of capitalNoticeMachine.states) {
        const item = noticeWork(notice(state), desk);
        if (item !== null) expect(WORK_STEPS).toContain(item.step);
      }
  });

  it('says of its payment only what is on record beside it', () => {
    const known = (over: object = {}, beside: object = {}) =>
      noticePayment(
        { id: 'n-1', state: 'Extracted', settledAmount: null, daysToDue: 3, ...over },
        { toConfirm: [], otherAmounts: [], ...beside },
      );
    expect(known()).toBeNull();
    expect(known({ daysToDue: -1 })).toBe('none');
    expect(known({}, { toConfirm: ['n-1'] })).toBe('to_confirm');
    expect(known({ daysToDue: -1 }, { otherAmounts: ['n-1'] })).toBe('other_amount');
    for (const over of [{ settledAmount: '5' }, { state: 'Funded' as const }])
      expect(known({ daysToDue: -1, ...over }, { toConfirm: ['n-1'] })).toBeNull();
  });

  it('says when it came, when it is due and what it asks for', () => {
    expect(noticeWork(notice('Extracted'), DESK)).toMatchObject({
      key: 'notice:n-1',
      kind: 'notice',
      about: COMPANY,
      since: '2025-08-04',
      due: '2025-08-18',
      facts: { code: 'notice_type.capital_call', amount: '1250000', currency: 'USD' },
    });
  });
});

describe('a value', () => {
  it('is prepared, approved and locked by the people the table names', () => {
    const steps = valuationMachine.states.map((state) => {
      const item = valuationWork(valuation({ state }), DAYS.days);
      return [state, item?.step ?? null, item?.with.roles ?? []];
    });
    expect(steps).toEqual([
      ['Draft', 'prepare_value', ['operations']],
      ['OpsPrepared', 'approve_value', ['deal_team']],
      ['DealTeamApproved', 'lock_value', ['approver']],
      ['Locked', null, []],
      ['Reopened', null, []],
    ]);
  });

  it('is due the days a value may take after its quarter ends', () => {
    expect(valuationWork(valuation(), 75)?.due).toBe('2025-09-13');
  });

  it('waits for a second person where the reader prepared it or read a figure behind it', () => {
    const mine = (item: Item | null) => listFor([item], ['deal_team', 'approver']).lines[0];
    expect(mine(valuationWork(valuation(), 75))).toMatchObject({ mine: 'role', barred: false });
    expect(mine(valuationWork(valuation({ preparedBy: 'ana' }), 75))).toMatchObject({
      mine: null,
      barred: true,
    });
    expect(
      mine(
        valuationWork(
          valuation({ sourceReviewers: ['zoe', 'ana'], state: 'DealTeamApproved' }),
          75,
        ),
      ),
    ).toMatchObject({ mine: null, barred: true });
    // Preparing a Draft bars nobody, and a role that takes no step is not barred from one.
    expect(
      listFor([valuationWork(valuation({ state: 'Draft', preparedBy: 'ana' }), 75)], ['operations'])
        .lines[0],
    ).toMatchObject({ mine: 'role', barred: false });
    expect(
      listFor([valuationWork(valuation({ preparedBy: 'ana' }), 75)], ['operations']).lines[0],
    ).toMatchObject({ mine: null, barred: false });
  });

  describe('that nobody has begun', () => {
    const position = (over: object = {}) => ({
      id: 'pos-1',
      about: COMPANY,
      dealType: 'deal_type.co_invest_equity',
      entryDate: '2023-02-01',
      newest: '2025-03-31',
      suggested: [] as string[],
      ...over,
    });
    const asked = (over: object = {}, today = TODAY) =>
      valuesToPropose([position(over)], today, DAYS).map((i) => [i.facts.periodEnd, i.due]);

    it('is asked for the quarter that is due and each that has ended since', () => {
      expect(asked()).toEqual([['2025-06-30', '2025-09-13']]);
      expect(asked({ newest: '2024-12-31' })).toEqual([
        ['2025-03-31', '2025-06-14'],
        ['2025-06-30', '2025-09-13'],
      ]);
      expect(asked({ newest: null })).toEqual([
        ['2025-03-31', '2025-06-14'],
        ['2025-06-30', '2025-09-13'],
      ]);
      // The value of June 27 is the value of that quarter.
      expect(asked({ newest: '2025-06-27' })).toEqual([]);
    });

    it('is asked for from the day after the quarter ends, never on its last day', () => {
      expect(asked({}, '2025-06-30')).toEqual([]);
      expect(asked({}, '2025-07-01')).toEqual([['2025-06-30', '2025-09-13']]);
    });

    it('is not asked for a quarter the position was not held on, nor beside a suggestion for it', () => {
      expect(asked({ newest: null, entryDate: '2025-05-02' })).toEqual([
        ['2025-06-30', '2025-09-13'],
      ]);
      expect(asked({ newest: null, entryDate: '2025-07-02' })).toEqual([]);
      expect(asked({ suggested: ['2025-06-30'] })).toEqual([]);
    });

    it('is one line for each quarter', () => {
      const items = valuesToPropose([position({ newest: null })], TODAY, DAYS);
      expect(items.map((i) => i.key)).toEqual([
        'value_to_propose:pos-1:2025-03-31',
        'value_to_propose:pos-1:2025-06-30',
      ]);
      expect(items[0]).toMatchObject({ step: 'propose_value', since: '2025-03-31' });
    });
  });
});

describe('what else waits', () => {
  const at = { since: '2025-08-01', about: COMPANY };

  it('is a suggestion, a file, a document, figures read and an exception', () => {
    const suggestion = { ...at, id: 's-1', quarterEnd: '2025-06-30', value: null, currency: 'USD' };
    expect(suggestionWork({ ...suggestion, state: 'Open', rowVersion: 1 })).toMatchObject({
      step: 'decide_suggestion',
      with: { person: null, roles: ['operations'] },
    });
    expect(suggestionWork({ ...suggestion, state: 'Accepted', rowVersion: 2 })).toBeNull();

    const file = {
      id: 'f-1',
      fileName: 'Positions.xlsx',
      source: 'book',
      since: '2025-08-01',
      rowVersion: 1,
    };
    const deciders = ['operations', 'deal_team', 'approver'];
    const asked = (rows: Partial<WaitingRows>, by: readonly string[] | null = deciders) => {
      const item = fileWork(
        { ...file, rows: { toAdd: 0, forApprover: 0, toSettle: 0, ...rows } },
        by,
      );
      return item === null ? null : [item.step, item.facts.count, item.with.roles];
    };
    expect(asked({ toAdd: 4 })).toEqual(['approve_rows', 4, deciders]);
    // What can be added is added first; then a row is put right, which is for operations.
    expect(asked({ toAdd: 4, toSettle: 1 })).toEqual(['approve_rows', 4, deciders]);
    expect(asked({ toSettle: 1 })).toEqual(['settle_rows', 1, ['operations']]);
    // A row that changes a locked value is left for an approver, whoever added the others.
    expect(asked({ toAdd: 2, forApprover: 2 })).toEqual(['approve_rows', 2, ['approver']]);
    expect(asked({ toAdd: 1, forApprover: 1, toSettle: 3 })).toEqual([
      'settle_rows',
      3,
      ['operations', 'approver'],
    ]);
    // An export of the accounting system is decided on by fewer than the table lets.
    expect(asked({ toAdd: 4 }, ['operations', 'deal_team'])).toEqual([
      'approve_rows',
      4,
      ['operations', 'deal_team'],
    ]);
    // Rows that are on record already wait for nobody, and neither does a look-through run, which
    // is decided on through what it found.
    expect(asked({})).toBeNull();
    expect(asked({ toAdd: 4 }, null)).toBeNull();
    expect(
      fileWork({ ...file, rows: { toAdd: 1, forApprover: 0, toSettle: 0 } }, deciders),
    ).toMatchObject({
      about: null,
      facts: { text: 'Positions.xlsx', code: 'book' },
      since: '2025-08-01',
    });

    expect(
      documentWork({
        ...at,
        id: 'd-1',
        title: 'Q2 report',
        docType: null,
        reviewStatus: 'NeedsReview',
      }),
    ).toMatchObject({ step: 'classify_document', with: { roles: ['deal_team', 'operations'] } });
    expect(
      documentWork({
        ...at,
        id: 'd-1',
        title: 'Q2 report',
        docType: null,
        reviewStatus: 'Classified',
      }),
    ).toBeNull();

    const run = { ...at, id: 'r-1', title: 'Q2 report', periodEnd: '2025-06-30', rowVersion: 1 };
    const reviewers = ['deal_team', 'operations'];
    expect(runWork({ ...run, state: 'Succeeded', approved: false }, reviewers)).toMatchObject({
      step: 'review_figures',
      with: { roles: reviewers },
    });
    expect(runWork({ ...run, state: 'Succeeded', approved: true }, reviewers)).toBeNull();
    // A run that failed has opened an exception, which is the line.
    expect(runWork({ ...run, state: 'Failed', approved: false }, reviewers)).toBeNull();

    const exception = {
      ...at,
      id: 'x-1',
      ruleId: 'LAYOUT-05',
      fileName: 'Positions.xlsx',
      rowVersion: 1,
    };
    for (const state of ['open', 'acknowledged'] as const)
      expect(exceptionWork({ ...exception, state })).toMatchObject({
        step: 'settle_exception',
        with: { roles: ['operations'] },
        facts: { code: 'LAYOUT-05', text: 'Positions.xlsx' },
      });
    for (const state of ['resolved', 'wont_fix'] as const)
      expect(exceptionWork({ ...exception, state })).toBeNull();
  });

  it('is a file to take back or two records to join, for an approver who did not ask', () => {
    const asked = { askedBy: 'ana', askerName: 'Ana Field', since: '2025-08-19' };
    const file = correctionWork({
      ...asked,
      id: 'f-1',
      what: 'take_back',
      fileName: 'holdings.xlsx',
      pair: null,
    });
    expect(file).toMatchObject({
      key: 'correction:f-1',
      step: 'decide_correction',
      facts: { text: 'holdings.xlsx', code: 'take_back', by: 'Ana Field', pair: null },
      with: { person: null, roles: ['approver'] },
      since: '2025-08-19',
      due: null,
    });
    const pair = {
      kind: 'sponsor' as const,
      stays: { id: 's-1', name: 'Kelpwood Capital Partners', sponsor: null },
      leaves: { id: 's-2', name: 'Kelpwood Capital', sponsor: null },
    };
    const two = correctionWork({ ...asked, id: 'c-1', what: 'join', fileName: null, pair });
    expect(two).toMatchObject({ key: 'correction:c-1', facts: { text: null, code: 'join', pair } });
    const mine = (id: string, roles: string[]) =>
      listFor([file, two], roles, id).lines.map((line) => [line.mine, line.barred]);
    expect(mine('ben', ['approver'])).toEqual([
      ['role', false],
      ['role', false],
    ]);
    // Whoever asked may be an approver too, and leaves it to a second person.
    expect(mine('ana', ['approver', 'operations'])).toEqual([
      [null, true],
      [null, true],
    ]);
    expect(mine('ben', ['operations'])).toEqual([
      [null, false],
      [null, false],
    ]);
  });

  it('is a change of a deal, with whoever it was routed to, before its quarter ends', () => {
    const request = {
      ...at,
      id: 'c-1',
      changeType: 'change_type.add_on_acquisition',
      summary: 'An add-on',
      effectiveDate: '2025-08-05',
      rowVersion: 1,
    };
    const of = (
      state: 'Submitted' | 'Routed' | 'InProgress' | 'Applied',
      owner = null as typeof BEN | null,
    ) => changeRequestWork({ ...request, state, owner });
    expect(of('Submitted')).toMatchObject({
      step: 'route_request',
      with: { person: null, roles: ['deal_team'] },
      due: '2025-09-30',
    });
    expect(of('Routed', BEN)).toMatchObject({
      step: 'start_request',
      with: { person: BEN, roles: ['operations'] },
    });
    expect(of('InProgress', BEN)?.step).toBe('apply_request');
    expect(of('Applied', BEN)).toBeNull();
    // It is Ben's alone, though Ana has the role; his absence is what "everyone's" is for.
    expect(listFor([of('Routed', BEN)], ['operations']).lines[0]?.mine).toBeNull();
    expect(listFor([of('Routed', BEN)], ['operations'], 'ben').lines[0]?.mine).toBe('owner');
  });

  it('is each paper a closing waits for, and then its confirmation', () => {
    const closing = {
      ...at,
      id: 'k-1',
      dealStage: 'Closing',
      closeDate: '2025-08-29',
      state: 'Open' as const,
      tiedOut: true,
      items: [
        { id: 'i-1', label: 'Signed agreement', required: true, status: 'open' as const },
        { id: 'i-2', label: 'Side letter', required: false, status: 'open' as const },
        { id: 'i-3', label: 'Tax form', required: true, status: 'received' as const },
      ],
    };
    const roles = { papers: ['operations', 'deal_team'], allocations: ['deal_team'] };
    const steps = (over: object) =>
      closingWork({ ...closing, ...over }, roles).map((i) => [i.key, i.step, i.due]);
    expect(steps({})).toEqual([['closing:i-1', 'receive_paper', '2025-08-29']]);
    const done = closing.items.map((i) => ({ ...i, status: 'waived' as const }));
    expect(steps({ items: done })).toEqual([['closing:k-1', 'confirm_closing', '2025-08-29']]);
    expect(steps({ items: done, tiedOut: false })).toEqual([
      ['closing:k-1', 'settle_allocations', '2025-08-29'],
    ]);
    expect(steps({ state: 'OpsConfirmed' })).toEqual([]);
    expect(steps({ dealStage: null })).toHaveLength(1);
    // A deal that was passed, or that began again at an earlier stage, is not closing.
    for (const dealStage of ['Passed', 'Screening']) expect(steps({ dealStage })).toEqual([]);
  });

  it('is a client package, never for who prepared it when it is to be approved', () => {
    const pack = {
      ...at,
      id: 'p-1',
      periodEnd: '2025-06-30',
      version: 1,
      failed: 2,
      preparers: ['ana'],
      submittedBy: 'cal',
      rowVersion: 1,
    };
    const steps = reportingPackageMachine.states.map((state) => {
      const item = packageWork({ ...pack, state }, REPORT_DAYS);
      return [state, item?.step ?? null, item?.with.roles ?? []];
    });
    expect(steps).toEqual([
      ['Draft', 'generate_package', ['investor_relations']],
      ['Generated', 'wait', []],
      ['QAFailed', 'correct_package', ['investor_relations']],
      ['QAPassed', 'submit_package', ['investor_relations']],
      ['InReview', 'approve_package', ['approver']],
      ['Approved', 'release_package', ['investor_relations', 'operations']],
      ['Released', null, []],
    ]);
    const seen = (id: string) =>
      listFor([packageWork({ ...pack, state: 'InReview' }, REPORT_DAYS)], ['approver'], id)
        .lines[0];
    expect(seen('ana')).toMatchObject({ mine: null, barred: true });
    expect(seen('cal')).toMatchObject({ mine: null, barred: true });
    expect(seen('dee')).toMatchObject({ mine: 'role', barred: false });
    // Due the day the calendar says the reports of its quarter are, the last quarter of a year later.
    const failed = (periodEnd: string) =>
      packageWork({ ...pack, state: 'QAFailed', periodEnd }, REPORT_DAYS);
    expect(failed('2025-06-30')).toMatchObject({ facts: { count: 2 }, due: '2025-09-28' });
    expect(failed('2025-12-31')?.due).toBe('2026-04-30');
  });

  it('is a base case, a wording, a statistic and an instruction, each for a second person', () => {
    const base = { ...at, id: 'b-1', version: 2, hasSource: true, enteredBy: 'ana', rowVersion: 1 };
    expect(caseWork({ ...base, state: 'Draft' })).toMatchObject({
      step: 'confirm_case',
      with: { roles: ['deal_team', 'approver'] },
    });
    // Nobody can confirm one that names no source: whoever may change it says where it is from.
    expect(caseWork({ ...base, state: 'Draft', hasSource: false })).toMatchObject({
      step: 'name_source',
      with: { roles: ['deal_team'] },
    });
    expect(caseWork({ ...base, state: 'Confirmed' })).toBeNull();
    const words = {
      ...at,
      id: 'w-1',
      version: 2,
      code: 'net_returns',
      effectiveFrom: '2025-09-01',
    };
    const wording = disclosureWork({ ...words, state: 'Draft', writtenBy: 'ana', rowVersion: 1 });
    expect(wording).toMatchObject({ step: 'approve_wording', due: '2025-09-01' });
    const count = { ...at, id: 't-1', name: 'Deals closed', asOf: '2025-06-30', rowVersion: 1 };
    const statistic = (expiresAt: string) =>
      statisticWork({ ...count, state: 'Proposed', proposedBy: 'ana', expiresAt }, TODAY);
    expect(statistic('2025-12-31')).toMatchObject({ step: 'approve_statistic', due: '2025-12-31' });
    // Past its expiry it cannot be approved any more, by anybody.
    expect(statistic('2025-08-19')).toMatchObject({ step: 'withdraw_statistic', bars: [] });
    const wire = wireWork({
      ...at,
      id: 'y-1',
      name: 'Example Growth Partners III',
      state: 'Proposed',
      proposedBy: 'ana',
      since: '2025-08-01',
      rowVersion: 1,
    });
    expect(wire).toMatchObject({
      step: 'verify_wire',
      with: { roles: ['operations', 'approver'] },
    });
    const lines = listFor(
      [caseWork({ ...base, state: 'Draft' }), wording, statistic('2025-12-31'), wire],
      ['deal_team', 'approver', 'operations'],
    ).lines;
    expect(lines.map((l) => [l.mine, l.barred])).toEqual(lines.map(() => [null, true]));
  });

  it('is a manager to ask, until it is asked, and again some days after', () => {
    const items = [
      { dueDate: '2025-05-15', reminded: null },
      { dueDate: '2025-02-14', reminded: null },
    ];
    const line = (rows: typeof items | { dueDate: string; reminded: { on: string } | null }[]) =>
      lateWork({ about: { id: 'm-1', name: 'Kelpwood Capital Partners' }, items: rows }, 14, [
        'operations',
      ]);
    expect(line(items)).toMatchObject({
      key: 'late_documents:m-1',
      step: 'ask_manager',
      since: '2025-02-14',
      due: '2025-02-14',
      facts: { count: 2, on: null },
    });
    // One of the two was asked for: the other still waits to be.
    expect(
      line([items[0]!, { dueDate: '2025-02-14', reminded: { on: '2025-08-18' } }]),
    ).toMatchObject({
      due: '2025-02-14',
      facts: { on: null },
    });
    expect(
      line([
        { dueDate: '2025-05-15', reminded: { on: '2025-08-11' } },
        { dueDate: '2025-02-14', reminded: { on: '2025-08-18' } },
      ]),
    ).toMatchObject({ since: '2025-02-14', due: '2025-08-25', facts: { on: '2025-08-11' } });
  });
});

describe('what people give each other', () => {
  const task = (over: object = {}) => ({
    id: 't-1',
    title: 'Ask for the signed copy',
    about: COMPANY,
    owner: ANA as typeof ANA | null,
    dueDate: '2025-08-22' as string | null,
    createdOn: '2025-08-11',
    state: 'open' as const,
    question: null as { askedBy: string; askedOn: string } | null,
    rowVersion: 1,
    ...over,
  });

  it('is a task for whoever it was given to, and a question of a client by its own name', () => {
    expect(taskWork(task())).toMatchObject({
      kind: 'task',
      step: 'finish_task',
      with: { person: ANA },
      since: '2025-08-11',
      due: '2025-08-22',
    });
    expect(
      taskWork(task({ question: { askedBy: 'Lee Park', askedOn: '2025-08-09' } })),
    ).toMatchObject({ kind: 'question', step: 'answer_client', since: '2025-08-09' });
    expect(taskWork(task({ state: 'done' }))).toBeNull();
  });

  it('is nobody’s until somebody takes it', () => {
    const free = taskWork(task({ owner: null }));
    const seen = listFor([free], ['operations', 'deal_team', 'approver']);
    expect(seen.lines[0]).toMatchObject({ mine: null, barred: false });
    expect(seen.counts).toEqual({ mine: 0, everyone: 1, secondPerson: 0, nobody: 1 });
  });

  it('is nobody’s again once whoever has it cannot open it any more, and says who that was', () => {
    const left = { ...ANA, gone: true };
    const given = [
      taskWork(task({ owner: left })),
      diligenceWork({
        id: 'd-1',
        about: COMPANY,
        dealStage: 'Diligence',
        title: 'Read the lease',
        owner: left,
        dueDate: null,
        since: null,
      }),
      taskWork(task({ id: 't-2', owner: BEN })),
    ];
    const seen = listFor(given, ['operations'], BEN.id);
    expect(seen.lines.map(({ key, mine, with: { person } }) => [key, mine, person])).toEqual([
      ['task:t-1', null, left],
      ['task:t-2', 'owner', BEN],
      ['diligence:d-1', null, left],
    ]);
    expect(seen.counts).toEqual({ mine: 1, everyone: 3, secondPerson: 0, nobody: 2 });
    expect(seen.kinds).toEqual([
      { kind: 'diligence', mine: 0, everyone: 1, nobody: 1 },
      { kind: 'task', mine: 1, everyone: 2, nobody: 1 },
    ]);
    // They can be asked for by themselves, so that somebody takes them.
    const shown = (kind?: 'task') => workShown(seen, { who: 'nobody', kind }, 100).lines;
    expect(shown().map(({ key }) => key)).toEqual(['task:t-1', 'diligence:d-1']);
    expect(shown('task').map(({ key }) => key)).toEqual(['task:t-1']);
    // What a role may take as well waits for that role, as if nobody had been named.
    const request = changeRequestWork({
      id: 'c-1',
      about: COMPANY,
      state: 'Routed',
      changeType: 'change_type.other',
      summary: 'A new share',
      owner: left,
      effectiveDate: '2025-08-05',
      since: null,
      rowVersion: 1,
    });
    expect(listFor([request], ['operations'], BEN.id)).toMatchObject({
      lines: [{ mine: 'role', with: { person: left, roles: ['operations'] } }],
      counts: { mine: 1, nobody: 0 },
    });
  });

  it('is the next step of a note, for the one it was given to', () => {
    const step = {
      id: 's-1',
      about: COMPANY,
      title: 'Send the questions',
      state: 'open' as const,
      owner: ANA,
      dueDate: '2025-08-22',
      since: '2025-08-19',
      note: { type: 'call', on: '2025-08-18' },
    };
    const work = nextStepWork(step);
    expect(work).toMatchObject({
      key: 'next_step:s-1',
      step: 'finish_step',
      with: { person: ANA },
      due: '2025-08-22',
      facts: { text: 'Send the questions', code: 'call', on: '2025-08-18' },
    });
    expect(listFor([work], ['viewer']).lines[0]?.mine).toBe('owner');
    for (const state of nextStepMachine.states.filter((s) => s !== 'open'))
      expect(nextStepWork({ ...step, state }), state).toBeNull();
  });

  it('is a diligence task of a deal, and a comment that names the reader', () => {
    const task = {
      id: 'g-1',
      about: { id: 'o-1', name: 'Project Heron' },
      dealStage: 'Closed',
      title: 'Review the lease',
      owner: BEN,
      dueDate: null,
      since: '2025-08-02',
    };
    // A condition of an approval is still to be met after the deal closed, and not once it was passed.
    const work = diligenceWork(task);
    expect(diligenceWork({ ...task, dealStage: 'Passed' })).toBeNull();
    expect(work).toMatchObject({
      key: 'diligence:g-1',
      step: 'finish_task',
      with: { person: BEN },
    });
    const mention = mentionWork({
      id: 'q-1',
      about: COMPANY,
      body: 'Can you look at the multiple?',
      by: BEN,
      on: '2025-08-19',
      reader: ANA,
    });
    expect(mention).toMatchObject({
      key: 'mention:q-1',
      step: 'open_comment',
      with: { person: ANA },
      facts: { text: 'Can you look at the multiple?', by: BEN.name },
    });
    expect(listFor([work, mention], []).lines.map((l) => l.mine)).toEqual([null, 'owner']);
  });

  it('shows the beginning of a long comment, cut between words and on one line', () => {
    const textOf = (body: string) =>
      mentionWork({ id: 'q-1', about: COMPANY, body, by: BEN, on: '2025-08-19', reader: ANA }).facts
        .text ?? '';
    expect(textOf('One line\nand another.')).toBe('One line and another.');
    const long = textOf('word '.repeat(80));
    expect(long.length).toBeLessThanOrEqual(163);
    expect(long).toMatch(/ word\.\.\.$/);
    expect(textOf('x'.repeat(400))).toHaveLength(163);
  });
});

describe('a deal', () => {
  const DEAL = { id: 'o-1', name: 'Project Heron' };
  /** Its next step waits for somebody to say whether there is a conflict. */
  const UNASKED = { ok: false, result: null };
  const deal = (over: Partial<WaitingDeal<typeof DEAL>> = {}): WaitingDeal<typeof DEAL> => ({
    id: DEAL.id,
    about: DEAL,
    rowVersion: 4,
    stage: 'Screening',
    stageEnteredOn: '2025-08-04',
    lead: ANA,
    answerBy: null,
    expectedClose: null,
    closeDate: null,
    parkedUntil: null,
    nextStep: null,
    conflict: null,
    committee: null,
    confirmedClose: null,
    ...over,
  });
  /** Each line as what it asks for, of whom and by when. */
  const asks = (over: Partial<WaitingDeal<typeof DEAL>>): unknown[] =>
    dealWork(deal(over), TODAY).map(({ step, with: { person, roles }, due }) => [
      step,
      person?.name ?? roles.join(' '),
      due,
    ]);

  it('asks its lead for what it is due first, with the next step in words', () => {
    const [line, ...more] = dealWork(
      deal({ answerBy: '2025-08-22', expectedClose: '2025-10-01', nextStep: 'Ask for the model' }),
      TODAY,
    );
    expect(more).toEqual([]);
    expect(line).toMatchObject({
      key: 'deal:o-1:next',
      kind: 'deal',
      step: 'answer_deal',
      id: DEAL.id,
      about: DEAL,
      with: { person: ANA, roles: ['deal_team'] },
      facts: { text: 'Ask for the model' },
      since: '2025-08-04',
      due: '2025-08-22',
      rowVersion: 4,
    });
    expect(asks({ expectedClose: '2025-10-01' })).toEqual([['close_deal', ANA.name, '2025-10-01']]);
    // A step in words has no day of its own, and a deal with neither asks for nothing.
    expect(asks({ nextStep: 'Ask for the model' })).toEqual([['take_next_step', ANA.name, null]]);
    expect(asks({})).toEqual([]);
    // Led by nobody the reader may see, it is the deal team's.
    expect(asks({ answerBy: '2025-08-22', lead: null })).toEqual([
      ['answer_deal', 'deal_team', '2025-08-22'],
    ]);
  });

  it('asks for nothing but a second look while it is set aside', () => {
    const aside = { parkedUntil: '2025-09-15', answerBy: '2025-08-22', nextStep: 'Call them' };
    expect(asks({ ...aside, stage: 'Diligence', conflict: UNASKED })).toEqual([
      ['look_again', ANA.name, '2025-09-15'],
    ]);
    expect(
      asks({
        ...aside,
        stage: 'IC',
        committee: { votes: null, decision: null },
      }),
    ).toEqual([['look_again', ANA.name, '2025-09-15']]);
  });

  it('asks the deal team once its lead cannot open it any more, and says who that was', () => {
    const lines = dealWork(deal({ answerBy: '2025-08-22', lead: { ...ANA, gone: true } }), TODAY);
    const seen = listFor(lines, ['deal_team'], BEN.id);
    expect(seen.lines).toMatchObject([
      { step: 'answer_deal', mine: 'role', with: { person: { ...ANA, gone: true } } },
    ]);
    expect(seen.counts).toMatchObject({ mine: 1, nobody: 0 });
    expect(listFor(lines, ['investor_relations'], BEN.id).counts).toMatchObject({ mine: 0 });
  });

  it('asks somebody other than its lead whether there is a conflict, where the next step waits for that', () => {
    const [line] = dealWork(
      deal({ stage: 'Diligence', conflict: UNASKED, answerBy: '2025-08-29' }),
      TODAY,
    ).filter(({ step }) => step === 'look_for_conflict');
    expect(line).toMatchObject({
      key: 'deal:o-1:conflict',
      with: { person: null, roles: ['approver'] },
      bars: [ANA.id],
      due: '2025-08-29',
    });
    expect(listFor([line!], ['approver']).lines[0]).toMatchObject({ mine: null, barred: true });
    expect(listFor([line!], ['approver'], 'ben').lines[0]).toMatchObject({
      mine: 'role',
      barred: false,
    });
    expect(asks({ stage: 'Diligence', conflict: { ok: true, result: 'none' } })).toEqual([]);
    expect(asks({ stage: 'Prescreen' })).toEqual([]);
  });

  it('asks nobody for the next step while a conflict holds it, and still asks to pass what was declined', () => {
    const steps: Partial<WaitingDeal<typeof DEAL>>[] = [
      { stage: 'IC', committee: { votes: null, decision: 'approved' } },
      { stage: 'Approved' },
      { stage: 'Closing', confirmedClose: '2025-09-29' },
    ];
    for (const step of steps) {
      const stepsOf = (conflict: WaitingDeal<typeof DEAL>['conflict']): unknown[] =>
        dealWork(deal({ ...step, conflict }), TODAY).map((line) => line.step);
      expect(stepsOf({ ok: true, result: null }), step.stage).toEqual(['move_deal']);
      expect(stepsOf(UNASKED), step.stage).toEqual(['look_for_conflict']);
      expect(stepsOf({ ok: false, result: 'not_cleared' }), step.stage).toEqual([]);
    }
    expect(
      asks({
        stage: 'IC',
        committee: { votes: null, decision: 'declined' },
        conflict: { ok: false, result: 'not_cleared' },
      }),
    ).toEqual([['move_deal', 'deal_team approver', null]]);
  });

  describe('at the committee', () => {
    const at = (committee: WaitingDeal<typeof DEAL>['committee']) => ({
      stage: 'IC' as const,
      answerBy: '2025-08-29',
      nextStep: null,
      committee,
    });
    const asked = (committee: WaitingDeal<typeof DEAL>['committee']) =>
      asks(at(committee)).slice(1);

    it('waits for one recorded decision where no committee votes', () => {
      expect(asked({ votes: null, decision: null })).toEqual([
        ['record_decision', 'approver', '2025-08-29'],
      ]);
    });

    it('waits for each member who has not voted, and for the decision once the votes carry one or everybody has voted', () => {
      const votes = { waiting: [ANA, BEN], carries: false };
      const lines = dealWork(deal(at({ votes, decision: null })), TODAY);
      expect(lines.map(({ key, step }) => [key, step])).toEqual([
        ['deal:o-1:next', 'answer_deal'],
        ['deal:o-1:vote:ana', 'cast_vote'],
        ['deal:o-1:vote:ben', 'cast_vote'],
      ]);
      expect(listFor(lines, ['viewer'], 'ben').lines.filter((l) => l.mine !== null)).toMatchObject([
        { key: 'deal:o-1:vote:ben', mine: 'owner' },
      ]);
      // Enough are for it already, and one may still vote.
      expect(asked({ votes: { waiting: [BEN], carries: true }, decision: null })).toEqual([
        ['cast_vote', BEN.name, '2025-08-29'],
        ['record_decision', 'approver', '2025-08-29'],
      ]);
      // Everybody voted and it is a tie: an approver defers it, or somebody votes again.
      expect(asked({ votes: { waiting: [], carries: false }, decision: null })).toEqual([
        ['record_decision', 'approver', '2025-08-29'],
      ]);
    });

    it('waits for no member who cannot open the deal, and then for an approver to say what comes of it', () => {
      const left = { ...BEN, gone: true };
      expect(asked({ votes: { waiting: [ANA, left], carries: false }, decision: null })).toEqual([
        ['cast_vote', ANA.name, '2025-08-29'],
      ]);
      expect(asked({ votes: { waiting: [left], carries: false }, decision: null })).toEqual([
        ['record_decision', 'approver', '2025-08-29'],
      ]);
    });

    it('is moved on by whom the table names, once the committee has said yes or no', () => {
      const decided = (decision: 'approved' | 'declined') =>
        dealWork(deal(at({ votes: { waiting: [BEN], carries: true }, decision })), TODAY).slice(1);
      expect(decided('approved')).toMatchObject([
        {
          key: 'deal:o-1:move',
          step: 'move_deal',
          with: { person: null, roles: ['approver'] },
          facts: { code: 'approved' },
        },
      ]);
      expect(decided('declined')).toMatchObject([
        {
          step: 'move_deal',
          with: { roles: ['deal_team', 'approver'] },
          facts: { code: 'declined' },
        },
      ]);
    });
  });

  it('waits for its closing to be opened, and to be closed once operations have confirmed it', () => {
    // The sponsor has our answer: its day asks for nothing more, and the close is the closing's.
    expect(
      asks({ stage: 'Approved', answerBy: '2025-08-01', expectedClose: '2025-09-30' }),
    ).toEqual([['move_deal', 'deal_team operations', '2025-09-30']]);
    expect(asks({ stage: 'Closing', expectedClose: '2025-09-30' })).toEqual([]);
    expect(asks({ stage: 'Closing', closeDate: '2025-09-29' })).toEqual([]);
    expect(asks({ stage: 'Closing', confirmedClose: '2025-09-29' })).toEqual([
      ['move_deal', 'operations', '2025-09-29'],
    ]);
  });

  it('asks for nothing once it is over', () => {
    const everything = {
      answerBy: '2025-08-22',
      expectedClose: '2025-08-22',
      parkedUntil: '2025-09-01',
      nextStep: 'Ask for the model',
      conflict: UNASKED,
      confirmedClose: '2025-08-22',
      committee: { votes: null, decision: null },
    };
    expect(asks({ ...everything, stage: 'Closed' })).toEqual([]);
    expect(asks({ ...everything, stage: 'Passed' })).toEqual([]);
  });

  it('waits for the shares between our vehicles to be approved, never by who sent them', () => {
    const work = splitWork({
      id: 'p-1',
      about: DEAL,
      state: 'Sent',
      amount: '12500000',
      currency: 'USD',
      preparedBy: BEN.id,
      answerBy: '2025-08-29',
      since: '2025-08-19',
    });
    expect(work).toMatchObject({
      key: 'deal:p-1:split',
      step: 'approve_split',
      with: { roles: ['approver'] },
      bars: [BEN.id],
      facts: { amount: '12500000', currency: 'USD' },
      due: '2025-08-29',
    });
  });

  it('waits for the outcome of a background check, recorded by somebody other than who asked for it', () => {
    const check = {
      id: 'g-2',
      about: DEAL,
      dealStage: 'Diligence',
      state: 'Open' as const,
      title: 'Background check of the sponsor',
      requestedBy: ANA.id,
      answerBy: '2025-08-29',
      since: '2025-08-19',
    };
    const work = checkWork(check);
    expect(work).toMatchObject({
      key: 'diligence:g-2',
      step: 'record_check',
      with: { person: null, roles: ['deal_team', 'approver'] },
      bars: [ANA.id],
      facts: { text: 'Background check of the sponsor' },
      due: '2025-08-29',
    });
    expect(listFor([work], ['deal_team']).lines[0]).toMatchObject({ mine: null, barred: true });
    // Recorded as not accepted, its task stays open and nobody can do it: the deal's page says so.
    expect(checkWork({ ...check, state: 'Recorded' })).toBeNull();
    expect(checkWork({ ...check, dealStage: 'Passed' })).toBeNull();
  });

  it('is asked of whoever holds a role of the table, at every live stage', () => {
    for (const conflict of [null, UNASKED])
      for (const stage of dealStageMachine.states)
        for (const line of dealWork(
          deal({
            stage,
            answerBy: TODAY,
            nextStep: 'Call them',
            conflict,
            confirmedClose: TODAY,
            committee: stage === 'IC' ? { votes: null, decision: null } : null,
          }),
          TODAY,
        ))
          expect(line.with.roles.length, `${stage}: ${line.key}`).toBeGreaterThan(0);
  });
});

describe('the list', () => {
  const many: Item[] = [
    noticeWork(notice('Extracted', { id: 'late', dueDate: '2025-08-01' }), DESK),
    noticeWork(notice('Extracted', { id: 'soon', dueDate: '2025-08-22' }), DESK),
    noticeWork(notice('Extracted', { id: 'far', dueDate: '2025-10-01' }), DESK),
    noticeWork(notice('Extracted', { id: 'today', dueDate: TODAY }), DESK),
    valuationWork(valuation(), 75),
    exceptionWork({
      id: 'old',
      about: null,
      ruleId: 'LAYOUT-05',
      fileName: null,
      state: 'open',
      since: '2025-06-01',
      rowVersion: 1,
    }),
    exceptionWork({
      id: 'new',
      about: null,
      ruleId: 'LAYOUT-05',
      fileName: null,
      state: 'open',
      since: '2025-08-01',
      rowVersion: 1,
    }),
  ].filter((item) => item !== null);

  it('comes in its groups, the earliest day first, and without a day the longest wait first', () => {
    const { lines } = listFor(many, ['operations']);
    expect(lines.map((l) => [l.when, l.key])).toEqual([
      ['overdue', 'notice:late'],
      ['this_week', 'notice:today'],
      ['this_week', 'notice:soon'],
      ['no_date', 'exception:old'],
      ['no_date', 'exception:new'],
      ['later', 'valuation:v-1'],
      ['later', 'notice:far'],
    ]);
    // The order the records are read in changes nothing.
    expect(listFor(many.toReversed(), ['operations']).lines).toEqual(lines);
  });

  it('counts what is mine, everyone’s and by kind', () => {
    const list = listFor(many, ['operations']);
    expect(list.counts).toEqual({ mine: 6, everyone: 7, secondPerson: 0, nobody: 0 });
    expect(list.kinds).toEqual([
      { kind: 'notice', mine: 4, everyone: 4, nobody: 0 },
      { kind: 'valuation', mine: 0, everyone: 1, nobody: 0 },
      { kind: 'exception', mine: 2, everyone: 2, nobody: 0 },
    ]);
    expect(listFor(many, ['viewer']).counts.mine).toBe(0);
  });

  it('shows the lines asked for, and says how many it leaves out', () => {
    const list = listFor(many, ['operations']);
    const keys = (asked: Parameters<typeof workShown>[1], most = 100) => {
      const { lines, more } = workShown(list, asked, most);
      return [lines.map((l) => l.key), more];
    };
    expect(keys({ who: 'mine', kind: 'exception' })).toEqual([
      ['exception:old', 'exception:new'],
      0,
    ]);
    expect(keys({ who: 'mine', kind: 'valuation' })).toEqual([[], 0]);
    expect(keys({ who: 'everyone', kind: 'valuation' })).toEqual([['valuation:v-1'], 0]);
    expect(keys({ who: 'everyone' }, 2)).toEqual([['notice:late', 'notice:today'], 5]);
  });

  it('never holds one record twice', () => {
    const [first] = many;
    expect(() => listFor([first!, first!], ['operations'])).toThrow(/notice:late/);
  });

  it('names a step wherever a person has one, in every state of every table', () => {
    const at = { id: 'r', about: COMPANY, since: null, rowVersion: 1 };
    const money = { currency: 'USD', quarterEnd: '2025-06-30', version: 1 };
    const everyState: (Item | null)[] = [
      ...capitalNoticeMachine.states.flatMap((state) =>
        ['to_confirm', null].flatMap((payment) =>
          [DESK, PRIVATE_DESK].map((desk) => noticeWork(notice(state, { payment }), desk)),
        ),
      ),
      ...valuationMachine.states.map((state) => valuationWork(valuation({ state }), 75)),
      ...valuationSuggestionMachine.states.map((state) =>
        suggestionWork({ ...at, ...money, state, value: '1' }),
      ),
      fileWork(
        { ...at, fileName: 'f', source: 'book', rows: { toAdd: 1, forApprover: 0, toSettle: 1 } },
        ['operations'],
      ),
      ...exceptionMachine.states.map((state) =>
        exceptionWork({ ...at, state, ruleId: 'A', fileName: null }),
      ),
      ...dealChangeRequestMachine.states.map((state) =>
        changeRequestWork({
          ...at,
          state,
          changeType: 'change_type.other',
          summary: 's',
          owner: null,
          effectiveDate: '2025-08-05',
        }),
      ),
      ...reportingPackageMachine.states.map((state) =>
        packageWork(
          {
            ...at,
            state,
            periodEnd: '2025-06-30',
            version: 1,
            failed: 0,
            preparers: [],
            submittedBy: null,
          },
          REPORT_DAYS,
        ),
      ),
    ];
    expect(everyState.length).toBeGreaterThan(50);
    for (const item of everyState)
      if (item !== null)
        expect([item.key, item.step === 'wait']).toEqual([item.key, item.with.roles.length === 0]);
  });

  it('knows its own words', () => {
    expect(new Set(WORK_KINDS).size).toBe(WORK_KINDS.length);
    expect(new Set(WORK_STEPS).size).toBe(WORK_STEPS.length);
    expect(WORK_GROUPS).toEqual(['overdue', 'this_week', 'no_date', 'later']);
    // A value is due 75 days after June 30, which is a Saturday: the week it falls in counts.
    expect(workGroup(addDays('2025-06-30', 75), '2025-09-12')).toBe('this_week');
  });
});
