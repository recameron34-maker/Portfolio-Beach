import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SponsorContactList, SponsorInteraction } from '@pb/contracts';
import { problemFixture } from '../../test/api-mock.js';
import { mockBookApi } from '../../test/book-api.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import { COLLEAGUE, READER, noteFixture, pageOfNotes } from '../../test/notes-api.js';
import { renderWithQuery } from '../../test/render.js';
import { SponsorRelationships } from './Relationships.js';

/* The people at a sponsor where no mailbox is connected, and what was said to them: both are kept
   by hand, and nothing is said of messages nobody can capture. */

vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const SPONSOR = { id: '5b0c0000-0000-4000-8000-000000000001', name: 'Trial Sponsor' };
const CONTACTS = `/api/v1/sponsors/${SPONSOR.id}/contacts`;
const INTERACTIONS = `/api/v1/sponsors/${SPONSOR.id}/interactions`;

let people: SponsorContactList['items'];
let written: SponsorInteraction[];
const open = (role: 'operations' | 'deal_team' | 'viewer', brief = false): void => {
  const reader = { id: rolePrincipal([role]).userId, name: READER.name };
  const book = mockBookApi({
    roles: [role],
    others: {
      [CONTACTS]: { items: people },
      [INTERACTIONS]: pageOfNotes(written, { people: [COLLEAGUE, reader] }),
    },
  });
  if (role === 'viewer')
    book.once(/contacts$/, () => ({ status: 403, body: problemFixture(403, CONTACTS) }));
  renderWithQuery(<SponsorRelationships sponsor={SPONSOR} brief={brief} />);
};

beforeEach(() => {
  people = [];
  written = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** What a page of the private portal must not name: there is no mailbox to capture from. */
const OF_A_MAILBOX = /interaction|captur|mailbox|not built|score/i;

describe('the contacts of a sponsor in the private portal', () => {
  it.each([false, true])(
    'are the people, how to reach them and when they were last spoken to (brief: %s)',
    async (brief) => {
      people = [
        {
          id: '5b0c0000-0000-4000-8000-000000000002',
          fullName: 'Ines Halloran',
          email: 'ines.halloran@example.com',
          title: 'Partner',
          interactions: 1,
          lastInteractionAt: '2025-08-19T12:00:00.000Z',
          lastInteractionOn: '2025-08-19',
        },
      ];
      written = [noteFixture(1, { note: 'They raised the first half.' })];
      open('operations', brief);
      const table = await screen.findByRole('table', { name: 'Contacts' });
      const texts = (role: 'columnheader' | 'cell'): (string | null)[] =>
        within(table)
          .getAllByRole(role)
          .map((cell) => cell.textContent)
          .slice(0, 4);
      expect(texts('columnheader')).toEqual(['Name', 'Title', 'Email', 'Last contact']);
      expect(texts('cell')).toEqual([
        'Ines Halloran',
        'Partner',
        'ines.halloran@example.com',
        'Aug 19, 2025',
      ]);
      expect(screen.getByRole('heading', { name: /^Contacts/ })).toBeInTheDocument();
      expect(
        await screen.findByRole('list', {
          name: brief ? 'Latest notes' : 'Calls, meetings and notes',
        }),
      ).toHaveTextContent('They raised the first half.');
      expect(screen.getByRole('button', { name: 'Add a note' })).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(OF_A_MAILBOX);
    },
  );

  it.each([false, true])(
    'stand beside an empty list that promises no mailbox (brief: %s)',
    async (brief) => {
      open('operations', brief);
      expect(await screen.findByTestId('sponsor-interactions-empty')).toHaveTextContent(
        'Nothing written down yet. Who was there, what was said and what comes next stands here once it is added.',
      );
      expect(document.body.textContent).not.toMatch(OF_A_MAILBOX);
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

  it.each(['Add a note, Ines Halloran', /^Correct/])(
    'keep the form of a note open with its words when they cannot be read again (%s)',
    async (opener) => {
      people = [
        {
          id: '5b0c0000-0000-4000-8000-000000000002',
          fullName: 'Ines Halloran',
          email: 'ines.halloran@example.com',
          title: 'Partner',
          interactions: 1,
          lastInteractionAt: '2025-08-19T12:00:00.000Z',
          lastInteractionOn: '2025-08-19',
        },
      ];
      written = [noteFixture(1)];
      open('operations');
      await userEvent.click(await screen.findByRole('button', { name: opener }));
      const form = await screen.findByRole('dialog');
      const words = within(form).getByLabelText(/^What was said/);
      await userEvent.clear(words);
      await userEvent.type(words, 'They raised 450 so far.');
      vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'));
      const before = vi.mocked(fetch).mock.calls.length;
      await userEvent.click(
        within(form).getByRole('button', { name: /^(Add a note|Save changes)$/ }),
      );
      // The note, then both lists.
      await waitFor(() =>
        expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThanOrEqual(before + 3),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(words).toBeInTheDocument();
      expect(words).toHaveValue('They raised 450 so far.');
    },
  );

  it('stay with those who read personal data', async () => {
    open('viewer');
    await waitFor(() =>
      expect(screen.getByTestId('sponsor-relationship')).toHaveTextContent(
        'Contacts and notes: not visible to your role',
      ),
    );
    expect(screen.queryByRole('button', { name: 'Add contact' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/interaction/i);
  });
});
