import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SponsorContactList } from '@pb/contracts';
import { problemFixture } from '../../test/api-mock.js';
import { mockBookApi } from '../../test/book-api.js';
import { renderWithQuery } from '../../test/render.js';
import { SponsorRelationships } from './Relationships.js';

/* The people at a sponsor where no mailbox is connected: they are kept by hand, and nothing is
   said of messages nobody can capture. */

vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const SPONSOR = { id: '5b0c0000-0000-4000-8000-000000000001', name: 'Trial Sponsor' };
const CONTACTS = `/api/v1/sponsors/${SPONSOR.id}/contacts`;
const INTERACTIONS = `/api/v1/sponsors/${SPONSOR.id}/interactions`;

let people: SponsorContactList['items'];
const open = (role: 'operations' | 'deal_team' | 'viewer', brief = false): void => {
  const book = mockBookApi({ roles: [role], others: { [CONTACTS]: { items: people } } });
  if (role === 'viewer')
    book.once(/contacts$/, () => ({ status: 403, body: problemFixture(403, CONTACTS) }));
  renderWithQuery(<SponsorRelationships sponsor={SPONSOR} brief={brief} />);
};
const asked = (): string[] =>
  vi.mocked(fetch).mock.calls.map(([url]) => (typeof url === 'string' ? url : ''));

beforeEach(() => {
  people = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the contacts of a sponsor in the private portal', () => {
  it.each([false, true])(
    'are the people alone, with how to reach them (brief: %s)',
    async (brief) => {
      people = [
        {
          id: '5b0c0000-0000-4000-8000-000000000002',
          fullName: 'Ines Halloran',
          email: 'ines.halloran@example.com',
          title: 'Partner',
          interactions: 0,
          lastInteractionAt: null,
        },
      ];
      open('operations', brief);
      const table = await screen.findByRole('table', { name: 'Contacts' });
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((h) => h.textContent),
      ).toEqual(['Name', 'Title', 'Email']);
      expect(table).toHaveTextContent('Ines HalloranPartnerines.halloran@example.com');
      expect(screen.getByRole('heading', { name: /^Contacts/ })).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/interaction|captur|mailbox|not built|score/i);
      expect(asked().filter((url) => url.includes(INTERACTIONS))).toEqual([]);
    },
  );

  it('are added right there, at this sponsor', async () => {
    open('deal_team');
    expect(await screen.findByTestId('sponsor-contacts-empty')).toHaveTextContent(
      'No contacts on record',
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Add contact' }));
    const form = await screen.findByRole('dialog');
    expect(form).toHaveTextContent('Trial Sponsor');
    expect(within(form).queryByLabelText(/^Sponsor/)).toBeNull();
    await userEvent.type(within(form).getByLabelText(/^Name/), 'Ines Halloran');
    await userEvent.type(within(form).getByLabelText(/^Email/), 'ines.halloran@example.com');
    await userEvent.click(within(form).getByRole('button', { name: 'Add contact' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText(/Ines Halloran/)).toBeInTheDocument();
    const [, init] = vi.mocked(fetch).mock.calls.find(([, i]) => i?.method === 'POST') ?? [];
    expect(JSON.parse(typeof init?.body === 'string' ? init.body : '{}')).toMatchObject({
      kind: 'contact',
      values: { fullName: 'Ines Halloran', sponsor: 'Trial Sponsor' },
    });
  });

  it('stay with those who read personal data', async () => {
    open('viewer');
    await waitFor(() =>
      expect(screen.getByTestId('sponsor-relationship')).toHaveTextContent(
        'Contacts: not visible to your role',
      ),
    );
    expect(screen.queryByRole('button', { name: 'Add contact' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/interaction/i);
  });
});
