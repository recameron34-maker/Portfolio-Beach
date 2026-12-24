import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { downloadOf, exportRoute, shownTable } from '../../test/downloads.js';
import {
  POSITION_ID,
  rolePrincipal,
  sentPosts,
  sentRequests,
} from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate, searchNow, setSearch } from '../../test/router-mock.js';
import { differences } from '../../test/same-table.js';
import { DocumentsPage } from './Documents.js';
import {
  DOC_ID,
  docTypeTaxonomyFixture,
  documentFixture,
  documentPageFixture,
  indexResultFixture,
  REPORT_FILE,
  REPORT_TITLE,
  RUN_ID_FIXTURE,
} from './fixtures.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const ME = '/api/v1/auth/me';
const TAXONOMY = '/api/v1/taxonomy';
const DOCUMENTS = '/api/v1/documents';
const INDEX = '/api/v1/documents/index';
/** Dropdown journeys drive Fluent popovers; give them room on a loaded test runner. */
const TIMEOUT = { timeout: 15_000 };

function routes(
  roles: Parameters<typeof rolePrincipal>[0] = ['operations'],
  overrides: MockRoutes = {},
): MockRoutes {
  return {
    [ME]: ok(rolePrincipal(roles)),
    [TAXONOMY]: ok(docTypeTaxonomyFixture()),
    [DOCUMENTS]: ok(documentPageFixture()),
    ...overrides,
  };
}

/** The document list requests sent so far, as their query strings. */
const listQueries = (): string[] =>
  sentRequests()
    .map(([url]) => url)
    .filter((url) => url.startsWith(`${DOCUMENTS}?`))
    .map((url) => url.slice(DOCUMENTS.length));

const table = (): HTMLElement => screen.getByRole('table', { name: 'Documents' });

