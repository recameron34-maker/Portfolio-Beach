import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookValues, CapitalNoticeDetail, NoticePayment, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import {
  NOTICE_ID,
  noticeDetailFixture,
  settledDetailFixture,
} from '../../test/fixtures-capital.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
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
const payment = (over: Partial<NoticePayment> = {}): NoticePayment => ({
  date: '2025-03-24',
  daysFromDue: -1,
  cashFlows: [{ id: FLOW, flowType: 'flow_type.contribution', amount: '-1800000.00' }],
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
  await waitFor(() => expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(2));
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
