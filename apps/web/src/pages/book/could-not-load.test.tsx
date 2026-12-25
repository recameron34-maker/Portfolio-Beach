import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BookFile } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { AddFilesPage } from './AddFiles.js';
import { FileTakenInPage } from './FileTakenIn.js';
import { forgetHeldFiles } from './held-files.js';
import { ReadingPage } from './Reading.js';
import { RecordListPage } from './RecordList.js';
import { RecordsPage } from './Records.js';
import { STAND_IN_FILES } from './test-api.js';

/** What the address names, which the pages of one file or one kind read. */
const address = vi.hoisted(() => ({ params: {} }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => address.params,
}));

let api: BookApi;
let client: QueryClient;
const open = (page: ReactElement): void => {
  render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
};
const tryAgain = (): Promise<void> =>
  userEvent.click(screen.getByRole('button', { name: 'Try again' }));

beforeEach(() => {
  setCredential('ops.one');
  address.params = {};
  api = mockBookApi();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  forgetHeldFiles();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

const PAGES: readonly [name: string, page: ReactElement, params: Record<string, string>][] = [
  ['Add files', <AddFilesPage key="a" />, {}],
  ['What was read', <ReadingPage key="b" />, { key: 'gone' }],
  ['A file taken in', <FileTakenInPage key="c" />, { id: 'gone' }],
  ['Records', <RecordsPage key="d" />, {}],
  ['The records of a kind', <RecordListPage key="e" />, { kind: 'cash_flow' }],
];

describe('while it is not known who is signed in', () => {
  it.each(PAGES)('%s says that the portal did not answer, and asks again', async (_, page, at) => {
    address.params = at;
    api.connect(false);
    open(page);
    const failed = await screen.findByTestId('error-state');
    expect(failed).toHaveTextContent('This page could not load');
    expect(failed).toHaveTextContent('The portal did not answer.');
    // Nothing is said about a role that nobody named.
    expect(document.body).not.toHaveTextContent(/operations|deal team|auditors/i);
    api.connect(true);
    await tryAgain();
    await waitFor(() => expect(screen.queryByTestId('error-state')).toBeNull());
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
  });
});

describe('what a page of the book could not load', () => {
  it('is asked for again on a file taken in', async () => {
    const body = { fileName: STAND_IN_FILES.values, contentBase64: 'AAAA' };
    const file = api.answer('POST', '/api/v1/book/files', body)?.body as BookFile;
    address.params = { id: file.id };
    api.fail(/\/book\/files\/[^/]+$/, 'The service is starting.');
    open(<FileTakenInPage />);
    expect(await screen.findByTestId('error-state')).toHaveTextContent('File could not load');
    await tryAgain();
    expect(await screen.findByTestId('rows')).toBeInTheDocument();
  });

  it('is asked for again on the list of files taken in', async () => {
    api.fail(/\/intake\/files/, 'The service is starting.');
    open(<AddFilesPage />);
    expect(await screen.findByText(/^The files taken in could not load/)).toBeInTheDocument();
    await tryAgain();
    expect(await screen.findByRole('table', { name: 'Taken in before' })).toBeInTheDocument();
  });

  it('is asked for again on the records of a kind', async () => {
    address.params = { kind: 'cash_flow' };
    api.fail(/\/book\/records\//, 'The service is starting.');
    open(<RecordListPage />);
    // On the card of the list, where its rows would be: no second card, and the search stays.
    const failed = await screen.findByText('Cash flows could not load: The service is starting.');
    const card = failed.closest('.pb-card');
    expect(card).toContainElement(screen.getByRole('button', { name: 'Try again' }));
    expect(card).toContainElement(screen.getByRole('searchbox', { name: 'Search by name' }));
    expect(screen.queryByTestId('error-state')).toBeNull();
    await tryAgain();
    expect(await screen.findByRole('table', { name: 'Cash flows' })).toBeInTheDocument();
  });

  it('leaves the files taken in in sight when it was the list once more', async () => {
    open(<AddFilesPage />);
    await screen.findByRole('table', { name: 'Taken in before' });
    api.fail(/\/intake\/files/, 'The service is starting.');
    await act(() => client.invalidateQueries({ queryKey: ['intake-files'] }));
    expect(await screen.findByTestId('may-be-behind')).toHaveTextContent(
      'What was taken in last may be missing from it.',
    );
    expect(screen.getByRole('table', { name: 'Taken in before' })).toBeInTheDocument();
    await tryAgain();
    await waitFor(() => expect(screen.queryByTestId('may-be-behind')).toBeNull());
  });

  it('is not told in the words of the browser, where it is the counts of the records', async () => {
    const lost = (): never => {
      throw new TypeError('Failed to fetch');
    };
    // It is asked for once more by itself.
    api.once(/\/book\/records$/, lost);
    api.once(/\/book\/records$/, lost);
    open(<RecordsPage />);
    expect(await screen.findByText(/^The number of records could not load/)).toHaveTextContent(
      'The portal did not answer.',
    );
    expect(document.body).not.toHaveTextContent('Failed to fetch');
  });
});
