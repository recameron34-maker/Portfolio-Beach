import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CapitalNoticeDetail, Principal } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import { NOTICE_ID, noticeDetailFixture } from '../../test/fixtures-capital.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { CapitalNoticePage } from './NoticeDetail.js';

// The private portal keeps no bank details and releases no money (decision 0041, D11): a notice
// there is received, reviewed and paid, and nothing on its page is about a ticket or a wire.
vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
const params = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: params.id }),
}));

const ID = NOTICE_ID.extracted;
const PATH = `/api/v1/capital-notices/${ID}`;
/** The seats of the private portal: an editor, a reviewer and a reader. */
const EDITOR: Principal['roles'] = ['operations', 'deal_team', 'investor_relations'];
const REVIEWER: Principal['roles'] = ['deal_team', 'approver'];

async function show(
  over: Partial<CapitalNoticeDetail>,
  roles: Principal['roles'] = EDITOR,
): Promise<HTMLElement> {
  params.id = ID;
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(roles)),
    [PATH]: ok(
      // As the API answers there: no register, so no instruction is ever verified.
      noticeDetailFixture({
        wireChangeHold: null,
        ticket: null,
        activeWireInstruction: null,
        alerts: ['unverified_instruction'],
        notes: ['No cash flow has been recorded for this notice.'],
        ...over,
      }),
    ),
    [`${PATH}/commands`]: ok(noticeDetailFixture({ state: 'Reviewed' })),
  });
  renderWithQuery(<CapitalNoticePage />);
  const block = await screen.findByTestId('notice-workflow');
  await new Promise((done) => setTimeout(done, 0));
  return block;
}
const buttons = (block: HTMLElement): (string | null)[] =>
  within(block)
    .queryAllByRole('button')
    .map((button) => button.textContent);
const steps = (): (string | null)[] =>
  within(screen.getByRole('list', { name: 'Notice progress' }))
    .getAllByRole('listitem')
    .map((step) => step.textContent);
const state = (): string | null =>
  screen.getByTestId('notice-banner').querySelector('.pb-badge')?.textContent ?? null;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('a capital notice in the private portal', () => {
  it('is received, reviewed and paid, with nothing of a ticket, a wire or a split', async () => {
    const block = await show({ daysToDue: 12 });
    expect(state()).toBe('Received');
    expect(steps()).toEqual(['ReceivedCurrent', 'ReviewedUpcoming', 'PaidUpcoming']);
    expect(buttons(block)).toEqual(['Review', 'Record the payment']);
    for (const card of ['ticket-panel', 'notice-wire', 'notice-split', 'notice-cash-flows'])
      expect(screen.queryByTestId(card)).toBeNull();
    const page = document.body.textContent ?? '';
    for (const word of [/ticket/i, /wire/i, /bank/i, /Verified/, /funded/i, /reconcile/i, /split/i])
      expect(page).not.toMatch(word);
    // Nothing the page has no word for is announced as an empty section.
    expect(screen.queryByRole('region', { name: 'Holds and alerts' })).toBeNull();
    expect(screen.queryByText('No actions yet')).toBeNull();
  });

  it('waits for its payment alone once it is reviewed, due or not', async () => {
    const block = await show({ state: 'Reviewed', daysToDue: 12 });
    expect(state()).toBe('Reviewed');
    expect(buttons(block)).toEqual(['Record the payment']);
    expect(block).not.toHaveTextContent('last step');
    expect(screen.queryByTestId('paid-already')).toBeNull();
    expect(screen.getByRole('group', { name: 'Paid' })).toHaveTextContent('No payment on record');
  });

  it('asks for the payment first when it is overdue', async () => {
    const block = await show({ daysToDue: -97, dueDate: '2025-03-25' });
    expect(buttons(block)).toEqual(['Record the payment', 'Review']);
    expect(screen.getByRole('group', { name: 'Days to due' })).toHaveTextContent(
      'Overdue by 97 days',
    );
    expect(screen.getByTestId('paid-already')).toHaveTextContent(/^Paid already\?/);
  });

  it('is paid once its payment is on record, and nothing about it is overdue', async () => {
    const block = await show({
      state: 'Reconciled',
      daysToDue: -97,
      dueDate: '2025-03-25',
      settledAmount: '2500000.00',
      cashFlows: [
        {
          id: '00000000-0000-4000-8000-000000000741',
          date: '2025-03-25',
          flowType: 'flow_type.contribution',
          amount: '-2500000.00',
          status: 'record_status.approved',
        },
      ],
      alerts: [],
    });
    expect(state()).toBe('Paid');
    expect(steps()).toEqual([expect.stringMatching(/^Received.*Done$/), 'PaidCurrent']);
    expect(screen.getByTestId('notice-paid')).toHaveTextContent(
      'Paid: the contribution of $2,500,000 on Mar 25, 2025 is on record.',
    );
    expect(buttons(block)).toEqual(['Not its payment']);
    expect(screen.getByRole('group', { name: 'Paid' })).toHaveTextContent('$2.5M');
    expect(screen.getByRole('group', { name: 'Days to due' })).toHaveTextContent(
      'PaidWas due Mar 25, 2025',
    );
    expect(document.body).not.toHaveTextContent('Overdue');
  });

  it('keeps the warning that is about the notice itself', async () => {
    await show({ alerts: ['urgency_language', 'due_within_two_business_days'] });
    const alerts = within(screen.getByRole('list', { name: 'Notice alerts' }));
    expect(alerts.getAllByRole('listitem').map((alert) => alert.textContent)).toEqual([
      expect.stringMatching(/^Urgency language/),
    ]);
  });

  it('says in its own word what a step came to, and lists what was done here', async () => {
    const block = await show({ daysToDue: 12 });
    await userEvent.click(within(block).getByRole('button', { name: 'Review' }));
    const done = 'Capital call for Silverline Staffing Holdings is now Reviewed (audited)';
    expect(await screen.findAllByText(done)).toHaveLength(2);
  });

  it('is only read by whoever may do nothing about it', async () => {
    const reader = await show({ state: 'Reviewed', daysToDue: -3 }, ['viewer']);
    expect(buttons(reader)).toEqual([]);
    expect(reader).toHaveTextContent('');
    cleanup();
    const reviewer = await show({ state: 'Reviewed', daysToDue: -3 }, REVIEWER);
    expect(buttons(reviewer)).toEqual(['Record the payment']);
    // A reviewer takes no files in, so none is asked for.
    expect(within(reviewer).queryByRole('link')).toBeNull();
  });
});
