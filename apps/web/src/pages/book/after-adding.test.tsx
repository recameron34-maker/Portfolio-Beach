import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setCredential } from '../../app/session.js';
import { fileNamed, mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate } from '../../test/router-mock.js';
import { AddFilesPage } from './AddFiles.js';
import { forgetHeldFiles, holdFiles } from './held-files.js';
import { ReadingPage } from './Reading.js';
import { STAND_IN_FILES } from './test-api.js';
import type { StandInAnswer } from './test-api.js';

/*
 * What a person is told of a file once they pressed Add, wherever they went from there: the page
 * they pressed it on, the list of files, or that page again by the browser's Back.
 */
vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { useHeldFiles } = await import('./held-files.js');
  return { ...routerMock(), useParams: () => ({ key: useHeldFiles()[0]?.key ?? 'gone' }) };
});

let api: BookApi;

const press = (name: string | RegExp): Promise<void> =>
  userEvent.click(screen.getByRole('button', { name }));
async function openReading(name: string): Promise<void> {
  act(() => holdFiles([fileNamed(name)]));
  renderWithQuery(<ReadingPage />);
  await screen.findByTestId('add-bar');
}
/** The person goes to the list of files, whatever the page they were on is doing. */
async function toAddFiles(name: string): Promise<HTMLElement> {
  cleanup();
  renderWithQuery(<AddFilesPage />);
  const list = await screen.findByRole('list', { name: 'Files to add' });
  const line = within(list).getByText(name, { selector: '.pb-book-file-name' }).closest('li');
  if (line === null) throw new Error(`${name} has a line`);
  return line;
}
const down = (status: number, detail: string): StandInAnswer => ({
  status,
  body: { type: 'about:blank', title: 'Not now', detail, status, request_id: 'r' },
});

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
});

