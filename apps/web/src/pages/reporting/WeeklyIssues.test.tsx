import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  PDF_MEDIA_TYPE,
  WORKBOOK_MEDIA_TYPE,
  issuedWeeklyReport,
  weeklyIssueDetail,
  weeklyIssueList,
} from '@pb/contracts';
import type { WeeklyIssueDetail, WeeklyIssueSummary } from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import { writeStyledWorkbook } from '@pb/xlsx';
import type { MockResponse } from '../../test/api-mock.js';
import { mockApi, ok, okBytes } from '../../test/api-mock.js';
import { downloadOf, exportRoute, shownTable } from '../../test/downloads.js';
import { differences } from '../../test/same-table.js';
import { packageFileFixture } from '../../test/fixtures-packages.js';
import { refusalFixture, rolePrincipal, sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { uuid, weeklyReportFixture } from '../assistants/test-support.js';
import { WeeklyIssuePage, WeeklyReportPage } from './Reporting.js';
import { heldSentence, positionsCell, positionsSentence, positionsWords } from './weekly-issues.js';

const ISSUE_ID = uuid(901);

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: ISSUE_ID }),
}));

const ME = '/api/v1/auth/me';
const WEEKLY = '/api/v1/reports/weekly';
const ISSUES = '/api/v1/reports/weekly/issues';
const HASH = 'ab12'.repeat(16);
/** The workbook an issue keeps, as its summary lists it: named by the as-of date and issue time. */
const FILE = packageFileFixture({
  code: 'weekly_workbook',
  title: 'Weekly report',
  fileName: 'weekly-report-2025-06-30-issued-20250701-153000-utc.xlsx',
});
/** The PDF the same issue keeps. */
const PDF_FILE = packageFileFixture({
  code: 'weekly_pdf',
  format: 'pdf',
  title: 'Weekly report',
  fileName: 'weekly-report-2025-06-30-issued-20250701-153000-utc.pdf',
  mediaType: PDF_MEDIA_TYPE,
});

const summary = (over: Partial<WeeklyIssueSummary> = {}): WeeklyIssueSummary => ({
  id: ISSUE_ID,
  asOf: '2025-06-30',
  periodEnd: '2025-06-30',
  contentHash: HASH,
  positionsHeld: 3,
  positionsReadable: 5,
  issuedBy: 'Ops One',
  issuedAt: '2025-07-01T15:30:00.000Z',
  files: [],
  ...over,
});

const detail = (over: Partial<WeeklyIssueSummary> = {}): WeeklyIssueDetail => ({
  ...summary(over),
  report: issuedWeeklyReport.parse(weeklyReportFixture({ preparedFor: 'Ops One' })),
});

/** The list for a read and `created` for the POST that issues at the same address. */
const listAnd =
  (list: () => WeeklyIssueSummary[], created: MockResponse) =>
  (_url: URL, method: string): MockResponse =>
    method === 'POST' ? created : ok({ items: list() });

