import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { clearCredential, setCredential } from '../../app/session.js';
import { failing, mockApi, ok, problemFixture } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { ID, investmentFixture, investmentPageFixture } from '../../test/fixtures.js';
import { rolePrincipal, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { BOARD_CSV, BOARD_ID, boardFixture, boardRowFixture, boardRows } from './fixtures.js';
import { MonitoringPage } from './Monitoring.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const ME = '/api/v1/auth/me';
const BOARD = '/api/v1/monitoring/board';
const EXPORT = '/api/v1/monitoring/board/export';
const POSITIONS = '/api/v1/investments?limit=200';
const WAITING = '/api/v1/underwriting-cases/waiting';

/** The two positions the quarter picker reads its range from: entered in Q4 2024 and Q1 2025. */
function positions() {
  return investmentPageFixture([
    investmentFixture({ entryDate: '2024-11-15' }),
    investmentFixture({ id: ID.inv2, investmentNumber: 'INV-0002', entryDate: '2025-02-01' }),
  ]);
}

function routes(
  roles: Parameters<typeof rolePrincipal>[0] = ['deal_team'],
  overrides: MockRoutes = {},
): MockRoutes {
  return {
    [ME]: ok(rolePrincipal(roles)),
    // The board answers the quarter and the as-of day it was asked for, the fixture rows either way.
    [BOARD]: (url) =>
      ok(
        boardFixture(undefined, {
          periodEnd: url.searchParams.get('periodEnd') ?? '2025-06-30',
          asOf: url.searchParams.get('asOf') ?? '2025-06-30',
        }),
      ),
    [POSITIONS]: ok(positions()),
    [WAITING]: ok({ items: [] }),
    ...overrides,
  };
}

/** The paths the page asked the board for, in order. */
function boardRequests(): string[] {
  return sentRequests()
    .map(([url]) => url)
    .filter((url) => url.startsWith(BOARD) && !url.startsWith(EXPORT));
}

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** Answers the export path with a CSV text (or a problem), everything else from the routes. */
function mockExport(text: string, status: 200 | 403 = 200): void {
  const base = vi.mocked(globalThis.fetch).getMockImplementation();
  if (base === undefined) throw new Error('mockApi must run first');
  vi.mocked(globalThis.fetch).mockImplementation((input, init) => {
    if (!urlOf(input).startsWith(EXPORT)) return base(input, init);
    return Promise.resolve(
      status === 200
        ? new Response(text, { status, headers: { 'content-type': 'text/csv; charset=utf-8' } })
        : new Response(JSON.stringify(problemFixture(status, EXPORT)), {
            status,
            headers: { 'content-type': 'application/problem+json' },
          }),
    );
  });
}

const table = (): HTMLElement => screen.getByRole('table', { name: 'Monitoring board' });
const rowOf = (investmentNumber: string): HTMLElement => {
  const row = within(table()).getByText(investmentNumber).closest('tr');
  if (row === null) throw new Error(`no row for ${investmentNumber}`);
  return row;
};
const dateInput = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>('As of');

/** The text of a Blob through FileReader, which jsdom's Blob supports (it has no text()). */
function blobText(blob: Blob | undefined): Promise<string> {
  return new Promise((resolve, reject) => {
    if (blob === undefined) {
      reject(new Error('no blob was created'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('the blob could not be read'));
    reader.readAsText(blob);
  });
}

describe('monitoring board', () => {
  beforeEach(() => {
    setCredential('deal.three');
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearCredential();
  });

  it('shows the loading state, then the tiles and one row per position with its three statuses', async () => {
    mockApi(routes());
    const { container } = renderWithQuery(<MonitoringPage />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    const tiles = await screen.findByTestId('monitoring-tiles');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Monitoring');
    expect(screen.getByText(/Quarter ended Jun 30, 2025, as of Jun 30, 2025/)).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Portfolio' })).toHaveTextContent('Monitoring');
    const count = (label: string): string =>
      within(within(tiles).getByRole('group', { name: label })).getByText(/^\d+$/, {
        selector: '.pb-stat-value',
      }).textContent ?? '';
    expect(count('Expected')).toBe('1');
    expect(count('Received')).toBe('2');
    expect(count('Late')).toBe('1');
    expect(count('Missing')).toBe('0');
    expect(count('In review')).toBe('1');
    expect(count('Approved')).toBe('2');
    expect(within(tiles).getByRole('group', { name: 'Late' })).toHaveAttribute(
      'data-tone',
      'watch',
    );
    expect(within(tiles).getByRole('group', { name: 'Missing' })).not.toHaveAttribute('data-tone');

    expect(screen.getByTestId('monitoring-board')).toBeInTheDocument();
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual([
      'Company',
      'Vehicle',
      'Sponsor fund',
      'Deal type',
      'Report',
      'Due',
      'Run',
      'Flags',
      'Approval',
    ]);
    // The quarter and the as-of day sit over the figures they choose, not inside the board.
    expect(
      within(screen.getByTestId('monitoring-board')).queryByRole('combobox', { name: 'Quarter' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Quarter' }).compareDocumentPosition(tiles) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(table()).getAllByRole('row')).toHaveLength(5);
    expect(screen.getByText('4 positions')).toBeInTheDocument();

    // A received report with a run awaiting approval: every link and the flags count. The number
    // sits after the company, in its cell.
    const meridian = rowOf('INV-0001');
    expect(within(meridian).getByText('INV-0001')).toHaveClass('pb-key');
    expect(within(meridian).getByText('INV-0001').closest('td')).toBe(
      within(meridian).getByRole('link', { name: 'Meridian Data Partners' }).closest('td'),
    );
    expect(within(meridian).getByRole('link', { name: 'Meridian Data Partners' })).toHaveAttribute(
      'href',
      `/portfolio/${ID.inv1}`,
    );
    expect(within(meridian).getByText('Kelpwood Fund IV')).toBeInTheDocument();
    expect(within(meridian).getByText('Co invest equity')).toBeInTheDocument();
    expect(within(meridian).getByText('Received')).toHaveClass('pb-badge-good');
    // The due date, and under it, quietly, how early the report came: a line every reader sees.
    const early = within(meridian).getByText('received 30 days early');
    expect(early).toHaveClass('pb-cell-sub');
    expect(early).not.toHaveClass('is-watch');
    expect(early).not.toHaveClass('is-bad');
    expect(early.closest('td')).toHaveTextContent(/^Aug 14, 2025received 30 days early$/);
    // The status word opens the document, the run's word its review. The page names each link by
    // its company and word (aria-label); the router stand-in keeps the text only.
    expect(within(meridian).getByRole('link', { name: 'Received' })).toHaveAttribute(
      'href',
      `/documents/${BOARD_ID.docMeridian}`,
    );
    expect(within(meridian).getByText('Succeeded')).toHaveClass('pb-badge-good');
    expect(within(meridian).getByRole('link', { name: 'Succeeded' })).toHaveAttribute(
      'href',
      `/documents/extraction/${BOARD_ID.runMeridian}`,
    );
    expect(within(meridian).getByText('2')).toHaveClass('num');
    expect(within(meridian).getByText('Pending')).toHaveClass('pb-badge-watch');

    // A report still expected: no document, no run, so the flags show the placeholder.
    const summit = rowOf('INV-0002');
    expect(within(summit).getByText('Expected')).toHaveClass('pb-badge-neutral');
    expect(within(summit).getByText('due in 45 days')).toHaveClass('pb-cell-sub');
    expect(within(summit).getAllByRole('link')).toHaveLength(1);
    expect(within(summit).getAllByText('-')).toHaveLength(2);
    expect(within(summit).getByText('None')).toHaveClass('pb-badge-neutral');

    // A late report whose seeded quarter is approved without a time: said in words, never an error.
    const ashby = rowOf('INV-0003');
    expect(within(ashby).getByText('Late')).toHaveClass('pb-badge-watch');
    // Late: how far past due is a line under the date, in the late report's ink.
    expect(within(ashby).getByText('16 days past due')).toHaveClass('pb-cell-sub', 'is-watch');
    expect(within(ashby).getByText('Approved')).toHaveClass('pb-badge-good');
    expect(within(ashby).getByText('date not recorded')).toBeInTheDocument();
    expect(within(ashby).getByText('Cv single asset')).toBeInTheDocument();
    // Sponsor fund, run and flags show the placeholder.
    expect(within(ashby).getAllByText('-')).toHaveLength(3);

    // A credit position received on its fund's statement, approved with a time.
    const credit = rowOf('INV-0004');
    expect(within(credit).getByText('received 3 days late')).toHaveClass('pb-cell-sub');
    expect(within(credit).getByText('Jul 20, 2025')).toBeInTheDocument();
    expect(screen.getByText(/A report counts as late 15 days after its due date/)).toBeVisible();
    expect(screen.getByTestId('monitoring-action-status')).toBeEmptyDOMElement();
    expect(boardRequests()).toEqual([BOARD]);
  });

  it('comes as one page: the base cases over the board are read with it, and never push it down', async () => {
    mockApi(routes());
    const base = vi.mocked(globalThis.fetch).getMockImplementation();
    if (base === undefined) throw new Error('mockApi must run first');
    let answer = (): void => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (urlOf(input).startsWith(WAITING)) await answered;
      return base(input, init);
    });
    renderWithQuery(<MonitoringPage />);
    await waitFor(() => expect(boardRequests()).toHaveLength(1));
    expect(sentRequests().map(([url]) => url)).toContain(WAITING);
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.queryByText('Positions for the quarter')).toBeNull();
    answer();
    expect(await screen.findByText('Positions for the quarter')).toBeInTheDocument();
  });

  it('shows the board all the same when the base cases that wait cannot be read', async () => {
    mockApi(routes(['deal_team'], { [WAITING]: failing(501, WAITING) }));
    renderWithQuery(<MonitoringPage />);
    expect(await screen.findByText('Positions for the quarter')).toBeInTheDocument();
    expect(screen.getByTestId('waiting-cases')).toBeInTheDocument();
  });

  it('says why no row has a due date before the quarter is generated on Expected documents', async () => {
    const ungenerated = boardRows().map((r) => ({
      ...r,
      expectedDocumentId: null,
      documentStatus: 'expected' as const,
      dueDate: null,
      ageDays: null,
    }));
    mockApi(routes(['deal_team'], { [BOARD]: ok(boardFixture(ungenerated)) }));
    renderWithQuery(<MonitoringPage />);
    const line = await screen.findByTestId('monitoring-not-generated');
    expect(line).toHaveTextContent(
      'No report is expected for this quarter yet, so no position has a due date. The dates are set when the quarter is generated on Expected documents.',
    );
    expect(within(line).getByRole('link', { name: 'Expected documents' })).toHaveAttribute(
      'href',
      '/documents/expected',
    );
    const table = screen.getByRole('table', { name: 'Monitoring board' });
    expect(within(table).getAllByText('Not set yet')).toHaveLength(ungenerated.length);
    cleanup();
    vi.restoreAllMocks();

    // A board whose quarter is generated says nothing of it.
    mockApi(routes());
    renderWithQuery(<MonitoringPage />);
    await screen.findByRole('table', { name: 'Monitoring board' });
    expect(screen.queryByTestId('monitoring-not-generated')).toBeNull();
  });

  it('says a position has no expected report on record once the quarter is generated, and that generating again adds any now due', async () => {
    // The quarter's rows were generated, but this position has no expected row: its sponsor fund
    // may have no statement due, or it came on the books after the quarter was generated (a
    // closing converted later), when generating again adds its row. The page cannot tell which.
    const rows = boardRows().map((r) =>
      r.investmentNumber === 'INV-0002'
        ? {
            ...r,
            expectedDocumentId: null,
            documentStatus: 'expected' as const,
            dueDate: null,
            ageDays: null,
          }
        : r,
    );
    mockApi(routes(['deal_team'], { [BOARD]: ok(boardFixture(rows)) }));
    renderWithQuery(<MonitoringPage />);
    const line = await screen.findByTestId('monitoring-not-generated');
    expect(line).toHaveTextContent(
      /^1 position has no expected report on record for this quarter\. Generating the quarter again on Expected documents adds any now due\.$/,
    );
    expect(within(line).getByRole('link', { name: 'Expected documents' })).toHaveAttribute(
      'href',
      '/documents/expected',
    );
    const table = screen.getByRole('table', { name: 'Monitoring board' });
    const summit = within(table).getByText('INV-0002').closest('tr')!;
    expect(within(summit).getByText('None on record')).toHaveClass('pb-meta');
    expect(table).not.toHaveTextContent('No report expected');
    expect(table).not.toHaveTextContent('Not set yet');
  });

  it('offers the quarters the positions span and reads the board for the one picked', async () => {
    mockApi(routes());
    renderWithQuery(<MonitoringPage />);
    await screen.findByTestId('monitoring-tiles');
    const picker = screen.getByRole('combobox', { name: 'Quarter' });
    expect(picker).toHaveTextContent('Q2 2025 (Jun 30, 2025)');
    await userEvent.click(picker);
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'Q2 2025 (Jun 30, 2025)',
      'Q1 2025 (Mar 31, 2025)',
      'Q4 2024 (Dec 31, 2024)',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Q1 2025 (Mar 31, 2025)' }));
    await waitFor(() => expect(boardRequests()).toContain(`${BOARD}?periodEnd=2025-03-31`));
    expect(await screen.findByText(/Quarter ended Mar 31, 2025/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Quarter' })).toHaveTextContent(
      'Q1 2025 (Mar 31, 2025)',
    );
  });

  it('judges the board on the as-of day typed, and falls back to the API when it is cleared', async () => {
    mockApi(routes());
    renderWithQuery(<MonitoringPage />);
    await screen.findByTestId('monitoring-tiles');
    expect(dateInput()).toHaveValue('2025-06-30');
    fireEvent.change(dateInput(), { target: { value: '2025-08-30' } });
    await waitFor(() => expect(boardRequests()).toContain(`${BOARD}?asOf=2025-08-30`));
    expect(await screen.findByText(/, as of Aug 30, 2025/)).toBeInTheDocument();
    // A quarter picked while the as-of day stands sends both, sorted.
    await userEvent.click(screen.getByRole('combobox', { name: 'Quarter' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Q2 2025 (Jun 30, 2025)' }));
    await waitFor(() =>
      expect(boardRequests()).toContain(`${BOARD}?asOf=2025-08-30&periodEnd=2025-06-30`),
    );
    fireEvent.change(dateInput(), { target: { value: '' } });
    await waitFor(() => expect(boardRequests()).toContain(`${BOARD}?periodEnd=2025-06-30`));
    expect(dateInput()).toHaveValue('');
  });

  it.each([
    ['fresh', '2025-08-15', 'Aug 15, 2025', 'are', 'pb-mark pb-mark-press pb-postmark-draw'],
    // Due from this day but not yet worn: the postmark alone would draw, the page draws only fresh.
    ['newly due', '2025-10-15', 'Oct 15, 2025', 'are', 'pb-mark'],
    ['wearing', '2025-10-20', 'Oct 20, 2025', 'are', 'pb-mark'],
    ['late', '2025-11-20', 'Nov 20, 2025', 'were', 'pb-mark'],
  ])(
    'postmarks a %s board with its quarter, as of its own day, due 45 days after the next quarter ends',
    async (_state, asOf, shown, verb, drawn) => {
      mockApi(routes(undefined, { [BOARD]: ok(boardFixture(undefined, { asOf })) }));
      renderWithQuery(<MonitoringPage />);
      const name = `Reports for the quarter ended Jun 30, 2025, as of ${shown}. The next quarter's reports ${verb} due Nov 14, 2025.`;
      // A first load draws a fresh postmark in; a worn one lands still.
      const mark = await screen.findByRole('img', { name });
      expect(mark).toHaveClass(drawn, { exact: true });
      // It sits in the mark slot of the page's own banner, not anywhere on the page.
      const slot = mark.closest('.pb-banner-mark');
      expect(slot).not.toBeNull();
      expect(slot?.parentElement).toHaveClass('pb-banner');
      expect(slot?.parentElement?.lastElementChild).toBe(slot);
    },
  );

  it('draws the postmark in on the first load alone, not for an as-of day or a quarter picked', async () => {
    const postmark = (quarter: string, asOf: string, due: string): Promise<HTMLElement> =>
      screen.findByRole('img', {
        name: `Reports for the quarter ended ${quarter}, as of ${asOf}. The next quarter's reports are due ${due}.`,
      });
    const drawn = 'pb-mark pb-mark-press pb-postmark-draw';
    mockApi(routes());
    const first = renderWithQuery(<MonitoringPage />);
    expect(await postmark('Jun 30, 2025', 'Jun 30, 2025', 'Nov 14, 2025')).toHaveClass(drawn, {
      exact: true,
    });
    fireEvent.change(dateInput(), { target: { value: '2025-07-15' } });
    expect(await postmark('Jun 30, 2025', 'Jul 15, 2025', 'Nov 14, 2025')).toHaveClass('pb-mark', {
      exact: true,
    });
    first.unmount();
    renderWithQuery(<MonitoringPage />);
    expect(await postmark('Jun 30, 2025', 'Jun 30, 2025', 'Nov 14, 2025')).toHaveClass(drawn, {
      exact: true,
    });
    await userEvent.click(screen.getByRole('combobox', { name: 'Quarter' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Q1 2025 (Mar 31, 2025)' }));
    // Still fresh (45 days to Aug 14), and still not drawn: only the first load draws.
    expect(await postmark('Mar 31, 2025', 'Jun 30, 2025', 'Aug 14, 2025')).toHaveClass('pb-mark', {
      exact: true,
    });
  });

  it('exports the board as a CSV file fetched with the credential and says how many rows it holds', async () => {
    mockApi(routes());
    mockExport(BOARD_CSV);
    const created: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn((blob: Blob) => {
        created.push(blob);
        return 'blob:monitoring';
      }),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    const clicked: { href: string; download: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ href: this.href, download: this.download });
    });
    renderWithQuery(<MonitoringPage />);
    await screen.findByTestId('monitoring-tiles');
    fireEvent.change(dateInput(), { target: { value: '2025-08-30' } });
    await screen.findByText(/, as of Aug 30, 2025/);
    const button = screen.getByTestId('monitoring-export');
    expect(button).toHaveTextContent('Export CSV');
    await userEvent.click(button);
    expect(await screen.findByTestId('monitoring-action-status')).toHaveTextContent(
      'Exported 2 rows to monitoring-board-2025-06-30.csv',
    );
    const exportCall = vi
      .mocked(globalThis.fetch)
      .mock.calls.find(([input]) => urlOf(input).startsWith(EXPORT));
    expect(exportCall).toBeDefined();
    expect(exportCall === undefined ? '' : urlOf(exportCall[0])).toBe(`${EXPORT}?asOf=2025-08-30`);
    const headers = new Headers(exportCall?.[1]?.headers);
    expect(headers.get('accept')).toBe('text/csv');
    expect(headers.get('authorization')).toBe('Bearer deal.three');
    expect(created).toHaveLength(1);
    expect(created[0]?.type).toBe('text/csv');
    expect(await blobText(created[0])).toBe(BOARD_CSV);
    expect(clicked).toEqual([
      { href: 'blob:monitoring', download: 'monitoring-board-2025-06-30.csv' },
    ]);
  });

  it('words a refused export in the status region and keeps the board', async () => {
    mockApi(routes(['viewer']));
    mockExport('', 403);
    renderWithQuery(<MonitoringPage />);
    await screen.findByTestId('monitoring-tiles');
    await userEvent.click(screen.getByTestId('monitoring-export'));
    expect(await screen.findByTestId('monitoring-action-status')).toHaveTextContent(
      'Export CSV: Your role cannot do this.',
    );
    expect(table()).toBeInTheDocument();
  });

  it('reads the same for every signed-in role: no write button, the export for all', async () => {
    mockApi(routes(['viewer']));
    renderWithQuery(<MonitoringPage />);
    await screen.findByTestId('monitoring-tiles');
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Export CSV']);
    expect(screen.getByTestId('monitoring-export')).toBeEnabled();
  });

  it('says when no position is on the board, and that walled positions are absent for non-members', async () => {
    mockApi(routes(['operations'], { [BOARD]: ok(boardFixture([])) }));
    renderWithQuery(<MonitoringPage />);
    expect(await screen.findByTestId('monitoring-empty')).toHaveTextContent(
      'No positions on the board',
    );
    expect(screen.getByTestId('monitoring-empty')).toHaveTextContent(
      'Positions behind a wall appear only to wall members.',
    );
    expect(screen.queryByRole('table', { name: 'Monitoring board' })).not.toBeInTheDocument();
    expect(screen.getByText('0 positions')).toBeInTheDocument();
  });

  it('reads every page of every position, exited ones included, so the earliest quarter can be picked', async () => {
    // A full first page of positions entered in 2025; the position that opened the book, entered
    // in 2023 and since exited, sits on the second page. The board answers for it on the quarter
    // ends it was held on, so the picker must reach back to Q2 2023.
    const fullPage = Array.from({ length: 200 }, (_, i) =>
      investmentFixture({
        id: `00000000-0000-4000-8000-${(i + 1).toString(16).padStart(12, '0')}`,
        investmentNumber: `INV-${String(i + 1).padStart(4, '0')}`,
        entryDate: '2025-02-01',
      }),
    );
    const exited = investmentFixture({
      id: ID.inv2,
      investmentNumber: 'INV-0201',
      entryDate: '2023-05-10',
      exitDate: '2024-09-30',
      isActive: false,
    });
    mockApi(
      routes(['deal_team'], {
        [POSITIONS]: ok(investmentPageFixture(fullPage, 'page-2')),
        [`${POSITIONS}&cursor=page-2`]: ok(investmentPageFixture([exited])),
      }),
    );
    renderWithQuery(<MonitoringPage />);
    await screen.findByTestId('monitoring-tiles');
    await userEvent.click(screen.getByRole('combobox', { name: 'Quarter' }));
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Q2 2023 (Jun 30, 2023)' })).toBeInTheDocument(),
    );
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options).toHaveLength(9);
    expect(options[0]).toBe('Q2 2025 (Jun 30, 2025)');
    expect(options[8]).toBe('Q2 2023 (Jun 30, 2023)');
    expect(
      sentRequests()
        .map(([url]) => url)
        .filter((url) => url.startsWith('/api/v1/investments')),
    ).toEqual([POSITIONS, `${POSITIONS}&cursor=page-2`]);
  });

  it('keeps the picker usable before the positions have loaded, or when they cannot', async () => {
    mockApi(routes(['deal_team'], { [POSITIONS]: failing(403, '/api/v1/investments') }));
    renderWithQuery(<MonitoringPage />);
    await screen.findByTestId('monitoring-tiles');
    await userEvent.click(screen.getByRole('combobox', { name: 'Quarter' }));
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Q2 2025 (Jun 30, 2025)']);
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
  });

  it('degrades a refused or failed board read without an export to offer', async () => {
    mockApi(routes(['viewer'], { [BOARD]: failing(403, BOARD) }));
    renderWithQuery(<MonitoringPage />);
    expect(await screen.findByTestId('monitoring-unavailable')).toHaveTextContent(
      'The monitoring board: not visible to your role',
    );
    expect(screen.getByTestId('monitoring-export')).toBeDisabled();
    expect(screen.queryByTestId('monitoring-tiles')).not.toBeInTheDocument();

    cleanup();
    vi.restoreAllMocks();
    mockApi(routes(['viewer'], { [BOARD]: failing(501, BOARD) }));
    renderWithQuery(<MonitoringPage />);
    expect(await screen.findByText('The monitoring board: not available yet')).toBeInTheDocument();
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();

    cleanup();
    vi.restoreAllMocks();
    mockApi(
      routes(['viewer'], {
        [BOARD]: { status: 500, body: { title: 'Server error', status: 500 } },
      }),
    );
    renderWithQuery(<MonitoringPage />);
    // A server failure is retried once before it is shown (retryUnlessUnavailable), so this waits past the retry delay.
    expect(await screen.findByTestId('error-state', {}, { timeout: 4000 })).toHaveTextContent(
      'Monitoring board unavailable',
    );
  });

  it('never shows an em dash', async () => {
    mockApi(
      routes(['deal_team'], {
        [BOARD]: ok(
          boardFixture([
            boardRowFixture({ documentStatus: 'missing', ageDays: 76, runState: 'Failed' }),
          ]),
        ),
      }),
    );
    const { container } = renderWithQuery(<MonitoringPage />);
    await screen.findByTestId('monitoring-tiles');
    expect(within(table()).getByText('Missing')).toHaveClass('pb-badge-bad');
    expect(within(table()).getByText('Failed')).toHaveClass('pb-badge-bad');
    expect(container.textContent).not.toContain(String.fromCharCode(0x2014));
  });
});
