import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Button } from '@fluentui/react-components';
import { focusManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import type { OpportunityDetail } from '@pb/contracts';
import { failing, mockApi, ok, problemFixture } from '../../test/api-mock.js';
import type { MockResponse, MockRoutes } from '../../test/api-mock.js';
import { downloadOf, exportRoute, shownTable } from '../../test/downloads.js';
import { ID } from '../../test/fixtures.js';
import {
  clientListFixture,
  closingOpportunityFixture,
  closingSummaryFixture,
  confirmedOpportunityFixture,
  diligenceTaskFixture,
  OPP_ID,
  opportunityDetailFixture,
  opportunityFitFixture,
  PIPE_ID,
  PIPE_PATHS,
  taxonomyFixture,
} from '../../test/fixtures-pipeline.js';
import { DEAL_DOCUMENT_ID, dealDocumentPageFixture } from '../../test/fixtures-deal.js';
import {
  checkFixture,
  DEAL_PATHS,
  DOSSIER_ID,
  dossierFixture,
  matchFixture,
  paperPartFixture,
  PEOPLE,
  splitVersionFixture,
  peopleFixture,
  voteFixture,
} from '../../test/fixtures-dossier.js';
import {
  refusalFixture,
  rolePrincipal,
  sentPosts,
  sentRequests,
  vehicleListFixture,
} from '../../test/fixtures-valuations.js';
import { VS_ID } from '../../test/fixtures-vehicles-sponsors.js';
import { renderWithQuery } from '../../test/render.js';
import { differences } from '../../test/same-table.js';
import { OpportunityPage } from './Opportunity.js';

const params = vi.hoisted(() => ({ id: '' }));

vi.mock('../../app/env.js', () => ({ previewMode: true, privateMode: false }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: params.id }),
}));

const TIMEOUT = { timeout: 15_000 };
const CONDITION_TASK_ID = '00000000-0000-4000-8000-000000000519';
const SUFFIX = '(simulated in this preview, not audited)';

/**
 * The record the GET answers; a command replaces it, so the page shows the API's answer after the
 * write and the refetch every write triggers agrees with it.
 */
function stateful<T>(initial: T): { get: () => MockResponse; set: (next: T) => MockResponse } {
  let current = initial;
  return {
    get: () => ok(current),
    set: (next) => {
      current = next;
      return ok(next);
    },
  };
}

function open(
  roles: Parameters<typeof rolePrincipal>[0],
  detail: OpportunityDetail,
  extra: MockRoutes = {},
): void {
  params.id = detail.id;
  mockApi({
    [PIPE_PATHS.me]: ok(rolePrincipal(roles)),
    [PIPE_PATHS.opportunity(detail.id)]: ok(detail),
    [PIPE_PATHS.fit(detail.id)]: ok(opportunityFitFixture({ opportunityId: detail.id })),
    [DEAL_PATHS.dossier(detail.id)]: ok(dossierFixture({ opportunityId: detail.id })),
    [PIPE_PATHS.taxonomy]: ok(taxonomyFixture()),
    [PIPE_PATHS.vehicles]: ok(vehicleListFixture()),
    [PIPE_PATHS.clients]: ok(clientListFixture()),
    '/api/v1/documents': ok(dealDocumentPageFixture([])),
    ...extra,
  });
  renderWithQuery(<OpportunityPage />);
}

const button = (name: string): HTMLElement => screen.getByRole('button', { name });

