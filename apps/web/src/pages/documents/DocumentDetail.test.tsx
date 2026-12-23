import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DocumentDetail } from '@pb/contracts';
import { STATEMENT_HOLD_REASONS } from '@pb/validation';
import { failing, mockApi, ok, okBytes } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { ID, investmentFixture, investmentPageFixture } from '../../test/fixtures.js';
import { OPP_ID, opportunityRowFixture } from '../../test/fixtures-pipeline.js';
import {
  POSITION_ID,
  rolePrincipal,
  sentPosts,
  sentRequests,
} from '../../test/fixtures-valuations.js';
import {
  sponsorDetailFixture,
  sponsorPageFixture,
  VS_ID,
} from '../../test/fixtures-vehicles-sponsors.js';
import { renderWithQuery } from '../../test/render.js';
import { DocumentDetailPage } from './DocumentDetail.js';
import {
  classifiedScanFixture,
  CONTENT_HASH,
  DEAL,
  DOC_ID,
  docTypeTaxonomyFixture,
  documentDetailFixture,
  documentPagesFixture,
  memoFixture,
  REPORT_FILE,
  REPORT_TITLE,
  RUN_ID_FIXTURE,
  scanDetailFixture,
} from './fixtures.js';

const route = vi.hoisted(() => ({ id: '' }));

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: route.id }),
}));

const ME = '/api/v1/auth/me';
const TAXONOMY = '/api/v1/taxonomy';
const INVESTMENTS = '/api/v1/investments';
const SPONSORS = '/api/v1/sponsors';
const DEALS = '/api/v1/opportunities';
const detailPath = (id: string): string => `/api/v1/documents/${id}`;
const pagesPath = (id: string): string => `${detailPath(id)}/pages`;
const commandsPath = (id: string): string => `${detailPath(id)}/commands`;
const filePath = (id: string): string => `${detailPath(id)}/file`;
/** Dropdown journeys drive Fluent popovers; give them room on a loaded test runner. */
const TIMEOUT = { timeout: 15_000 };

function routes(
  roles: Parameters<typeof rolePrincipal>[0] = ['operations'],
  doc: DocumentDetail = documentDetailFixture(),
  overrides: MockRoutes = {},
): MockRoutes {
  route.id = doc.id;
  return {
    [ME]: ok(rolePrincipal(roles)),
    [TAXONOMY]: ok(docTypeTaxonomyFixture()),
    [INVESTMENTS]: ok(
      investmentPageFixture([
        investmentFixture({
          id: POSITION_ID.silverline,
          investmentNumber: 'INV-0004',
          companyName: 'Silverline Staffing Holdings',
        }),
        investmentFixture(),
      ]),
    ),
    [SPONSORS]: ok(sponsorPageFixture()),
    [DEALS]: ok({
      items: [
        { ...opportunityRowFixture({ id: DEAL.id, name: DEAL.name }), fitFlags: null },
        {
          ...opportunityRowFixture({ id: OPP_ID.passed, name: 'Project Over', stage: 'Passed' }),
          fitFlags: null,
        },
      ],
      nextCursor: null,
    }),
    [`${SPONSORS}/${ID.sponsor1}`]: ok(sponsorDetailFixture()),
    [detailPath(doc.id)]: ok(doc),
    [pagesPath(doc.id)]: ok(documentPagesFixture({ documentId: doc.id })),
    ...overrides,
  };
}

/** The detail as the API serves it after a command: the answer to the POST, and to the refetch that follows it. */
function afterCommand(before: DocumentDetail, after: DocumentDetail): MockRoutes {
  return {
    [detailPath(before.id)]: () => ok(sentPosts().length > 0 ? after : before),
    [commandsPath(before.id)]: ok(after),
  };
}

const banner = (): HTMLElement => screen.getByTestId('document-banner');
const status = (): HTMLElement => screen.getByTestId('document-action-status');
const metadata = (): HTMLElement => screen.getByRole('table', { name: 'Document metadata' });
const value = (label: string): HTMLElement =>
  within(metadata()).getByRole('rowheader', { name: label }).nextElementSibling as HTMLElement;

