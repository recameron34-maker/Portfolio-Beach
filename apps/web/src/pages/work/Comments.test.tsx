import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CommentRow, Principal } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { PERSON, rolePrincipal, sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { CommentsButton, RecordComments } from './Comments.js';
import { DEAL, POSITION } from './fixtures.js';

const said = (row: Partial<CommentRow> = {}): CommentRow => ({
  id: '0197a000-0000-7000-8000-000000000b01',
  body: 'The second page is missing.',
  by: PERSON.ops,
  at: '2025-06-28T09:30:00.000Z',
  names: [],
  waitsForYou: false,
  ...row,
});

let comments: CommentRow[];
const routes = (more: MockRoutes = {}, roles: Principal['roles'] = ['deal_team']): MockRoutes => ({
  '/api/v1/auth/me': ok({ ...rolePrincipal(roles), userId: PERSON.deal.id }),
  '/api/v1/people': ok({ items: [PERSON.approver, PERSON.ops, PERSON.deal] }),
  '/api/v1/comments': (_url, method) =>
    method === 'POST'
      ? { status: 201, body: said({ names: [PERSON.ops] }) }
      : ok({ items: comments, nextCursor: null }),
  '/api/v1/comments/opened': ok({ opened: 1 }),
  ...more,
});

const scrolled = vi.fn();
beforeEach(() => {
  comments = [];
  scrolled.mockClear();
  Element.prototype.scrollIntoView = scrolled;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  window.location.hash = '';
});

describe('comments on a record', () => {
  it('stand under one another with who said them and when, the newest first', async () => {
    comments = [
      said({ id: '0197a000-0000-7000-8000-000000000b02', body: 'It came.', by: PERSON.deal }),
      said(),
    ];
    mockApi(routes());
    renderWithQuery(<RecordComments about={POSITION} />);
    const list = await screen.findByRole('list', { name: 'Comments, the newest first' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Blake OkaforJun 28, 2025 09:30:00 UTCIt came.',
      'Avery MbekiJun 28, 2025 09:30:00 UTCThe second page is missing.',
    ]);
    // Nothing waited for the reader, so nothing is marked as opened.
    expect(sentPosts()).toEqual([]);
  });

  it('asks for the comments of its own record', async () => {
    mockApi(routes());
    renderWithQuery(<RecordComments about={POSITION} />);
    await screen.findByText('Nobody has said anything about this yet.');
    expect(sentRequests().map(([url]) => url)).toContain(
      `/api/v1/comments?entity=core.investment&entityId=${POSITION.id}&limit=200`,
    );
  });

  it('names a colleague with @, by the keyboard alone', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<RecordComments about={POSITION} />);
    const field = await screen.findByLabelText('New comment');
    await waitFor(() =>
      expect(sentRequests().some(([url]) => url === '/api/v1/people')).toBe(true),
    );
    await user.type(field, 'Please look, @a');
    const offered = await screen.findByRole('listbox', { name: 'People' });
    expect(
      within(offered)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Avery Mbeki']);
    // Comments stand last on a page: the names would open below the edge of the screen.
    expect(scrolled.mock.contexts.at(-1)).toBe(offered);
    expect(scrolled).toHaveBeenLastCalledWith({ block: 'nearest' });
    expect(field).toHaveAttribute('aria-activedescendant', within(offered).getByRole('option').id);
    await user.keyboard('{Enter}');
    expect(field).toHaveValue('Please look, @Avery Mbeki ');
    await user.type(field, 'the second page is missing.');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add the comment' }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [
          '/api/v1/comments',
          {
            about: { entity: POSITION.entity, id: POSITION.id },
            body: 'Please look, @Avery Mbeki the second page is missing.',
            names: [PERSON.ops.id],
          },
        ],
      ]),
    );
    expect(await screen.findByTestId('comments-status')).toHaveTextContent(
      'Your comment was added. Avery Mbeki finds it in their work.',
    );
    expect(field).toHaveValue('');
  });

  it('puts the list of people away when Escape is pressed, and sends the text as it is', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<RecordComments about={POSITION} />);
    const field = await screen.findByLabelText('New comment');
    await user.type(field, 'At @b');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add the comment' }));
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()[0]?.[1]).toMatchObject({ body: 'At @b', names: [] });
  });

  it('says so when a name typed by hand reaches nobody, and sends it all the same', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<RecordComments about={POSITION} />);
    const field = await screen.findByLabelText('New comment');
    await user.type(field, 'See the second page, @avry please');
    expect(field).toHaveAccessibleDescription(
      '"@avry" names nobody on the team, so nobody is told. Choose the name from the list after the @.',
    );
    await user.clear(field);
    await user.type(field, 'See the second page, @ave');
    // The list is open for it: there is nothing to say yet.
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    expect(field).toHaveAccessibleDescription(/^Type @ to name a colleague/);
    await user.keyboard('{Enter}');
    expect(field).toHaveAccessibleDescription(/^Type @ to name a colleague/);
  });

  it('sends nothing empty', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<RecordComments about={POSITION} />);
    await user.type(await screen.findByLabelText('New comment'), '   ');
    await user.click(screen.getByRole('button', { name: 'Add the comment' }));
    expect(sentPosts()).toEqual([]);
  });

  it('that name the reader stop waiting once they are on screen', async () => {
    comments = [said({ waitsForYou: true, names: [PERSON.deal] })];
    mockApi(routes());
    renderWithQuery(<RecordComments about={POSITION} />);
    expect(await screen.findByText('For you')).toBeInTheDocument();
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        ['/api/v1/comments/opened', { about: { entity: POSITION.entity, id: POSITION.id } }],
      ]),
    );
  });

  it('are read, and not written, by a role that writes none', async () => {
    comments = [said()];
    mockApi(routes({}, ['auditor']));
    renderWithQuery(<RecordComments about={POSITION} />);
    await screen.findByText('The second page is missing.');
    expect(screen.queryByLabelText('New comment')).not.toBeInTheDocument();
  });

  it('are not mentioned where the role does not read them', async () => {
    mockApi(routes({ '/api/v1/comments': failing(403, '/api/v1/comments') }, ['viewer']));
    renderWithQuery(<RecordComments about={DEAL} />);
    await waitFor(() => expect(screen.queryByTestId('record-comments')).not.toBeInTheDocument());
    expect(document.body.textContent).not.toMatch(/comment/i);
  });
});

