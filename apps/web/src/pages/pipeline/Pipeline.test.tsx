import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { OpportunityBoardRow, OpportunityRow } from '@pb/contracts';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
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
  (await import('../../test/router-mock.js')).routerMockWithSearch(),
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

    // Closed deals: one open table with the card's fields, after the board. Its days count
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
      'Days since closed',
    ]);
    // A passed deal stands under Decisions, not among the closed ones.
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

  it('puts the deal that is due first on top of its column, with its date and its next step', async () => {
    const at = (id: string, name: string, over: Partial<OpportunityRow>): OpportunityBoardRow => {
      const row = opportunityBoardRows().find((r) => r.id === OPP_ID.diligence)!;
      return { ...row, id, name, daysInStage: 5, ...over };
    };
    const due = (on: string, state: 'overdue' | 'due_soon' | 'later', isParked = false) => ({
      due: { what: isParked ? ('look_again' as const) : ('answer' as const), on, state, isParked },
    });
    mockApi(
      routes(['viewer'], {
        [PIPE_PATHS.board]: ok(
          opportunityPageFixture([
            at(OPP_ID.sourced, 'Set aside', due('2025-09-01', 'later', true)),
            at(OPP_ID.ic, 'No date', { daysInStage: 80 }),
            at(OPP_ID.approved, 'Later', due('2025-08-01', 'later')),
            at(OPP_ID.diligence, 'Late', {
              ...due('2025-06-20', 'overdue'),
              nextStep: 'Call the lender',
            }),
          ]),
        ),
      }),
    );
    renderWithQuery(<PipelinePage />);
    const column = await screen.findByTestId('pipeline-column-Diligence');
    expect(
      within(column)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Late', 'Later', 'No date', 'Set aside']);
    const late = within(column).getByTestId(`opportunity-card-${OPP_ID.diligence}`);
    const line = within(late).getByTestId('card-due');
    expect(line).toHaveTextContent('Answer was due Jun 20, 2025');
    expect(line.querySelector('.pb-badge')).toHaveClass('pb-badge-watch');
    expect(within(late).getByTestId('card-next')).toHaveTextContent('Next: Call the lender');
    expect(within(column).getByTestId(`opportunity-card-${OPP_ID.sourced}`)).toHaveTextContent(
      'Parked until Sep 1, 2025',
    );
    // A deal with no date and no next step says neither.
    const bare = within(column).getByTestId(`opportunity-card-${OPP_ID.ic}`);
    expect(within(bare).queryByTestId('card-due')).toBeNull();
    expect(within(bare).queryByTestId('card-next')).toBeNull();
  });

  it('counts no days for a deal brought in finished without its decision date', async () => {
    const rows = opportunityBoardRows().map((r) =>
      r.id === OPP_ID.closed
        ? { ...r, outcome: 'deal_outcome.taken', decidedOn: null, daysInStage: 3 }
        : r,
    );
    mockApi(routes(['viewer'], { [PIPE_PATHS.board]: ok(opportunityPageFixture(rows)) }));
    renderWithQuery(<PipelinePage />);
    const row = await screen.findByTestId(`opportunity-row-${OPP_ID.closed}`);
    expect(within(row).getAllByRole('cell').at(-1)).toHaveTextContent('-No decision date');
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
    // The card counts what it draws: the passed deal stands under Decisions, not here.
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

  it('says how many of the deals found were passed, and leads to them', async () => {
    const every = opportunityBoardRows();
    const passed = every.filter((r) => r.stage === 'Passed');
    setSearch({ q: 'project' });
    const find = async (rows: readonly OpportunityBoardRow[]): Promise<void> => {
      cleanup();
      vi.restoreAllMocks();
      mockApi(
        routes(['viewer'], {
          [`${PIPE_PATHS.board}&q=project`]: ok(opportunityPageFixture([...rows])),
        }),
      );
      renderWithQuery(<PipelinePage />);
      await screen.findByText(`${rows.filter((r) => r.stage !== 'Passed').length} of 8 deals`);
    };
    const saysToo = async (): Promise<string | null> =>
      (await screen.findByTestId('pipeline-passed-too')).textContent;
    await find(every);
    expect(await saysToo()).toBe('One deal we passed on matches too: see Decisions.');
    expect(
      within(screen.getByTestId('pipeline-passed-too')).getByRole('link', { name: 'Decisions' }),
    ).toHaveAttribute('href', '/pipeline/decisions?q=project&decision=passed');
    // Also where nothing on the board matches.
    const [one] = passed;
    const two = one === undefined ? [] : [one, { ...one, id: OPP_ID.sourced }];
    await find(two);
    expect(await saysToo()).toBe('2 deals we passed on match too: see Decisions.');
    expect(screen.getByText('No deals match these filters')).toBeInTheDocument();
    await find(every.filter((r) => r.stage !== 'Passed').slice(0, 3));
    expect(screen.queryByTestId('pipeline-passed-too')).toBeNull();
    // Without a search the tile counts them.
    cleanup();
    setSearch({});
    mockApi(routes(['viewer']));
    renderWithQuery(<PipelinePage />);
    await screen.findByText('8 of 8 deals');
    expect(screen.queryByTestId('pipeline-passed-too')).toBeNull();
  });

  it('says so when nothing matches and when the board is empty, and reads every page there is', async () => {
    mockApi(routes(['viewer'], { [PIPE_PATHS.board]: ok(opportunityPageFixture([])) }));
    renderWithQuery(<PipelinePage />);
    expect(await screen.findByText('No opportunities yet')).toBeInTheDocument();
    expect(screen.queryByTestId('pipeline-board')).toBeNull();
    cleanup();
    vi.restoreAllMocks();

    // Only passed deals on record: the card points at Decisions, not at its own filters.
    const passed = opportunityBoardRows().filter((r) => r.stage === 'Passed');
    mockApi(routes(['viewer'], { [PIPE_PATHS.board]: ok(opportunityPageFixture(passed)) }));
    renderWithQuery(<PipelinePage />);
    expect(await screen.findByText('No deal is in flight or closed')).toBeInTheDocument();
    expect(screen.getByText('0 of 0 deals')).toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();

    // The counts are of the pipeline, however many pages it comes in.
    const rows = opportunityBoardRows();
    const inPipeline = async (): Promise<string | null> => {
      renderWithQuery(<PipelinePage />);
      const tiles = await screen.findByTestId('pipeline-tiles');
      const tile = within(tiles).getByRole('group', { name: 'In pipeline' });
      return tile.querySelector('.pb-stat-value')?.textContent ?? null;
    };
    mockApi(routes(['viewer'], { [PIPE_PATHS.board]: ok(opportunityPageFixture(rows)) }));
    const whole = await inPipeline();
    cleanup();
    vi.restoreAllMocks();
    mockApi(
      routes(['viewer'], {
        [PIPE_PATHS.board]: ok(opportunityPageFixture(rows.slice(0, 2), 'next')),
        [`${PIPE_PATHS.board}&cursor=next`]: ok(opportunityPageFixture(rows.slice(2))),
      }),
    );
    expect(await inPipeline()).toBe(whole);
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