function open(
  roles: Parameters<typeof rolePrincipal>[0],
  issues: MockResponse | ((u: URL, m: string) => MockResponse),
): void {
  mockApi({
    [ME]: ok(rolePrincipal(roles)),
    [WEEKLY]: ok(weeklyReportFixture()),
    [ISSUES]: issues,
  });
  renderWithQuery(<WeeklyReportPage />);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the issued reports of the weekly report page', () => {
  it('parses its fixtures with the contract', () => {
    expect(() => weeklyIssueList.parse({ items: [summary()] })).not.toThrow();
    expect(() => weeklyIssueDetail.parse(detail())).not.toThrow();
  });

  it('lists each issue by its as-of date and issue time, with who issued it and how many positions it holds', async () => {
    const earlier = summary({
      id: uuid(902),
      asOf: '2025-06-23',
      positionsHeld: 5,
      issuedAt: '2025-06-24T08:05:00.000Z',
    });
    open(['viewer'], ok({ items: [summary({ files: [FILE] }), earlier] }));
    const table = await screen.findByRole('table', { name: 'Issued reports' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['As of', 'Positions', 'Files', 'Issued by', 'Issued']);
    const [first, second] = within(table).getAllByRole('row').slice(1);
    // The row says what files the issue keeps; one that keeps none says so in a word.
    expect(first).toHaveTextContent('Excel workbook');
    expect(second).toHaveTextContent('None');
    expect(first).toHaveTextContent('Jun 30, 2025');
    // Each row says in words how many of the positions its reader can read the issue holds.
    expect(first).toHaveTextContent('3 of the 5 you can read');
    expect(first).toHaveTextContent('Ops One');
    expect(second).toHaveTextContent('All 5 you can read');
    expect(second).not.toHaveTextContent('of the');
    expect(table).not.toHaveTextContent('on record');
    // Each issue opens at its own address; the link names the date and the issue time, and no
    // number of the date's issues, which would count those the reader cannot read too.
    expect(
      within(first!).getByRole('link', { name: 'Jun 30, 2025, issued Jul 1, 2025 15:30:00 UTC' }),
    ).toHaveAttribute('href', `/reporting/issues/${ISSUE_ID}`);
    expect(
      within(second!).getByRole('link', { name: 'Jun 23, 2025, issued Jun 24, 2025 08:05:00 UTC' }),
    ).toHaveAttribute('href', `/reporting/issues/${uuid(902)}`);
    expect(first).toHaveTextContent('Jul 1, 2025 15:30:00 UTC');
    expect(table).not.toHaveTextContent(/version/i);
    // The list is the page's, not the report's: it stays off paper, and shows no identifier.
    expect(screen.getByTestId('weekly-issues').closest('.pb-no-print')).not.toBeNull();
    expect(table).not.toHaveTextContent(ISSUE_ID);
    expect(table).not.toHaveTextContent(HASH);
  });

  it('tells a reader who may not issue which role may, beside the button', async () => {
    open(['viewer'], ok({ items: [] }));
    expect(await screen.findByTestId('issues-empty')).toHaveTextContent('No issued reports');
    const button = screen.getByRole('button', { name: 'Issue this report' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Needs operations');
    expect(screen.getByText('Needs operations')).toBeVisible();
  });

  it('issues the report it shows as operations, and says what was issued', async () => {
    const issued: WeeklyIssueSummary[] = [];
    open(
      ['operations'],
      listAnd(() => issued, { status: 201, body: detail() }),
    );
    const button = await screen.findByRole('button', { name: 'Issue this report' });
    await screen.findByTestId('issues-empty');
    expect(button).toBeEnabled();
    issued.push(summary());
    await userEvent.click(button);
    expect(await screen.findByTestId('issue-status')).toHaveTextContent(
      'Issued the report as of Jun 30, 2025 on Jul 1, 2025 15:30:00 UTC. It holds 3 of the 5 positions you can read.',
    );
    // The as-of date sent is the one of the report on the page: what was read is what is issued.
    expect(sentPosts()).toEqual([[ISSUES, { asOf: '2025-06-30' }]]);
    const table = await screen.findByRole('table', { name: 'Issued reports' });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
  });

  it('says why an issue was refused, and issues nothing', async () => {
    open(
      ['operations'],
      listAnd(() => [], {
        status: 409,
        body: refusalFixture(409, 'Another issue of this date was recorded at the same moment'),
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Issue this report' }));
    await waitFor(() =>
      expect(screen.getByTestId('issue-status').querySelector('.pb-notice-bad')).not.toBeNull(),
    );
    expect(screen.getByTestId('issues-empty')).toBeVisible();
  });

  it('leads an issue refused for a disclosure that is not in effect to where it is approved', async () => {
    open(
      ['operations'],
      listAnd(() => [], {
        status: 422,
        body: refusalFixture(
          422,
          'No Approved version of weekly_classification is in effect on Jun 30, 2025, so the weekly report cannot cite it. An approver approves one in the disclosure library first.',
        ),
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Issue this report' }));
    const way = await screen.findByTestId('way-to-cite');
    expect(way).toHaveTextContent(
      'Settle it under Disclosures and statistics, then issue the report again.',
    );
    expect(within(way).getByRole('link')).toHaveAttribute('href', '/reporting/disclosures');
  });

  it('says so when the issued reports cannot be read, and still shows the report', async () => {
    open(['viewer'], { status: 500, body: refusalFixture(409, 'x') });
    await screen.findByTestId('weekly-tiles');
    expect(await screen.findByTestId('issues-unavailable')).toHaveTextContent(
      'Issued reports could not load',
    );
  });
});

describe('an issued weekly report', () => {
  const at = `${ISSUES}/${ISSUE_ID}`;

  it('shows the report as it was issued, with who issued it, when, and its hash', async () => {
    mockApi({ [at]: ok(detail()) });
    renderWithQuery(<WeeklyIssuePage />);
    await screen.findByTestId('weekly-tiles');
    const header = screen.getByTestId('weekly-issue-header');
    expect(header).toHaveTextContent('Issued weekly report');
    expect(
      [...header.querySelectorAll('.pb-meta-list > span')].map((item) => item.textContent),
    ).toEqual([
      'Period and as-of date Jun 30, 2025',
      'Issue time Jul 1, 2025 15:30:00 UTC',
      'Issued by Ops One',
    ]);
    expect(header).not.toHaveTextContent(/version/i);
    expect(within(header).getByRole('link', { name: 'Weekly report' })).toHaveAttribute(
      'href',
      '/reporting',
    );
    const record = screen.getByTestId('weekly-issue-record');
    expect(record).toHaveTextContent(
      'It holds 3 of the 5 positions you can read as of Jun 30, 2025. An issue holds the positions its issuer could read when it was issued.',
    );
    expect(record).not.toHaveTextContent('on record');
    expect(within(record).getByTestId('weekly-issue-hash')).toHaveTextContent(HASH);
    expect(record.closest('.pb-no-print')).toBeNull();
    // The same sections as the live page, from the stored content.
    expect(
      within(screen.getByTestId('weekly-tiles')).getByRole('group', { name: 'NAV' }),
    ).toHaveTextContent('$40.0M');
    expect(screen.getByRole('table', { name: 'By vehicle' })).toBeVisible();
    expect(screen.getByTestId('footnotes').querySelectorAll('li')).toHaveLength(2);
    // The footer words what an issue covers as the record card does, by the amended rule: never
    // "entitled to see on the as-of date", which a position recorded later makes untrue.
    expect(
      screen.getByText(/and cover the positions its issuer could read when it was issued\./),
    ).toBeVisible();
    expect(screen.queryByText(/its issuer was entitled to see/)).toBeNull();
    // An issue never changes: nothing here issues, and no list of the others.
    expect(screen.queryByRole('button', { name: 'Issue this report' })).toBeNull();
    expect(screen.queryByTestId('weekly-issues')).toBeNull();
  });

  it('is taken away of no record as it stands, and of the issue once it is issued', async () => {
    const tables = ['By vehicle', 'Movers', 'Capital activity'];
    const take = async (): Promise<unknown[]> => {
      for (const title of tables) {
        const { file } = await downloadOf(title);
        expect(differences(shownTable(title), file), title).toEqual([]);
      }
      return sentPosts().map(([, body]) => (body as { record?: string }).record);
    };
    mockApi({
      [ME]: ok(rolePrincipal(['viewer'])),
      [WEEKLY]: ok(weeklyReportFixture()),
      [ISSUES]: ok({ items: [] }),
      '/api/v1/exports': exportRoute,
    });
    renderWithQuery(<WeeklyReportPage />);
    await screen.findByRole('table', { name: 'By vehicle' });
    expect(await take()).toEqual([undefined, undefined, undefined]);
    cleanup();
    vi.restoreAllMocks();

    mockApi({
      [ME]: ok(rolePrincipal(['viewer'])),
      [`${ISSUES}/${ISSUE_ID}`]: ok(detail()),
      '/api/v1/exports': exportRoute,
    });
    renderWithQuery(<WeeklyIssuePage />);
    await screen.findByRole('table', { name: 'By vehicle' });
    expect(await take()).toEqual([ISSUE_ID, ISSUE_ID, ISSUE_ID]);
  });

  it('shows the workbook the issue keeps as a package shows its file: Download and Look inside', async () => {
    const bytes = writeStyledWorkbook({
      sheets: [
        {
          name: 'Summary',
          columnWidths: [28, 44],
          rows: [
            [{ t: 'text', v: 'Weekly report', style: 'title' }],
            [
              { t: 'text', v: 'As of', style: 'label' },
              { t: 'text', v: 'Jun 30, 2025' },
            ],
          ],
        },
        {
          name: 'Totals',
          columnWidths: [18],
          rows: [
            [{ t: 'text', v: 'NAV (USD)', style: 'header' }],
            [{ t: 'number', v: '40000000.00', style: 'money' }],
          ],
        },
      ],
    });
    const clicked: string[] = [];
    Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:f', configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });
    mockApi({
      [at]: ok(detail({ files: [FILE] })),
      [`${at}/files/xlsx`]: okBytes(bytes, WORKBOOK_MEDIA_TYPE),
    });
    renderWithQuery(<WeeklyIssuePage />);
    const card = await screen.findByTestId('weekly-issue-files');
    // The card is the page's, not the report's: it stays off paper.
    expect(card.closest('.pb-no-print')).not.toBeNull();
    const row = within(card).getByTestId('package-file');
    expect(row).toHaveTextContent('Weekly report');
    expect(row).toHaveTextContent('Excel workbook');
    expect(row).toHaveTextContent('8,412 bytes');
    expect(row).toHaveTextContent(FILE.fileName);
    // Nothing is read before the reader asks.
    const fileCalls = (): number =>
      vi
        .mocked(globalThis.fetch)
        .mock.calls.filter(
          ([input]) => typeof input === 'string' && input.endsWith(`${at}/files/xlsx`),
        ).length;
    expect(fileCalls()).toBe(0);
    await userEvent.click(within(row).getByRole('button', { name: 'Look inside' }));
    const tabs = await within(row).findAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Summary', 'Totals']);
    await userEvent.click(within(row).getByRole('tab', { name: 'Totals' }));
    // The figure shows as the file stores it.
    expect(within(row).getByRole('table', { name: 'Totals' })).toHaveTextContent('40000000.00');
    await userEvent.click(within(row).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(clicked).toEqual([FILE.fileName]));
    expect(await screen.findByTestId('issue-file-status')).toHaveTextContent(
      `Download started: ${FILE.fileName}`,
    );
  });

  it('shows the PDF the issue keeps beside its workbook: its pages under Look inside, as the file places them', async () => {
    const bytes = writePdf({
      title: 'Weekly report',
      creationDate: 'D:20250630000000Z',
      pages: [
        {
          width: 792,
          height: 612,
          items: [
            {
              kind: 'text',
              x: 36,
              y: 560,
              size: 16,
              font: 'Helvetica-Bold',
              text: 'Weekly report',
            },
            { kind: 'text', x: 36, y: 520, size: 8, font: 'Helvetica', text: '40,000,000.00' },
          ],
        },
        {
          width: 792,
          height: 612,
          items: [{ kind: 'text', x: 36, y: 560, size: 11, font: 'Helvetica-Bold', text: 'Notes' }],
        },
      ],
    });
    mockApi({
      [at]: ok(detail({ files: [PDF_FILE, FILE] })),
      [`${at}/files/pdf`]: okBytes(bytes, PDF_MEDIA_TYPE),
    });
    renderWithQuery(<WeeklyIssuePage />);
    const card = await screen.findByTestId('weekly-issue-files');
    const rows = within(card).getAllByTestId('package-file');
    expect(rows).toHaveLength(2);
    const [row] = rows;
    if (row === undefined) throw new Error('the card lists the PDF first');
    expect(row).toHaveTextContent('PDF');
    expect(row).toHaveTextContent(PDF_FILE.fileName);
    await userEvent.click(within(row).getByRole('button', { name: 'Look inside' }));
    const tabs = await within(row).findAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Page 1', 'Page 2']);
    // The file is asked for as a PDF, with the reader's own credential, once.
    const asked = vi
      .mocked(globalThis.fetch)
      .mock.calls.filter(
        ([input]) => typeof input === 'string' && input.endsWith(`${at}/files/pdf`),
      );
    expect(asked).toHaveLength(1);
    expect(new Headers(asked[0]?.[1]?.headers).get('accept')).toBe(PDF_MEDIA_TYPE);
    // A page is drawn from the file's own text, each run where the file places it.
    const page = within(row).getByRole('group', {
      name: `Page 1 of ${PDF_FILE.fileName}`,
    });
    expect(page.getAttribute('viewBox')).toBe('0 0 792 612');
    // Its full size, which a phone draws it at (and scrolls sideways) so its type reads.
    expect(page.style.getPropertyValue('--pb-page-full')).toBe('1056px');
    const figure = within(page).getByText('40,000,000.00');
    expect(figure.getAttribute('x')).toBe('36');
    expect(figure.getAttribute('y')).toBe('92');
    expect(within(row).getByTestId('file-inside')).toHaveTextContent(
      'Read back from the file: the text of each page, where the file places it.',
    );
    await userEvent.click(within(row).getByRole('tab', { name: 'Page 2' }));
    expect(
      within(row).getByRole('group', { name: `Page 2 of ${PDF_FILE.fileName}` }),
    ).toHaveTextContent('Notes');
  });

  it('says so when an issue keeps no file, and when a download is refused', async () => {
    mockApi({ [at]: ok(detail()) });
    renderWithQuery(<WeeklyIssuePage />);
    const card = await screen.findByTestId('weekly-issue-files');
    expect(card).toHaveTextContent('No file');
    expect(card).toHaveTextContent('A file over the size limit is not kept.');
    expect(within(card).queryByTestId('package-file')).toBeNull();
    cleanup();
    // The file route answers 404 to a reader the issue is not for: said in the status line.
    mockApi({ [at]: ok(detail({ files: [FILE] })) });
    renderWithQuery(<WeeklyIssuePage />);
    const row = await screen.findByTestId('package-file');
    await userEvent.click(within(row).getByRole('button', { name: 'Download' }));
    expect(await screen.findByTestId('issue-file-status')).toHaveTextContent(
      `Download of ${FILE.fileName}: Not found`,
    );
  });

  it('tells a reader who reads nothing the issue does not hold that it holds all they can read, and nothing more', async () => {
    mockApi({ [at]: ok(detail({ positionsHeld: 5 })) });
    renderWithQuery(<WeeklyIssuePage />);
    const record = await screen.findByTestId('weekly-issue-record');
    expect(record).toHaveTextContent('It holds all 5 positions you can read as of Jun 30, 2025.');
    // No word of a position the reader cannot read: no "of the", no other count.
    expect(record).not.toHaveTextContent('of the');
    expect(record).not.toHaveTextContent('issuer could read');
  });

  it('reads as not found when the reader cannot read every position and deal in it', async () => {
    mockApi({});
    renderWithQuery(<WeeklyIssuePage />);
    expect(await screen.findByText('Issued report not found')).toBeVisible();
    expect(
      screen.getByText(
        'There is no issued report at this address among the positions and deals you are entitled to see.',
      ),
    ).toBeVisible();
    expect(screen.queryByTestId('weekly-tiles')).toBeNull();
  });
});

describe("the words of an issue's count (decision 0031, D29 as amended; SEC-5.3)", () => {
  const counted = (positionsHeld: number, positionsReadable: number) => ({
    positionsHeld,
    positionsReadable,
    asOf: '2025-06-30',
  });

  it('says all, or how many of the positions its reader can read, and never a count on record', () => {
    expect(positionsWords(counted(15, 15))).toBe('all 15 positions you can read');
    expect(positionsWords(counted(15, 16))).toBe('15 of the 16 positions you can read');
    expect(positionsCell(counted(15, 15))).toBe('All 15 you can read');
    expect(positionsCell(counted(15, 16))).toBe('15 of the 16 you can read');
    expect(positionsSentence(counted(15, 15))).toBe(
      'It holds all 15 positions you can read as of Jun 30, 2025.',
    );
    expect(positionsSentence(counted(15, 16))).toBe(
      'It holds 15 of the 16 positions you can read as of Jun 30, 2025. An issue holds the positions its issuer could read when it was issued.',
    );
  });

  it('reads plainly for one position and for none', () => {
    expect(positionsWords(counted(1, 1))).toBe('the one position you can read');
    expect(positionsCell(counted(1, 1))).toBe('The one you can read');
    expect(positionsWords(counted(0, 0))).toBe('no positions');
    expect(positionsCell(counted(0, 0))).toBe('None');
    expect(positionsWords(counted(0, 1))).toBe('not the one position you can read');
    expect(positionsCell(counted(0, 1))).toBe('Not the one you can read');
    // Never "It holds not the one position": that case is a sentence of its own.
    expect(positionsSentence(counted(0, 1))).toBe(
      'It does not hold the one position you can read as of Jun 30, 2025. An issue holds the positions its issuer could read when it was issued.',
    );
    expect(heldSentence(counted(0, 1))).toBe('It does not hold the one position you can read.');
    expect(positionsSentence(counted(1, 1))).toBe(
      'It holds the one position you can read as of Jun 30, 2025.',
    );
    expect(positionsSentence(counted(0, 0))).toBe('It holds no positions as of Jun 30, 2025.');
    expect(positionsSentence(counted(0, 4))).toBe(
      'It holds none of the 4 positions you can read as of Jun 30, 2025. An issue holds the positions its issuer could read when it was issued.',
    );
    expect(heldSentence(counted(3, 5))).toBe('It holds 3 of the 5 positions you can read.');
    expect(positionsWords(counted(0, 4))).toBe('none of the 4 positions you can read');
    expect(positionsCell(counted(0, 4))).toBe('None of the 4 you can read');
  });
});