describe('the comments an address asks for', () => {
  it.each(['#comments', '#/portfolio/some-position#comments'])(
    'are brought into view once they are read: %s',
    async (hash) => {
      window.location.hash = hash;
      comments = [said()];
      mockApi(routes());
      renderWithQuery(<RecordComments about={POSITION} />);
      await screen.findByText('The second page is missing.');
      await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
      expect(scrolled.mock.contexts[0]).toBe(screen.getByTestId('record-comments'));
    },
  );

  it('leave the page where it is when it asks for nothing', async () => {
    comments = [said()];
    mockApi(routes());
    renderWithQuery(<RecordComments about={POSITION} />);
    await screen.findByText('The second page is missing.');
    expect(scrolled).not.toHaveBeenCalled();
  });
});

describe('comments on one line of a list', () => {
  const TASK = '0197a000-0000-7000-8000-000000000d01';
  const about = { entity: 'deal.diligence_task' as const, id: TASK };

  it('open from the line, which says how much was said', async () => {
    const user = userEvent.setup();
    comments = [said()];
    mockApi(routes());
    renderWithQuery(<CommentsButton about={about} name="Legal summary" count={1} />);
    // Nothing is read before somebody asks: a list may have many lines.
    expect(sentRequests()).toEqual([]);
    await user.click(screen.getByRole('button', { name: '1 comment on Legal summary' }));
    const dialog = await screen.findByRole('dialog', { name: 'Comments' });
    expect(dialog).toHaveTextContent('Legal summary');
    expect(await within(dialog).findByText('The second page is missing.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('New comment'), 'It came.');
    await user.click(within(dialog).getByRole('button', { name: 'Add the comment' }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([['/api/v1/comments', { about, body: 'It came.', names: [] }]]),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keep the dialog when Escape puts the list of people away', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<CommentsButton about={about} name="Legal summary" count={0} />);
    await user.click(screen.getByRole('button', { name: 'Comment on Legal summary' }));
    await user.type(await screen.findByLabelText('New comment'), 'At @b');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('are open where the address asks for this line, and say so when they cannot be read', async () => {
    window.location.hash = `#/pipeline/deal#comments-${TASK}`;
    mockApi(routes({ '/api/v1/comments': failing(404, '/api/v1/comments') }));
    renderWithQuery(<CommentsButton about={about} name="Legal summary" count={2} />);
    const dialog = await screen.findByRole('dialog', { name: 'Comments' });
    expect(await within(dialog).findByText(/^The comments could not load/)).toBeInTheDocument();
  });
});
