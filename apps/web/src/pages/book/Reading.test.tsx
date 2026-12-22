import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookUploadBody } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { fileNamed, mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate } from '../../test/router-mock.js';
import { forgetHeldFiles, holdFiles } from './held-files.js';
import { ReadingPage } from './Reading.js';
import { STAND_IN_FILES } from './test-api.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { useHeldFiles } = await import('./held-files.js');
  // The page of the one file these tests hold.
  return { ...routerMock(), useParams: () => ({ key: useHeldFiles()[0]?.key ?? 'gone' }) };
});

let api: BookApi;

/** Opens the page of a file that waits on Add files. */
async function open(name: string): Promise<void> {
  act(() => holdFiles([fileNamed(name)]));
  renderWithQuery(<ReadingPage />);
  await screen.findByTestId('add-bar');
}
const bar = (): HTMLElement => screen.getByTestId('add-bar');
const card = (id: string): HTMLElement => screen.getByTestId(id);
const lastReading = (): BookUploadBody =>
  sentPosts()
    .filter(([path]) => path.endsWith('/book/readings'))
    .at(-1)?.[1] as BookUploadBody;
/** The reading that holds the last answer is on the page. */
const settled = (): Promise<void> =>
  waitFor(() => expect(bar()).not.toHaveTextContent('Reading the file again'), { timeout: 3000 });