async function pick(combobox: string, option: string): Promise<void> {
  await userEvent.click(screen.getByRole('combobox', { name: combobox }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

describe('documents hub', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists every document newest first with its type, subject, period, status, confidence and run', async () => {
    mockApi(routes());
    renderWithQuery(<DocumentsPage />);
    await screen.findByRole('table', { name: 'Documents' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Documents');
    expect(screen.getByRole('navigation', { name: 'Documents' })).toHaveTextContent('Review queue');
    expect(screen.getByTestId('documents-table')).toBe(table());
    expect(listQueries()).toEqual(['?limit=200']);
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual([
      'Title',
      'Type',
      'Company, fund or deal',
      'Period',
      'Status',
      'Received',
      'Confidence',
      'Latest run',
    ]);
    const rows = within(table()).getAllByRole('row');
    expect(rows).toHaveLength(5);
    expect(screen.getByText('4 documents')).toBeInTheDocument();

    // The report: linked to its position, classified, a succeeded run linked to its review page.
    const report = within(table()).getByRole('link', { name: REPORT_TITLE }).closest('tr')!;
    expect(within(report).getByRole('link', { name: REPORT_TITLE })).toHaveAttribute(
      'href',
      `/documents/${DOC_ID.report}`,
    );
    expect(within(report).getByText(REPORT_FILE)).toBeInTheDocument();
    expect(within(report).getByText('Quarterly financials')).toBeInTheDocument();
    expect(within(report).getByRole('link', { name: 'Meridian Data Partners' })).toHaveAttribute(
      'href',
      `/portfolio/${POSITION_ID.meridian}`,
    );
    expect(within(report).getByText('INV-0001')).toHaveClass('pb-key');
    expect(within(report).getByText('Jun 30, 2025')).toBeInTheDocument();
    expect(within(report).getByText('Jul 1, 2025')).toBeInTheDocument();
    expect(within(report).getByText('Classified')).toHaveClass('pb-badge-good');
    expect(within(report).getByText('97%')).toBeInTheDocument();
    expect(within(report).getByRole('link', { name: 'Succeeded' })).toHaveAttribute(
      'href',
      `/documents/extraction/${RUN_ID_FIXTURE}`,
    );

    // The scan: nothing linked, waiting for a person, no run.
    const scan = within(table()).getByRole('link', { name: 'scan_0042' }).closest('tr')!;
    expect(within(scan).getByText('Needs review')).toHaveClass('pb-badge-watch');
    expect(within(scan).getByText('30%')).toBeInTheDocument();
    expect(within(scan).getAllByText('-')).toHaveLength(4);

    // The copy: a Duplicate, no type or confidence of its own.
    const copy = within(table())
      .getByText(`${REPORT_FILE.slice(0, -4)} (1)`)
      .closest('tr')!;
    expect(within(copy).getByText('Duplicate')).toHaveClass('pb-badge-neutral');

    // The statement: linked to the fund through its sponsor.
    const statement = within(table()).getByText('Capital account statement').closest('tr')!;
    expect(within(statement).getByRole('link', { name: 'Kelpwood Fund IV' })).toHaveAttribute(
      'href',
      `/sponsors/${documentFixture().sponsorId}`,
    );
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('offers the index to operations and reports the counts; the list is read again', async () => {
    mockApi(
      routes(['operations'], {
        [INDEX]: ok(indexResultFixture()),
        [DOCUMENTS]: () =>
          ok(
            sentPosts().length === 0
              ? documentPageFixture([])
              : documentPageFixture([documentFixture()]),
          ),
      }),
    );
    renderWithQuery(<DocumentsPage />);
    await screen.findByTestId('documents-empty');
    expect(screen.getByText('No documents indexed yet')).toBeInTheDocument();
    expect(screen.queryByTestId('documents-read-only')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Index documents' }));
    expect(
      await screen.findByText('Indexed 77 documents, 1 duplicates, 0 unchanged (audited)'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('documents-action-status')).toHaveTextContent('Indexed 77');
    expect(sentPosts()).toEqual([[INDEX, undefined]]);
    await screen.findByRole('table', { name: 'Documents' });
    expect(within(table()).getAllByRole('row')).toHaveLength(2);
  });

  it('leads the deal team and operations to where a document is added by hand', async () => {
    for (const roles of [['deal_team'], ['operations']] as const) {
      mockApi(routes([...roles]));
      renderWithQuery(<DocumentsPage />);
      await screen.findByRole('table', { name: 'Documents' });
      navigate.mockClear();
      await userEvent.click(screen.getByRole('button', { name: 'Add documents' }));
      expect(navigate).toHaveBeenCalledWith({ to: '/data/add' });
      expect(screen.queryByTestId('documents-read-only')).not.toBeInTheDocument();
      // The store is indexed by operations alone.
      expect(screen.queryAllByRole('button', { name: 'Index documents' })).toHaveLength(
        roles[0] === 'operations' ? 1 : 0,
      );
      cleanup();
    }
  });

  it('tells any other role who adds documents; no way to add one', async () => {
    mockApi(routes(['viewer']));
    renderWithQuery(<DocumentsPage />);
    await screen.findByRole('table', { name: 'Documents' });
    expect(screen.queryByRole('button', { name: 'Index documents' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add documents' })).not.toBeInTheDocument();
    expect(screen.getByTestId('documents-read-only')).toHaveTextContent(
      'The deal team and operations add documents; your role reads them.',
    );
  });

  it('says why the index was refused', async () => {
    mockApi(routes(['operations'], { [INDEX]: failing(403, INDEX) }));
    renderWithQuery(<DocumentsPage />);
    await screen.findByRole('table', { name: 'Documents' });
    await userEvent.click(screen.getByRole('button', { name: 'Index documents' }));
    expect(
      await screen.findByText(
        'Index documents: Your role cannot do this. Your role may not read this',
      ),
    ).toBeInTheDocument();
  });

  it(
    'searches as words are typed, sends the filters to the API and keeps both in the address',
    TIMEOUT,
    async () => {
      mockApi(routes());
      renderWithQuery(<DocumentsPage />);
      await screen.findByRole('table', { name: 'Documents' });
      await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'Meridian');
      await waitFor(() => expect(listQueries()).toContain('?limit=200&q=Meridian'));
      // The words are asked for once they are typed, not letter by letter.
      expect(listQueries()).toHaveLength(2);
      await pick('Type', 'Quarterly financials');
      await waitFor(() =>
        expect(listQueries()).toContain(
          '?limit=200&q=Meridian&docType=doc_type.quarterly_financials',
        ),
      );
      await pick('Status', 'Needs review');
      await waitFor(() =>
        expect(listQueries()).toContain(
          '?limit=200&q=Meridian&docType=doc_type.quarterly_financials&reviewStatus=NeedsReview',
        ),
      );
      const period = screen.getByLabelText('Period end');
      await userEvent.type(period, '2025-06-30');
      await waitFor(() =>
        expect(listQueries()).toContain(
          '?limit=200&q=Meridian&docType=doc_type.quarterly_financials&reviewStatus=NeedsReview&periodEnd=2025-06-30',
        ),
      );
      expect(searchNow()).toEqual({
        q: 'Meridian',
        type: 'doc_type.quarterly_financials',
        status: 'NeedsReview',
        period: '2025-06-30',
      });
      // The type filter lists the active terms of the taxonomy only.
      await userEvent.click(screen.getByRole('combobox', { name: 'Type' }));
      expect(screen.queryByRole('option', { name: 'CIM' })).not.toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Other' })).toBeInTheDocument();
    },
  );

  it('says when nothing matches the filters', async () => {
    mockApi(routes(['viewer'], { [DOCUMENTS]: ok(documentPageFixture([])) }));
    renderWithQuery(<DocumentsPage />);
    await screen.findByTestId('documents-empty');
    const search = screen.getByRole('searchbox', { name: 'Search' });
    // Only the beginning of a text is searched, which the page says before and after.
    expect(search).toHaveAttribute('placeholder', 'Title, file name or start of the text');
    await userEvent.type(search, 'nothing');
    expect(await screen.findByText('No documents match')).toBeInTheDocument();
    expect(screen.getByTestId('documents-empty')).toHaveTextContent(
      'A document is found by its title, its file name and the first 2,000 characters of its text. Clear the search, or pick another type, status or period.',
    );
  });

  it('says nothing of the text of a document where nothing was searched for', async () => {
    setSearch({ status: 'NeedsReview' });
    mockApi(routes(['viewer'], { [DOCUMENTS]: ok(documentPageFixture([])) }));
    renderWithQuery(<DocumentsPage />);
    expect(await screen.findByTestId('documents-empty')).toHaveTextContent(
      /^No documents match\s*Pick another type, status or period\.$/,
    );
  });

  it('opens with the filters of the address', async () => {
    setSearch({ q: 'Meridian', status: 'NeedsReview', period: '2025-06-31' });
    mockApi(routes());
    renderWithQuery(<DocumentsPage />);
    await screen.findByRole('table', { name: 'Documents' });
    // A day the calendar does not have is no filter.
    expect(listQueries()).toEqual(['?limit=200&q=Meridian&reviewStatus=NeedsReview']);
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('Meridian');
  });

  it('takes every document away that matches, those on the next page included', async () => {
    setSearch({ q: 'Meridian', type: 'doc_type.quarterly_financials' });
    const pages = [documentPageFixture([documentFixture()], 'c1'), documentPageFixture(undefined)];
    mockApi(
      routes(['viewer'], {
        [DOCUMENTS]: (url) => ok(pages[url.searchParams.get('cursor') === 'c1' ? 1 : 0]),
        '/api/v1/exports': exportRoute,
      }),
    );
    renderWithQuery(<DocumentsPage />);
    await screen.findByRole('table', { name: 'Documents' });
    const { name, file } = await downloadOf('Documents');
    expect(name).toBe('documents-2025-08-15.xlsx');
    expect(file.rows).toHaveLength(5);
    expect(file.about.get('Filter: Search')).toBe('Meridian');
    expect(file.about.get('Filter: Type')).toBe('Quarterly financials');
    expect(sentPosts()).toEqual([
      [
        '/api/v1/exports',
        {
          list: 'documents',
          filters: { q: 'Meridian', type: 'doc_type.quarterly_financials' },
          rows: 5,
        },
      ],
    ]);
    // The same rows on the page once the rest is loaded.
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(within(table()).getAllByRole('row')).toHaveLength(6));
    expect(differences(shownTable('Documents'), file)).toEqual([]);
  });

  it('loads the next page on the cursor', async () => {
    const second = documentFixture({ id: DOC_ID.notice, title: 'Older notice' });
    mockApi(
      routes(['viewer'], {
        [DOCUMENTS]: (url) =>
          ok(
            url.searchParams.get('cursor') === 'c1'
              ? documentPageFixture([second])
              : documentPageFixture([documentFixture()], 'c1'),
          ),
      }),
    );
    renderWithQuery(<DocumentsPage />);
    await screen.findByRole('table', { name: 'Documents' });
    expect(within(table()).getAllByRole('row')).toHaveLength(2);
    // How many there are is said once they are all here, and not before.
    const card = screen.getByTestId('documents-card');
    expect(card).toHaveTextContent('DocumentsThe first 1 document');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('link', { name: 'Older notice' });
    expect(within(table()).getAllByRole('row')).toHaveLength(3);
    expect(card).toHaveTextContent('Documents2 documents');
    expect(listQueries()).toEqual(['?limit=200', '?limit=200&cursor=c1']);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it(
    'shows the error when the list cannot load, and a skeleton while it loads',
    TIMEOUT,
    async () => {
      mockApi(routes(['viewer'], { [DOCUMENTS]: { status: 500, body: {} } }));
      renderWithQuery(<DocumentsPage />);
      expect(screen.getByText('Loading')).toBeInTheDocument();
      // A server failure is retried once before it is shown.
      expect(await screen.findByText('Documents unavailable', {}, TIMEOUT)).toBeInTheDocument();
      expect(screen.getByText('Request failed')).toBeInTheDocument();
    },
  );

  it('degrades to the reason when the role may not read the hub', async () => {
    mockApi(routes(['viewer'], { [DOCUMENTS]: failing(403, DOCUMENTS) }));
    renderWithQuery(<DocumentsPage />);
    expect(await screen.findByText('Documents: not visible to your role')).toBeInTheDocument();
  });
});
