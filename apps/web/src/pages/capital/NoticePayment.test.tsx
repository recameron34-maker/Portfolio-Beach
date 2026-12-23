import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from '@fluentui/react-components';
import type {
  BookRecord,
  BookValues,
  CapitalNoticeDetail,
  OfferedPayment,
  OtherAmount,
  Principal,
} from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import {
  NOTICE_ID,
  noticeDetailFixture,
  settledDetailFixture,
} from '../../test/fixtures-capital.js';
import { sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { CapitalNoticePage } from './NoticeDetail.js';

const ID = NOTICE_ID.reviewed;
const PATH = `/api/v1/capital-notices/${ID}`;
const FLOW = '00000000-0000-4000-8000-000000000731';
const FEE = '00000000-0000-4000-8000-000000000732';
const LATER = '00000000-0000-4000-8000-000000000733';

const params = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: params.id }),
}));

/** A capital call of an investment that was due long ago, with nothing on record of its payment. */
const open = (over: Partial<CapitalNoticeDetail> = {}): CapitalNoticeDetail =>
  noticeDetailFixture({
    id: ID,
    state: 'Reviewed',
    issueDate: '2025-03-10',
    dueDate: '2025-03-25',
    daysToDue: -97,
    amount: '1800000.00',
    split: {},
    wireChangeHold: null,
    notes: [],
    ticket: null,
    activeWireInstruction: null,
    alerts: [],
    ...over,
  });
type Flow = CapitalNoticeDetail['cashFlows'][number];
const flow = (over: Partial<Flow> = {}): Flow => ({
  id: FLOW,
  date: '2025-03-24',
  flowType: 'flow_type.contribution',
  amount: '-1800000.00',
  status: 'record_status.approved',
  ...over,
});
const settled = (over: Partial<CapitalNoticeDetail> = {}): CapitalNoticeDetail =>
  open({ state: 'Reconciled', settledAmount: '1800000.00', cashFlows: [flow()], ...over });
const payment = (over: Partial<OfferedPayment> = {}): OfferedPayment => ({
  date: '2025-03-24',
  daysFromDue: -1,
  cashFlows: [{ id: FLOW, flowType: 'flow_type.contribution', amount: '-1800000.00' }],
  cameBackOn: null,
  ...over,
});
/** The payment as the bank passed it on: short by its fee. */
const short = (over: Partial<OtherAmount> = {}): OtherAmount => ({
  date: '2025-03-24',
  daysFromDue: -1,
  cashFlows: [{ id: FLOW, flowType: 'flow_type.contribution', amount: '-1799975.00' }],
  difference: '-25.00',
  ...over,
});

let api: BookApi;
let others: Record<string, unknown>;

async function show(
  detail: CapitalNoticeDetail,
  roles: Principal['roles'] = ['operations'],
): Promise<HTMLElement> {
  others[PATH] = detail;
  others[`${PATH}/commands`] = { ...detail, state: 'Reconciled' };
  api.signIn(roles);
  renderWithQuery(<CapitalNoticePage />);
  const block = await screen.findByTestId('notice-workflow');
  // Who is signed in is asked for beside the notice: the commands follow once it is known.
  await waitFor(() => expect(sentRequests().map(([path]) => path)).toContain('/api/v1/auth/me'));
  await new Promise((done) => setTimeout(done, 0));
  return block;
}
const buttons = (block: HTMLElement): (string | null)[] =>
  within(block)
    .queryAllByRole('button')
    .map((button) => button.textContent);
const sentCommand = (): unknown => sentPosts().find(([path]) => path === `${PATH}/commands`)?.[1];
const entry = (): { kind: string; values: BookValues } | undefined =>
  sentPosts().find(([path]) => path === '/api/v1/book/entries')?.[1] as never;