async function dialogClosed(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

describe('opportunity page', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the deal at Diligence: strip, gates, tasks, history and the closing it does not have yet', async () => {
    open(['deal_team'], opportunityDetailFixture());
    const page = await screen.findByTestId('opportunity-detail');
    const banner = within(page).getByTestId('opportunity-banner');
    expect(
      within(banner).getByRole('heading', {
        level: 1,
        name: 'Project Dune: Dune Logistics Holdings',
      }),
    ).toBeInTheDocument();
    expect(banner).toHaveTextContent('Kelpwood Capital Partners, Kelpwood Fund I');
    expect(banner).toHaveTextContent('Received Mar 10, 2025');
    expect(banner).toHaveTextContent('Deal lead Blake Mbeki');
    // The stage as a neutral dot and a word with its days, beside the commands on the right.
    expect(within(banner).getByText('Diligence, 40 days').closest('.pb-badge')).toHaveClass(
      'pb-badge-neutral',
    );
    expect(
      within(banner).getByRole('navigation', { name: 'Breadcrumb' }).querySelector('a'),
    ).toHaveAttribute('href', '/pipeline');
    // The record's facts sit on the meta line; the table that held them at the foot is gone.
    expect(banner).toHaveTextContent('Source: Sponsor introduction at the annual meeting');
    expect(within(page).queryByRole('table', { name: 'Record' })).toBeNull();

    const strip = within(page).getByRole('list', { name: 'Deal stages' });
    const steps = within(strip).getAllByRole('listitem');
    expect(steps).toHaveLength(8);
    expect(steps[3]).toHaveAttribute('aria-current', 'step');
    expect(steps[2]).toHaveTextContent('Done');
    expect(steps[4]).toHaveTextContent('Upcoming');

    const tiles = within(page).getByTestId('opportunity-tiles');
    expect(within(tiles).getByRole('group', { name: 'Target commitment' })).toHaveTextContent(
      '$15.0M',
    );
    expect(within(tiles).getByRole('group', { name: 'Days in stage' })).toHaveTextContent('40');
    expect(within(tiles).getByRole('group', { name: 'Required tasks open' })).toHaveTextContent(
      '1',
    );
    expect(within(tiles).getByRole('group', { name: 'Allocation tie-out' })).toHaveTextContent(
      'No closing record yet',
    );

    const gates = within(page).getByTestId('opportunity-gates');
    const lines = within(gates).getAllByRole('listitem');
    expect(lines.map((l) => l.textContent)).toEqual([
      'Waiting1 diligence task required for IC is still open; the advance to IC waits for them (an approver may override with a reason).',
      'ClearSomebody other than the deal lead found no conflict.',
      'WaitingNo approved IC decision is recorded since the deal last entered IC; the advance from IC waits for one.',
      'WaitingNo closing record yet: it opens when the deal advances from Approved with a close date and a commitment.',
      'WaitingThe allocation tie-out starts once the closing record exists.',
      'WaitingOperations confirm the closing once the closing record exists.',
    ]);

    // The open required task disables the advance, which names where it goes, and the rule reads
    // in words beside it, tied to the button; pass stays live. The commands sit in the header.
    const actions = within(banner).getByTestId('opportunity-stage-actions');
    const advance = within(actions).getByRole('button', { name: 'Advance to IC, Project Dune' });
    expect(advance).toBeDisabled();
    expect(advance).toHaveTextContent('Advance to IC');
    const rule =
      '1 diligence task required for IC still open; an approver may override with a reason';
    expect(advance).toHaveAttribute('title', rule);
    expect(advance).toHaveAccessibleDescription(rule);
    expect(actions).toHaveTextContent(rule);
    expect(within(actions).getByRole('button', { name: 'Pass, Project Dune' })).toBeEnabled();

    const tasks = within(page).getByTestId('diligence-tasks');
    expect(tasks).toHaveTextContent('4 tasks, 1 required task open');
    const rows = within(within(tasks).getByRole('table', { name: 'Diligence tasks' }))
      .getAllByRole('row')
      .slice(1);
    expect(rows).toHaveLength(4);
    expect(within(rows[0]!).getByText('Done')).toHaveClass('pb-badge-good');
    expect(rows[1]).toHaveTextContent('Waived: Audited accounts received from the sponsor');
    expect(within(rows[2]!).getByText('Open')).toHaveClass('pb-badge-watch');
    expect(within(rows[3]!).getByText('Open')).toHaveClass('pb-badge-neutral');
    expect(rows[2]).toHaveTextContent('Required');
    expect(rows[3]).toHaveTextContent('Optional');
    expect(within(rows[0]!).getByRole('link', { name: 'Document' })).toHaveAttribute(
      'href',
      `/documents/${PIPE_ID.document}`,
    );
    expect(within(rows[0]!).getByRole('button', { name: /Reopen/ })).toBeEnabled();
    expect(within(rows[2]!).getByRole('button', { name: /Complete/ })).toBeEnabled();
    expect(within(rows[2]!).getByRole('button', { name: /Waive/ })).toBeEnabled();
    // A step back is quiet, as on the valuation board; the commands that move a task on are not.
    render(
      <>
        <Button size="small" appearance="subtle">
          Quiet reference
        </Button>
        <Button size="small" appearance="outline">
          Outline reference
        </Button>
      </>,
    );
    expect(within(rows[0]!).getByRole('button', { name: /Reopen/ }).className).toBe(
      screen.getByRole('button', { name: 'Quiet reference' }).className,
    );
    expect(within(rows[2]!).getByRole('button', { name: /Complete/ }).className).toBe(
      screen.getByRole('button', { name: 'Outline reference' }).className,
    );
    expect(within(tasks).getByTestId('diligence-task-form')).toBeInTheDocument();

    // The IC form is for approvers, and only while the deal is at IC: another role sees one line,
    // the command and why, in place of a form it cannot use.
    const ic = within(page).getByTestId('ic-decision-form');
    const record = within(ic).getByRole('button', { name: 'Record decision' });
    expect(record).toBeDisabled();
    expect(record).toHaveAttribute('title', 'Needs approver');
    expect(record).toHaveAccessibleDescription('Needs approver.');
    expect(within(ic).queryByLabelText(/Decision date/)).toBeNull();
    expect(within(page).getByTestId('ic-decisions-empty')).toBeInTheDocument();

    const history = within(page).getByTestId('opportunity-history');
    const changes = within(within(history).getByRole('table', { name: 'Stage history' }))
      .getAllByRole('row')
      .slice(1);
    expect(changes).toHaveLength(4);
    expect(changes[0]).toHaveTextContent(
      'May 21, 2025 09:00:00 UTCPrescreenDiligenceAdvanceBlake Mbeki-',
    );
    // The stage a change led to is plain text: the header carries the state.
    expect(changes[0]!.querySelector('.pb-badge')).toBeNull();
    expect(within(page).getByTestId('opportunity-closing-empty')).toBeInTheDocument();
    expect(within(page).getByTestId('allocations-editor')).toHaveTextContent('No allocation lines');
    // With no line typed there is no received total to state.
    expect(within(page).getByTestId('allocations-editor')).not.toHaveTextContent('Received');
    expect(within(page).getByTestId('action-log')).toHaveTextContent('No actions yet');
    // The sections in the page's order: gates, the work, the fit, then the record.
    await within(page).findByTestId('deal-conflict');
    const order = [
      'opportunity-gates',
      'deal-conflict',
      'diligence-tasks',
      'deal-papers',
      'ic-decisions',
      'deal-split',
      'allocations-editor',
      'deal-memory',
      'opportunity-fit',
      'opportunity-history',
      'opportunity-closing',
      'action-log',
    ].map((id) => within(page).getByTestId(id));
    for (let i = 1; i < order.length; i += 1) {
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    expect(document.body.textContent).not.toContain(String.fromCharCode(0x2014));
  });

  it('is in the currency of the deal: its target, its lines, its closing and what IC approved', async () => {
    const detail = closingOpportunityFixture();
    open(['deal_team', 'operations'], {
      ...detail,
      currency: 'EUR',
      closing: detail.closing === null ? null : { ...detail.closing, currency: 'EUR' },
    });
    const page = await screen.findByTestId('opportunity-detail');
    const tiles = within(page).getByTestId('opportunity-tiles');
    expect(within(tiles).getByRole('group', { name: 'Target commitment' })).toHaveTextContent(
      'EUR 20.0M',
    );
    await screen.findByTestId('opportunity-fit');
    // How it compares with what we hold is of the whole book, and that is in US dollars.
    const own = page.cloneNode(true) as HTMLElement;
    own.querySelector('[data-testid="opportunity-fit"]')?.remove();
    expect(own.textContent).toMatch(/EUR \d/);
    expect(own.textContent).not.toContain('$');
  });

  it('names a record fact the deal lacks and shows the missing placeholder for it', async () => {
    open(['deal_team'], opportunityDetailFixture({ source: null, sector: null, geography: null }));
    const banner = await screen.findByTestId('opportunity-banner');
    for (const fact of ['Source', 'Sector', 'Geography']) {
      expect(within(banner).getByText(`${fact}: -`)).toBeInTheDocument();
    }
    expect(banner).not.toHaveTextContent('not recorded');
  });

  it('says of a deal brought in at its stage that it may have been there longer', async () => {
    open(
      ['deal_team'],
      opportunityDetailFixture({ stage: 'Screening', daysInStage: 3, broughtIn: true }),
    );
    const banner = await screen.findByTestId('opportunity-banner');
    expect(within(banner).getByText('Screening, 3+ days')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('opportunity-tiles')).getByRole('group', { name: 'Days in stage' }),
    ).toHaveTextContent('3+Already at Screening when it was recorded here on May 6, 2025');
  });

  it('marks the stage in the watch ink only past its guide, and shows a settled stage alone', async () => {
    open(['deal_team'], opportunityDetailFixture({ stage: 'Sourced', daysInStage: 45 }));
    const banner = await screen.findByTestId('opportunity-banner');
    const word = within(banner).getByText('Sourced, 45 days');
    expect(word.closest('.pb-badge')).toHaveClass('pb-badge-watch');
    expect(word.closest('[title]')).toHaveAttribute('title', 'Over the 30-day guide for Sourced');
    // The figure's hint names the guide only when the deal is past it.
    expect(
      within(screen.getByTestId('opportunity-tiles')).getByRole('group', { name: 'Days in stage' }),
    ).toHaveTextContent('45Over the 30-day guide for Sourced');
    cleanup();
    vi.restoreAllMocks();

    open(
      ['deal_team'],
      opportunityDetailFixture({
        stage: 'Passed',
        daysInStage: 12,
        passReasonCode: 'pass_reason.valuation',
        passNote: 'Price above our range',
      }),
    );
    const passed = await screen.findByTestId('opportunity-banner');
    expect(within(passed).getByText('Passed').closest('.pb-badge')).toHaveClass('pb-badge-neutral');
    expect(
      within(screen.getByTestId('opportunity-tiles')).getByRole('group', { name: 'Days in stage' }),
    ).toHaveTextContent(/^Days in stage12$/);
    expect(
      within(screen.getByTestId('opportunity-gates')).getByRole('table', { name: 'Pass' }),
    ).toHaveTextContent('Price above our range');
  });

  it('shows on a deal that is over only what was kept of it, and nothing left to do', async () => {
    const over = opportunityDetailFixture({
      stage: 'Passed',
      passReasonCode: 'pass_reason.valuation',
    });
    const beside = ['deal-conflict', 'deal-background', 'deal-papers', 'deal-votes', 'deal-split'];
    const jumps = (): (string | null)[] =>
      within(screen.getByRole('navigation', { name: 'On this page' }))
        .getAllByRole('link')
        .map((link) => link.textContent);
    const bare = dossierFixture({ opportunityId: over.id });
    open(['deal_team', 'approver', 'operations'], over, {
      [DEAL_PATHS.dossier(over.id)]: ok({
        ...bare,
        papers: { parts: [paperPartFixture()], versions: [] },
      }),
    });
    await screen.findByTestId('deal-ended');
    expect(beside.filter((card) => screen.queryByTestId(card) !== null)).toEqual([]);
    expect(jumps()).toEqual(['Reason', 'Diligence', 'From before']);
    // No step waits any more: the reason stands where the gates were, and no form asks for more.
    const why = screen.getByTestId('opportunity-gates');
    expect(within(why).getByRole('heading', { name: 'Why we passed' })).toBeInTheDocument();
    expect(why).toHaveTextContent('Valuation');
    expect(within(why).queryAllByRole('listitem')).toEqual([]);
    expect(screen.getByTestId('diligence-tasks')).toBeInTheDocument();
    for (const gone of [
      'diligence-task-form',
      'ic-decisions',
      'allocations-editor',
      'opportunity-closing',
    ])
      expect(screen.queryByTestId(gone)).toBeNull();
    cleanup();
    vi.restoreAllMocks();

    open(['deal_team', 'approver', 'operations'], over, {
      [DEAL_PATHS.dossier(over.id)]: ok({
        ...bare,
        conflicts: { ...bare.conflicts, matches: [matchFixture()], checks: [checkFixture()] },
        background: {
          isRequired: true,
          subjects: [],
          checks: [
            {
              id: DOSSIER_ID.background,
              subject: 'sponsor',
              name: 'Kelpwood Capital Partners',
              state: 'Recorded',
              madeBy: 'Sample Screening Co',
              madeOn: '2025-06-02',
              outcome: 'clear',
              requestedBy: PEOPLE.LEAD,
              reviewedBy: PEOPLE.HEAD,
            },
          ],
        },
        votes: { mayVote: false, votes: [voteFixture()], tally: null },
        split: { ...bare.split, versions: [splitVersionFixture({ state: 'Approved' })] },
        papers: {
          parts: [
            paperPartFixture({ words: 'It grew through two downturns.', rowVersion: 1 }),
            paperPartFixture({ part: 'first_view', title: 'Our first view' }),
          ],
          versions: [],
        },
      }),
    });
    await screen.findByTestId('deal-ended');
    expect(beside.filter((card) => screen.queryByTestId(card) === null)).toEqual([]);
    expect(jumps()).toContain('Conflict');
    for (const form of ['conflict-form', 'background-ask-form', 'split-form', 'vote-form'])
      expect(screen.queryByTestId(form)).toBeNull();
    // What was said of the names stays; what they are compared with today is of no use any more.
    expect(screen.getByRole('table', { name: 'What was said of it' })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Names on record that are the same' })).toBeNull();
    // Of its papers what was written stays, and nothing asks to be written or sent.
    const kept = screen.getByTestId('deal-papers');
    expect(kept).toHaveTextContent('It grew through two downturns.');
    expect(kept).not.toHaveTextContent('Our first view');
    expect(
      within(kept).queryByRole('button', { name: /Send|Draft|draft|Write|Change/ }),
    ).toBeNull();
  });

  it('shows no gate, no task and no closing on a deal brought in with its answer', async () => {
    const taken = opportunityDetailFixture({
      stage: 'Closed',
      outcome: 'deal_outcome.taken',
      decidedOn: '2019-03-14',
      broughtIn: true,
      diligenceTasks: [],
    });
    open(['deal_team', 'approver', 'operations'], taken, {
      [DEAL_PATHS.dossier(taken.id)]: ok(dossierFixture({ opportunityId: taken.id })),
    });
    expect(await screen.findByTestId('deal-ended')).toHaveTextContent('Mar 14, 2019');
    const page = screen.getByTestId('opportunity-detail');
    expect(page).not.toHaveTextContent('Waiting');
    for (const gone of [
      'opportunity-gates',
      'diligence-tasks',
      'ic-decisions',
      'allocations-editor',
      'opportunity-closing',
    ])
      expect(screen.queryByTestId(gone)).toBeNull();
    expect(screen.getByTestId('opportunity-history')).toBeInTheDocument();
  });

  it.each(['deal-conflict', 'deal-background', 'deal-papers', 'deal-decision', 'deal-split'])(
    'comes out at the part its address asks for, once it is there: %s',
    async (part) => {
      const scrolled = vi.fn();
      Element.prototype.scrollIntoView = scrolled;
      const deal = opportunityDetailFixture();
      // As the private portal has it: the whole address stands after the first "#".
      window.location.hash = `/pipeline/${deal.id}#${part}`;
      try {
        open(['approver'], deal);
        await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
        expect(scrolled.mock.contexts[0]).toBe(document.getElementById(part));
      } finally {
        window.location.hash = '';
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
      }
    },
  );

  it.each(['Screening', 'Diligence', 'IC', 'Closed', 'Passed'] as const)(
    'offers a reader nothing to change on a deal at %s',
    async (stage) => {
      const deal = opportunityDetailFixture({ stage });
      const bare = dossierFixture({ opportunityId: deal.id });
      open(['viewer'], deal, {
        [DEAL_PATHS.dossier(deal.id)]: ok({
          ...bare,
          conflicts: { ...bare.conflicts, matches: [matchFixture()], checks: [checkFixture()] },
          votes: { mayVote: false, votes: [voteFixture()], tally: null },
          split: { ...bare.split, versions: [splitVersionFixture()] },
        }),
      });
      await screen.findByTestId('deal-papers');
      const page = screen.getByTestId('opportunity-detail');
      // The form that adds a task shows its fields to everyone and keeps its button shut.
      const fields = [...page.querySelectorAll('textarea, input, select')].filter(
        (field) => field.closest('[data-testid="diligence-task-form"]') === null,
      );
      expect(fields).toEqual([]);
      const offered = within(page)
        .queryAllByRole('button')
        .filter((it) => !it.hasAttribute('disabled') && it.getAttribute('aria-disabled') !== 'true')
        .filter((it) => !it.hasAttribute('aria-expanded'))
        .map((it) => it.getAttribute('aria-label') ?? it.textContent ?? '');
      // What is left opens a file, the table of a chart or what was said of a task: it changes nothing.
      const reads = /^(?:Download|Draft|Minute|Show table|Comment on)\b/;
      expect(offered.filter((says) => !reads.test(says))).toEqual([]);
    },
  );

  it('lets an approver override the diligence gate with a reason and reports the new stage', async () => {
    const state = stateful(opportunityDetailFixture());
    open(['approver'], opportunityDetailFixture(), {
      [PIPE_PATHS.opportunity(OPP_ID.diligence)]: state.get,
      [PIPE_PATHS.commands(OPP_ID.diligence)]: () =>
        state.set(opportunityDetailFixture({ stage: 'IC', daysInStage: 0 })),
    });
    await screen.findByTestId('opportunity-detail');
    const advance = button('Advance to IC, Project Dune');
    expect(advance).toBeEnabled();
    await userEvent.click(advance);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('your reason is recorded with the override');
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Legal summary due tomorrow');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Advance' }));
    await dialogClosed();
    expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
      `Project Dune is now IC ${SUFFIX}`,
    );
    expect(sentPosts()).toEqual([
      [
        PIPE_PATHS.commands(OPP_ID.diligence),
        { command: 'advance', reason: 'Legal summary due tomorrow' },
      ],
    ]);
    // The answer is the new detail: the strip moves without a second read.
    const strip = await screen.findByRole('list', { name: 'Deal stages' }, TIMEOUT);
    await waitFor(() => expect(strip.children[4]).toHaveAttribute('aria-current', 'step'));
  }, 30_000);

  it('passes with a reason code from the taxonomy and a note', async () => {
    const state = stateful(opportunityDetailFixture());
    open(['deal_team'], opportunityDetailFixture(), {
      [PIPE_PATHS.opportunity(OPP_ID.diligence)]: state.get,
      [PIPE_PATHS.commands(OPP_ID.diligence)]: () =>
        state.set(
          opportunityDetailFixture({
            stage: 'Passed',
            passReasonCode: 'pass_reason.valuation',
            passNote: 'Price above our range',
          }),
        ),
    });
    await screen.findByTestId('opportunity-detail');
    await userEvent.click(button('Pass, Project Dune'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Pass' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Reason code/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Valuation' }, TIMEOUT));
    await userEvent.type(within(dialog).getByLabelText(/Note/), 'Price above our range');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Pass' }));
    await dialogClosed();
    expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
      'Project Dune is now Passed',
    );
    expect(sentPosts()).toEqual([
      [
        PIPE_PATHS.commands(OPP_ID.diligence),
        { command: 'pass', passReasonCode: 'pass_reason.valuation', note: 'Price above our range' },
      ],
    ]);
    // The message is the page's own; the record it reports lands a moment later.
    await waitFor(() =>
      expect(screen.getByTestId('opportunity-gates')).toHaveTextContent('Price above our range'),
    );
  }, 30_000);

  it('opens the closing with a close date and commitment when advancing from Approved', async () => {
    const decided = {
      id: PIPE_ID.decision,
      decisionDate: '2025-06-20',
      decision: 'approved' as const,
      amount: '20000000.00',
      conditions: [],
      memoDocumentId: null,
      recordedBy: { id: ID.user, name: 'Harper Lindqvist' },
    };
    const approved = opportunityDetailFixture({
      id: OPP_ID.approved,
      stage: 'Approved',
      // The API gives the one that counts first: it was put right with a day before the first.
      icDecisions: [
        decided,
        {
          ...decided,
          id: '00000000-0000-4000-8000-000000000520',
          decisionDate: '2025-06-24',
          amount: '35000000.00',
        },
      ],
      gates: {
        diligence: { requiredOpen: 0, ok: true, carriedOver: 0 },
        conflict: { required: true, ok: true, result: 'none' },
        icDecision: { ok: true },
        closing: {
          checklistComplete: false,
          allocationTiedOut: false,
          confirmed: false,
          ok: false,
        },
        fundCommitment: null,
      },
    });
    const state = stateful(approved);
    open(['deal_team'], approved, {
      [PIPE_PATHS.opportunity(OPP_ID.approved)]: state.get,
      [PIPE_PATHS.commands(OPP_ID.approved)]: () => state.set(closingOpportunityFixture()),
    });
    await screen.findByTestId('opportunity-detail');
    expect(
      within(screen.getByRole('table', { name: 'IC decisions' }))
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.firstElementChild?.textContent),
    ).toEqual(['Jun 20, 2025', 'Jun 24, 2025']);
    await userEvent.click(button('Advance to Closing, Project Dune'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Open closing' })).toHaveFocus();
    // A first closing: nothing to say about a record the deal already has.
    expect(within(dialog).queryByTestId('closing-reentry-note')).toBeNull();
    // The commitment starts from the approved IC amount, and one above it is remarked on.
    const commitment = within(dialog).getByLabelText(/Commitment/);
    expect(commitment).toHaveValue('20000000.00');
    const MORE = 'More than the committee approved, which is $20,000,000.';
    expect(dialog).not.toHaveTextContent(MORE);
    fireEvent.change(commitment, { target: { value: '20000000.01' } });
    expect(dialog).toHaveTextContent(MORE);
    fireEvent.change(commitment, { target: { value: '20000000.00' } });
    expect(dialog).not.toHaveTextContent(MORE);
    expect(within(dialog).getByRole('button', { name: 'Open closing' })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Close date/), {
      target: { value: '2025-08-15' },
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open closing' }));
    await dialogClosed();
    expect(sentPosts()).toEqual([
      [
        PIPE_PATHS.commands(OPP_ID.approved),
        { command: 'advance', closeDate: '2025-08-15', commitmentAmount: '20000000.00' },
      ],
    ]);
    expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
      'Project Cove is now Closing',
    );
    const closing = await screen.findByTestId('opportunity-closing');
    await waitFor(() => expect(closing).toHaveTextContent('Aug 15, 2025'));
    expect(closing).toHaveTextContent('Tied out');
    expect(
      await within(closing).findByRole('link', { name: 'Open the closing page' }, TIMEOUT),
    ).toHaveAttribute('href', `/pipeline/${OPP_ID.closing}/closing`);
  }, 30_000);

  it('says how much was said about each diligence task, to those who are shown it', async () => {
    const said = (comments: number | null) =>
      opportunityDetailFixture({
        diligenceTasks: opportunityDetailFixture().diligenceTasks.map((t) => ({
          ...t,
          comments: t.id === PIPE_ID.taskLegal && comments !== null ? 2 : comments,
        })),
      });
    open(['deal_team'], said(0), { '/api/v1/exports': exportRoute });
    await screen.findByTestId('opportunity-detail');
    expect(button('2 comments on Legal due diligence summary')).toBeInTheDocument();
    expect(button('Comment on Tax structuring memo')).toBeInTheDocument();
    const told = (await downloadOf('Diligence tasks')).file;
    expect(differences(shownTable('Diligence tasks'), told)).toEqual([]);
    cleanup();
    open(['viewer'], said(null), { '/api/v1/exports': exportRoute });
    const table = await screen.findByRole('table', { name: 'Diligence tasks' });
    expect(within(table).queryByRole('columnheader', { name: 'Comments' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /omment/ })).not.toBeInTheDocument();
    // Their file does not say either that there is something to be shown.
    expect((await downloadOf('Diligence tasks')).file.headings).not.toContain('Comments');
  });

  it('completes, waives and reopens diligence tasks and adds one', async () => {
    const after = (status: 'done' | 'open' | 'waived', waivedReason: string | null = null) =>
      opportunityDetailFixture({
        diligenceTasks: opportunityDetailFixture().diligenceTasks.map((t) =>
          t.id === PIPE_ID.taskLegal ? { ...t, status, waivedReason } : t,
        ),
      });
    const reopened = opportunityDetailFixture({
      diligenceTasks: opportunityDetailFixture().diligenceTasks.map((t) =>
        t.id === PIPE_ID.taskCommercial ? { ...t, status: 'open', evidenceDocumentId: null } : t,
      ),
    });
    open(['deal_team'], opportunityDetailFixture(), {
      [PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskLegal)]: ok(after('done')),
      [PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskCommercial)]: ok(reopened),
      [PIPE_PATHS.tasks(OPP_ID.diligence)]: ok(opportunityDetailFixture()),
      '/api/v1/documents': ok(dealDocumentPageFixture()),
    });
    await screen.findByTestId('opportunity-detail');
    await userEvent.click(button('Complete, Legal due diligence summary'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Optional: the document that shows the task is done.');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Evidence' }));
    await userEvent.click(
      await screen.findByRole('option', { name: /^Meridian Data Partners quarterly/ }, TIMEOUT),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Complete' }));
    await dialogClosed();
    expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
      'Legal due diligence summary is now Done',
    );

    await userEvent.click(
      await screen.findByRole('button', { name: 'Reopen, Market and competitive review' }, TIMEOUT),
    );
    await waitFor(() =>
      expect(screen.getByTestId('opportunity-action-status')).toHaveTextContent(
        'Market and competitive review is now Open',
      ),
    );

    const form = screen.getByTestId('diligence-task-form');
    expect(await screen.findByRole('button', { name: 'Add task' }, TIMEOUT)).toBeDisabled();
    await userEvent.click(within(form).getByRole('combobox', { name: /Workstream/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'References' }, TIMEOUT));
    await userEvent.type(within(form).getByLabelText(/Title/), 'Customer reference calls');
    await userEvent.click(within(form).getByLabelText('Required for IC'));
    await userEvent.click(within(form).getByRole('button', { name: 'Add task' }));
    await waitFor(() =>
      expect(screen.getByTestId('opportunity-action-status')).toHaveTextContent(
        'Task added: Customer reference calls',
      ),
    );
    expect(sentPosts()).toEqual([
      [
        PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskLegal),
        { command: 'complete', evidenceDocumentId: DEAL_DOCUMENT_ID.report },
      ],
      [PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskCommercial), { command: 'reopen' }],
      [
        PIPE_PATHS.tasks(OPP_ID.diligence),
        {
          workstream: 'diligence_workstream.references',
          title: 'Customer reference calls',
          requiredForIc: true,
        },
      ],
    ]);
  }, 30_000);

  it('waives a task with a reason and reports a refusal in words', async () => {
    open(['approver'], opportunityDetailFixture(), {
      [PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskLegal)]: {
        status: 422,
        body: refusalFixture(422, 'a waived task needs a reason'),
      },
    });
    await screen.findByTestId('opportunity-detail');
    await userEvent.click(button('Waive, Legal due diligence summary'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Covered by the sponsor memo');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Waive' }));
    await dialogClosed();
    expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
      'Waive Legal due diligence summary: Blocked by a rule. A waived task needs a reason',
    );
    expect(sentPosts()).toEqual([
      [
        PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskLegal),
        { command: 'waive', reason: 'Covered by the sponsor memo' },
      ],
    ]);
    // The deal team does not add tasks here: the form names the role.
    expect(await screen.findByRole('button', { name: 'Add task' }, TIMEOUT)).toHaveAttribute(
      'title',
      'Needs deal team',
    );
  }, 30_000);

  it('gives an open task to somebody else and another day, and says who has it now', async () => {
    const before = opportunityDetailFixture();
    const given = {
      ...before,
      diligenceTasks: before.diligenceTasks.map((t) =>
        t.id === PIPE_ID.taskLegal ? { ...t, owner: PEOPLE.HEAD, dueDate: '2025-07-15' } : t,
      ),
    };
    open(['deal_team'], before, {
      [DEAL_PATHS.people]: ok(peopleFixture()),
      [PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskLegal)]: ok(given),
    });
    await screen.findByTestId('opportunity-detail');
    await userEvent.click(button('Who and when, Legal due diligence summary'));
    const dialog = await screen.findByRole('dialog', { name: 'Who and when' });
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Owner' }));
    await userEvent.click(await screen.findByRole('option', { name: PEOPLE.HEAD.name }));
    const due = within(dialog).getByLabelText('Due');
    await userEvent.clear(due);
    await userEvent.type(due, '2025-07-15');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await dialogClosed();
    expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
      `Legal due diligence summary: ${PEOPLE.HEAD.name}, due Jul 15, 2025`,
    );
    expect(sentPosts()).toEqual([
      [
        PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskLegal),
        { command: 'assign', ownerId: PEOPLE.HEAD.id, dueDate: '2025-07-15' },
      ],
    ]);
    // A task that is done is reopened before it is given to somebody.
    expect(
      screen.queryByRole('button', { name: 'Who and when, Market and competitive review' }),
    ).toBeNull();
  }, 30_000);

  it('changes only the day of a task when only the day is typed, so whoever took it meanwhile keeps it', async () => {
    open(['deal_team'], opportunityDetailFixture(), {
      [DEAL_PATHS.people]: ok(peopleFixture()),
      [PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskLegal)]: ok(
        opportunityDetailFixture(),
      ),
    });
    await screen.findByTestId('opportunity-detail');
    await userEvent.click(button('Who and when, Legal due diligence summary'));
    const dialog = await screen.findByRole('dialog', { name: 'Who and when' });
    const save = within(dialog).getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Due'), { target: { value: '2025-08-15' } });
    await userEvent.click(save);
    await dialogClosed();
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [
          PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskLegal),
          { command: 'assign', dueDate: '2025-08-15' },
        ],
      ]),
    );
  }, 30_000);

  it('records an IC decision for an approver while the deal is at IC', async () => {
    const atIc = opportunityDetailFixture({
      id: OPP_ID.ic,
      stage: 'IC',
      gates: {
        diligence: { requiredOpen: 0, ok: true, carriedOver: 0 },
        conflict: { required: true, ok: true, result: 'none' },
        icDecision: { ok: false },
        closing: {
          checklistComplete: false,
          allocationTiedOut: false,
          confirmed: false,
          ok: false,
        },
        fundCommitment: null,
      },
    });
    const state = stateful(atIc);
    open(['approver'], atIc, {
      [PIPE_PATHS.opportunity(OPP_ID.ic)]: state.get,
      [PIPE_PATHS.decisions(OPP_ID.ic)]: () =>
        state.set(
          opportunityDetailFixture({
            ...atIc,
            icDecisions: [
              {
                id: PIPE_ID.decision,
                decisionDate: '2025-06-20',
                decision: 'approved',
                amount: '12000000.00',
                conditions: ['Key person clause confirmed'],
                memoDocumentId: null,
                recordedBy: { id: ID.user, name: 'Harper Lindqvist' },
              },
            ],
            // The API answers the task it made of the condition with the decision.
            diligenceTasks: [
              ...atIc.diligenceTasks,
              diligenceTaskFixture({
                id: CONDITION_TASK_ID,
                workstream: 'diligence_workstream.legal',
                title: 'IC condition: Key person clause confirmed',
                status: 'open',
                requiredForIc: false,
                dueDate: null,
              }),
            ],
            gates: { ...atIc.gates, icDecision: { ok: true } },
          }),
        ),
    });
    await screen.findByTestId('opportunity-detail');
    // Without a decision the advance from IC is blocked and says so.
    const advance = button('Advance to Approved, Project Dune');
    expect(advance).toBeDisabled();
    expect(advance).toHaveAttribute('title', 'An IC decision record is required');
    const form = screen.getByTestId('ic-decision-form');
    // The form says what recording conditions does, before anything is sent.
    expect(form).toHaveTextContent(
      'Each condition of an approval becomes an open diligence task for the deal lead, or for whoever you name beside it.',
    );
    expect(screen.queryByText('IC condition: Key person clause confirmed')).toBeNull();
    fireEvent.change(within(form).getByLabelText(/Decision date/), {
      target: { value: '2025-06-20' },
    });
    await userEvent.click(within(form).getByRole('combobox', { name: /Decision$/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Approved' }, TIMEOUT));
    await userEvent.type(within(form).getByLabelText(/Amount/), '12000000.00');
    await userEvent.type(
      within(form).getByLabelText(/Conditions/),
      'Key person clause confirmed{enter}{enter}',
    );
    await userEvent.click(within(form).getByRole('button', { name: 'Record decision' }));
    expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
      'IC decision recorded: Approved on Jun 20, 2025',
    );
    expect(sentPosts()).toEqual([
      [
        PIPE_PATHS.decisions(OPP_ID.ic),
        {
          decisionDate: '2025-06-20',
          decision: 'approved',
          amount: '12000000.00',
          conditions: ['Key person clause confirmed'],
        },
      ],
    ]);
    const table = await screen.findByRole('table', { name: 'IC decisions' });
    await waitFor(() =>
      expect(within(table).getAllByRole('row')[1]).toHaveTextContent(
        'Jun 20, 2025Approved$12.0MKey person clause confirmedHarper Lindqvist',
      ),
    );
    expect(button('Advance to Approved, Project Dune')).toBeEnabled();
    // The condition is on the diligence view as an open task, to complete, waive or leave open.
    const tasks = await screen.findByRole('table', { name: 'Diligence tasks' });
    expect(
      await within(tasks).findByText('IC condition: Key person clause confirmed'),
    ).toBeInTheDocument();
  }, 30_000);

  it('edits the allocations, shows the received total against the commitment and saves the whole list', async () => {
    const saved = closingOpportunityFixture({
      rowVersion: 8,
      allocations: closingOpportunityFixture().allocations.map((a) =>
        a.id === PIPE_ID.allocationB
          ? { ...a, requested: '7500000.00', received: '7500000.00' }
          : a,
      ),
      closing: closingSummaryFixture({
        allocationTieOut: {
          commitment: '20000000.00',
          allocated: '19500000.00',
          difference: '-500000.00',
          tiedOut: false,
          hiddenLines: 0,
        },
      }),
    });
    const state = stateful(closingOpportunityFixture());
    open(['deal_team'], closingOpportunityFixture(), {
      [PIPE_PATHS.opportunity(OPP_ID.closing)]: state.get,
      [PIPE_PATHS.allocations(OPP_ID.closing)]: () => state.set(saved),
    });
    await screen.findByTestId('opportunity-detail');
    const editor = screen.getByTestId('allocations-editor');
    expect(editor).toHaveTextContent('2 lines');
    // The card leads with the commitment and the received total against it, tied or not.
    const lead = within(editor).getByTestId('allocations-lead');
    expect(within(lead).getByRole('group', { name: 'Commitment' })).toHaveTextContent('$20.0M');
    expect(within(lead).getByRole('group', { name: 'Received' })).toHaveTextContent(
      '$20.0MTied out',
    );
    // The foot keeps the running total of the lines as typed.
    expect(editor).toHaveTextContent('Received $20.0M against a commitment of $20.0M.');
    expect(within(editor).getByText('Tied out', { selector: '.pb-badge' })).toHaveClass(
      'pb-badge-good',
    );
    expect(within(editor).queryByTestId('allocations-missing-received')).toBeNull();
    // A writer is shown every line: nothing is said about lines not shown.
    expect(within(editor).queryByTestId('allocations-hidden-lines')).toBeNull();
    const second = within(editor).getByTestId('allocation-row-1');
    // The vehicle and client names arrive with their own reads.
    await waitFor(() =>
      expect(within(second).getByRole('combobox', { name: 'Vehicle, line 2' })).toHaveTextContent(
        'Beach Credit Partners I',
      ),
    );
    expect(within(second).getByRole('combobox', { name: 'Client, line 2' })).toHaveTextContent(
      'Alpha Pension Trust',
    );
    const requested = within(second).getByRole('textbox', { name: 'Requested, line 2' });
    await userEvent.clear(requested);
    expect(within(editor).getByRole('button', { name: 'Save allocations' })).toHaveAttribute(
      'title',
      'Every line needs a vehicle and a requested amount',
    );
    expect(editor).toHaveTextContent('Received -');
    await userEvent.type(requested, '7500000.00');
    // What was asked for does not move the tie-out: only what was received counts (M22).
    expect(editor).toHaveTextContent('Received $20.0M against a commitment of $20.0M.');
    const received = within(second).getByRole('textbox', { name: 'Received, line 2' });
    await userEvent.clear(received);
    expect(editor).toHaveTextContent('Received $12.0M against a commitment of $20.0M.');
    expect(within(editor).getByTestId('allocations-missing-received')).toHaveTextContent(
      '1 line has no received amount yet. The tie-out counts received amounts only: a requested amount never stands in for one.',
    );
    await userEvent.type(received, '7500000.00');
    expect(editor).toHaveTextContent('Received $19.5M against a commitment of $20.0M.');
    expect(within(editor).queryByTestId('allocations-missing-received')).toBeNull();
    await userEvent.click(within(editor).getByRole('button', { name: 'Add line' }));
    expect(within(editor).getByTestId('allocation-row-2')).toBeInTheDocument();
    await userEvent.click(within(editor).getByRole('button', { name: 'Remove line 3' }));
    expect(within(editor).queryByTestId('allocation-row-2')).toBeNull();
    await userEvent.click(within(editor).getByRole('button', { name: 'Save allocations' }));
    expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
      'Allocations saved for Project Cove: 2 lines, short by $0.5M',
    );
    expect(sentRequests().filter(([, method]) => method === 'PUT')).toEqual([
      [
        PIPE_PATHS.allocations(OPP_ID.closing),
        'PUT',
        {
          allocations: [
            { vehicleId: ID.vehicle1, requested: '12000000.00', received: '12000000.00' },
            {
              vehicleId: ID.vehicle2,
              clientId: VS_ID.clientAlpha,
              requested: '7500000.00',
              received: '7500000.00',
            },
          ],
        },
      ],
    ]);
  }, 30_000);

  describe('with lines typed and not saved yet', () => {
    const deal = closingOpportunityFixture();
    const saved = (requested: string): Partial<OpportunityDetail> => ({
      allocations: deal.allocations.map((a) =>
        a.id === PIPE_ID.allocationB ? { ...a, requested } : a,
      ),
    });
    const requested = (): HTMLElement => screen.getByRole('textbox', { name: 'Requested, line 2' });
    const overtaken = (): HTMLElement | null => screen.queryByTestId('allocations-overtaken');
    /** Types over the second line's amount; the answer brings in what somebody else saved. */
    async function typing(): Promise<(changes: Partial<OpportunityDetail>) => void> {
      const state = stateful(deal);
      open(['deal_team'], deal, {
        [PIPE_PATHS.opportunity(OPP_ID.closing)]: state.get,
        [PIPE_PATHS.allocations(OPP_ID.closing)]: () =>
          state.set({ ...deal, ...saved('7500000.00') }),
      });
      await screen.findByTestId('opportunity-detail');
      await userEvent.clear(requested());
      await userEvent.type(requested(), '7500000');
      return (changes) => {
        state.set({ ...deal, ...changes });
        act(() => {
          focusManager.setFocused(false);
          focusManager.setFocused(true);
        });
      };
    }
    afterEach(() => {
      focusManager.setFocused(undefined);
    });

    it('keeps them when something else about the deal changed', async () => {
      const someoneElse = await typing();
      someoneElse({ name: 'Project Cove II', rowVersion: deal.rowVersion + 1 });
      await screen.findByRole('heading', { level: 1, name: /Project Cove II/ });
      expect(requested()).toHaveValue('7500000');
      expect(overtaken()).toBeNull();
    });

    it('shows the lines somebody else saved, and says that the typed ones are gone', async () => {
      const someoneElse = await typing();
      // The lines are replaced as a list, and the deal keeps its row version: saved from here, the
      // typed ones would put the old amounts back over the new ones.
      someoneElse(saved('9000000.00'));
      await waitFor(() => expect(requested()).toHaveValue('9000000.00'));
      expect(overtaken()).toHaveTextContent(
        'Someone else saved these lines while you were typing, so they show what is saved now. Check them, then type your change again.',
      );
      await userEvent.type(requested(), '{Backspace}');
      expect(overtaken()).toBeNull();
    });

    it('takes their own save for what it is', async () => {
      await typing();
      await userEvent.click(button('Save allocations'));
      await waitFor(() => expect(requested()).toHaveValue('7500000.00'));
      expect(overtaken()).toBeNull();
    });
  });

  describe('when somebody else was first', () => {
    const deal = opportunityDetailFixture();
    const refused = (detail: string): MockResponse => ({
      status: 409,
      body: refusalFixture(409, detail),
    });

    it('shows the name an answer about a conflict was held back for, so that the next answer counts', async () => {
      const conflict = {
        ...dossierFixture().conflicts,
        checks: [],
        matches: [matchFixture()],
        readsRestrictedNames: true,
      };
      const late = matchFixture({
        entity: 'restricted_name',
        entityId: DOSSIER_ID.restricted,
        name: 'Dune Logistics',
        where: 'We sit on its board',
        recordId: null,
      });
      const matches = [...conflict.matches, late];
      const state = stateful(dossierFixture({ opportunityId: deal.id, conflicts: conflict }));
      const path = DEAL_PATHS.conflictChecks(deal.id);
      open(['approver'], deal, {
        [DEAL_PATHS.dossier(deal.id)]: state.get,
        [path]: (_url, _method, body) => {
          const isSeen = (body as { seen: unknown[] }).seen.length === matches.length;
          const checks = isSeen ? [checkFixture()] : [];
          const answer = state.set(
            dossierFixture({
              opportunityId: deal.id,
              conflicts: { ...conflict, matches, checks },
            }),
          );
          return isSeen ? answer : refused('another name on record is the same: look at it');
        },
      });
      const card = await screen.findByTestId('deal-conflict', {}, TIMEOUT);
      expect(card).not.toHaveTextContent('We sit on its board');
      await userEvent.click(within(card).getByRole('combobox', { name: /Is there a conflict/ }));
      await userEvent.click(await screen.findByRole('option', { name: 'No conflict' }, TIMEOUT));
      await userEvent.click(within(card).getByRole('button', { name: 'Record it' }));
      expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
        /Record the conflict check: .*Another name on record is the same: look at it/,
      );
      await waitFor(() => expect(card).toHaveTextContent('We sit on its board'));

      // What was chosen still stands, and now it is said of both names.
      await userEvent.click(within(card).getByRole('button', { name: 'Record it' }));
      await waitFor(() =>
        expect(screen.getByTestId('opportunity-action-status')).toHaveTextContent(
          'Conflict check recorded: No conflict',
        ),
      );
      expect(sentPosts().map(([, body]) => (body as { seen: unknown[] }).seen.length)).toEqual([
        1, 2,
      ]);
    }, 30_000);

    it('shows both when they wrote the same part of a paper, and loses neither', async () => {
      const part = paperPartFixture({
        words: null,
        writtenBy: null,
        writtenAt: null,
        rowVersion: 1,
      });
      const papers = (now: Partial<typeof part>) =>
        dossierFixture({
          opportunityId: deal.id,
          papers: { parts: [{ ...part, ...now }], versions: [] },
        });
      const state = stateful(papers({}));
      const path = DEAL_PATHS.paperPart(deal.id, part.part);
      const theirs = {
        words: 'Their words',
        writtenBy: PEOPLE.HEAD,
        writtenAt: '2025-06-20T09:00:00Z',
        rowVersion: 2,
      };
      open(['deal_team'], deal, {
        [DEAL_PATHS.dossier(deal.id)]: state.get,
        [path]: (_url, _method, body) => {
          const { words, basedOn } = body as { words: string; basedOn: number };
          if (basedOn === 2) return state.set(papers({ ...theirs, words, rowVersion: 3 }));
          state.set(papers(theirs));
          return refused('paper part: another command changed the record first');
        },
      });
      await userEvent.click(
        await screen.findByRole('button', { name: `Write, ${part.title}` }, TIMEOUT),
      );
      const field = screen.getByRole('textbox', { name: part.title });
      fireEvent.change(field, { target: { value: 'My words' } });
      await userEvent.click(button('Save'));
      const both = await screen.findByTestId(`paper-part-overtaken-${part.part}`, {}, TIMEOUT);
      expect(both).toHaveTextContent('wrote this part while you were typing. It says now:');
      expect(both).toHaveTextContent('Their words');
      expect(field).toHaveValue('My words');
      await userEvent.click(within(both).getByRole('button', { name: 'Keep mine in its place' }));
      await userEvent.click(button('Save'));
      expect(await screen.findByText('My words')).toBeInTheDocument();
      expect(screen.queryByText('Their words')).toBeNull();
    }, 30_000);

    it('keeps the page and what is typed in it when a save reached nobody', async () => {
      const part = paperPartFixture({ words: null, writtenBy: null, writtenAt: null });
      const papers = { parts: [part], versions: [] };
      let isDown = false;
      const unless = (answer: MockResponse) => (): MockResponse => {
        if (isDown) throw new TypeError('Failed to fetch');
        return answer;
      };
      open(['deal_team'], deal, {
        [PIPE_PATHS.opportunity(deal.id)]: unless(ok(deal)),
        [DEAL_PATHS.dossier(deal.id)]: unless(
          ok(dossierFixture({ opportunityId: deal.id, papers })),
        ),
        [DEAL_PATHS.paperPart(deal.id, part.part)]: unless(ok(null)),
      });
      await userEvent.click(
        await screen.findByRole('button', { name: `Write, ${part.title}` }, TIMEOUT),
      );
      fireEvent.change(screen.getByRole('textbox', { name: part.title }), {
        target: { value: 'My words' },
      });
      isDown = true;
      await userEvent.click(button('Save'));
      expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
        `Save ${part.title}: `,
      );
      // Long enough for a second read, had one been asked for.
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      expect(screen.getByRole('textbox', { name: part.title })).toHaveValue('My words');
    }, 30_000);
  });

  it('shows a viewer the closing deal read only with every action naming its role', async () => {
    // As the API answers a viewer: the vehicle line, not the client line, and the deal's totals.
    const all = closingOpportunityFixture();
    open(
      ['viewer'],
      closingOpportunityFixture({
        allocations: all.allocations.filter((a) => a.client === null),
        allocationTotals: { ...all.allocationTotals, hiddenLines: 1 },
        closing: closingSummaryFixture({
          allocationTieOut: { ...all.closing!.allocationTieOut, hiddenLines: 1 },
        }),
      }),
    );
    await screen.findByTestId('opportunity-detail');
    const advance = button('Advance to Closed, Project Cove');
    expect(advance).toBeDisabled();
    expect(advance).toHaveAttribute('title', 'Needs operations');
    expect(button('Pass, Project Cove')).toHaveAttribute('title', 'Needs deal team or approver');
    const editor = screen.getByTestId('allocations-editor');
    expect(within(editor).getByRole('table', { name: 'Allocations' })).toBeInTheDocument();
    expect(within(editor).queryByRole('button', { name: 'Save allocations' })).toBeNull();
    // The commitment and the received total lead, and they are the deal's: the line the viewer
    // is shown holds 12.0 of the 20.0 received.
    const lead = within(editor).getByTestId('allocations-lead');
    expect(within(lead).getByRole('group', { name: 'Commitment' })).toHaveTextContent('$20.0M');
    expect(within(lead).getByRole('group', { name: 'Received' })).toHaveTextContent(
      '$20.0MTied out',
    );
    expect(editor).toHaveTextContent('2 lines');
    expect(editor).not.toHaveTextContent('Alpha Pension Trust');
    expect(within(editor).queryByRole('button', { name: /Client breakdown/ })).toBeNull();
    // No vehicle total is stated while a line is not shown; the line shown keeps its own amounts.
    const table = within(editor).getByRole('table', { name: 'Allocations' });
    const vehicle = within(table).getByRole('row', { name: /Beach Co-Invest Fund I/ });
    expect(vehicle).toHaveTextContent('Beach Co-Invest Fund I--');
    expect(within(vehicle).getAllByTitle(/some lines of this deal are not shown/)).toHaveLength(2);
    expect(within(table).getByRole('row', { name: /Vehicle line/ })).toHaveTextContent(
      'Vehicle line$12.0M$12.0M',
    );
    // A quiet line says how many lines are not shown; it is not an alert.
    const note = within(editor).getByTestId('allocations-hidden-lines');
    expect(note).toHaveTextContent(
      '1 client line is not shown. Client-level lines are for operations, the investment team (the deal team and approvers) and auditors, and for readers entitled to the client.',
    );
    expect(note).toHaveClass('pb-meta');
    expect(within(editor).queryByRole('alert')).toBeNull();
    expect(button('Reopen, Market and competitive review')).toHaveAttribute(
      'title',
      'Needs deal team or approver',
    );
    const gates = screen.getByTestId('opportunity-gates');
    expect(gates).toHaveTextContent('A required closing item is still open.');
    expect(gates).toHaveTextContent('The received amounts tie to the closing commitment.');
    expect(gates).toHaveTextContent(
      'Operations have not confirmed the closing; the advance to Closed waits for the confirmation.',
    );
    expect(screen.getByTestId('opportunity-tiles')).toHaveTextContent('Tied out');
  });

  it('leads with the commitment, lists the lines by vehicle and keeps the client breakdown closed until asked, by mouse or keyboard', async () => {
    open(['auditor'], closingOpportunityFixture());
    await screen.findByTestId('opportunity-detail');
    const editor = screen.getByTestId('allocations-editor');
    const table = within(editor).getByRole('table', { name: 'Allocations' });
    // The vehicle rows are the primary rows, each with the vehicle's totals.
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((h) => h.textContent),
    ).toEqual(['Beach Co-Invest Fund I', 'Beach Credit Partners I']);
    expect(within(table).getByRole('row', { name: /Beach Credit Partners I/ })).toHaveTextContent(
      'Beach Credit Partners I$8.0M$8.0M',
    );
    // The client line sits behind a disclosure that starts closed.
    const toggle = within(table).getByRole('button', {
      name: 'Client breakdown (1 line), Beach Credit Partners I',
    });
    expect(toggle).toHaveTextContent('Client breakdown (1 line)');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(table).queryByRole('row', { name: /Alpha Pension Trust/ })).toBeNull();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const client = within(table).getByRole('row', { name: /Alpha Pension Trust/ });
    expect(client).toHaveTextContent('Alpha Pension Trust$8.0M$8.0M');
    expect(client).toHaveClass('pb-pipe-client-row');
    expect(toggle.getAttribute('aria-controls')).toBe(client.id);
    // The keyboard opens and closes it too.
    toggle.focus();
    await userEvent.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(table).queryByRole('row', { name: /Alpha Pension Trust/ })).toBeNull();
    await userEvent.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // Every line is shown to an auditor: nothing is said about lines not shown.
    expect(within(editor).queryByTestId('allocations-hidden-lines')).toBeNull();
  });

  it('gives a reader who is shown no line the totals of the deal and the count of lines not shown, not an empty state', async () => {
    const all = closingOpportunityFixture();
    open(
      ['viewer'],
      closingOpportunityFixture({
        allocations: [],
        allocationTotals: {
          lines: 3,
          hiddenLines: 3,
          requested: '20000000.00',
          received: '12000000.00',
          missingReceived: 1,
        },
        closing: closingSummaryFixture({
          allocationTieOut: {
            commitment: '20000000.00',
            allocated: '12000000.00',
            difference: '-8000000.00',
            tiedOut: false,
            hiddenLines: 3,
          },
        }),
        gates: {
          ...all.gates,
          closing: { ...all.gates.closing, allocationTiedOut: false },
        },
      }),
    );
    await screen.findByTestId('opportunity-detail');
    const editor = screen.getByTestId('allocations-editor');
    expect(editor).toHaveTextContent('3 lines');
    const lead = within(editor).getByTestId('allocations-lead');
    expect(within(lead).getByRole('group', { name: 'Commitment' })).toHaveTextContent('$20.0M');
    expect(within(lead).getByRole('group', { name: 'Received' })).toHaveTextContent(
      '$12.0MShort by $8.0M',
    );
    expect(within(editor).queryByRole('table', { name: 'Allocations' })).toBeNull();
    expect(within(editor).queryByTestId('allocations-empty')).toBeNull();
    expect(within(editor).getByTestId('allocations-hidden-lines')).toHaveTextContent(
      '3 client lines are not shown. Client-level lines are for operations, the investment team (the deal team and approvers) and auditors, and for readers entitled to the client.',
    );
    // The tile and the gate read the deal's tie-out, as every reader's do.
    expect(screen.getByTestId('opportunity-tiles')).toHaveTextContent('Short by $8.0M');
    expect(screen.getByTestId('opportunity-gates')).toHaveTextContent(
      'The received amounts do not tie to the closing commitment.',
    );
  });

  it('leads with the requested total and the target before a closing record exists, and still counts the lines not shown', async () => {
    const vehicleLine = closingOpportunityFixture().allocations.filter((a) => a.client === null);
    open(
      ['viewer'],
      opportunityDetailFixture({
        id: OPP_ID.approved,
        stage: 'Approved',
        targetCommitment: '20000000.00',
        allocations: vehicleLine.map((a) => ({ ...a, received: null })),
        allocationTotals: {
          lines: 2,
          hiddenLines: 1,
          requested: '20000000.00',
          received: '0.00',
          missingReceived: 2,
        },
      }),
    );
    await screen.findByTestId('opportunity-detail');
    const editor = screen.getByTestId('allocations-editor');
    const lead = within(editor).getByTestId('allocations-lead');
    // The requested total is the deal's, across the line shown and the one that is not.
    expect(within(lead).getByRole('group', { name: 'Requested' })).toHaveTextContent(
      '$20.0MAcross all allocation lines',
    );
    expect(within(lead).getByRole('group', { name: 'Target' })).toHaveTextContent(
      '$20.0MTarget commitment; the tie-out starts once the closing record exists',
    );
    expect(within(lead).queryByRole('group', { name: 'Commitment' })).toBeNull();
    expect(within(editor).getByTestId('allocations-hidden-lines')).toHaveTextContent(
      '1 client line is not shown. Client-level lines are for operations, the investment team (the deal team and approvers) and auditors, and for readers entitled to the client.',
    );
    expect(document.body.textContent).not.toContain(String.fromCharCode(0x2014));
  });

  it('offers the advance from Closing to operations only once the closing is confirmed, and names the missing confirmation until then', async () => {
    open(['operations'], closingOpportunityFixture());
    await screen.findByTestId('opportunity-detail');
    const advance = button('Advance to Closed, Project Cove');
    expect(advance).toBeDisabled();
    expect(advance).toHaveAttribute(
      'title',
      'The closing checklist is incomplete; the closing is not confirmed by operations',
    );
    cleanup();
    vi.restoreAllMocks();

    // The checklist is in and the lines tie: the confirmation alone still holds the advance.
    open(
      ['operations'],
      closingOpportunityFixture({
        closing: closingSummaryFixture({ itemsOpen: 2, itemsRequiredOpen: 0 }),
        gates: {
          diligence: { requiredOpen: 0, ok: true, carriedOver: 0 },
          conflict: { required: true, ok: true, result: 'none' },
          icDecision: { ok: true },
          closing: {
            checklistComplete: true,
            allocationTiedOut: true,
            confirmed: false,
            ok: false,
          },
          fundCommitment: null,
        },
      }),
    );
    await screen.findByTestId('opportunity-detail');
    expect(button('Advance to Closed, Project Cove')).toBeDisabled();
    expect(button('Advance to Closed, Project Cove')).toHaveAttribute(
      'title',
      'The closing is not confirmed by operations',
    );
    const waiting = within(screen.getByTestId('opportunity-gates')).getAllByRole('listitem');
    expect(waiting.map((l) => l.textContent)).toEqual([
      'ClearEvery diligence task required for IC is done or waived.',
      'ClearSomebody other than the deal lead found no conflict.',
      'ClearAn IC decision is recorded.',
      'ClearEvery required closing item is received or waived.',
      'ClearThe received amounts tie to the closing commitment.',
      'WaitingOperations have not confirmed the closing; the advance to Closed waits for the confirmation.',
    ]);
    cleanup();
    vi.restoreAllMocks();

    // Confirmed: every gate reads clear and the advance is offered.
    const state = stateful(confirmedOpportunityFixture());
    open(['operations'], confirmedOpportunityFixture(), {
      [PIPE_PATHS.opportunity(OPP_ID.closing)]: state.get,
      [PIPE_PATHS.commands(OPP_ID.closing)]: () =>
        state.set(
          confirmedOpportunityFixture({
            stage: 'Closed',
            investmentId: PIPE_ID.investment,
            positions: [
              {
                investmentId: PIPE_ID.investment,
                investmentNumber: 'INV-0040',
                commitmentId: null,
                vehicle: { id: VS_ID.vehicleCoInvest, name: 'Sample Beach Co-Invest I' },
                amount: '20000000.00',
                hasPayments: false,
                hasValue: false,
              },
            ],
          }),
        ),
    });
    await screen.findByTestId('opportunity-detail');
    const clear = within(screen.getByTestId('opportunity-gates')).getAllByRole('listitem');
    expect(clear.map((l) => l.textContent?.startsWith('Clear'))).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(clear[5]).toHaveTextContent('Operations confirmed the closing.');
    const live = button('Advance to Closed, Project Cove');
    expect(live).toBeEnabled();
    expect(live).not.toHaveAttribute('title');
    await userEvent.click(live);
    expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(
      'Project Cove is now Closed and opened 1 position',
    );
    expect(sentPosts()).toEqual([[PIPE_PATHS.commands(OPP_ID.closing), { command: 'advance' }]]);
  }, 30_000);

  it('holds the allocation lines as confirmed once operations confirmed the closing, and for good once the deal is closed', async () => {
    open(['deal_team'], confirmedOpportunityFixture());
    await screen.findByTestId('opportunity-detail');
    const editor = screen.getByTestId('allocations-editor');
    expect(within(editor).getByRole('table', { name: 'Allocations' })).toBeInTheDocument();
    expect(within(editor).queryByRole('button', { name: 'Save allocations' })).toBeNull();
    expect(within(editor).queryByRole('button', { name: 'Add line' })).toBeNull();
    expect(within(editor).queryByRole('textbox')).toBeNull();
    expect(within(editor).getByTestId('allocations-lock')).toHaveTextContent(
      'The closing is confirmed; change the close date or ask operations to reopen it.',
    );
    const lead = within(editor).getByTestId('allocations-lead');
    expect(within(lead).getByRole('group', { name: 'Commitment' })).toHaveTextContent('$20.0M');
    expect(within(lead).getByRole('group', { name: 'Received' })).toHaveTextContent(
      '$20.0MTied out',
    );
    expect(within(editor).queryByTestId('allocations-hidden-lines')).toBeNull();
    cleanup();
    vi.restoreAllMocks();

    open(
      ['operations'],
      confirmedOpportunityFixture({ stage: 'Closed', investmentId: PIPE_ID.investment }),
    );
    await screen.findByTestId('opportunity-detail');
    // The decision stays with its minute; the form that recorded it is of no use any more.
    const decided = screen.getByTestId('ic-decisions');
    expect(within(decided).getByRole('table', { name: 'IC decisions' })).toBeInTheDocument();
    expect(within(decided).queryByTestId('ic-decision-form')).toBeNull();
    expect(within(decided).queryByTestId('no-committee')).toBeNull();
    const closed = screen.getByTestId('allocations-editor');
    expect(within(closed).queryByRole('button', { name: 'Save allocations' })).toBeNull();
    expect(within(closed).getByTestId('allocations-lock')).toHaveTextContent(
      'Allocations are fixed once the deal is closed; raise a change request instead.',
    );
    expect(document.body.textContent).not.toContain(String.fromCharCode(0x2014));
  });

  it('says how many tasks were done before a reopen, and that the closing a reopened deal already has is rewritten', async () => {
    const reopened = opportunityDetailFixture({
      id: OPP_ID.approved,
      stage: 'Approved',
      closing: closingSummaryFixture({
        state: 'OpsConfirmed',
        opsConfirmedBy: { id: ID.user, name: 'Rowan Castellanos' },
        opsConfirmedAt: '2025-08-16T10:00:00Z',
        itemsOpen: 2,
        itemsRequiredOpen: 0,
      }),
      gates: {
        diligence: { requiredOpen: 1, ok: false, carriedOver: 2 },
        conflict: { required: true, ok: true, result: 'none' },
        icDecision: { ok: true },
        closing: { checklistComplete: true, allocationTiedOut: false, confirmed: true, ok: false },
        fundCommitment: null,
      },
    });
    open(['deal_team'], reopened);
    await screen.findByTestId('opportunity-detail');
    const lines = within(screen.getByTestId('opportunity-gates')).getAllByRole('listitem');
    expect(lines[0]).toHaveTextContent(
      'Open1 diligence task required for IC is still open: the deal went to IC without it. 2 were done or waived before the deal was reopened.',
    );
    expect(screen.getByTestId('diligence-tasks')).toHaveTextContent(
      '4 tasks, 1 required task open; 2 were done or waived before the deal was reopened',
    );
    // Approved again with the closing it had: the dialog says what the advance does to it.
    await userEvent.click(button('Advance to Closing, Project Dune'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('closing-reentry-note')).toHaveTextContent(
      'This deal already has a closing record. It takes the new close date and commitment, its checklist items stay as they are, and the confirmation given before does not carry over: operations confirm again.',
    );
    expect(document.body.textContent).not.toContain(String.fromCharCode(0x2014));
  }, 30_000);

  it('tells the reader when the opportunity is not visible, and when the read failed', async () => {
    params.id = OPP_ID.diligence;
    mockApi({
      [PIPE_PATHS.me]: ok(rolePrincipal(['viewer'])),
      [PIPE_PATHS.opportunity(OPP_ID.diligence)]: failing(404, '/api/v1/opportunities'),
    });
    renderWithQuery(<OpportunityPage />);
    expect(
      await screen.findByText('Opportunity not found or not visible to you'),
    ).toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();

    mockApi({
      [PIPE_PATHS.me]: ok(rolePrincipal(['viewer'])),
      [PIPE_PATHS.opportunity(OPP_ID.diligence)]: {
        status: 500,
        body: {
          ...problemFixture(404, '/api/v1/opportunities'),
          status: 500,
          title: 'Server error',
        },
      },
    });
    renderWithQuery(<OpportunityPage />);
    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(await screen.findByText('Opportunity unavailable', {}, TIMEOUT)).toBeInTheDocument();
  });
});
