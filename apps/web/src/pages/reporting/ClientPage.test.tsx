import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TaskRow } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { PERSON, rolePrincipal, sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { clientListFixture } from '../assistants/test-support.js';
import { limitListOf, limitRow } from '../portfolio/limit-fixtures.js';
import { ClientPage } from './ClientPage.js';

const CLIENT = clientListFixture().items[0]!;
let id: string = CLIENT.id;

vi.mock('@tanstack/react-router', async () => {
  const { routerMockWithSearch } = await import('../../test/router-mock.js');
  return { ...routerMockWithSearch(), useParams: () => ({ id }) };
});

const question = (row: Partial<TaskRow> = {}): TaskRow => ({
  id: '0197a000-0000-7000-8000-000000000c01',
  title: 'Send the fee table',
  state: 'open',
  about: { entity: 'core.client', id: CLIENT.id, name: CLIENT.name, under: null },
  owner: PERSON.ops,
  dueDate: null,
  createdOn: '2025-06-27',
  createdBy: PERSON.deal,
  question: { askedBy: 'Jordan Vale', askedOn: '2025-06-26' },
  closed: null,
  rowVersion: 1,
  ...row,
});

let asked: TaskRow[] = [];
const routes = (more: MockRoutes = {}): MockRoutes => ({
  '/api/v1/auth/me': ok(rolePrincipal(['investor_relations'])),
  '/api/v1/clients': ok(clientListFixture()),
  '/api/v1/people': ok({ items: [PERSON.ops] }),
  '/api/v1/tasks': (_url, method) => {
    if (method !== 'POST') return ok({ items: asked, nextCursor: null });
    asked = [question()];
    return { status: 201, body: question() };
  },
  '/api/v1/comments': ok({ items: [], nextCursor: null }),
  ...more,
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  asked = [];
  id = CLIENT.id;
});

describe('the page of a client', () => {
  it('says what the client holds with us, and what will stand under its questions', async () => {
    mockApi(routes());
    renderWithQuery(<ClientPage />);
    const banner = await screen.findByTestId('client-banner');
    expect(within(banner).getByRole('heading', { level: 1 })).toHaveTextContent(CLIENT.name);
    expect(banner).toHaveTextContent('Quarterly reporting');
    const card = screen.getByTestId(`client-${CLIENT.id}`);
    expect(within(card).getByRole('heading')).toHaveTextContent('Commitments and shares');
    expect(card).toHaveTextContent('Beach Co-Invest Fund I');
    expect(await screen.findByTestId('record-tasks')).toHaveTextContent(
      'What this client asked, with who asked and by when an answer is due, stands here until it is answered.',
    );
    expect(await screen.findByTestId('record-comments')).toBeInTheDocument();
  });

  // Whoever may open the client may read its limits (SEC-5.2), so investor relations sees them too.
  it('has the limits of the client beside what it holds', async () => {
    const holder = { kind: 'client', id: CLIENT.id, name: CLIENT.name } as const;
    mockApi(
      routes({
        [`/api/v1/limits?clientId=${CLIENT.id}`]: ok(limitListOf([limitRow({ holder })])),
      }),
    );
    renderWithQuery(<ClientPage />);
    const card = await screen.findByTestId('client-limits');
    expect(await within(card).findByRole('table', { name: 'Limits' })).toHaveTextContent(
      'At most 15.0% in one company',
    );
    expect(card).toHaveTextContent('the share of this client counts');
  });

  it('takes a question with who asked, and shows it at once', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<ClientPage />);
    const card = await screen.findByTestId('record-tasks');
    await user.click(await within(card).findByRole('button', { name: 'Add a task' }));
    await user.type(within(card).getByLabelText(/^What/), 'Send the fee table');
    await user.type(within(card).getByLabelText('Asked by'), 'Jordan Vale');
    const on = within(card).getByLabelText(/^Asked on/);
    await user.clear(on);
    await user.type(on, '2025-06-26');
    await user.click(within(card).getByRole('button', { name: 'Add the task' }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [
          '/api/v1/tasks',
          {
            title: 'Send the fee table',
            about: { entity: 'core.client', id: CLIENT.id },
            ownerId: PERSON.ops.id,
            dueDate: null,
            question: { askedBy: 'Jordan Vale', askedOn: '2025-06-26' },
          },
        ],
      ]),
    );
    const line = await within(card).findByTestId('work-line');
    expect(line).toHaveTextContent('Send the fee table');
    expect(line).toHaveTextContent('Jordan Vale');
  });

  it('says so of a client who is not in the reader’s view, and of an answer that did not come', async () => {
    id = '00000000-0000-4000-8000-00000000abcd';
    mockApi(routes());
    renderWithQuery(<ClientPage />);
    expect(await screen.findByTestId('error-state')).toHaveTextContent(
      'Client not found or not visible to you',
    );
    expect(screen.queryByTestId('record-tasks')).not.toBeInTheDocument();
    cleanup();
    mockApi({ '/api/v1/clients': failing(403, '/api/v1/clients') });
    renderWithQuery(<ClientPage />);
    expect(await screen.findByTestId('client-unavailable')).toBeInTheDocument();
  });
});