beforeEach(() => {
  setCredential('ops.one');
  params.id = ID;
  others = {};
  api = mockBookApi({ others });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('a notice that the payment on record settled', () => {
  it('says in one line how it was paid, with the way to the payment', async () => {
    const block = await show(settled());
    expect(screen.getByTestId('notice-paid')).toHaveTextContent(
      /^Paid: the contribution of \$1,800,000 on Mar 24, 2025 is on record\.$/,
    );
    expect(
      within(block).getByRole('link', { name: 'the contribution of $1,800,000 on Mar 24, 2025' }),
    ).toHaveAttribute('href', `/portfolio/${settled().positionId ?? ''}`);
    // The line is the end of it: nothing is due, nothing is left to do, and no payment is asked for.
    expect(screen.queryByText(/last step/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record the payment' })).toBeNull();
    expect(screen.queryByText(/Overdue/)).toBeNull();
  });

  it('leads to the commitments where the commitment has no position of its own', async () => {
    await show({ ...settledDetailFixture(), id: ID, ticket: null });
    expect(
      screen.getByRole('link', { name: 'the recallable of $1,000,000 on Jan 15, 2025' }),
    ).toHaveAttribute('href', '/capital-activity/commitments');
  });

  it('claims no step it is not known to have taken, and no ticket', async () => {
    await show(settled());
    const strip = within(screen.getByRole('list', { name: 'Notice progress' }));
    expect(strip.getAllByRole('listitem').map((step) => step.textContent)).toEqual([
      expect.stringMatching(/^Received.*Done$/),
      'ReconciledCurrent',
    ]);
    expect(screen.getByTestId('ticket-panel')).toHaveTextContent(
      "No trade ticket. None was needed: the notice's payment is on record.",
    );
    expect(screen.getByRole('table', { name: 'Cash flows' })).toBeInTheDocument();
  });

  it('raises no alarm over a wire instruction, since none was needed', async () => {
    const wireChangeHold = { until: '2025-07-10', holdDays: 10 };
    await show(settled({ alerts: ['unverified_instruction'], wireChangeHold }));
    expect(screen.queryByTestId('wire-hold')).toBeNull();
    expect(screen.getByTestId('notice-alerts')).toHaveTextContent('No alerts on this notice.');
    expect(screen.getByTestId('notice-wire')).toHaveTextContent(
      "No Verified instruction on file. None was needed: the notice's payment is on record.",
    );
  });

  it('says from which day a payment dated ahead counts', async () => {
    await show(settled({ settledAmount: null, cashFlows: [flow({ date: '2025-07-02' })] }));
    const tile = screen.getByRole('group', { name: 'Settled' });
    expect(tile).toHaveTextContent('Settled-Counts from Jul 2, 2025');
  });

  it('opens again when it was not its payment, with the reason', async () => {
    const block = await show(settled());
    expect(buttons(block)).toEqual(['Not its payment']);
    await userEvent.click(within(block).getByRole('button', { name: 'Not its payment' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'Capital call for Silverline Staffing Holdings. The notice opens again, and the cash flow stays on record.',
    );
    others[`${PATH}/commands`] = open({ state: 'Extracted' });
    others[PATH] = open({ state: 'Extracted', payments: [payment()] });
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'It paid the March call.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Not its payment' }));
    expect(await screen.findByTestId('notice-payments')).toBeInTheDocument();
    expect(sentCommand()).toEqual({ command: 'reopen', reason: 'It paid the March call.' });
    expect(screen.getByTestId('notice-action-status')).toHaveTextContent(
      'Capital call for Silverline Staffing Holdings is now Extracted (audited)',
    );
  });

  it('is a line and no more to whoever may not say so', async () => {
    const block = await show(settled(), ['deal_team', 'approver']);
    expect(screen.getByTestId('notice-paid')).toBeInTheDocument();
    expect(buttons(block)).toEqual([]);
  });

  it('is told from one that was funded through its trade ticket, which stays as it is', async () => {
    const block = await show({ ...settledDetailFixture(), id: ID });
    expect(block).toHaveTextContent('Reconciled is the last step; nothing further to do.');
    expect(screen.queryByTestId('notice-paid')).toBeNull();
    expect(buttons(block)).toEqual([]);
    expect(
      within(screen.getByRole('list', { name: 'Notice progress' })).getAllByRole('listitem'),
    ).toHaveLength(7);
  });
});

describe('payments on record that may be its own', () => {
  it('offers the one there is, and settles the notice by it', async () => {
    const both = payment({
      cashFlows: [
        { id: FLOW, flowType: 'flow_type.contribution', amount: '-1500000.00' },
        { id: FEE, flowType: 'flow_type.fee', amount: '-300000.00' },
      ],
    });
    const block = await show(open({ payments: [both] }));
    const offer = screen.getByTestId('notice-payments');
    expect(offer).toHaveTextContent(
      'This payment of the whole amount is on record. Is it the payment of this notice?',
    );
    expect(within(offer).getByRole('listitem')).toHaveTextContent(
      'Contribution of $1,500,000 and fee of $300,000 on Mar 24, 2025, 1 day before the due date',
    );
    // Before anything else is done with the notice; what is on record is not recorded again first.
    expect(buttons(block)).toEqual(['This is the payment', 'Draft ticket', 'Record the payment']);
    expect(screen.queryByTestId('paid-already')).toBeNull();
    expect(screen.getByRole('group', { name: 'Settled' })).toHaveTextContent('Payment to confirm');
    others[PATH] = settled();
    await userEvent.click(within(offer).getByRole('button', { name: /^This is the payment, / }));
    expect(await screen.findByTestId('notice-paid')).toBeInTheDocument();
    expect(sentCommand()).toEqual({ command: 'settle', cashFlowIds: [FLOW, FEE] });
    // Its button went with it: focus is on what was done.
    await waitFor(() => expect(screen.getByTestId('notice-action-status')).toHaveFocus());
    expect(screen.getByTestId('notice-action-status')).toHaveTextContent(
      'Capital call for Silverline Staffing Holdings is now Reconciled (audited)',
    );
  });

  it('offers each of several by its own words', async () => {
    const later = payment({
      date: '2025-04-02',
      daysFromDue: 8,
      cashFlows: [{ id: LATER, flowType: 'flow_type.contribution', amount: '-1800000.00' }],
    });
    await show(open({ payments: [payment(), later] }));
    const offer = within(screen.getByTestId('notice-payments'));
    expect(screen.getByTestId('notice-payments')).toHaveTextContent(
      'These payments of the whole amount are on record. Which of them is the payment of this notice?',
    );
    await userEvent.click(
      offer.getByRole('button', {
        name: 'This is the payment, Contribution of $1,800,000 on Apr 2, 2025, 8 days after the due date',
      }),
    );
    await waitFor(() => expect(sentCommand()).toEqual({ command: 'settle', cashFlowIds: [LATER] }));
  });

  it('shows them to a reader who may not say so, and who can', async () => {
    const block = await show(open({ payments: [payment()] }), ['viewer']);
    const offer = screen.getByTestId('notice-payments');
    expect(within(offer).queryByRole('button')).toBeNull();
    expect(offer).toHaveTextContent(
      'Is it the payment of this notice? Someone in operations can confirm it.',
    );
    expect(buttons(block)).toEqual(['Draft ticket']);
  });

  it('says of one that it came back, before anyone takes it for the payment', async () => {
    await show(open({ payments: [payment({ cameBackOn: '2025-03-27' })] }));
    expect(within(screen.getByTestId('notice-payments')).getByRole('listitem')).toHaveTextContent(
      'Contribution of $1,800,000 on Mar 24, 2025, 1 day before the due date; the same amount came back on Mar 27, 2025',
    );
  });

  it.each([
    ['leads with the only payment there is', null, true],
    ['does not lead with one that came back', '2025-03-27', false],
  ])('%s', async (_, cameBackOn, leads) => {
    await show(open({ payments: [payment({ cameBackOn })] }));
    // Fluent's classes are hashed: what the page leads with looks as a primary button does.
    renderWithQuery(
      <Button size="small" appearance="primary">
        Reference
      </Button>,
    );
    const looks = (name: RegExp): string => screen.getByRole('button', { name }).className;
    expect(looks(/^This is the payment, /) === looks(/^Reference$/)).toBe(leads);
  });

  it('says what stood in the way when the answer is refused', async () => {
    const block = await show(open({ payments: [payment()] }));
    api.once(/\/commands$/, () => ({
      status: 409,
      body: {
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        detail: 'This payment settles another notice by now.',
        request_id: 'test',
      },
    }));
    await userEvent.click(within(block).getByRole('button', { name: /^This is the payment/ }));
    await waitFor(() =>
      expect(screen.getByTestId('notice-action-status')).toHaveTextContent(
        /^This is the payment: .*This payment settles another notice by now\./,
      ),
    );
  });
});

describe('a payment on record in another amount', () => {
  const field = (form: HTMLElement, label: string): HTMLElement =>
    within(form).getByLabelText(new RegExp(`^${label}\\*?$`), { selector: 'input, button' });

  it('says by how much, and how it is put right, before the payment is recorded once more', async () => {
    const block = await show(open({ otherAmounts: [short()] }));
    const beside = screen.getByTestId('notice-other-amounts');
    expect(beside).toHaveTextContent(/^This payment of another amount is on record\./);
    expect(within(beside).getByRole('listitem')).toHaveTextContent(
      'Contribution of $1,799,975 on Mar 24, 2025, 1 day before the due date: $25 less than the notice',
    );
    expect(beside).toHaveTextContent(
      /If it is the payment of this notice, put its amount right or record what is missing: once the whole amount is on record, this notice counts as paid\.$/,
    );
    // It is due, and still nothing asks for the whole amount to be put on record beside it.
    expect(buttons(block)).toEqual([
      'Edit',
      'Record the missing $25',
      'Draft ticket',
      'Record the payment',
    ]);
    expect(screen.queryByTestId('paid-already')).toBeNull();
    expect(screen.getByRole('group', { name: 'Settled' })).toHaveTextContent(
      'Another amount on record',
    );
  });

  it('records what is missing on the day of the payment, and asks what it was', async () => {
    const block = await show(open({ otherAmounts: [short()] }));
    await userEvent.click(within(block).getByRole('button', { name: 'Record the missing $25' }));
    const form = await screen.findByRole('dialog');
    expect(form).toHaveTextContent('$25 of $1,800,000 is not on record.');
    expect(field(form, 'Date')).toHaveValue('2025-03-24');
    expect(field(form, 'Amount')).toHaveValue('25');
    // Nobody but the person knows what it was.
    expect(field(form, 'Type')).not.toHaveTextContent('Expense');
    await userEvent.click(field(form, 'Type'));
    await userEvent.click(await screen.findByRole('option', { name: 'Expense' }));
    others[PATH] = settled({
      cashFlows: [
        flow({ amount: '-1799975.00' }),
        flow({ id: FEE, flowType: 'flow_type.expense', amount: '-25.00' }),
      ],
    });
    await userEvent.click(within(form).getByRole('button', { name: 'Record what is missing' }));
    expect(await screen.findByTestId('notice-paid')).toHaveTextContent(
      'Paid: the contribution of $1,799,975 and the expense of $25 on Mar 24, 2025 are on record.',
    );
    expect(entry()).toEqual({
      kind: 'cash_flow',
      values: {
        investmentNumber: 'INV-0004',
        flowType: 'flow_type.expense',
        amount: '25',
        date: '2025-03-24',
        currency: 'USD',
      },
    });
    expect(screen.queryByTestId('notice-other-amounts')).toBeNull();
  });

  it('opens the payment itself to put its amount right', async () => {
    const record: BookRecord = {
      id: FLOW,
      title: 'Silverline Staffing Holdings',
      values: {
        investmentNumber: 'INV-0004',
        flowType: 'flow_type.contribution',
        amount: '1799975.00',
        date: '2025-03-24',
        currency: 'USD',
      },
      source: null,
      updatedAt: null,
    };
    others['/api/v1/book/records/cash_flow'] = {
      kind: 'cash_flow',
      items: [record],
      nextCursor: null,
    };
    const block = await show(open({ otherAmounts: [short()] }));
    await userEvent.click(within(block).getByRole('button', { name: /^Edit/ }));
    const form = await screen.findByRole('dialog');
    expect(field(form, 'Amount')).toHaveValue('1,799,975');
    const [asked] = sentRequests().find(([path]) => path.includes('/book/records')) ?? [];
    expect(asked).toContain('INV-0004');
  });

  it.each([
    ['call', 'contribution', '-1800025.00', '25.00', 'more', 'put its amount right'],
    [
      'distribution',
      'distribution',
      '1799975.00',
      '-25.00',
      'less',
      'put its amount right and record what a bank kept as an expense',
    ],
  ])(
    'has nothing missing to record of a %s that was paid as %s of %s',
    async (kind, type, amount, difference, than, how) => {
      const other = short({
        cashFlows: [{ id: FLOW, flowType: `flow_type.${type}`, amount }],
        difference,
      });
      const noticeType = kind === 'call' ? 'notice_type.capital_call' : 'notice_type.distribution';
      const block = await show(open({ noticeType, otherAmounts: [other] }));
      expect(screen.getByTestId('notice-other-amounts')).toHaveTextContent(
        `: $25 ${than} than the noticeEditIf it is the payment of this notice, ${how}: once`,
      );
      expect(buttons(block)).toEqual(['Edit', 'Draft ticket', 'Record the payment']);
    },
  );

  it('lists several, each with what is missing', async () => {
    const parts = short({
      date: '2025-04-02',
      daysFromDue: 8,
      cashFlows: [
        { id: LATER, flowType: 'flow_type.contribution', amount: '-1500000.00' },
        { id: FEE, flowType: 'flow_type.fee', amount: '-250000.00' },
      ],
      difference: '-50000.00',
    });
    const block = await show(open({ otherAmounts: [short(), parts] }));
    const beside = screen.getByTestId('notice-other-amounts');
    expect(beside).toHaveTextContent(/^These payments of other amounts are on record\./);
    expect(beside).toHaveTextContent(/If one of them is the payment of this notice, /);
    // Of a payment in parts nobody has said which part is wrong: there is no one record to open.
    expect(buttons(block).slice(0, 3)).toEqual([
      'Edit',
      'Record the missing $25',
      'Record the missing $50,000',
    ]);
  });

  it('says of each Edit which payment it opens', async () => {
    const over = short({
      date: '2025-04-02',
      daysFromDue: 8,
      cashFlows: [{ id: LATER, flowType: 'flow_type.contribution', amount: '-1800025.00' }],
      difference: '25.00',
    });
    const block = await show(open({ otherAmounts: [short(), over] }));
    const edits = within(block).getAllByRole('button', { name: /^Edit/ });
    expect(edits.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Edit the contribution of $1,799,975 on Mar 24, 2025',
      'Edit the contribution of $1,800,025 on Apr 2, 2025',
    ]);
  });

  it('is a fact and no more to whoever keeps no records', async () => {
    const block = await show(open({ otherAmounts: [short()] }), ['viewer']);
    expect(screen.getByTestId('notice-other-amounts')).toHaveTextContent(
      /^This payment of another amount is on record\..*: \$25 less than the notice$/,
    );
    expect(buttons(block)).toEqual(['Draft ticket']);
  });

  it('stands below a payment of the whole amount, where there is one', async () => {
    const later = payment({
      date: '2025-04-02',
      daysFromDue: 8,
      cashFlows: [{ id: LATER, flowType: 'flow_type.contribution', amount: '-1800000.00' }],
    });
    const block = await show(open({ payments: [later], otherAmounts: [short()] }));
    expect(buttons(block)).toEqual([
      'This is the payment',
      'Edit',
      'Record the missing $25',
      'Draft ticket',
      'Record the payment',
    ]);
    expect(screen.getByRole('group', { name: 'Settled' })).toHaveTextContent('Payment to confirm');
  });
});

describe('a notice with no payment on record', () => {
  it('asks for its payment first when it is due, and says that this settles it', async () => {
    const block = await show(open());
    expect(buttons(block)).toEqual(['Record the payment', 'Draft ticket']);
    expect(screen.getByTestId('paid-already')).toHaveTextContent(
      'Paid already? Record the payment, or add the file it is in: once the whole amount is on record, this notice counts as paid.',
    );
    expect(screen.getByRole('link', { name: 'add the file it is in' })).toHaveAttribute(
      'href',
      '/data/add',
    );
    expect(screen.getByRole('group', { name: 'Settled' })).toHaveTextContent(
      'No approved cash flow yet',
    );
  });

  it('does not call a due date that has passed one that is near', async () => {
    await show(open({ alerts: ['due_within_two_business_days'] }));
    expect(screen.getByTestId('notice-alerts')).toHaveTextContent(
      /^Past dueThe due date has passed\.$/,
    );
  });

  it('takes its next step first while it is not due', async () => {
    const block = await show(open({ dueDate: '2025-07-12', daysToDue: 12 }));
    expect(buttons(block)).toEqual(['Draft ticket', 'Record the payment']);
    expect(screen.queryByTestId('paid-already')).toBeNull();
  });

  it('names no file to whoever takes none in', async () => {
    const block = await show(open(), ['deal_team']);
    expect(buttons(block)).toEqual(['Record the payment', 'Draft ticket']);
    expect(screen.getByTestId('paid-already')).toHaveTextContent(
      /^Paid already\? Record the payment: once the whole amount is on record, /,
    );
    expect(screen.queryByRole('link', { name: 'add the file it is in' })).toBeNull();
  });

  it.each([['viewer' as const], ['auditor' as const]])(
    'asks nothing of a role that enters no records: %s',
    async (role) => {
      const block = await show(open(), [role]);
      expect(buttons(block)).toEqual(['Draft ticket']);
      expect(screen.queryByTestId('paid-already')).toBeNull();
    },
  );

  it('is not paid past a ticket that was approved', async () => {
    const block = await show(open({ state: 'TicketApproved' }));
    expect(buttons(block)).toEqual(['Wire changed', 'Confirm funding']);
  });

  it('records it with what the notice says, and is settled by it', async () => {
    const block = await show(open());
    await userEvent.click(within(block).getByRole('button', { name: 'Record the payment' }));
    const form = await screen.findByRole('dialog');
    expect(within(form).getByRole('heading', { level: 2 })).toHaveTextContent('Record the payment');
    expect(form).toHaveTextContent(
      'Capital call for Silverline Staffing Holdings: $1,800,000, due Mar 25, 2025.',
    );
    const field = (label: string): HTMLElement =>
      within(form).getByLabelText(new RegExp(`^${label}\\*?$`), { selector: 'input, button' });
    expect(field('Date')).toHaveValue('2025-03-25');
    expect(field('Amount')).toHaveValue('1,800,000');
    expect(field('Type')).toHaveTextContent('Contribution');
    for (const label of ['Investment number', 'Company', 'Sponsor fund', 'Vehicle', 'Client'])
      expect(within(form).queryByLabelText(label)).toBeNull();
    // The API settles the notice as the payment goes on record; the page reads it again.
    others[PATH] = settled({ cashFlows: [flow({ date: '2025-03-25' })] });
    await userEvent.click(within(form).getByRole('button', { name: 'Record the payment' }));
    expect(await screen.findByTestId('notice-paid')).toHaveTextContent('on Mar 25, 2025');
    expect(entry()).toEqual({
      kind: 'cash_flow',
      values: {
        investmentNumber: 'INV-0004',
        flowType: 'flow_type.contribution',
        amount: '1800000',
        date: '2025-03-25',
        currency: 'USD',
      },
    });
    expect(sentCommand()).toBeUndefined();
    expect(screen.getByTestId('notice-action-status')).toHaveTextContent(/^Cash flow added: /);
    // The form and the button it opened from are gone: focus is on what was done.
    await waitFor(() => expect(screen.getByTestId('notice-action-status')).toHaveFocus());
  });
});