async function pick(combobox: string, option: string): Promise<void> {
  await userEvent.click(screen.getByRole('combobox', { name: combobox }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

describe('a document', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the banner, the links, the metadata, the duplicates and the latest run', async () => {
    mockApi(routes());
    renderWithQuery(<DocumentDetailPage />);
    await screen.findByTestId('document-banner');
    expect(within(banner()).getByRole('heading', { level: 1 })).toHaveTextContent(REPORT_TITLE);
    // The file name and the received day are the metadata's alone; the meta keeps the period.
    expect(banner()).not.toHaveTextContent(REPORT_FILE);
    expect(banner()).toHaveTextContent('Jun 30, 2025');
    expect(banner()).not.toHaveTextContent('Received Jul 1, 2025');
    expect(within(banner()).getByRole('link', { name: 'Meridian Data Partners' })).toHaveAttribute(
      'href',
      `/portfolio/${POSITION_ID.meridian}`,
    );
    expect(within(banner()).getByText('INV-0001')).toHaveClass('pb-key');
    expect(within(banner()).getByRole('link', { name: 'Kelpwood Fund IV' })).toHaveAttribute(
      'href',
      `/sponsors/${ID.sponsor1}`,
    );
    // The type in words and the status as a dot and a word, both in the meta line.
    expect(within(banner()).getByText('Quarterly financials')).not.toHaveClass('pb-badge');
    expect(within(banner()).getByText('Classified')).toHaveClass('pb-badge-good');
    expect(within(banner()).getByText('Classified').closest('.pb-meta-list')).not.toBeNull();
    expect(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', {
        name: 'Documents',
      }),
    ).toHaveAttribute('href', '/documents');
    expect(status()).toBeEmptyDOMElement();

    expect(screen.getByTestId('document-detail')).toContainElement(metadata());
    expect(value('File name')).toHaveTextContent(REPORT_FILE);
    expect(value('Folder')).toHaveTextContent('inbox');
    expect(value('Content hash')).toHaveTextContent('a3f1c9d2e4b5');
    expect(within(value('Content hash')).getByTitle(CONTENT_HASH)).toBeInTheDocument();
    expect(value('Size')).toHaveTextContent('9.8 KB');
    expect(value('Pages')).toHaveTextContent('4');
    expect(value('Received')).toHaveTextContent('Jul 1, 2025');
    expect(value('Indexed')).toHaveTextContent('Jul 1, 2025');
    expect(value('Confidence')).toHaveTextContent('97%');
    expect(value('Evidence keywords')).toHaveTextContent('quarterly report, period end');
    expect(value('Candidates')).toHaveTextContent('-');
    expect(value('Classified by')).toHaveTextContent('the classifier, Jul 1, 2025');
    expect(value('Confidentiality')).toHaveTextContent('confidential');
    expect(within(value('Latest run')).getByRole('link', { name: 'Succeeded' })).toHaveAttribute(
      'href',
      `/documents/extraction/${RUN_ID_FIXTURE}`,
    );

    const duplicates = screen.getByRole('list', { name: 'Duplicates' });
    expect(screen.getByTestId('document-duplicates')).toHaveTextContent('1 copy');
    expect(
      within(duplicates).getByRole('link', { name: `${REPORT_FILE.slice(0, -4)} (1).pdf` }),
    ).toHaveAttribute('href', `/documents/${DOC_ID.copy}`);
    expect(within(duplicates).getByText('Duplicate')).toHaveClass('pb-badge-neutral');

    // A classified document offers no classify form and needs no read-only sentence.
    expect(screen.queryByTestId('document-classify')).not.toBeInTheDocument();
    expect(screen.queryByTestId('document-read-only')).not.toBeInTheDocument();
    expect(sentRequests().map(([url]) => url)).not.toContain(SPONSORS);
  });

  it('shows the pages one at a time, the selected page as lines', TIMEOUT, async () => {
    mockApi(routes());
    renderWithQuery(<DocumentDetailPage />);
    const pages = await screen.findByTestId('document-pages');
    expect(pages).toHaveTextContent('4 pages');
    const text = await within(pages).findByTestId('document-page-text');
    expect(text).toHaveTextContent('Quarterly Report');
    expect(text).toHaveTextContent('Prepared for Beach Co-Invest Fund I, reference INV-0001');
    expect(text).toHaveAttribute('aria-label', 'Text of page 1');
    expect(within(pages).getByText('6 lines')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Page' })).toHaveTextContent('Page 1 of 4');
    await pick('Page', 'Page 2');
    expect(within(pages).getByTestId('document-page-text')).toHaveTextContent('LTM revenue 125.40');
    expect(within(pages).getByTestId('document-page-text')).toHaveAttribute(
      'aria-label',
      'Text of page 2',
    );
    expect(within(pages).getByText('3 lines')).toBeInTheDocument();
  });

  it('says so when the reader refuses the file, without failing the page', async () => {
    const doc = documentDetailFixture();
    mockApi(
      routes(['operations'], doc, {
        [pagesPath(doc.id)]: {
          status: 422,
          body: {
            type: 'https://portfolio-beach.example/problems/unreadable-document',
            title: 'Unprocessable',
            status: 422,
            detail: 'This PDF is locked, so its text cannot be shown here.',
            instance: pagesPath(doc.id),
            request_id: 'test',
          },
        },
      }),
    );
    renderWithQuery(<DocumentDetailPage />);
    await screen.findByTestId('document-banner');
    expect((await screen.findByTestId('document-no-text')).textContent).toBe(
      'This PDF is locked, so its text cannot be shown here. Download it to read it.',
    );
    // Nothing failed: the paper is kept, and its text is not one that can be read.
    expect(screen.queryByTestId('document-pages-unavailable')).not.toBeInTheDocument();
    expect(metadata()).toBeInTheDocument();
  });

  describe('the file itself', () => {
    const PDF = new TextEncoder().encode('%PDF-1.7 made up');
    /** The files handed to the browser, by the address each was given. */
    const handed = new Map<string, Blob>();
    const saved: { name: string; address: string }[] = [];

    /** What the page does with a new tab. */
    function fakeTab() {
      return {
        opener: 'the portal' as unknown,
        document: { title: '', body: { textContent: '' } },
        location: { replace: vi.fn<(address: string) => void>() },
        close: vi.fn(),
      };
    }

    beforeEach(() => {
      handed.clear();
      saved.length = 0;
      Object.defineProperty(URL, 'createObjectURL', {
        value: (blob: Blob) => {
          const address = `blob:${handed.size}`;
          handed.set(address, blob);
          return address;
        },
        configurable: true,
      });
      Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        saved.push({ name: this.download, address: this.href });
      });
    });

    it('opens a PDF in a tab of its own, asked for before the file has come', async () => {
      const doc = documentDetailFixture();
      const tab = fakeTab();
      const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
      // Whatever the answer calls it, what is shown in a tab is a PDF and nothing else.
      mockApi(routes(['viewer'], doc, { [filePath(doc.id)]: okBytes(PDF, 'text/html') }));
      renderWithQuery(<DocumentDetailPage />);
      const button = await screen.findByRole('button', { name: 'Open the file' });
      expect(within(banner()).getByRole('button', { name: 'Open the file' })).toBe(button);
      await userEvent.click(button);
      expect(open).toHaveBeenCalledWith('', '_blank');
      expect(tab.opener).toBeNull();
      // The browser keeps the names of its tabs, and a file's name says what it is about.
      expect(tab.document.title).toBe('Document');
      expect(tab.document.body.textContent).toBe(`Opening ${REPORT_FILE}`);
      await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith('blob:0'));
      expect(handed.get('blob:0')?.type).toBe('application/pdf');
      expect(await handed.get('blob:0')?.text()).toBe('%PDF-1.7 made up');
      expect(saved).toEqual([]);
      expect(tab.close).not.toHaveBeenCalled();
    });

    it('saves the file when asked to, and where the browser opens no tab', async () => {
      const doc = documentDetailFixture();
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      mockApi(routes(['viewer'], doc, { [filePath(doc.id)]: okBytes(PDF, 'application/pdf') }));
      renderWithQuery(<DocumentDetailPage />);
      await userEvent.click(await screen.findByRole('button', { name: 'Download' }));
      await waitFor(() => expect(saved).toEqual([{ name: REPORT_FILE, address: 'blob:0' }]));
      expect(open).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: 'Open the file' }));
      await waitFor(() => expect(saved).toHaveLength(2));
      expect(status()).toHaveTextContent(`Download started: ${REPORT_FILE}`);
    });

    it('closes the tab and says why when the file cannot be reached', async () => {
      const doc = documentDetailFixture();
      const tab = fakeTab();
      vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
      mockApi(
        routes(['viewer'], doc, {
          [filePath(doc.id)]: {
            status: 503,
            body: {
              type: 'https://portfolio-beach.example/problems/upstream',
              title: 'Service unavailable',
              status: 503,
              detail: 'The private store does not answer. Try again in a minute.',
              instance: filePath(doc.id),
              request_id: 'test',
            },
          },
        }),
      );
      renderWithQuery(<DocumentDetailPage />);
      await userEvent.click(await screen.findByRole('button', { name: 'Open the file' }));
      await waitFor(() => expect(tab.close).toHaveBeenCalled());
      expect(status()).toHaveTextContent('The private store does not answer.');
      expect(status()).toHaveTextContent(REPORT_FILE);
      expect(tab.location.replace).not.toHaveBeenCalled();
    });

    it('says what a file that is no PDF is, asks for no text of it, and saves it', async () => {
      const doc = scanDetailFixture({
        title: 'Side letter',
        fileName: 'Side letter.docx',
        folder: 'uploads',
        pageCount: null,
        classificationConfidence: null,
        classifierEvidence: { keywords: [], candidates: [] },
      });
      mockApi(routes(['deal_team'], doc));
      renderWithQuery(<DocumentDetailPage />);
      expect(await screen.findByTestId('document-no-text')).toHaveTextContent(
        'This is a Word document, and only the text of a PDF is shown here. Download it to read it.',
      );
      expect(value('Folder')).toHaveTextContent('Added by hand');
      expect(screen.getByTestId('document-classify')).toHaveTextContent(
        'Nothing in this file has said for certain what it is.',
      );
      expect(screen.queryByRole('button', { name: 'Open the file' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
      expect(sentRequests().map(([url]) => url)).not.toContain(pagesPath(doc.id));
    });
  });

  it(
    'lets operations classify a document waiting for review, and says what it became',
    TIMEOUT,
    async () => {
      const scan = scanDetailFixture();
      mockApi(routes(['operations'], scan, afterCommand(scan, classifiedScanFixture())));
      renderWithQuery(<DocumentDetailPage />);
      await screen.findByTestId('document-banner');
      expect(within(banner()).getByText('Needs review')).toHaveClass('pb-badge-watch');
      expect(within(banner()).getAllByText('-').length).toBeGreaterThan(0);
      // A document type inside a candidate's reason reads as its label, not its code.
      expect(value('Candidates')).toHaveTextContent('suggested Other below the threshold');
      expect(value('Candidates')).not.toHaveTextContent('doc_type.');
      expect(value('Classified by')).toHaveTextContent('-');
      expect(screen.queryByTestId('document-duplicates')).not.toBeInTheDocument();

      const form = screen.getByTestId('document-classify');
      const classify = within(form).getByRole('button', { name: 'Classify' });
      expect(classify).toHaveAttribute('aria-disabled', 'true');
      expect(classify).toHaveAttribute('title', 'Pick a document type.');
      await pick('Document type', 'Quarterly financials');
      expect(classify).not.toHaveAttribute('aria-disabled', 'true');
      await pick('Investment', 'INV-0001 Meridian Data Partners');
      // The fund is picked through its sponsor; until then the fund list waits.
      expect(screen.getByRole('combobox', { name: 'Sponsor fund' })).toBeDisabled();
      await pick('Sponsor', 'Kelpwood Capital Partners');
      await waitFor(() =>
        expect(screen.getByRole('combobox', { name: 'Sponsor fund' })).toBeEnabled(),
      );
      await pick('Sponsor fund', 'Kelpwood Fund I');
      await userEvent.type(screen.getByLabelText('Period end'), '2025-06-30');
      await userEvent.type(screen.getByLabelText('Reason'), 'The letterhead names the company');
      await userEvent.click(classify);

      expect(
        await screen.findByText('Classified as Quarterly financials (audited)', {}, TIMEOUT),
      ).toBeInTheDocument();
      expect(status()).toHaveTextContent('Classified as Quarterly financials');
      expect(sentPosts()).toEqual([
        [
          commandsPath(scan.id),
          {
            command: 'classify',
            docType: 'doc_type.quarterly_financials',
            investmentId: POSITION_ID.meridian,
            sponsorFundId: VS_ID.fundOne,
            periodEnd: '2025-06-30',
            reason: 'The letterhead names the company',
          },
        ],
      ]);
      // The document now reads as classified and linked; the form is gone, the status stays.
      await waitFor(() =>
        expect(within(banner()).getByText('Classified')).toHaveClass('pb-badge-good'),
      );
      expect(
        within(banner()).getByRole('link', { name: 'Meridian Data Partners' }),
      ).toHaveAttribute('href', `/portfolio/${POSITION_ID.meridian}`);
      expect(screen.queryByTestId('document-classify')).not.toBeInTheDocument();
      expect(value('Classified by')).toHaveTextContent('Avery Castellanos, Jul 2, 2025');
      expect(status()).toHaveTextContent('Classified as Quarterly financials');
      // The button that sent the command left with the form, so focus moves to the document's
      // title rather than falling to the body (docs/17 section 9: keyboard navigation, visible focus).
      await waitFor(() => expect(within(banner()).getByText('scan_0042')).toHaveFocus());
      expect(document.activeElement).not.toBe(document.body);
    },
  );

  it('sends the type alone when the links and the reason are left blank', TIMEOUT, async () => {
    const scan = scanDetailFixture();
    mockApi(routes(['deal_team'], scan, afterCommand(scan, classifiedScanFixture())));
    renderWithQuery(<DocumentDetailPage />);
    await screen.findByTestId('document-classify');
    await pick('Document type', 'Other');
    await userEvent.click(screen.getByRole('button', { name: 'Classify' }));
    await screen.findByText('Classified as Quarterly financials (audited)', {}, TIMEOUT);
    expect(sentPosts()).toEqual([
      [commandsPath(scan.id), { command: 'classify', docType: 'doc_type.other' }],
    ]);
  });

  it(
    'files a paper of a deal with the deal: naming one leaves the position out',
    TIMEOUT,
    async () => {
      const scan = scanDetailFixture();
      const kept = { ...memoFixture({ id: scan.id }), duplicates: [] };
      mockApi(routes(['deal_team'], scan, afterCommand(scan, kept)));
      renderWithQuery(<DocumentDetailPage />);
      await screen.findByTestId('document-classify');
      await pick('Document type', 'Other');
      await pick('Investment', 'INV-0001 Meridian Data Partners');
      await userEvent.click(screen.getByRole('combobox', { name: 'Deal' }));
      // A deal that was passed is history: no paper is filed with it from here.
      expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([
        "Keep the classifier's",
        DEAL.name,
      ]);
      await userEvent.click(screen.getByRole('option', { name: DEAL.name }));
      expect(screen.getByRole('combobox', { name: 'Investment' })).not.toHaveTextContent(
        'INV-0001',
      );
      await userEvent.click(screen.getByRole('button', { name: 'Classify' }));
      await waitFor(() => expect(sentPosts()).toHaveLength(1));
      expect(sentPosts()[0]?.[1]).toEqual({
        command: 'classify',
        docType: 'doc_type.other',
        opportunityId: DEAL.id,
      });
      expect(
        await within(banner()).findByRole('link', { name: DEAL.name }, TIMEOUT),
      ).toHaveAttribute('href', `/pipeline/${DEAL.id}`);
    },
  );

  it('offers every position, deal and sponsor, however many pages of them there are', async () => {
    const scan = scanDetailFixture();
    const other = investmentFixture({
      id: POSITION_ID.silverline,
      investmentNumber: 'INV-0004',
      companyName: 'Silverline Staffing Holdings',
    });
    const late = opportunityRowFixture({ id: DEAL.id, name: DEAL.name });
    const passed = opportunityRowFixture({
      id: OPP_ID.passed,
      name: 'Project Over',
      stage: 'Passed',
    });
    const listed = (url: URL, items: object[], after: object[]) => {
      const isRest = url.searchParams.get('cursor') === 'more';
      return { items: isRest ? after : items, nextCursor: isRest ? null : 'more' };
    };
    mockApi(
      routes(['deal_team'], scan, {
        [INVESTMENTS]: (url) =>
          ok({
            ...investmentPageFixture([]),
            ...listed(url, [investmentFixture()], [other]),
          }),
        [DEALS]: (url) =>
          ok(listed(url, [{ ...passed, fitFlags: null }], [{ ...late, fitFlags: null }])),
        [SPONSORS]: (url) => ok(listed(url, [], sponsorPageFixture().items)),
      }),
    );
    renderWithQuery(<DocumentDetailPage />);
    await screen.findByTestId('document-classify');
    await pick('Investment', 'INV-0004 Silverline Staffing Holdings');
    await pick('Deal', DEAL.name);
    await pick('Sponsor', 'Kelpwood Capital Partners');
  });

  it('tells the reviewer what to choose for a held statement, in place of the general line', async () => {
    const held = scanDetailFixture({
      title: 'Capital Account Statement: Meridian Data Partners',
      investmentId: POSITION_ID.meridian,
      investmentNumber: 'INV-0001',
      companyName: 'Meridian Data Partners',
      classifierEvidence: {
        keywords: ['capital account statement'],
        candidates: [
          { reason: STATEMENT_HOLD_REASONS.disagree },
          { reason: 'classifier suggestion: doc_type.capital_account_statement' },
        ],
      },
    });
    mockApi(routes(['operations'], held));
    renderWithQuery(<DocumentDetailPage />);
    const form = await screen.findByTestId('document-classify');
    // The classifier's suggestion as the API words it, said as a type.
    expect(value('Candidates')).toHaveTextContent('Suggested type: Capital account statement');
    expect(within(form).getByTestId('document-statement-hold')).toHaveTextContent(
      'The reference and the company named on this statement disagree. Choose the position it is for; left empty, it keeps the one linked now.',
    );
    expect(form).not.toHaveTextContent('The classifier was not sure.');
    expect(form).toHaveTextContent('a link left blank keeps what the classifier found');
  });

  it('says why a classification was refused', TIMEOUT, async () => {
    const scan = scanDetailFixture();
    mockApi(
      routes(['operations'], scan, {
        [commandsPath(scan.id)]: {
          status: 409,
          body: {
            type: 'https://portfolio-beach.example/problems/workflow-transition',
            title: 'Conflict',
            status: 409,
            detail: 'document: classify is not allowed from Classified',
            instance: commandsPath(scan.id),
            request_id: 'test',
          },
        },
      }),
    );
    renderWithQuery(<DocumentDetailPage />);
    await screen.findByTestId('document-classify');
    await pick('Document type', 'Other');
    await userEvent.click(screen.getByRole('button', { name: 'Classify' }));
    expect(
      await screen.findByText(
        'Classify: Not allowed from the current state. Classify is not allowed from Classified',
        {},
        TIMEOUT,
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId('document-classify')).toBeInTheDocument();
  });

  it('tells a viewer who classifies, with no form', async () => {
    mockApi(routes(['viewer'], scanDetailFixture()));
    renderWithQuery(<DocumentDetailPage />);
    await screen.findByTestId('document-banner');
    expect(screen.queryByTestId('document-classify')).not.toBeInTheDocument();
    expect(screen.getByTestId('document-read-only')).toHaveTextContent(
      'The deal team and operations classify documents; your role reads them.',
    );
    expect(sentRequests().map(([url]) => url)).not.toContain(SPONSORS);
  });

  it('says when the document is not found or not visible', async () => {
    const doc = documentDetailFixture();
    mockApi(routes(['viewer'], doc, { [detailPath(doc.id)]: failing(404, detailPath(doc.id)) }));
    renderWithQuery(<DocumentDetailPage />);
    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(await screen.findByText('Document not found or not visible to you')).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', {
        name: 'Documents',
      }),
    ).toBeInTheDocument();
  });

  it('shows any other failure as an error', TIMEOUT, async () => {
    const doc = documentDetailFixture();
    mockApi(routes(['viewer'], doc, { [detailPath(doc.id)]: { status: 500, body: {} } }));
    renderWithQuery(<DocumentDetailPage />);
    expect(await screen.findByText('Document unavailable', {}, TIMEOUT)).toBeInTheDocument();
  });
});
