import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { weeklyIssueDetail, weeklyIssueList } from '@pb/contracts';
import type { WeeklyIssueDetail, WeeklyIssueSummary } from '@pb/contracts';
import type { MockResponse } from '../../test/api-mock.js';
import { mockApi, ok } from '../../test/api-mock.js';
import { refusalFixture, rolePrincipal, sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { uuid, weeklyReportFixture } from '../assistants/test-support.js';
import { WeeklyIssuePage, WeeklyReportPage } from './Reporting.js';

const ISSUE_ID = uuid(901);

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: ISSUE_ID }),
}));

const ME = '/api/v1/auth/me';
const WEEKLY = '/api/v1/reports/weekly';
const ISSUES = '/api/v1/reports/weekly/issues';
const HASH = 'ab12'.repeat(16);

const summary = (over: Partial<WeeklyIssueSummary> = {}): WeeklyIssueSummary => ({
  id: ISSUE_ID,
  asOf: '2025-06-30',
  periodEnd: '2025-06-30',
  version: 1,
  contentHash: HASH,
  positionsHeld: 3,
  positionsOnRecord: 5,
  issuedBy: 'Ops One',
  issuedAt: '2025-07-01T15:30:00.000Z',
  files: [],
  ...over,
});

const detail = (over: Partial<WeeklyIssueSummary> = {}): WeeklyIssueDetail => ({
  ...summary(over),
  report: weeklyReportFixture({ preparedFor: 'Ops One' }),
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

  it('lists each issue with its version, who issued it and how many positions it holds', async () => {
    const earlier = summary({ id: uuid(902), asOf: '2025-06-23', positionsHeld: 5 });
    open(['viewer'], ok({ items: [summary({ version: 2 }), earlier] }));
    const table = await screen.findByRole('table', { name: 'Issued reports' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['As of', 'Version', 'Positions', 'Issued by', 'Issued']);
    const [first, second] = within(table).getAllByRole('row').slice(1);
    expect(first).toHaveTextContent('Jun 30, 2025');
    expect(first).toHaveTextContent('3 of 5');
    expect(first).toHaveTextContent('Ops One');
    expect(second).toHaveTextContent('5 of 5');
    // Each issue opens at its own address; the link names the date and the version.
    expect(within(first!).getByRole('link', { name: 'Jun 30, 2025, version 2' })).toHaveAttribute(
      'href',
      `/reporting/issues/${ISSUE_ID}`,
    );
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
      'Issued version 1 of the report as of Jun 30, 2025. It holds 3 of the 5 positions on record.',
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
    mockApi({ [at]: ok(detail({ version: 2 })) });
    renderWithQuery(<WeeklyIssuePage />);
    await screen.findByTestId('weekly-tiles');
    const header = screen.getByTestId('weekly-issue-header');
    expect(header).toHaveTextContent('Issued weekly report');
    expect(
      [...header.querySelectorAll('.pb-meta-list > span')].map((item) => item.textContent),
    ).toEqual(['Period Jun 30, 2025', 'As of Jun 30, 2025', 'Version 2', 'Issued by Ops One']);
    expect(within(header).getByRole('link', { name: 'Weekly report' })).toHaveAttribute(
      'href',
      '/reporting',
    );
    const record = screen.getByTestId('weekly-issue-record');
    expect(record).toHaveTextContent(
      'It holds 3 of the 5 positions on record on that date: the positions its issuer was entitled to see.',
    );
    expect(within(record).getByTestId('weekly-issue-hash')).toHaveTextContent(HASH);
    expect(record.closest('.pb-no-print')).toBeNull();
    // The same sections as the live page, from the stored content.
    expect(
      within(screen.getByTestId('weekly-tiles')).getByRole('group', { name: 'NAV' }),
    ).toHaveTextContent('$40.0M');
    expect(screen.getByRole('table', { name: 'By vehicle' })).toBeVisible();
    expect(screen.getByTestId('footnotes').querySelectorAll('li')).toHaveLength(2);
    expect(screen.getByText(/Figures cover the positions its issuer was entitled/)).toBeVisible();
    // An issue never changes: nothing here issues, and no list of the others.
    expect(screen.queryByRole('button', { name: 'Issue this report' })).toBeNull();
    expect(screen.queryByTestId('weekly-issues')).toBeNull();
  });

  it('says a whole portfolio is whole', async () => {
    mockApi({ [at]: ok(detail({ positionsHeld: 5 })) });
    renderWithQuery(<WeeklyIssuePage />);
    expect(await screen.findByTestId('weekly-issue-record')).toHaveTextContent(
      'It holds all 5 positions on record on that date.',
    );
  });

  it('reads as not found when the reader cannot read every position in it', async () => {
    mockApi({});
    renderWithQuery(<WeeklyIssuePage />);
    expect(await screen.findByText('Issued report not found')).toBeVisible();
    expect(
      screen.getByText(
        'There is no issued report at this address among the positions you are entitled to see.',
      ),
    ).toBeVisible();
    expect(screen.queryByTestId('weekly-tiles')).toBeNull();
  });
});