const leadsToIt = (where: HTMLElement): void =>
  expect(within(where).getByRole('link', { name: 'See what became of it' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/data\/files\/[0-9a-f-]{36}$/),
  );

describe('after a file was sent for review', () => {
  it('does not call it added on the list of files, and leads to its rows', async () => {
    await openReading(STAND_IN_FILES.values);
    await press('Send for review');
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    const line = await toAddFiles(STAND_IN_FILES.values);
    expect(line).toHaveTextContent('Not added yet');
    expect(line).toHaveTextContent('Its rows are not in the book until someone adds them.');
    leadsToIt(line);
    // Someone else adds them while the page is looked at again.
    const [, id = ''] =
      /files\/([0-9a-f-]+)$/.exec(within(line).getByRole('link').getAttribute('href') ?? '') ?? [];
    api.answer('POST', `/api/v1/book/files/${id}/commands`, { command: 'approve' });
    const later = await toAddFiles(STAND_IN_FILES.values);
    await waitFor(() => expect(later).toHaveTextContent('Partly added'));
    expect(later).toHaveTextContent(
      'Some of its rows are not in the book until someone adds them.',
    );
  });

  it('says what became of it on the page it was sent from, and not that it is in the book', async () => {
    await openReading(STAND_IN_FILES.values);
    await press('Send for review');
    const gone = await screen.findByTestId('file-gone');
    expect(gone).toHaveTextContent('This file was taken in');
    expect(gone).toHaveTextContent('1 already on record, 3 waiting.');
    expect(gone).not.toHaveTextContent('Add it again');
    leadsToIt(document.body);
  });

  it('says that it is not known, when no answer came back', async () => {
    await openReading(STAND_IN_FILES.values);
    api.connect(false);
    await press('Send for review');
    await waitFor(() =>
      expect(screen.getByTestId('reading-status')).toHaveTextContent(
        'No answer came back, so it is not known whether that was done.',
      ),
    );
  });
});

describe('after a part of a file was added', () => {
  it('says on the list of files that some of it waits', async () => {
    await openReading(STAND_IN_FILES.values);
    await press(/^Add/);
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    const line = await toAddFiles(STAND_IN_FILES.values);
    expect(line).toHaveTextContent('Partly added');
    expect(line).toHaveTextContent('Some of its rows are not in the book until someone adds them.');
  });

  it('says so of a file that was taken in and whose rows were then refused', async () => {
    await openReading(STAND_IN_FILES.holdings);
    api.once(/\/commands$/, () => down(409, 'A row no longer matches the record.'));
    await press('Add 41 rows');
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    const line = await toAddFiles(STAND_IN_FILES.holdings);
    await waitFor(() =>
      expect(line).toHaveTextContent('Its rows are not in the book until someone adds them.'),
    );
    leadsToIt(line);
  });
});

describe('leaving the page while a file is added', () => {
  it('says on the list of files that it is being added, and keeps it from being removed', async () => {
    await openReading(STAND_IN_FILES.flows);
    const answer = api.hold(/\/book\/files$/);
    api.once(/\/book\/files$/, () => down(503, 'The book is busy.'));
    await press(/^Add/);
    const line = await toAddFiles(STAND_IN_FILES.flows);
    expect(line).toHaveTextContent('Its rows are being added to the book.');
    expect(line).toHaveTextContent('Adding');
    expect(within(line).getByRole('button', { name: /^Remove/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(line).queryByRole('button', { name: /^Check and add/ })).toBeNull();
    await act(answer);
    // The page it was added from is gone. Who left it is told all the same.
    await waitFor(() => expect(line).toHaveTextContent('Not added'));
    expect(line).toHaveTextContent('Nothing was added.');
    expect(line).toHaveTextContent('The book is busy.');
    expect(within(line).getByRole('button', { name: /^Check and add/ })).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('says what was added on the list of files, and does not take the person away from it', async () => {
    await openReading(STAND_IN_FILES.flows);
    const answer = api.hold(/\/book\/files$/);
    await press(/^Add/);
    const line = await toAddFiles(STAND_IN_FILES.flows);
    await act(answer);
    // Two rows are left to settle, so it stays; what was added is on record now.
    await waitFor(() => expect(line).toHaveTextContent('198 already on record, 2 to settle.'));
    leadsToIt(line);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows the failure on the page of the file when the person comes back to it', async () => {
    await openReading(STAND_IN_FILES.flows);
    const answer = api.hold(/\/book\/files$/);
    api.once(/\/book\/files$/, () => down(503, 'The book is busy.'));
    await press(/^Add/);
    await toAddFiles(STAND_IN_FILES.flows);
    await act(answer);
    cleanup();
    renderWithQuery(<ReadingPage />);
    expect(await screen.findByTestId('reading-status')).toHaveTextContent('Nothing was added.');
    // Pressed again, the old failure is gone at once.
    await press(/^Add/);
    expect(screen.queryByText(/Nothing was added\. The book is busy/)).toBeNull();
    await waitFor(() => expect(navigate).toHaveBeenCalled());
  });

  it('lets nobody add a file a second time while it is being added', async () => {
    await openReading(STAND_IN_FILES.flows);
    const answer = api.hold(/\/book\/files$/);
    api.once(/\/book\/files$/, () => down(503, 'The book is busy.'));
    await press(/^Add/);
    cleanup();
    renderWithQuery(<ReadingPage />);
    const bar = await screen.findByTestId('add-bar');
    expect(within(bar).getByRole('button', { name: 'Adding' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(bar).getByRole('button', { name: 'Send for review' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(bar).toHaveTextContent('Its rows are being added to the book.');
    await act(answer);
    await waitFor(() =>
      expect(within(bar).getAllByRole('button')[0]).not.toHaveAttribute('aria-disabled', 'true'),
    );
  });

  it('calls the button that was pressed by what it does', async () => {
    await openReading(STAND_IN_FILES.flows);
    const answer = api.hold(/\/book\/files$/);
    api.once(/\/book\/files$/, () => down(403, 'Not for this seat.'));
    await press('Send for review');
    const bar = screen.getByTestId('add-bar');
    expect(
      within(bar)
        .getAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual(['Add 186 rows', 'Sending']);
    expect(bar).toHaveTextContent('It is being sent for review.');
    await act(answer);
    await waitFor(() =>
      expect(screen.getByTestId('reading-status')).toHaveTextContent(
        'It was not sent for review. Your role cannot do this. Not for this seat.',
      ),
    );
  });
});
