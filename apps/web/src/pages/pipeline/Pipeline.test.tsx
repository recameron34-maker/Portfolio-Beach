import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { opportunityMatches } from '@pb/workflows';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import { ID } from '../../test/fixtures.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { downloadOf, exportRoute } from '../../test/downloads.js';
import {
  OPP_ID,
  opportunityBoardRows,
  opportunityPageFixture,
  PIPE_PATHS,
  taxonomyFixture,
} from '../../test/fixtures-pipeline.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate, setSearch } from '../../test/router-mock.js';
import { PipelinePage } from './Pipeline.js';

// Actions are live in the preview today and in every build once W1's workflow.ts lands.
vi.mock('../../app/env.js', () => ({ previewMode: true, privateMode: false }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const EM_DASH = String.fromCharCode(0x2014);
const TIMEOUT = { timeout: 15_000 };

function routes(roles: Parameters<typeof rolePrincipal>[0], extra: MockRoutes = {}): MockRoutes {
  return {
    [PIPE_PATHS.me]: ok(rolePrincipal(roles)),
    [PIPE_PATHS.board]: ok(opportunityPageFixture()),
    ...extra,
  };
}

describe('pipeline board', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    navigate.mockClear();
    clearTaxonomyLabels();
  });

  it('puts the fund-fit flag on a flagged card, in words and as a draft measure, and on no other', async () => {
    mockApi(routes(['viewer']));
    renderWithQuery(<PipelinePage />);
    const board = await screen.findByTestId('pipeline-board');
    const one = within(board).getByTestId(`opportunity-card-${OPP_ID.diligence}`);
    expect(within(one).getByTestId('fit-flag').textContent).toBe(
      'Draft fit flag: fund commitment at its floor',
    );
    const two = within(board).getByTestId(`opportunity-card-${OPP_ID.sourced}`);
    expect(within(two).getByTestId('fit-flag').textContent).toBe(
      'Draft fit flag: sector room at its floor; sponsor room at its floor',
    );
    // A deal in flight with no measure at its floor carries no flag line at all.
    const clear = within(board).getByTestId(`opportunity-card-${OPP_ID.ic}`);
    expect(within(clear).queryByTestId('fit-flag')).toBeNull();
    // The settled deals follow as a table and carry none either.
    expect(screen.getAllByTestId('fit-flag')).toHaveLength(2);
    // What the flag is, once, under the board.
    expect(screen.getByTestId('pipeline-fit-note').textContent).toBe(
      'Draft fit flag: a deal in flight is flagged when one of its portfolio fit scores sits at its floor. A score with a missing input raises nothing; open the deal for the figures behind it.',
    );
  });

  it('shows one column per live stage in docs/18 order, a card per deal, and the closed deals as a table', async () => {
    mockApi(routes(['viewer']));
    renderWithQuery(<PipelinePage />);
    const board = await screen.findByTestId('pipeline-board');
    const columns = within(board)
      .getAllByRole('listitem')
      .filter((li) => li.className.includes('pb-pipe-column'));
    expect(columns.map((c) => c.querySelector('h3 span')?.textContent)).toEqual([
      'Sourced',
      'Screening',
      'Prescreen',
      'Diligence',
      'IC',
      'Approved',
      'Closing',
    ]);
    // Each column's heading carries its count; the columns arrive left to right.
    expect(columns.map((c) => c.querySelector('h3')?.textContent)).toEqual([
      'Sourced1',
      'Screening1',
      'Prescreen1',
      'Diligence1',
      'IC1',
      'Approved1',
      'Closing1',
    ]);
    expect(columns.map((c) => c.style.getPropertyValue('--i'))).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
    expect(within(board).queryByTestId('pipeline-column-Closed')).toBeNull();
    expect(within(board).queryByTestId('pipeline-column-Passed')).toBeNull();

    const diligence = within(board).getByTestId('pipeline-column-Diligence');
    const card = within(diligence).getByTestId(`opportunity-card-${OPP_ID.diligence}`);
    expect(within(card).getByRole('link', { name: 'Project Dune' })).toHaveAttribute(
      'href',
      `/pipeline/${OPP_ID.diligence}`,
    );
    // One fact a line, in the same order on every card: company, sponsor and fund, deal type,
    // deal lead, then the target and the days in stage.
    expect(
      [...card.querySelectorAll('.pb-pipe-card-line')].map((line) => line.textContent),
    ).toEqual([
      'Dune Logistics Holdings',
      'Kelpwood Capital Partners, Kelpwood Fund I',
      'Co invest equity',
      'Blake Mbeki',
    ]);
    expect(card).toHaveTextContent('Target $15.0M');
    expect(card).toHaveTextContent('Blake Mbeki');
    // 40 days at Diligence sits within the 90-day guide: plain text, no dot.
    expect(card).toHaveTextContent('40 days in stage');
    expect(card).toHaveAttribute('data-tone', 'neutral');
    expect(card.querySelector('.pb-badge')).toBeNull();
    // Lines wrap rather than being cut short, so no line hides its words in a title.
    expect(card.querySelector('[title]')).toBeNull();
    // 45 days at Sourced is past the 30-day guide: a watch dot and the days, naming the guide.
    const sourced = within(board).getByTestId(`opportunity-card-${OPP_ID.sourced}`);
    expect(sourced).toHaveAttribute('data-tone', 'watch');
    const aging = within(sourced).getByText('45 days');
    expect(aging.closest('.pb-badge')).toHaveClass('pb-badge-watch');
    expect(aging.closest('[title]')).toHaveAttribute('title', 'Over the 30-day guide for Sourced');
    expect(sourced).toHaveTextContent('45 days in stage');
    // A missing target commitment and a missing deal lead read as such, never as zero.
    expect(sourced).toHaveTextContent('No deal lead');
    expect(sourced).toHaveTextContent('-Target not recorded');

    // Closed and Passed: one open table with the card's fields, after the board. Its days count
    // from the move to Closed, not from the closing's close date, which can differ, and a deal
    // closed years ago is not stalled: the column says what it counts.
    const settled = screen.getByRole('table', { name: 'Closed' });
    expect(
      within(settled)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual([
      'Deal',
      'Company',
      'Sponsor and fund',
      'Deal type',
      'Target',
      'Deal lead',
      'Days since moved to Closed',
    ]);
    // A passed deal is in the pass log below, not among the closed ones.
    expect(within(settled).queryByTestId(`opportunity-row-${OPP_ID.passed}`)).toBeNull();

    const tiles = screen.getByTestId('pipeline-tiles');
    expect(within(tiles).getByRole('group', { name: 'In pipeline' })).toHaveTextContent('7');
    expect(within(tiles).getByRole('group', { name: 'Aging' })).toHaveTextContent('1');
    expect(within(tiles).getByRole('group', { name: 'At closing' })).toHaveTextContent('1');
    expect(within(tiles).getByRole('group', { name: 'Passed' })).toHaveTextContent('1');
    // How a deal moves between stages, folded under its summary.
    const spec = screen.getByTestId('workflow-deal_stage');
    expect(spec.querySelector('details:not([open]) > summary')).toHaveTextContent(
      'How a deal moves between stages',
    );
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('keeps the passed deals in a pass log searched through the route, each with its reason and the day it was passed', async () => {
    registerTaxonomyLabels(taxonomyFixture().domains.flatMap((d) => d.terms));
    const asked: string[] = [];
    mockApi(
      routes(['viewer'], {
        // Every read but the board's own: answered by the shared rule, as the API answers it.
        '/api/v1/opportunities': (url) => {
          asked.push(url.search);
          const search = Object.fromEntries(
            [...url.searchParams].filter(([key]) => key !== 'limit' && key !== 'stage'),
          );
          return ok(
            opportunityPageFixture(
              opportunityBoardRows().filter(
                (r) => r.stage === url.searchParams.get('stage') && opportunityMatches(r, search),
              ),
            ),
          );
        },
      }),
    );
    renderWithQuery(<PipelinePage />);
    const log = await screen.findByTestId('pass-log');
    const table = await within(log).findByRole('table', { name: 'Pass log' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual([
      'Deal',
      'Company',
      'Sponsor and fund',
      'Deal type',
      'Reason',
      'Passed on',
      'Deal lead',
    ]);
    const row = within(table).getByTestId(`pass-log-row-${OPP_ID.passed}`);
    expect(row).toHaveTextContent('Project Dusk');
    expect(row).toHaveTextContent('Valuation');
    expect(row).toHaveTextContent('Nov 18, 2024');
    expect(within(row).getByRole('link', { name: 'Project Dusk' })).toHaveAttribute(
      'href',
      `/pipeline/${OPP_ID.passed}`,
    );
    expect(within(row).queryByText(/^By /)).toBeNull();
    expect(within(log).getByText('1 of 1 passed deal')).toBeInTheDocument();
    expect(asked.at(-1)).toBe('?limit=200&stage=Passed');

    // The name, typed: the route is asked, and what matches nothing says so.
    await userEvent.type(within(log).getByRole('searchbox', { name: 'Deal or company' }), 'heron');
    expect(await within(log).findByText('No passed deal matches this search')).toBeInTheDocument();
    expect(asked.at(-1)).toBe('?limit=200&stage=Passed&q=heron');
    expect(within(log).getByText('0 of 1 passed deal')).toBeInTheDocument();
    await userEvent.clear(within(log).getByRole('searchbox', { name: 'Deal or company' }));
    await within(log).findByTestId(`pass-log-row-${OPP_ID.passed}`);

    // The sponsor and the reason are the ones on record among the passed deals.
    await userEvent.click(within(log).getByRole('combobox', { name: 'Sponsor' }));
    await userEvent.click(
      await screen.findByRole('option', { name: 'Kelpwood Capital Partners' }, TIMEOUT),
    );
    await userEvent.click(within(log).getByRole('combobox', { name: 'Reason' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Valuation' }, TIMEOUT));
    await waitFor(() =>
      expect(asked.at(-1)).toBe(
        `?limit=200&stage=Passed&sponsorId=${ID.sponsor1}&passReasonCode=pass_reason.valuation`,
      ),
    );
    await within(log).findByTestId(`pass-log-row-${OPP_ID.passed}`);

    // The date range is the day of the pass, both ends included.
    fireEvent.change(within(log).getByLabelText('Passed from'), {
      target: { value: '2024-11-19' },
    });
    expect(await within(log).findByText('No passed deal matches this search')).toBeInTheDocument();
    expect(asked.at(-1)).toContain('&enteredFrom=2024-11-19');
    fireEvent.change(within(log).getByLabelText('Passed from'), {
      target: { value: '2024-11-18' },
    });
    fireEvent.change(within(log).getByLabelText('Passed to'), { target: { value: '2024-11-18' } });
    await within(log).findByTestId(`pass-log-row-${OPP_ID.passed}`);
    expect(asked.at(-1)).toContain('&enteredFrom=2024-11-18&enteredTo=2024-11-18');

    // One step back to everything.
    await userEvent.click(within(log).getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(asked.at(-1)).toBe('?limit=200&stage=Passed'));
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('gives a deal brought in as passed the day by which it had been, never a day it was passed', async () => {
    mockApi(
      routes(['viewer'], {
        '/api/v1/opportunities': () =>
          ok(
            opportunityPageFixture(
              opportunityBoardRows()
                .filter((r) => r.stage === 'Passed')
                .map((r) => ({ ...r, broughtIn: true })),
            ),
          ),
      }),
    );
    renderWithQuery(<PipelinePage />);
    const row = await screen.findByTestId(`pass-log-row-${OPP_ID.passed}`);
    expect(within(row).getByText('By Nov 18, 2024')).toHaveAttribute(
      'title',
      'Already at Passed when it was recorded here on Nov 18, 2024',
    );
  });

  it('says so when no deal has been passed', async () => {
    const live = opportunityBoardRows().filter((r) => r.stage !== 'Passed');
    mockApi(
      routes(['viewer'], {
        [PIPE_PATHS.board]: ok(opportunityPageFixture(live)),
        '/api/v1/opportunities': ok(opportunityPageFixture([])),
      }),
    );
    renderWithQuery(<PipelinePage />);
    const log = await screen.findByTestId('pass-log');
    expect(await within(log).findByText('No deal has been passed')).toBeInTheDocument();
    expect(within(log).queryByRole('searchbox', { name: 'Deal or company' })).toBeNull();
  });

  it('reads the passed deals themselves, never the page the board loaded', async () => {
    registerTaxonomyLabels(taxonomyFixture().domains.flatMap((d) => d.terms));
    const live = opportunityBoardRows().filter((r) => r.stage !== 'Passed');
    const passed = opportunityBoardRows().filter((r) => r.stage === 'Passed');
    // The board's first page holds only deals in flight, and more deals exist past it.
    mockApi(
      routes(['viewer'], {
        [PIPE_PATHS.board]: ok(opportunityPageFixture(live, 'next')),
        '/api/v1/opportunities': ok(opportunityPageFixture(passed)),
      }),
    );
    renderWithQuery(<PipelinePage />);
    const log = await screen.findByTestId('pass-log');
    expect(await within(log).findByTestId(`pass-log-row-${OPP_ID.passed}`)).toBeInTheDocument();
    expect(within(log).queryByText('No deal has been passed')).toBeNull();
    expect(within(log).getByText('1 of 1 passed deal')).toBeInTheDocument();
    // The choices are those of the passed deals, though the board's page holds none of them.
    await userEvent.click(within(log).getByRole('combobox', { name: 'Sponsor' }));
    expect(
      await screen.findByRole('option', { name: 'Kelpwood Capital Partners' }, TIMEOUT),
    ).toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();

    // More passed deals than one read holds: no total is stated, and the note says more exist.
    mockApi(
      routes(['viewer'], {
        [PIPE_PATHS.board]: ok(opportunityPageFixture(live)),
        '/api/v1/opportunities': ok(opportunityPageFixture(passed, 'next')),
      }),
    );
    renderWithQuery(<PipelinePage />);
    const long = await screen.findByTestId('pass-log');
    expect(await within(long).findByTestId('pass-log-truncated')).toBeInTheDocument();
    expect(within(long).queryByText(/of \d+ passed deal/)).toBeNull();
    expect(within(long).getByTestId('pass-log-choices')).toHaveTextContent(
      'The sponsors and reasons offered are those of the first 1 passed deal.',
    );
  });

  it('names the sponsor searched for though its passed deals stand past the first read', async () => {
    const [first] = opportunityBoardRows().filter((r) => r.stage === 'Passed');
    const later = {
      ...first!,
      id: '20000000-0000-4000-8000-0000000000e1',
      sponsor: { id: '20000000-0000-4000-8000-0000000000e2', name: 'Trial Quarry Partners' },
    };
    mockApi(
      routes(['viewer'], {
        '/api/v1/opportunities': (url) =>
          ok(
            url.searchParams.has('sponsorId')
              ? opportunityPageFixture([later])
              : opportunityPageFixture([first!], 'next'),
          ),
        '/api/v1/exports': exportRoute,
      }),
    );
    setSearch({ sponsor: later.sponsor.id });
    renderWithQuery(<PipelinePage />);
    const log = await screen.findByTestId('pass-log');
    await within(log).findByTestId(`pass-log-row-${later.id}`);
    expect(within(log).getByRole('combobox', { name: 'Sponsor' })).toHaveValue(
      'Trial Quarry Partners',
    );
    const { file } = await downloadOf('Pass log');
    expect(file.about.get('Filter: Sponsor')).toBe('Trial Quarry Partners');
  });

  it('lets the deal team start a new opportunity and names the role others need', async () => {
    mockApi(routes(['deal_team']));
    renderWithQuery(<PipelinePage />);
    const button = await screen.findByRole('button', { name: 'New opportunity' });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(navigate).toHaveBeenCalledWith({ to: '/pipeline/new' });
    cleanup();
    vi.restoreAllMocks();

    mockApi(routes(['viewer']));
    renderWithQuery(<PipelinePage />);
    const blocked = await screen.findByRole('button', { name: 'New opportunity' });
    expect(blocked).toBeDisabled();
    expect(blocked).toHaveAttribute('title', 'Needs deal team');
    // A touch screen shows no title: the reason is also in words beside the button.
    const reason = screen.getByText('Needs deal team');
    expect(blocked).toHaveAttribute('aria-describedby', reason.id);
  });

  it('gives each target in the currency of its deal, on a card and in the table of the closed', async () => {
    const rows = opportunityBoardRows().map((r) =>
      r.id === OPP_ID.closed || r.id === OPP_ID.diligence ? { ...r, currency: 'EUR' } : r,
    );
    mockApi(routes(['viewer'], { [PIPE_PATHS.board]: ok(opportunityPageFixture(rows)) }));
    renderWithQuery(<PipelinePage />);
    const closed = await screen.findByTestId(`opportunity-row-${OPP_ID.closed}`);
    expect(within(closed).getAllByRole('cell')[4]).toHaveTextContent(/^EUR \d+\.\dM$/);
    const card = screen.getByTestId(`opportunity-card-${OPP_ID.diligence}`);
    expect(card).toHaveTextContent(/EUR \d+\.\dM/);
    expect(card).not.toHaveTextContent('$');
    expect(screen.getByTestId(`opportunity-card-${OPP_ID.ic}`)).toHaveTextContent('$');
  });

  it('gives a closed deal with no target commitment its reason', async () => {
    const rows = opportunityBoardRows().map((r) =>
      r.id === OPP_ID.closed ? { ...r, targetCommitment: null } : r,
    );
    mockApi(routes(['viewer'], { [PIPE_PATHS.board]: ok(opportunityPageFixture(rows)) }));
    renderWithQuery(<PipelinePage />);
    const row = await screen.findByTestId(`opportunity-row-${OPP_ID.closed}`);
    const cell = within(row).getAllByRole('cell')[4]!;
    expect(cell).toHaveTextContent('-Not recorded');
    expect(cell).toHaveClass('is-missing');
  });

  it('filters the board by deal type and deal lead over the loaded page', async () => {
    // The shell registers the taxonomy's labels before a page renders (useTaxonomyLabels), so the
    // filter names a deal type as the taxonomy does: a direct loan, not a label made from its code.
    registerTaxonomyLabels(taxonomyFixture().domains.flatMap((d) => d.terms));
    mockApi(routes(['viewer']));
    renderWithQuery(<PipelinePage />);
    await screen.findByTestId('pipeline-board');
    // The card counts what it draws: the passed deal is counted by the pass log, not here.
    expect(screen.getByText('8 of 8 deals')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Deal type' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Direct loan' }, TIMEOUT));
    expect(await screen.findByText('1 of 8 deals')).toBeInTheDocument();
    expect(screen.getByTestId(`opportunity-card-${OPP_ID.screening}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`opportunity-card-${OPP_ID.diligence}`)).toBeNull();
    expect(screen.getByTestId('pipeline-column-Diligence')).toHaveTextContent('Diligence0None');
    await userEvent.click(screen.getByRole('combobox', { name: 'Deal lead' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Blake Mbeki' }, TIMEOUT));
    // The Screening deal is led by Blake Mbeki too, so it stays; the lead-less Sourced deal never shows.
    expect(await screen.findByText('1 of 8 deals')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Deal type' }));
    await userEvent.click(await screen.findByRole('option', { name: 'All deal types' }, TIMEOUT));
    expect(await screen.findByText('7 of 8 deals')).toBeInTheDocument();
    expect(screen.queryByTestId(`opportunity-card-${OPP_ID.sourced}`)).toBeNull();
  });

  it('says so when nothing matches, when the board is empty, and when more deals exist', async () => {
    mockApi(routes(['viewer'], { [PIPE_PATHS.board]: ok(opportunityPageFixture([])) }));
    renderWithQuery(<PipelinePage />);
    expect(await screen.findByText('No opportunities yet')).toBeInTheDocument();
    expect(screen.queryByTestId('pipeline-board')).toBeNull();
    cleanup();
    vi.restoreAllMocks();

    // Only passed deals on record: the card points at the pass log, not at its own filters.
    const passed = opportunityBoardRows().filter((r) => r.stage === 'Passed');
    mockApi(routes(['viewer'], { [PIPE_PATHS.board]: ok(opportunityPageFixture(passed)) }));
    renderWithQuery(<PipelinePage />);
    expect(await screen.findByText('No deal is in flight or closed')).toBeInTheDocument();
    expect(screen.getByText('0 of 0 deals')).toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();

    mockApi(
      routes(['viewer'], {
        [PIPE_PATHS.board]: ok(opportunityPageFixture(opportunityBoardRows(), 'next')),
      }),
    );
    renderWithQuery(<PipelinePage />);
    expect(await screen.findByTestId('pipeline-truncated')).toHaveTextContent(
      'Showing the first 9 deals; more exist',
    );
    // Counts of a partial page would be of the page, not the pipeline: the placeholder instead.
    expect(
      within(screen.getByTestId('pipeline-tiles')).getByRole('group', { name: 'In pipeline' }),
    ).toHaveTextContent('Not calculable: more rows than one page holds');
  });

  it('shows the loading skeleton, then who may see the board when the read is refused', async () => {
    mockApi(routes(['viewer'], { [PIPE_PATHS.board]: failing(403, '/api/v1/opportunities') }));
    renderWithQuery(<PipelinePage />);
    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(
      await screen.findByText('The pipeline board: not visible to your role'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Pipeline' })).toBeInTheDocument();
  });
});