beforeEach(() => {
  setCredential('ops.one');
  api = mockBookApi();
});
afterEach(() => {
  cleanup();
  forgetHeldFiles();
  vi.restoreAllMocks();
  navigate.mockReset();
  window.sessionStorage.clear();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

describe('What was read', () => {
  it('leads with one sentence and a button that says how many rows it adds', async () => {
    await open(STAND_IN_FILES.holdings);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('holdings-q3.xlsx');
    expect(
      screen.getByText('Holdings schedule, 42 rows: 38 new, 3 changed, 1 to settle.'),
    ).toBeInTheDocument();
    const add = within(bar()).getByRole('button', { name: 'Add 41 rows' });
    expect(add).toHaveAccessibleDescription('1 row to settle is left waiting.');
    expect(within(bar()).getByRole('button', { name: 'Send for review' })).toBeEnabled();
  });

  it('asks about a name that is close to one on record, and keeps the question where it was', async () => {
    await open(STAND_IN_FILES.holdings);
    const question = card('to-settle');
    expect(question).toHaveTextContent(
      'Is Example Growth Prtnrs III the same as Example Growth Partners III?',
    );
    expect(question).toHaveTextContent('1 left');
    const same = within(question).getByRole('button', { name: 'The same' });
    await userEvent.click(same);
    // While it is read again nothing can be added, and the button says why.
    expect(within(bar()).getByRole('button', { name: 'Add 41 rows' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await within(bar()).findByRole('button', { name: 'Add to the book' }, { timeout: 3000 });
    expect(same).toHaveAttribute('aria-pressed', 'true');
    expect(same).toHaveFocus();
    expect(card('to-settle')).toHaveTextContent('All settled');
    expect(lastReading().choices?.names).toEqual([
      expect.objectContaining({ party: 'fund', name: 'Example Growth Prtnrs III' }),
    ]);
  });

  it('lists every record that will be opened, by sort, before anything is added', async () => {
    await open(STAND_IN_FILES.holdings);
    const opens = card('opens');
    expect(opens).toHaveTextContent('1 vehicleTrial Shore Continuation Vehicle');
    expect(opens).toHaveTextContent('38 companies');
    expect(within(opens).getAllByRole('button', { name: 'and 26 more' })).toHaveLength(2);
    const [more] = within(opens).getAllByRole('button', { name: 'and 26 more' });
    if (more === undefined) throw new Error('there are more names');
    await userEvent.click(more);
    expect(within(opens).getAllByRole('button', { name: 'and 26 more' })).toHaveLength(1);
  });

  it('shows what a changed row was, and filters and finds rows', async () => {
    await open(STAND_IN_FILES.holdings);
    const rows = card('rows');
    const line = within(rows).getByRole('row', { name: /Example Cedar Holdings/ });
    expect(line).toHaveTextContent('$5,000,000 was $4,500,000');
    expect(line).toHaveTextContent('Changed');
    await userEvent.click(within(rows).getByRole('button', { name: 'Changed 3' }));
    // A heading row and the three.
    expect(within(rows).getAllByRole('row')).toHaveLength(4);
    await userEvent.type(within(rows).getByLabelText('Find a row'), 'harbor');
    await waitFor(() => expect(within(rows).getAllByRole('row')).toHaveLength(2));
    await userEvent.type(within(rows).getByLabelText('Find a row'), ' nothing');
    expect(await within(rows).findByText('No row holds "harbor nothing"')).toBeInTheDocument();
  });

  it('opens a row with every value, its cell and what it names, and leaves it out from there', async () => {
    await open(STAND_IN_FILES.holdings);
    await userEvent.click(
      screen.getByRole('button', { name: 'Example Cedar Holdings in Sample Beach Co-Invest I' }),
    );
    const panel = await screen.findByRole('dialog');
    expect(panel).toHaveAccessibleName('Example Cedar Holdings in Sample Beach Co-Invest I');
    const cost = within(panel).getByRole('row', { name: /^Cost/ });
    expect(cost).toHaveTextContent('$5,000,000 was $4,500,000');
    expect(cost).toHaveTextContent(/[A-Z]5$/);
    expect(within(panel).getByRole('row', { name: /^As of/ })).toHaveTextContent('The title in');
    expect(within(panel).getByRole('row', { name: /^Vehicle/ })).toHaveTextContent('On record');
    await userEvent.click(within(panel).getByRole('button', { name: 'Next row' }));
    expect(panel).toHaveAccessibleName('Sample Dune Logistics in Example Shore Income Fund');
    await userEvent.click(within(panel).getByRole('button', { name: 'Leave this row out' }));
    await screen.findByText(
      'Holdings schedule, 41 rows: 38 new, 2 changed, 1 to settle.',
      {},
      { timeout: 3000 },
    );
    const left = card('left-out');
    expect(left).toHaveTextContent('Row 6');
    await userEvent.click(within(left).getByRole('button', { name: 'Read row 6 again' }));
    await screen.findByText(
      'Holdings schedule, 42 rows: 38 new, 3 changed, 1 to settle.',
      {},
      { timeout: 3000 },
    );
  });

  it('asks once for what a sheet does not say, and the rows only name it', async () => {
    await open(STAND_IN_FILES.tracker);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('6 left');
    expect(asked).toHaveTextContent('This sheet names no currency.');
    expect(asked).toHaveTextContent('What are the rows of People?');
    // Six rows wait for the same two things: said over them, and not on each.
    expect(card('rows')).toHaveTextContent('6 rows wait for As of and Currency, asked above.');
    expect(
      within(card('rows')).getByRole('row', {
        name: /Example Growth Partners III for Trial Primary Program 2021/,
      }),
    ).not.toHaveTextContent('asked above');
    fireEvent.change(within(asked).getByLabelText('As of'), { target: { value: '2026-09-30' } });
    await settled();
    await waitFor(() => expect(asked).toHaveTextContent('5 left'), { timeout: 3000 });
    expect(card('rows')).toHaveTextContent('6 rows wait for Currency, asked above.');
    expect(lastReading().choices?.sheets).toEqual([
      { sheet: 'Commitments', use: true, fixed: { asOf: '2026-09-30' } },
    ]);
  });

  it('points at a total that its rows do not add up to, and says by how much', async () => {
    await open(STAND_IN_FILES.tracker);
    expect(card('totals-apart')).toHaveTextContent(
      'A total in the file is not what its rows add up to.',
    );
    expect(card('left-out')).toHaveTextContent('1,000,000 apart');
  });

  it('shows the rows with a problem of their own when asked', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    await open(STAND_IN_FILES.tracker);
    await userEvent.click(within(card('to-settle')).getByRole('button', { name: 'Show it' }));
    await waitFor(() => expect(scrolled).toHaveBeenCalledWith({ block: 'start' }));
    expect(within(card('rows')).getByRole('button', { name: /^To settle/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(card('rows')).toHaveTextContent('A10"31 Feb 2026" is not a date.');
  });

  it('folds how a sheet was read when it is sure, and opens it when it is not', async () => {
    await open(STAND_IN_FILES.tracker);
    const how = within(card('how-read'));
    const sheet = (name: string): HTMLElement => {
      const found = how.getByText(name, { selector: '.pb-book-sheet-name' }).closest('details');
      if (found === null) throw new Error(`${name} folds`);
      return found;
    };
    expect(sheet('Commitments')).not.toHaveAttribute('open');
    expect(sheet('Commitments')).toHaveTextContent(
      'Read as fund commitments, 6 rows, headings in row 3',
    );
    expect(sheet('Cash flows 2026')).toHaveAttribute('open');
    expect(sheet('Cash flows 2026')).toHaveTextContent('Check this');
    expect(within(sheet('Cash flows 2026')).getByLabelText('Amounts are')).toHaveTextContent(
      'In thousands',
    );
  });

  it('reads the file again with a column that holds something else', async () => {
    await open(STAND_IN_FILES.tracker);
    const column = screen.getByRole('combobox', { name: 'What column F, Comment, holds' });
    await userEvent.click(column);
    await userEvent.click(await screen.findByRole('option', { name: 'Left out' }));
    await settled();
    await waitFor(
      () =>
        expect(lastReading().choices?.sheets).toEqual([
          { sheet: 'Cash flows 2026', use: true, columns: { F: null } },
        ]),
      { timeout: 3000 },
    );
    await waitFor(() => expect(card('left-out')).toHaveTextContent('Cash flows 2026, column F'), {
      timeout: 3000,
    });
  });

  it('takes a file in, adds what is ready and goes to its page', async () => {
    await open(STAND_IN_FILES.holdings);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Add 41 rows' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(navigate).toHaveBeenCalledWith({
      to: '/data/files/$id',
      params: { id: expect.any(String) },
    });
    expect(api.records('holding')).toHaveLength(41);
  });

  it('says that nothing was added when the file is refused, and stays on the page', async () => {
    await open(STAND_IN_FILES.holdings);
    api.once(/\/book\/files$/, () => ({
      status: 503,
      body: { type: 'about:blank', title: 'Unavailable', status: 503, request_id: 'test' },
    }));
    await userEvent.click(within(bar()).getByRole('button', { name: 'Add 41 rows' }));
    expect(await screen.findByText(/^Nothing was added\./)).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('leaves a locked value for an approver, and asks an approver for the reason', async () => {
    await open(STAND_IN_FILES.values);
    expect(bar()).toHaveTextContent('1 row changes a locked value and is left for an approver.');
    cleanup();
    forgetHeldFiles();
    api.signIn(['operations', 'approver']);
    await open(STAND_IN_FILES.values);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Add to the book' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('1 row of this file changes a value that is locked.');
    await userEvent.type(within(dialog).getByRole('textbox'), 'The audited statement arrived');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to the book' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(sentPosts().find(([path]) => path.endsWith('/commands'))?.[1]).toEqual({
      command: 'approve',
      reason: 'The audited statement arrived',
    });
  });

  it('lets the deal team see what a file holds, and says who can add it', async () => {
    api.signIn(['deal_team']);
    await open(STAND_IN_FILES.holdings);
    const add = within(bar()).getByRole('button', { name: 'Add 41 rows' });
    expect(add).toHaveAttribute('aria-disabled', 'true');
    expect(bar()).toHaveTextContent('Needs operations');
    expect(within(bar()).queryByRole('button', { name: 'Send for review' })).toBeNull();
  });

  it('offers to start over when the answers cannot be read', async () => {
    await open(STAND_IN_FILES.holdings);
    api.once(/\/book\/readings$/, () => ({
      status: 422,
      body: {
        type: 'about:blank',
        title: 'Not accepted',
        status: 422,
        detail: 'A choice names a sheet the file does not have.',
        request_id: 'test',
      },
    }));
    await userEvent.click(within(card('to-settle')).getByRole('button', { name: 'A new one' }));
    const notice = await screen.findByTestId('not-read', {}, { timeout: 3000 });
    expect(notice).toHaveTextContent('A choice names a sheet the file does not have.');
    expect(within(bar()).getByRole('button', { name: /^Add/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await userEvent.click(within(notice).getByRole('button', { name: /Start over/ }));
    await waitFor(() => expect(screen.queryByTestId('not-read')).toBeNull(), { timeout: 3000 });
    expect(within(bar()).getByRole('button', { name: 'Add 41 rows' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('says so when the file is no longer on the page, and leads back', async () => {
    renderWithQuery(<ReadingPage />);
    expect(await screen.findByTestId('file-gone')).toHaveTextContent(
      'This file is no longer on the page',
    );
    expect(screen.getByRole('link', { name: 'Go to Add files' })).toHaveAttribute(
      'href',
      '/data/add',
    );
  });
});
