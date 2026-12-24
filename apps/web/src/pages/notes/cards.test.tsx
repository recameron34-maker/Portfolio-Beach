import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Principal, SponsorInteraction, SponsorInteractionPage } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import { principalFixture } from '../../test/fixtures.js';
import {
  COLLEAGUE,
  NOTE_SPONSOR,
  ON_DEAL,
  ON_POSITION,
  contactsOfNotes,
  noteFixture,
  standInNotes,
  stepFixture,
  theirNote,
} from '../../test/notes-api.js';
import type { NotesApi } from '../../test/notes-api.js';
import { renderWithQuery } from '../../test/render.js';
import { NextStepsCard } from './NextStepsCard.js';
import { NotesCard } from './NotesCard.js';

/* What is written down about a deal, on its page, and the reader's own next steps on Home. */

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const signIn = (
  items: readonly SponsorInteraction[],
  roles: Principal['roles'] = ['deal_team'],
  page: Partial<SponsorInteractionPage> = {},
): NotesApi => {
  const notes = standInNotes(items, page);
  mockApi(
    {
      '/api/v1/auth/me': ok({ ...principalFixture(), roles }),
      [`/api/v1/sponsors/${NOTE_SPONSOR.id}/contacts`]: contactsOfNotes(),
    },
    notes.answer,
  );
  return notes;
};
const asked = (): string[] =>
  vi
    .mocked(fetch)
    .mock.calls.map(([url]) => (typeof url === 'string' ? url : ''))
    .filter((url) => !url.endsWith('/auth/me'));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('calls, meetings and notes on the page of a deal', () => {
  const onSaid = vi.fn();
  const card = (): void => {
    renderWithQuery(
      <NotesCard
        about={{ kind: 'deal', id: ON_DEAL.id, name: ON_DEAL.name, sponsor: NOTE_SPONSOR }}
        onSaid={onSaid}
        testId="notes"
      />,
    );
  };

  it('says what to do while nothing is written down, and shows the first one right there', async () => {
    signIn([]);
    card();
    expect(await screen.findByTestId('notes-empty')).toHaveTextContent(
      'Nothing written down yet. After a call or a meeting, add who was there, what was said and what comes next.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add a note' }));
    const form = await screen.findByRole('dialog');
    expect(form).toHaveTextContent('Project Causeway, kept with Trial Sponsor');
    await userEvent.type(within(form).getByLabelText(/^What was said/), 'They sent the data room.');
    await userEvent.click(within(form).getByRole('button', { name: 'Add a note' }));
    const list = await screen.findByRole('list', { name: 'Calls, meetings and notes' });
    expect(list).toHaveTextContent('They sent the data room.');
    expect(screen.getByTestId('notes-status')).toHaveTextContent('Note of');
    expect(screen.getByTestId('notes')).toHaveTextContent('1 note, newest first');
    // The page keeps it in its list of what was done.
    expect(onSaid.mock.calls).toEqual([['good', screen.getByTestId('notes-status').textContent]]);
  });

  it.each(['Add a note', /^Correct/])(
    'keeps what was typed when neither the note nor the list gets through (%s)',
    async (opener) => {
      signIn([noteFixture(1)]);
      card();
      await userEvent.click(await screen.findByRole('button', { name: opener }));
      const form = await screen.findByRole('dialog');
      const words = within(form).getByLabelText(/^What was said/);
      await userEvent.clear(words);
      await userEvent.type(words, 'They raised 450 so far.');
      vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'));
      await userEvent.click(
        within(form).getByRole('button', { name: /^(Add a note|Save changes)$/ }),
      );
      // The list is asked for again after a write, whatever came of it.
      await waitFor(() =>
        expect(asked().filter((url) => url.includes('/interactions?'))).toHaveLength(2),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(words).toBeInTheDocument();
      expect(words).toHaveValue('They raised 450 so far.');
      expect(within(form).getByTestId('panel-refusal')).not.toBeEmptyDOMElement();
    },
  );

  it('is read by whom a wall keeps from the sponsor as a card without a form', async () => {
    signIn([], ['deal_team'], { people: [] });
    card();
    expect(await screen.findByTestId('notes-empty')).toHaveTextContent(
      'What is written down about a call or a meeting on this deal stands here.',
    );
    expect(screen.queryByRole('button', { name: 'Add a note' })).toBeNull();
  });

  it('is no card at all for a role that reads no personal data, and nothing is asked for', async () => {
    signIn([noteFixture(1)], ['investor_relations']);
    card();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId('notes')).toBeNull();
    expect(asked()).toEqual([]);
  });
});

describe('next steps of the reader on Home', () => {
  it('are no card while there is nothing to do', async () => {
    signIn([
      noteFixture(1),
      theirNote(2, { nextStep: stepFixture(2, { owner: COLLEAGUE, isYours: false }) }),
    ]);
    renderWithQuery(<NextStepsCard />);
    await waitFor(() => expect(asked()).toEqual(['/api/v1/next-steps?mine=true']));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId('home-next-steps')).toBeNull();
  });

  it('say what each came from, and are finished where they stand', async () => {
    const notes = signIn([
      noteFixture(1, {
        type: 'meeting',
        about: ON_POSITION,
        nextStep: stepFixture(1, { title: 'Ask for the deck' }),
      }),
      theirNote(2, { nextStep: stepFixture(2, { title: 'Call again' }) }),
    ]);
    renderWithQuery(<NextStepsCard />);
    const card = await screen.findByTestId('home-next-steps');
    expect(card).toHaveTextContent('2 open steps');
    const [deck, call] = within(card).getAllByRole('listitem');
    expect(deck).toHaveTextContent(/^Ask for the deck/);
    expect(deck).toHaveTextContent(`From the meeting of Aug 19, 2025: ${ON_POSITION.name}`);
    expect(within(deck!).getByRole('link', { name: ON_POSITION.name })).toHaveAttribute(
      'href',
      `/portfolio/${ON_POSITION.id}/activity`,
    );
    expect(within(call!).getByRole('link', { name: NOTE_SPONSOR.name })).toHaveAttribute(
      'href',
      `/sponsors/${NOTE_SPONSOR.id}`,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Done, Ask for the deck' }));
    await waitFor(() => expect(within(card).getAllByRole('listitem')).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Not needed, Call again' }));
    // The last one goes with what came of it, and the card stays to say so.
    await waitFor(() => expect(card).toHaveTextContent('Nothing else is waiting for you'));
    expect(screen.getByTestId('home-next-steps-status')).toHaveTextContent(
      '"Call again" is not needed any more.',
    );
    expect(notes.sent.map(([, body]) => body)).toEqual([
      { command: 'complete' },
      { command: 'cancel' },
    ]);
  });
});
