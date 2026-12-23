import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DocumentSummary } from '@pb/contracts';
import { mockApi, ok, problemFixture } from '../../test/api-mock.js';
import type { MockResponse } from '../../test/api-mock.js';
import { DEAL_ID, dealDocumentFixture, dealDocumentPageFixture } from '../../test/fixtures-deal.js';
import { rolePrincipal, sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { docTypeTaxonomyFixture, expectedPageFixture } from '../documents/fixtures.js';
import { DocumentsTab } from './DocumentsTab.js';

/* The documents of a position where people add them: a file added here is filed for the position. */

const env = vi.hoisted(() => ({ previewMode: false, privateMode: true }));
vi.mock('../../app/env.js', () => env);
vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { DEAL_ID: id } = await import('../../test/fixtures-deal.js');
  const base = routerMock();
  const BaseLink = base.Link as (props: { to: string; children?: ReactNode }) => ReactNode;
  return {
    ...base,
    useParams: () => ({ id }),
    Link: (props: { to: string; href?: string; children?: ReactNode }) =>
      props.href === undefined ? BaseLink(props) : <a href={props.href}>{props.children}</a>,
  };
});

const TIMEOUT = { timeout: 15_000 };
const LIST = '/api/v1/documents';
const MODEL = dealDocumentFixture({
  title: 'Trial operating model',
  fileName: 'Trial operating model.xlsx',
  docType: 'doc_type.other',
  latestRun: null,
});

let onRecord: DocumentSummary[];
const open = (
  roles: Parameters<typeof rolePrincipal>[0] = ['deal_team'],
  added: () => MockResponse = () => {
    onRecord = [MODEL];
    return { status: 201, body: { document: { ...MODEL, duplicates: [] }, alreadyHere: false } };
  },
): void => {
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(roles)),
    '/api/v1/taxonomy': ok(docTypeTaxonomyFixture()),
    '/api/v1/expected-documents': ok(expectedPageFixture([])),
    [LIST]: (_url, method) => (method === 'POST' ? added() : ok(dealDocumentPageFixture(onRecord))),
  });
  renderWithQuery(<DocumentsTab />);
};
const choose = async (dialog: HTMLElement, file: File): Promise<void> => {
  const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error('no way to choose a file');
  await userEvent.upload(input, file);
};

beforeEach(() => {
  onRecord = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the documents of a position in the private portal', () => {
  it('says how a document gets here, in the words of this portal', async () => {
    open();
    const empty = await screen.findByTestId('deal-documents-empty', {}, TIMEOUT);
    expect(empty).toHaveTextContent(
      'A statement, a notice or a report added under Add files is kept here with the figures read from it. Any other file is added here.',
    );
    expect(document.body.textContent).not.toMatch(/\bindex|document store|\bhub\b|tracker/i);
    expect(screen.getByRole('link', { name: 'All documents' })).toHaveAttribute(
      'href',
      '/documents',
    );
  });

  it('takes a file in with what it is and its date, filed for this position', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add a document' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a document' });
    // What it is comes first: a file is never filed as nobody knows what.
    expect(within(dialog).getByRole('button', { name: 'Choose the file' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'What it is' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Other' }, TIMEOUT));
    fireEvent.change(within(dialog).getByLabelText('The quarter or date it is about'), {
      target: { value: '2026-09-30' },
    });
    await choose(dialog, new File(['cells'], 'Trial operating model.xlsx'));
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()).toEqual([
      [
        LIST,
        {
          fileName: 'Trial operating model.xlsx',
          contentBase64: btoa('cells'),
          filedAs: {
            docType: 'doc_type.other',
            investmentId: DEAL_ID,
            periodEnd: '2026-09-30',
          },
        },
      ],
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The page is given back to a screen reader a moment after the form has left it.
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Trial operating model is added to the documents.',
    );
    expect(await screen.findByRole('link', { name: 'Trial operating model' })).toBeInTheDocument();
  });

  it('takes a file whatever its name: one too long is cut, and what nobody sees is left out', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add a document' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a document' });
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'What it is' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Other' }, TIMEOUT));
    await choose(
      dialog,
      new File(['cells'], `Trial \u0096 model ${'of a plan '.repeat(20)}v2.xlsx`),
    );
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    const [, sent] = sentPosts()[0] as [string, { fileName: string }];
    expect(sent.fileName).toMatch(/^Trial {2}model of a plan .*v2\.xlsx$/);
    expect(sent.fileName.length).toBeLessThanOrEqual(200);
  });

  it('sets no hidden stop for the Tab key on the page before the form is opened', async () => {
    open();
    await screen.findByRole('button', { name: 'Add a document' });
    await screen.findByTestId('deal-documents-empty', {}, TIMEOUT);
    // Fluent's focus manager sets two around a page that has a dialog, open or not: hidden from a
    // screen reader and still reached with the Tab key.
    expect(document.querySelectorAll('[data-tabster-dummy]')).toHaveLength(0);
  });

  it('keeps the form open with the reason when the file is not taken', async () => {
    open(['operations'], () => ({
      status: 200,
      body: { document: null, alreadyHere: true },
    }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add a document' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'What it is' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Other' }, TIMEOUT));
    await choose(dialog, new File(['cells'], 'Trial operating model.xlsx'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This file is kept already, among documents you cannot open.',
    );
  });

  it.each([
    ['was not taken', false, /not a file the portal can keep/],
    ['is added after all', true, /^Trial operating model is added to the documents\.$/],
  ])('says beside the list what came of a file that %s once the form is closed', async (...is) => {
    const [, isTaken, words] = is;
    open(['deal_team'], () => {
      if (isTaken) onRecord = [MODEL];
      return isTaken
        ? { status: 201, body: { document: { ...MODEL, duplicates: [] }, alreadyHere: false } }
        : {
            status: 422,
            body: {
              ...problemFixture(501, LIST),
              status: 422,
              title: 'Not taken',
              detail: 'This is not a file the portal can keep.',
            },
          };
    });
    // A large file on a slow line: the person does not wait for it with the form open.
    const answer = vi.mocked(fetch).getMockImplementation()!;
    let arrive = (): void => undefined;
    const sending = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (init?.method === 'POST') await sending;
      return answer(input, init);
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Add a document' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'What it is' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Other' }, TIMEOUT));
    await choose(dialog, new File(['cells'], 'Trial operating model.xlsx'));
    await within(dialog).findByText('Adding Trial operating model.xlsx');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    arrive();
    const said = await screen.findByTestId('deal-documents-status');
    await waitFor(() => expect(said).toHaveTextContent(words));
  });

  it('is read by a viewer, who adds nothing', async () => {
    open(['viewer']);
    await screen.findByTestId('deal-documents-empty', {}, TIMEOUT);
    expect(screen.queryByRole('button', { name: 'Add a document' })).toBeNull();
    expect(screen.getByTestId('deal-documents-empty')).toHaveTextContent(
      'Statements, notices, reports and other files about this position are kept here once they are added.',
    );
  });
});
