import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookFile, DocumentDetail, Principal } from '@pb/contracts';
import { failing, mockApi, ok, okBytes } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { rolePrincipal, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { STAND_IN_FILES, standInBook } from '../book/test-api.js';
import type { StandInBook } from '../book/test-api.js';
import { DocumentDetailPage } from './DocumentDetail.js';
import {
  DOC_ID,
  docTypeTaxonomyFixture,
  documentDetailFixture,
  documentPagesFixture,
} from './fixtures.js';

/* What was read from a document stands on its own page beside the paper, in the private portal
   (decision 0041, D24): the rows, their page and what became of them. */

const at = vi.hoisted((): { id: string; search: { page?: number } } => ({ id: '', search: {} }));
vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: at.id }),
  useSearch: () => at.search,
}));

let book: StandInBook;
/** A file taken in, whose rows wait. */
const takeIn = (fileName: string): BookFile =>
  book.answer('POST', '/api/v1/book/files', { fileName, contentBase64: 'AAAA' })?.body as BookFile;
const taken = ({ id, receivedAt }: BookFile, day?: string) => ({
  fileId: id,
  receivedAt: day ?? receivedAt,
});

/** The page of a document, for one of the seats, perhaps for one of its pages. */
async function open(
  given: Partial<DocumentDetail>,
  {
    as = ['operations'],
    page,
    routes = {},
  }: { as?: Principal['roles']; page?: number; routes?: MockRoutes } = {},
): Promise<void> {
  const doc = documentDetailFixture({ latestRun: null, duplicates: [], ...given });
  at.id = doc.id;
  at.search = page === undefined ? {} : { page };
  const path = `/api/v1/documents/${doc.id}`;
  mockApi(
    {
      '/api/v1/auth/me': ok(rolePrincipal(as)),
      '/api/v1/taxonomy': ok(docTypeTaxonomyFixture()),
      [path]: ok(doc),
      [`${path}/pages`]: ok(documentPagesFixture({ documentId: doc.id })),
      [`${path}/file`]: okBytes(new TextEncoder().encode('%PDF-1.7 made up'), 'application/pdf'),
      ...routes,
    },
    (url, method, body) => book.answer(method, `${url.pathname}${url.search}`, body),
  );
  renderWithQuery(<Shown />);
  await screen.findByTestId('document-banner');
}
/** The page stays where it is when it goes on to another document, as it does under the router. */
const page = { goTo: (_id: string): void => undefined };
function Shown(): ReactNode {
  const [, setId] = useState(at.id);
  useEffect(() => {
    page.goTo = (id) => {
      at.id = id;
      setId(id);
    };
  }, []);
  return <DocumentDetailPage />;
}
const askedOfBook = (): string[] =>
  sentRequests()
    .map(([path]) => path)
    .filter((path) => path.includes('/book/'));
/** The rows, once they are read: until then the card says that they are on their way. */
const rowsRead = async (): Promise<HTMLElement> => {
  await screen.findByRole('link', { name: 'Open the file as it was taken in' });
  return screen.getByTestId('rows');
};
const frame = (): HTMLElement | null => screen.getByTestId('paper').querySelector('iframe');

beforeEach(() => {
  book = standInBook({ roles: () => ['operations'] });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:paper');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'pdfViewerEnabled');
});

