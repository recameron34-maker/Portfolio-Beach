import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Principal } from '@pb/contracts';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { clientListFixture } from '../assistants/test-support.js';
import { ClientPage } from './ClientPage.js';

const at = vi.hoisted(() => ({ id: '', preview: false }));
vi.mock('../../app/env.js', () => ({
  get previewMode() {
    return at.preview;
  },
  privateMode: true,
}));
vi.mock('@tanstack/react-router', async () => {
  const { routerMockWithSearch } = await import('../../test/router-mock.js');
  return { ...routerMockWithSearch(), useParams: () => ({ id: at.id }) };
});

const RESERVE = 'Example Pension Reserve';
const OTHER = 'Sample Endowment';

/** The page of a client the stand-in has on record, a prospect with nothing in our vehicles. */
function open(
  put: (api: BookApi) => void = () => undefined,
  {
    roles = ['operations'],
    status = 'client_status.prospect',
  }: {
    roles?: Principal['roles'];
    status?: string | null;
  } = {},
): BookApi {
  const [client] = clientListFixture().items;
  if (client === undefined) throw new Error('there is a client');
  const others: Record<string, unknown> = {
    '/api/v1/people': { items: [] },
    '/api/v1/tasks': { items: [], nextCursor: null },
    '/api/v1/comments': { items: [], nextCursor: null },
  };
  const api = mockBookApi({ others });
  put(api);
  at.id = api.records('client').find(({ title }) => title === RESERVE)?.id ?? '';
  others['/api/v1/clients'] = {
    ...clientListFixture(),
    items: [{ ...client, id: at.id, name: RESERVE, status, vehicles: [], ownCommitments: [] }],
  };
  api.signIn(roles);
  renderWithQuery(<ClientPage />);
  return api;
}
const section = (kind: string): Promise<HTMLElement> => screen.findByTestId(`client-${kind}`);
const names = (within_: HTMLElement): (string | null)[] =>
  [...within_.querySelectorAll('.pb-book-row-name')].map(({ textContent }) => textContent);

beforeEach(() => {
  at.preview = false;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('what is kept of a client', () => {
  it('stands on the page of a prospect, which has no figures', async () => {
    open((api) => {
      api.add('client_person', {
        client: RESERVE,
        fullName: 'Jordan Vale',
        email: 'jordan@reserve.example',
      });
      api.add('client_person', {
        client: OTHER,
        fullName: 'Casey Lane',
        email: 'casey@endowment.example',
      });
    });
    const banner = await screen.findByTestId('client-banner');
    expect(banner).toHaveTextContent('Prospect');
    expect(banner).not.toHaveTextContent('reporting');
    expect(screen.queryByText('Commitments and shares')).toBeNull();
    const people = await section('client_person');
    // Those of this client alone.
    await waitFor(() => expect(names(people)).toEqual(['Jordan Vale']));
    expect(people).toHaveTextContent('jordan@reserve.example');
    expect(await section('client_term')).toHaveTextContent(
      'What was agreed with one client apart from the others.',
    );
  });

  it('has one place for what a client asked, and tells the tasks from it', async () => {
    open();
    const requests = await section('client_request');
    await waitFor(() => expect(requests).toHaveTextContent('What a client asked us for'));
    const tasks = await screen.findByTestId('record-tasks');
    expect(within(tasks).getByRole('heading')).toHaveTextContent(/^Tasks$/);
    expect(tasks).toHaveTextContent(
      'What we have to do for this client. What they asked for stands under Requests.',
    );
  });

  it('is added to on the page, without being asked which client it is', async () => {
    const user = userEvent.setup();
    const api = open();
    const requests = await section('client_request');
    await user.click(within(requests).getByRole('button', { name: 'Add request' }));
    const panel = await screen.findByRole('dialog');
    expect(within(panel).queryByRole('combobox', { name: /^Client/ })).toBeNull();
    await user.type(within(panel).getByLabelText(/^Asked on/), '2026-12-20');
    await user.type(within(panel).getByLabelText(/^What they asked for/), 'The fee table');
    await user.click(within(panel).getByRole('combobox', { name: /^Status/ }));
    await user.click(await screen.findByRole('option', { name: 'Open' }));
    await user.click(within(panel).getByRole('button', { name: 'Add request' }));
    await waitFor(() => expect(api.records('client_request')).toHaveLength(1));
    expect(api.records('client_request')[0]?.values).toMatchObject({
      client: RESERVE,
      askedOn: '2026-12-20',
      subject: 'The fee table',
      status: 'client_request_status.open',
    });
    expect(sentPosts().filter(([url]) => url.includes('/book/entries')).length).toBe(1);
    expect(await screen.findByTestId('client-records-status')).not.toBeEmptyDOMElement();
  });

  it('is read and not changed by an auditor', async () => {
    const user = userEvent.setup();
    open(
      (api) =>
        api.add('client_person', {
          client: RESERVE,
          fullName: 'Jordan Vale',
          phone: '+1 312 555 0100',
        }),
      { roles: ['auditor'] },
    );
    const people = await section('client_person');
    expect(within(people).queryByRole('button', { name: /^Add/ })).toBeNull();
    await user.click(await within(people).findByRole('button', { name: 'Jordan Vale' }));
    const panel = await screen.findByRole('dialog');
    expect(panel).toHaveTextContent('+1 312 555 0100');
    expect(within(panel).queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('is not there for a role that reads no records, nor in the demo', async () => {
    open(undefined, { roles: ['investor_relations'] });
    expect(await screen.findByTestId('record-tasks')).toBeInTheDocument();
    expect(screen.queryByTestId('client-about')).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    at.preview = true;
    open(undefined, { status: null });
    expect(await screen.findByText('Commitments and shares')).toBeInTheDocument();
    expect(screen.queryByTestId('client-about')).toBeNull();
  });
});
