import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDays } from '@pb/calc';
import { today } from '../lib/day.js';
import { formatDate, MISSING } from '../lib/format.js';
import { mockBookApi } from '../test/book-api.js';
import type { BookApi } from '../test/book-api.js';
import { sentRequests } from '../test/fixtures-valuations.js';
import { renderWithQuery } from '../test/render.js';
import RelationsPage from './RelationsPage.js';

vi.mock('../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const RESERVE = 'Example Pension Reserve';
const from = (days: number): string => addDays(today(), days);
const rowsOf = (name: string): string[][] =>
  within(screen.getByRole('table', { name }))
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );

function open(
  put: (api: BookApi) => void,
  roles: ('operations' | 'auditor')[] = ['operations'],
): BookApi {
  const api = mockBookApi({ roles });
  put(api);
  api.signIn(roles);
  renderWithQuery(<RelationsPage />);
  return api;
}
const kept = (api: BookApi): void => {
  api.add('client_request', {
    client: RESERVE,
    askedOn: from(-20),
    subject: 'The fee table for the board',
    status: 'client_request_status.open',
    due: from(-1),
    handledBy: 'Robin Sample',
  });
  api.add('client_meeting', {
    client: RESERVE,
    date: from(-20),
    contactKind: 'client_contact_kind.call',
    subject: 'Annual review',
    nextStep: 'Send the deck',
    nextStepDue: from(10),
  });
  api.add('client_answer', {
    question: 'How do you value a position?',
    answer: 'Each quarter, on the sponsor statement.',
    lookAgainOn: from(30),
  });
};

describe('the portion of investor relations', () => {
  it('has what is due of all clients, the earliest first, with the way to each client', async () => {
    open(kept);
    await screen.findByRole('table', { name: 'Due with clients' });
    expect(rowsOf('Due with clients')).toEqual([
      [
        `${formatDate(from(-1))}Overdue`,
        'Request',
        'The fee table for the board',
        RESERVE,
        'Robin Sample',
      ],
      [formatDate(from(10)), 'Next step', 'Send the deck', RESERVE, MISSING],
      [
        formatDate(from(30)),
        'Answer to look at again',
        'How do you value a position?',
        'All clients',
        MISSING,
      ],
    ]);
  });

  it('has every client with when somebody last spoke with it, and how much it waits for', async () => {
    open(kept);
    await screen.findByRole('table', { name: 'Clients and prospects' });
    expect(rowsOf('Clients and prospects')).toEqual([
      [RESERVE, MISSING, MISSING, MISSING, formatDate(from(-20)), '1'],
      ['Sample Endowment', MISSING, MISSING, MISSING, MISSING, '0'],
    ]);
  });

  it('opens what is due where it can be changed, and takes it off once it is answered', async () => {
    const user = userEvent.setup();
    open(kept);
    await user.click(await screen.findByRole('button', { name: 'The fee table for the board' }));
    const panel = await screen.findByRole('dialog');
    await user.click(within(panel).getByRole('combobox', { name: /^Status/ }));
    await user.click(await screen.findByRole('option', { name: 'Answered' }));
    await user.click(within(panel).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(rowsOf('Due with clients')).toHaveLength(2));
    expect(rowsOf('Clients and prospects')[0]?.at(-1)).toBe('0');
  });

  it('says that nothing is due, and leads to the prompts and every list', async () => {
    open(() => undefined, ['auditor']);
    const due = await screen.findByTestId('relations-due');
    expect(due).toHaveTextContent('Nothing is due. Open requests stand here');
    expect(screen.queryByRole('button', { name: 'Add a client or prospect' })).toBeNull();
    const to = within(screen.getByRole('list', { name: 'The lists' }))
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(to).toEqual([
      'Clients',
      'Client commitments',
      'Client people',
      'Meetings and calls',
      'Requests',
      'Reporting needs',
      'Special terms',
      'Interest',
      'Key dates',
      'Questions and answers',
    ]);
  });

  it('says to a viewer who reads this, and asks for none of it', async () => {
    mockBookApi({ roles: ['viewer'] });
    renderWithQuery(<RelationsPage />);
    expect(await screen.findByText(/^Records are kept by operations/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Investor relations' })).toBeVisible();
    expect(sentRequests().filter(([url]) => url.includes('/book/records'))).toEqual([]);
  });

  it('says so when a list could not be loaded, and shows no part of it as the whole', async () => {
    const api = mockBookApi();
    kept(api);
    api.fail(/\/book\/records\/client_term\?/, 'The list stopped');
    renderWithQuery(<RelationsPage />);
    expect(
      await screen.findByRole('button', { name: 'Try again' }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('relations-due')).toBeNull();
  });
});