describe('what was read from a document', () => {
  it('is its rows, with what became of each, and leads to the file they came in as', async () => {
    const file = takeIn(STAND_IN_FILES.report);
    await open({ takenInAs: [taken(file)] });
    const rows = await rowsRead();
    expect(within(rows).getByRole('heading', { name: 'What was read from it' })).toBeVisible();
    expect(rows).toHaveTextContent(/4 waiting\. Taken in /);
    const [first] = within(rows).getAllByRole('row').slice(1);
    expect(within(first!).getByRole('button', { name: /^Trial Cedar Holdings/ })).toBeVisible();
    // Which row of the paper, its page, and what became of it.
    const cells = within(first!).getAllByRole('cell');
    expect([cells[0], cells[1], cells.at(-1)].map((cell) => cell?.textContent)).toEqual([
      '1',
      '2',
      'Waiting',
    ]);
    expect(within(rows).getByRole('columnheader', { name: 'Page' })).toBeVisible();
    expect(
      within(rows).getByRole('link', { name: 'Open the file as it was taken in' }),
    ).toHaveAttribute('href', `/data/files/${file.id}`);
    // What is done with a row is done on the page of the file.
    expect(screen.queryByRole('button', { name: /^(?:Add|Turn down) / })).toBeNull();
  });

  it('stands beside the paper, which turns to the page of a figure', async () => {
    await open({ takenInAs: [taken(takeIn(STAND_IN_FILES.statement))] });
    const rows = await rowsRead();
    expect(within(rows).getByRole('heading', { name: 'What was read from it' })).toBeVisible();
    expect(within(rows).getByRole('row', { name: /^Closing balance/ })).toHaveTextContent(
      '$20,050,000',
    );
    await waitFor(() => expect(frame()).not.toBeNull());
    await userEvent.click(within(rows).getAllByRole('button', { name: /^Page 2/ })[0]!);
    expect(frame()).toHaveAttribute('src', 'blob:paper#page=2&view=FitH&navpanes=0');
  });

  it('stays at the page the person came for, until they choose another', async () => {
    await open({ takenInAs: [taken(takeIn(STAND_IN_FILES.statement))] }, { page: 3 });
    const rows = await rowsRead();
    await waitFor(() =>
      expect(frame()).toHaveAttribute('src', 'blob:paper#page=3&view=FitH&navpanes=0'),
    );
    // The text of the paper opens at the same page.
    expect(await screen.findByTestId('document-page-text')).toHaveTextContent('Headcount 410');
    await userEvent.click(within(rows).getAllByRole('button', { name: /^Page 2/ })[0]!);
    expect(frame()).toHaveAttribute('src', 'blob:paper#page=2&view=FitH&navpanes=0');
  });

  it('is shown beside its own paper when one document leads to another and back', async () => {
    // The address says how long the file behind it is, and so which of the two it is.
    vi.spyOn(URL, 'createObjectURL').mockImplementation((file) => `blob:${(file as Blob).size}`);
    const [one, other] = [10, 20].map((length) =>
      okBytes(new Uint8Array(length), 'application/pdf'),
    );
    const next = documentDetailFixture({
      id: DOC_ID.notice,
      title: 'The statement after it',
      takenInAs: [],
    });
    const path = `/api/v1/documents/${next.id}`;
    await open(
      { id: DOC_ID.report, title: 'The statement before it', takenInAs: [] },
      {
        page: 1,
        routes: {
          [`/api/v1/documents/${DOC_ID.report}/file`]: one!,
          [path]: ok(next),
          [`${path}/pages`]: ok(documentPagesFixture({ documentId: next.id })),
          [`${path}/file`]: other!,
        },
      },
    );
    for (const [id, title, address] of [
      [DOC_ID.report, 'The statement before it', 'blob:10'],
      [DOC_ID.notice, 'The statement after it', 'blob:20'],
      [DOC_ID.report, 'The statement before it', 'blob:10'],
    ] as const) {
      act(() => page.goTo(id));
      expect(await screen.findByRole('heading', { level: 1, name: title })).toBeVisible();
      await waitFor(() =>
        expect(frame()).toHaveAttribute('src', `${address}#page=1&view=FitH&navpanes=0`),
      );
    }
  });

  it('names the other times it was taken in', async () => {
    const [before, last] = [takeIn(STAND_IN_FILES.statement), takeIn(STAND_IN_FILES.report)];
    await open({
      takenInAs: [taken(last), taken(before, '2025-07-02T09:00:00.000Z')],
    });
    const rows = await rowsRead();
    expect(rows).toHaveTextContent('It was taken in before as well: Jul 2, 2025.');
    expect(within(rows).getByRole('link', { name: 'Jul 2, 2025' })).toHaveAttribute(
      'href',
      `/data/files/${before.id}`,
    );
  });

  it('is a link alone for a workbook, whose rows can be thousands', async () => {
    const file = takeIn(STAND_IN_FILES.holdings);
    await open({
      fileName: STAND_IN_FILES.holdings,
      pageCount: null,
      takenInAs: [taken(file, '2025-07-02T09:00:00.000Z')],
    });
    const card = screen.getByTestId('read-from-it');
    expect(card).toHaveTextContent('It was taken in Jul 2, 2025. Open its rows.');
    expect(within(card).getByRole('link', { name: 'Open its rows' })).toHaveAttribute(
      'href',
      `/data/files/${file.id}`,
    );
    expect(askedOfBook()).toEqual([]);
    expect(screen.queryByTestId('paper')).toBeNull();
  });

  it('says why its rows could not load, and leaves the rest of the page standing', async () => {
    const file = takeIn(STAND_IN_FILES.statement);
    const path = `/api/v1/book/files/${file.id}`;
    await open({ takenInAs: [taken(file)] }, { routes: { [path]: failing(501, path) } });
    expect(await screen.findByTestId('read-unavailable')).toBeVisible();
    expect(await screen.findByTestId('document-page-text')).toHaveTextContent('Quarterly Report');
  });
});

describe('a document nothing was read from', () => {
  it('says where its figures are read, to whoever adds files, when it is a paper of figures', async () => {
    await open({ takenInAs: [] });
    const card = screen.getByTestId('read-from-it');
    expect(card).toHaveTextContent(
      'Nothing read from it is shown here yet. Its figures are read when the file is added on Add files.',
    );
    expect(within(card).getByRole('link', { name: 'Add files' })).toHaveAttribute(
      'href',
      '/data/add',
    );
    expect(screen.queryByTestId('paper')).toBeNull();
  });

  it.each([
    ['a viewer', { takenInAs: [] }, ['viewer' as const]],
    ['a memo', { takenInAs: [], docType: 'doc_type.investment_memo' }, ['operations' as const]],
    ['a document whose files are not told', {}, ['operations' as const]],
  ])('says nothing of it for %s', async (_who, given, as) => {
    await open(given, { as });
    expect(screen.queryByTestId('read-from-it')).toBeNull();
    expect(screen.queryByTestId('rows')).toBeNull();
  });

  it('is still shown at the page somebody came for', async () => {
    await open({ takenInAs: [], docType: 'doc_type.investment_memo' }, { page: 4 });
    await waitFor(() =>
      expect(frame()).toHaveAttribute('src', 'blob:paper#page=4&view=FitH&navpanes=0'),
    );
  });
});
