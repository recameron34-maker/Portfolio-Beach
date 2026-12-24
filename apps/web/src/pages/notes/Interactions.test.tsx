import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import type { Principal, SponsorInteraction, SponsorInteractionPage } from '@pb/contracts';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { interactionsQuery } from '../../app/queries.js';
import { useActionLog } from '../../lib/workflow.js';
import { mockApi, ok, problemFixture } from '../../test/api-mock.js';
import { principalFixture } from '../../test/fixtures.js';
import {
  COLLEAGUE,
  CONTACTS,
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
import { AddNote } from './AddNote.js';
import type { NoteAbout } from './api.js';
import { InteractionList } from './Interactions.js';

/* The form for a call, a meeting or a note, and the list it goes on, from one to the other. */

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const OF_SPONSOR: NoteAbout = {
  kind: 'sponsor',
  id: NOTE_SPONSOR.id,
  name: NOTE_SPONSOR.name,
  sponsor: NOTE_SPONSOR,
};
const OF_DEAL: NoteAbout = {
  kind: 'deal',
  id: ON_DEAL.id,
  name: ON_DEAL.name,
  sponsor: NOTE_SPONSOR,
};

let queries: QueryClient;

/** A page with its list, the way to add to it and the line that says what came of it. */
function Page({ about }: { about: NoteAbout }): ReactNode {
  const client = useQueryClient();
  useEffect(() => {
    queries = client;
  }, [client]);
  const { data: page } = useQuery(interactionsQuery(about.kind, about.id));
  const log = useActionLog();
  return (
    <>
      <AddNote about={about} page={page} onSaid={log.record} />
      <ActionStatus latest={log.latest} testId="said" />
      {page === undefined ? null : (
        <InteractionList
          items={page.items}
          label="Interactions"
          about={about}
          page={page}
          onSaid={log.record}
        />
      )}
    </>
  );
}

const open = async (
  items: readonly SponsorInteraction[],
  {
    about = OF_SPONSOR,
    roles = ['deal_team'],
    page = {},
  }: {
    about?: NoteAbout;
    roles?: Principal['roles'];
    page?: Partial<SponsorInteractionPage>;
  } = {},
): Promise<NotesApi> => {
  const notes = standInNotes(items, page);
  mockApi(
    {
      '/api/v1/auth/me': ok({ ...principalFixture(), roles }),
      [`/api/v1/sponsors/${NOTE_SPONSOR.id}/contacts`]: contactsOfNotes(),
    },
    notes.answer,
  );
  renderWithQuery(<Page about={about} />);
  await screen.findByRole('list', { name: 'Interactions' });
  return notes;
};
/** The notes on the list, also those behind an open form, which hides them from a screen reader. */
const entries = (): HTMLElement[] =>
  within(screen.getByRole('list', { name: 'Interactions', hidden: true }))
    .getAllByRole('listitem', { hidden: true })
    .filter((entry) => entry.parentElement?.getAttribute('aria-label') === 'Interactions');
const press = (name: string | RegExp): Promise<void> =>
  userEvent.click(screen.getByRole('button', { name }));
const field = (name: string | RegExp): HTMLElement =>
  within(screen.getByRole('dialog')).getByLabelText(name);
const fill = async (name: string | RegExp, value: string): Promise<void> => {
  await userEvent.clear(field(name));
  await userEvent.type(field(name), value);
};
const said = (): HTMLElement => screen.getByTestId('said');
/** What somebody does elsewhere while a form is open here, and the page reads its list again. */
const meanwhile = async (
  notes: NotesApi,
  method: string,
  path: string,
  body?: object,
): Promise<void> => {
  notes.answer(new URL(`http://test.local/api/v1/${path}`), method, body);
  await act(() => queries.invalidateQueries());
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('adding a note', () => {
  it('writes down a call with who was there and what comes next, and shows it on the list', async () => {
    const notes = await open([]);
    await press('Add a note');
    const form = await screen.findByRole('dialog');
    expect(form).toHaveTextContent('Trial Sponsor');
    await userEvent.click(within(form).getByRole('button', { name: 'Call' }));
    await fill(/^Day/, '2025-08-18');
    await userEvent.click(await within(form).findByLabelText('Ines Halloran, Managing Partner'));
    await userEvent.type(field(/^What was said/), 'They raised the first half.{enter}More in May.');
    await press('Add a next step');
    // The focus goes on to what came in the button's place.
    expect(field(/^What has to happen/)).toHaveFocus();
    await userEvent.type(field(/^What has to happen/), 'Ask for the deck');
    await fill(/^By/, '2025-08-25');
    await userEvent.click(within(form).getByRole('combobox', { name: /^Who does it/ }));
    await userEvent.click(await screen.findByRole('option', { name: COLLEAGUE.name }));
    await userEvent.click(within(form).getByRole('button', { name: 'Add a note' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(notes.sent).toEqual([
      [
        `POST sponsors/${NOTE_SPONSOR.id}/interactions`,
        {
          type: 'call',
          occurredOn: '2025-08-18',
          contactIds: [CONTACTS[0].id],
          note: 'They raised the first half.\nMore in May.',
          nextStep: { title: 'Ask for the deck', dueDate: '2025-08-25', ownerId: COLLEAGUE.id },
        },
      ],
    ]);
    expect(said()).toHaveTextContent(
      'Call of Aug 18, 2025 added. The next step is with Dana Whitlock, by Aug 25, 2025.',
    );
    await waitFor(() => expect(entries()).toHaveLength(1));
    const [entry] = entries();
    expect(entry).toHaveTextContent('Aug 18, 2025');
    expect(entry).toHaveTextContent('Call');
    expect(entry).toHaveTextContent('Ines Halloran');
    expect(entry).toHaveTextContent('Written by you');
    expect(entry).toHaveTextContent('Next: Ask for the deck');
  });

  it('says what is missing on its field and sends nothing', async () => {
    const notes = await open([]);
    await press('Add a note');
    const form = await screen.findByRole('dialog');
    await userEvent.click(within(form).getByRole('button', { name: 'Add a note' }));
    expect(form).toHaveTextContent('Say what was said, or what is worth keeping.');
    expect(form).toHaveTextContent('Nothing was saved: 1 field needs another look.');
    await waitFor(() => expect(field(/^What was said/)).toHaveFocus());
    expect(notes.sent).toEqual([]);
    // Once it is said, nothing stands against it.
    await userEvent.type(field(/^What was said/), 'Fine.');
    expect(form).not.toHaveTextContent('needs another look');
  });

  it('keeps what was typed when the API refuses it, and says so where it belongs', async () => {
    const notes = await open([]);
    notes.refuse({
      status: 400,
      body: {
        ...problemFixture(403, '/api/v1/sponsors'),
        status: 400,
        errors: [{ path: 'contactIds', message: 'Not a contact on record with this sponsor' }],
      },
    });
    await press('Add a note');
    const form = await screen.findByRole('dialog');
    await userEvent.type(field(/^What was said/), 'Fine.');
    await userEvent.click(within(form).getByRole('button', { name: 'Add a note' }));
    await waitFor(() =>
      expect(form).toHaveTextContent('Not a contact on record with this sponsor.'),
    );
    expect(field(/^What was said/)).toHaveValue('Fine.');
    await userEvent.click(within(form).getByRole('button', { name: 'Add a note' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(notes.sent).toHaveLength(2);
  });

  it('asks before words nobody saved are lost', async () => {
    await open([]);
    await press('Add a note');
    await userEvent.type(field(/^What was said/), 'Half a sentence');
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toHaveTextContent('What you typed is not saved.');
    await press('Keep typing');
    expect(field(/^What was said/)).toHaveValue('Half a sentence');
  });

  it.each([
    ['an auditor, who reads only', { roles: ['auditor' as const] }],
    ['whoever a wall keeps from its sponsor', { page: { people: [] } }],
  ])('is not offered to %s', async (_who, given) => {
    await open([theirNote(1)], given);
    await waitFor(() => expect(screen.getByText(/Written by/)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Add a note' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Correct/ })).toBeNull();
  });
});

describe('a note on a list', () => {
  it('stands with its words as they were written, who was there, who wrote it and what it is about', async () => {
    await open([
      theirNote(1, {
        type: 'meeting',
        note: 'First line\nSecond line',
        contacts: [
          { id: CONTACTS[0].id, fullName: 'Ines Halloran' },
          { id: CONTACTS[1].id, fullName: 'Tomas Verhoeven' },
        ],
        about: ON_POSITION,
      }),
      noteFixture(2, { about: ON_DEAL }),
    ]);
    const [theirs, mine] = entries();
    expect(within(theirs!).getByRole('time')).toHaveAttribute('datetime', '2025-08-19');
    expect(theirs).toHaveTextContent('Ines Halloran and Tomas Verhoeven');
    expect(theirs).toHaveTextContent('Written by Dana Whitlock');
    expect(within(theirs!).getByText(/First line/).textContent).toBe('First line\nSecond line');
    expect(within(theirs!).getByRole('link', { name: ON_POSITION.name })).toHaveAttribute(
      'href',
      `/portfolio/${ON_POSITION.id}/activity`,
    );
    expect(within(mine!).getByRole('link', { name: ON_DEAL.name })).toHaveAttribute(
      'href',
      `/pipeline/${ON_DEAL.id}`,
    );
    // Only its writer can do anything with it (docs/18 section 27).
    expect(within(theirs!).queryAllByRole('button')).toEqual([]);
    expect(
      within(mine!)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Correct', 'Take back']);
  });

  it('does not name the deal on the page of that deal', async () => {
    await open([noteFixture(1, { about: ON_DEAL })], { about: OF_DEAL });
    expect(entries()[0]).not.toHaveTextContent(ON_DEAL.name);
  });

  it('keeps a captured message apart: a draft summary, whose mailbox, and no words to correct', async () => {
    const captured = {
      type: 'email' as const,
      note: null,
      aiSummary: 'The sponsor confirmed the timing.',
      contacts: [{ id: CONTACTS[0].id, fullName: 'Ines Halloran' }],
      colleagues: ['Dana Whitlock'],
    };
    await open([noteFixture(1, captured), theirNote(2, { ...captured, aiSummary: null })]);
    const [mine, theirs] = entries();
    expect(mine).toHaveTextContent('Ines Halloran, with Dana Whitlock');
    expect(within(mine!).getByText('AI draft')).toBeInTheDocument();
    expect(mine).toHaveTextContent('From your mailbox');
    expect(within(mine!).queryByRole('button', { name: /^Correct/ })).toBeNull();
    expect(within(mine!).getByRole('button', { name: /^Take back/ })).toBeInTheDocument();
    expect(theirs).toHaveTextContent('No summary on record');
    expect(theirs).toHaveTextContent("From Dana Whitlock's mailbox");
  });

  it('is put right by its writer, and what it said before can be read', async () => {
    const notes = await open([
      noteFixture(1, { note: 'They raised 400 so far.', nextStep: stepFixture(1) }),
    ]);
    await press('Correct, Call of Aug 19, 2025');
    const form = await screen.findByRole('dialog', { name: 'Correct: call of Aug 19, 2025' });
    expect(field(/^What was said/)).toHaveValue('They raised 400 so far.');
    // Sent as it stands it is no correction.
    await userEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(form).toHaveTextContent('Nothing is changed yet.');
    expect(notes.sent).toEqual([]);
    await fill(/^What was said/, 'They raised 450 so far.');
    await userEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The whole note, and nothing of the step nobody touched.
    expect(notes.sent).toEqual([
      [
        `PATCH interactions/${noteFixture(1).id}`,
        {
          type: 'call',
          occurredOn: '2025-08-19',
          contactIds: [],
          note: 'They raised 450 so far.',
        },
      ],
    ]);
    expect(said()).toHaveTextContent(
      'Call of Aug 19, 2025 corrected. What it said before is kept.',
    );
    await waitFor(() => expect(entries()[0]).toHaveTextContent('Corrected Aug 20, 2025'));
    const before = screen.getByRole('button', {
      name: 'What it said before, Call of Aug 19, 2025',
    });
    expect(before).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(before);
    const list = await screen.findByRole('list', { name: 'Before, Call of Aug 19, 2025' });
    expect(list).toHaveTextContent('They raised 400 so far.');
    expect(list).toHaveTextContent('until Aug 20, 2025 09:30:00 UTC');
  });

  it.each([
    ['done', 'open', 'complete'],
    ['opened again', 'done', 'reopen'],
  ] as const)(
    'leaves alone a next step that was %s while its words were put right',
    async (_what, state, command) => {
      const step = stepFixture(1, { title: 'Call again', state });
      const notes = await open([noteFixture(1, { nextStep: step })]);
      await press('Correct, Call of Aug 19, 2025');
      await meanwhile(notes, 'POST', `next-steps/${step.id}/commands`, { command });
      const [settled] = notes.items();
      await fill(/^What was said/, 'Other words.');
      await press('Save changes');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(notes.sent.at(-1)?.[1]).toEqual({
        type: 'call',
        occurredOn: '2025-08-19',
        contactIds: [],
        note: 'Other words.',
      });
      expect(notes.items()[0]?.nextStep).toEqual(settled?.nextStep);
    },
  );

  it('keeps what is typed in the form when the note leaves the list under it', async () => {
    const notes = await open([noteFixture(1), theirNote(2)]);
    await press('Correct, Call of Aug 19, 2025');
    await fill(/^What was said/, 'They raised 450 so far.');
    await meanwhile(notes, 'DELETE', `interactions/${noteFixture(1).id}`);
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(field(/^What was said/)).toHaveValue('They raised 450 so far.');
  });

  it('is taken back once its writer has read what that does', async () => {
    const notes = await open([
      noteFixture(1, { nextStep: stepFixture(1, { title: 'Call again' }) }),
      theirNote(2),
    ]);
    await press('Take back, Call of Aug 19, 2025');
    const dialog = await screen.findByRole('dialog', { name: 'Take back this call' });
    expect(dialog).toHaveTextContent('It leaves every list for everybody.');
    expect(dialog).toHaveTextContent('"Call again", is dropped with it.');
    await press('Keep it');
    expect(notes.sent).toEqual([]);
    await press('Take back, Call of Aug 19, 2025');
    await press('Take it back');
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(notes.sent).toEqual([[`DELETE interactions/${noteFixture(1).id}`, undefined]]);
    expect(said()).toHaveTextContent('Call of Aug 19, 2025 taken back.');
    expect(screen.getByRole('list', { name: 'Interactions' })).toHaveFocus();
  });
});

describe('the next step of a note', () => {
  it('is finished by whoever has it, and can be opened again', async () => {
    const notes = await open([
      noteFixture(1, { nextStep: stepFixture(1, { title: 'Call again', dueDate: '2025-08-18' }) }),
    ]);
    const [entry] = entries();
    expect(entry).toHaveTextContent('Next: Call again');
    expect(entry).toHaveTextContent('With you');
    expect(within(entry!).getByText('Overdue by 2 days')).toHaveClass('pb-badge-bad');
    await press('Done, Call again');
    await waitFor(() => expect(said()).toHaveTextContent('"Call again" is done.'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Open again, Call again' })).toBeInTheDocument(),
    );
    expect(within(entries()[0]!).getByText('Done')).toBeInTheDocument();
    await press('Open again, Call again');
    await waitFor(() => expect(said()).toHaveTextContent('"Call again" is open again.'));
    expect(notes.sent.map(([, body]) => body)).toEqual([
      { command: 'complete' },
      { command: 'reopen' },
    ]);
  });

  it('is only read by everybody else', async () => {
    await open([theirNote(1, { nextStep: stepFixture(1, { owner: COLLEAGUE, isYours: false }) })]);
    expect(entries()[0]).toHaveTextContent('With Dana Whitlock');
    expect(within(entries()[0]!).queryAllByRole('button')).toEqual([]);
  });

  it('says that somebody was first when it was settled already', async () => {
    const notes = await open([
      noteFixture(1, { nextStep: stepFixture(1, { title: 'Call again' }) }),
    ]);
    notes.refuse({
      status: 409,
      body: {
        ...problemFixture(403, '/api/v1/next-steps'),
        type: 'https://portfolio-beach.example/problems/workflow-transition',
        status: 409,
      },
    });
    await press('Not needed, Call again');
    await waitFor(() =>
      expect(said()).toHaveTextContent(
        '"Call again" was not changed. Somebody settled it first: it stands here as it is now.',
      ),
    );
    // The button that was pressed was out of use meanwhile, which takes the focus from it.
    expect(document.activeElement).toHaveTextContent(/^Next: Call again/);
  });
});
