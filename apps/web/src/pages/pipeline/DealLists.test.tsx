import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DecisionRow } from '@pb/contracts';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { failing, mockApi, ok, problemFixture } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import {
  closingMonthFixture,
  comingBackFixture,
  committeeFixture,
  DEAL_PATHS,
  decisionListFixture,
  decisionRowFixture,
  DOSSIER_ID,
  NO_COMMITTEE,
  offerLogFixture,
  passedDecisionFixture,
  PEOPLE,
  peopleFixture,
} from '../../test/fixtures-dossier.js';
import { OPP_ID, PIPE_ID, PIPE_PATHS, taxonomyFixture } from '../../test/fixtures-pipeline.js';
import { rolePrincipal, sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { downloadOf, exportRoute } from '../../test/downloads.js';
import { ID } from '../../test/fixtures.js';
import { renderWithQuery } from '../../test/render.js';
import { searchNow, setSearch } from '../../test/router-mock.js';
import { OffersTab } from '../analytics/OffersTab.js';
import { SponsorComingBackCard, SponsorOffersCard } from '../sponsors/SponsorOffers.js';
import { ClosingMonthPage } from './ClosingMonth.js';
import { ComingBackPage } from './ComingBack.js';
import { DecisionsPage } from './Decisions.js';

vi.mock('../../app/env.js', () => ({ previewMode: true, privateMode: false }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

/* What all the deals say together (docs/04 M5): decisions, offers, funds coming back, closings. */

const EM_DASH = String.fromCharCode(0x2014);
const TIMEOUT = { timeout: 15_000 };
type Roles = Parameters<typeof rolePrincipal>[0];

const routes = (roles: Roles, extra: MockRoutes = {}): MockRoutes => ({
  [PIPE_PATHS.me]: ok(rolePrincipal(roles)),
  [DEAL_PATHS.committee]: ok(NO_COMMITTEE),
  [DEAL_PATHS.people]: ok(peopleFixture()),
  ...extra,
});
/** What a route was asked for last, whatever order an address says it in. */
const askedLast = (asked: readonly string[]): Record<string, string> =>
  Object.fromEntries(new URLSearchParams(asked.at(-1)));
async function choose(within_: HTMLElement, label: string, option: string | RegExp): Promise<void> {
  await userEvent.click(within(within_).getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }, TIMEOUT));
}

beforeEach(() => {
  registerTaxonomyLabels(taxonomyFixture().domains.flatMap((d) => d.terms));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearTaxonomyLabels();
});

describe('every decision and every pass on one page', () => {
  it('lists what was decided, by whom, on what conditions or for what reason, and the votes', async () => {
    mockApi(routes(['viewer'], { [DEAL_PATHS.decisions]: ok(decisionListFixture()) }));
    renderWithQuery(<DecisionsPage />);
    const approved = await screen.findByTestId(`decision-row-${DOSSIER_ID.decision}`);
    expect(approved).toHaveTextContent('May 20, 2025Project CoveCove Health Partners');
    expect(approved).toHaveTextContent('Approved$20.0M');
    expect(within(approved).getByRole('listitem')).toHaveTextContent(
      'Legal review finished before signing',
    );
    expect(approved).toHaveTextContent('2 for, 1 against');
    expect(approved).toHaveTextContent('Harper Lindqvist');
    const passed = screen.getByTestId(`decision-row-${DOSSIER_ID.pass}`);
    expect(passed).toHaveTextContent('Nov 18, 2024');
    expect(passed).toHaveTextContent('Valuation. Asked for more than we would pay');
    expect(within(passed).getByRole('link', { name: 'Project Dusk' })).toHaveAttribute(
      'href',
      `/pipeline/${OPP_ID.passed}`,
    );
    expect(screen.getByText('2 of 2 decisions')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('asks the route for what is searched, says when nothing matches, and clears in one step', async () => {
    const asked: string[] = [];
    const rows: readonly DecisionRow[] = [decisionRowFixture(), passedDecisionFixture()];
    mockApi(
      routes(['viewer'], {
        [DEAL_PATHS.decisions]: (url) => {
          asked.push(url.search);
          const q = url.searchParams.get('q');
          const word = url.searchParams.get('decision');
          return ok(
            decisionListFixture(
              rows.filter(
                (r) =>
                  (q === null || r.dealName.toLowerCase().includes(q)) &&
                  (word === null || r.decision === word),
              ),
            ),
          );
        },
      }),
    );
    renderWithQuery(<DecisionsPage />);
    const card = await screen.findByTestId('decisions');
    await within(card).findByTestId(`decision-row-${DOSSIER_ID.pass}`);
    expect(asked).toEqual(['?limit=200']);
    expect(within(card).getByRole('button', { name: 'Clear search' })).toBeDisabled();

    const words = within(card).getByRole('searchbox', { name: 'Deal, company or words' });
    fireEvent.change(words, { target: { value: 'heron' } });
    expect(await within(card).findByTestId('decisions-none-found')).toBeInTheDocument();
    expect(askedLast(asked)).toEqual({ limit: '200', q: 'heron' });
    // The address says it, so the page opens there again.
    expect(searchNow()).toEqual({ q: 'heron' });
    // Nothing found is not nothing on record: the search stays.
    expect(within(card).getByText('0 of 2 decisions')).toBeInTheDocument();
    fireEvent.change(words, { target: { value: '' } });
    await within(card).findByTestId(`decision-row-${DOSSIER_ID.pass}`);

    // The sponsors and the reasons on offer are the ones on record.
    await choose(card, 'Decision', 'Passed');
    await choose(card, 'Sponsor', 'Kelpwood Capital Partners');
    await choose(card, 'Reason of a pass', 'Valuation');
    fireEvent.change(within(card).getByLabelText('Decided from'), {
      target: { value: '2024-11-18' },
    });
    fireEvent.change(within(card).getByLabelText('Decided to'), {
      target: { value: '2024-11-18' },
    });
    await waitFor(() =>
      expect(askedLast(asked)).toEqual({
        limit: '200',
        sponsorId: ID.sponsor1,
        decision: 'passed',
        passReasonCode: 'pass_reason.valuation',
        from: '2024-11-18',
        to: '2024-11-18',
      }),
    );
    await userEvent.click(within(card).getByRole('button', { name: 'Clear search' }));
    await within(card).findByTestId(`decision-row-${DOSSIER_ID.decision}`);
    expect(searchNow()).toEqual({});
  });

  it('gives every decision the search finds as a file, those past the first read as well', async () => {
    const asked: Record<string, string>[] = [];
    mockApi(
      routes(['viewer'], {
        '/api/v1/exports': exportRoute,
        [DEAL_PATHS.decisions]: (url) => {
          asked.push(Object.fromEntries(url.searchParams));
          const isRest = url.searchParams.has('cursor');
          return ok(
            decisionListFixture([isRest ? passedDecisionFixture() : decisionRowFixture()], {
              nextCursor: isRest ? null : 'after-the-first',
              found: 2,
            }),
          );
        },
      }),
    );
    setSearch({ q: 'project' });
    renderWithQuery(<DecisionsPage />);
    expect(await screen.findByTestId('decisions-truncated')).toHaveTextContent(
      'Showing the 1 newest of 2; narrow the search to see the rest, or download them all.',
    );
    const { file } = await downloadOf('Decisions');
    expect(file.rows.map((row) => row[1]?.text)).toEqual(['Project Cove', 'Project Dusk']);
    expect(asked).toEqual([
      { limit: '200', q: 'project' },
      { limit: '200', q: 'project', cursor: 'after-the-first' },
    ]);
  });

  it('says how many more there are than it shows, and what will stand here while there is none', async () => {
    mockApi(
      routes(['viewer'], {
        [DEAL_PATHS.decisions]: ok(
          decisionListFixture([decisionRowFixture()], { found: 240, total: 240 }),
        ),
      }),
    );
    renderWithQuery(<DecisionsPage />);
    expect(await screen.findByTestId('decisions-truncated')).toHaveTextContent(
      'Showing the 1 newest of 240; narrow the search to see the rest, or download them all.',
    );
    cleanup();
    vi.restoreAllMocks();

    mockApi(
      routes(['viewer'], {
        [DEAL_PATHS.decisions]: ok(decisionListFixture([], { total: 0, sponsors: [] })),
      }),
    );
    renderWithQuery(<DecisionsPage />);
    expect(await screen.findByTestId('decisions-empty')).toHaveTextContent(
      'No decision is on record yet',
    );
    expect(screen.queryByRole('searchbox')).toBeNull();
    cleanup();
    vi.restoreAllMocks();

    mockApi(routes(['viewer'], { [DEAL_PATHS.decisions]: failing(403, DEAL_PATHS.decisions) }));
    renderWithQuery(<DecisionsPage />);
    expect(await screen.findByTestId('decisions-unavailable')).toBeInTheDocument();
  });

  it('gives a decision whose day nobody gave the day by which it had been made', async () => {
    const taken: Partial<DecisionRow> = {
      decision: 'taken',
      decidedOn: null,
      by: null,
      conditions: [],
    };
    mockApi(
      routes(['viewer'], {
        [DEAL_PATHS.decisions]: ok(
          decisionListFixture([
            decisionRowFixture({ ...taken, recordedOn: '2025-06-02' }),
            passedDecisionFixture({ decidedOn: null }),
          ]),
        ),
      }),
    );
    renderWithQuery(<DecisionsPage />);
    const row = await screen.findByTestId(`decision-row-${DOSSIER_ID.decision}`);
    const [day] = within(row).getAllByRole('cell');
    expect(day).toHaveTextContent('By Jun 2, 2025');
    expect(day).toHaveAttribute(
      'title',
      'Its day was not given: it was decided by Jun 2, 2025, when it was recorded here',
    );
    expect(row).toHaveTextContent('Taken');
    const without = screen.getByTestId(`decision-row-${DOSSIER_ID.pass}`);
    expect(within(without).getAllByRole('cell')[0]).toHaveTextContent('Date not given');
  });
});

describe('who decides on a deal', () => {
  const page = (roles: Roles, extra: MockRoutes = {}): void => {
    mockApi(routes(roles, { [DEAL_PATHS.decisions]: ok(decisionListFixture()), ...extra }));
    renderWithQuery(<DecisionsPage />);
  };

  it('says that one recorded decision is enough while no committee is set, and offers no button to others', async () => {
    page(['deal_team']);
    expect(await screen.findByTestId('committee-words')).toHaveTextContent(
      'No committee is set. An approver records the decision on a deal, and that one record is enough.',
    );
    const card = screen.getByTestId('committee-card');
    expect(within(card).queryByRole('button')).toBeNull();
    expect(card).toHaveTextContent('An approver sets it.');
  });

  it('lets an approver name the members and how many must be there', async () => {
    page(['approver'], {
      [DEAL_PATHS.committee]: (_url, method) =>
        ok(
          method === 'PUT'
            ? committeeFixture({ members: [PEOPLE.LEAD, PEOPLE.HEAD] })
            : NO_COMMITTEE,
        ),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Set a committee' }));
    const form = screen.getByTestId('committee-form');
    for (const who of [PEOPLE.LEAD, PEOPLE.HEAD])
      await userEvent.click(await within(form).findByRole('checkbox', { name: who.name }));
    expect(form).toHaveTextContent('Leave out anybody who can only read here: they cannot vote.');
    // More than half of two is both.
    expect(form).toHaveTextContent('Left empty it is 2 of 2.');
    const quorum = within(form).getByRole('textbox', { name: 'How many must be there' });
    fireEvent.change(quorum, { target: { value: '3' } });
    expect(form).toHaveTextContent('A whole number from 1 to 2.');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(sentRequests().filter(([, method]) => method === 'PUT')).toEqual([]);
    fireEvent.change(quorum, { target: { value: '' } });
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.getByTestId('committee-status')).toHaveTextContent('2 members vote'),
    );
    expect(sentRequests().filter(([, method]) => method === 'PUT')).toEqual([
      [DEAL_PATHS.committee, 'PUT', { memberIds: [PEOPLE.LEAD.id, PEOPLE.HEAD.id] }],
    ]);
  });

  it('says what one member alone means', async () => {
    page(['approver'], {
      [DEAL_PATHS.committee]: ok(committeeFixture({ members: [PEOPLE.HEAD], quorum: 1 })),
    });
    expect(await screen.findByTestId('committee-words')).toHaveTextContent(
      'Harper Lindqvist votes on a deal at IC, and 1 of 1 must be there.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Change who votes' }));
    const form = screen.getByTestId('committee-form');
    await within(form).findByRole('checkbox', { name: PEOPLE.HEAD.name });
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.getByTestId('committee-status')).toHaveTextContent('1 member votes'),
    );
  });

  it('names the members, how many must be there and who set it', async () => {
    page(['viewer'], { [DEAL_PATHS.committee]: ok(committeeFixture()) });
    expect(await screen.findByTestId('committee-words')).toHaveTextContent(
      'Blake Mbeki, Harper Lindqvist and Rowan Castellanos vote on a deal at IC, and 2 of 3 must be there. A decision is recorded once more are for it than against, or more against than for. Set by Harper Lindqvist on Jan 15, 2025.',
    );
  });
});

describe('the funds whose managers come back', () => {
  it('gives the month, what is invested, who decided last time and what they wanted, and the next deal', async () => {
    mockApi(routes(['viewer'], { [DEAL_PATHS.comingBack]: ok(comingBackFixture()) }));
    renderWithQuery(<ComingBackPage />);
    const known = await screen.findByTestId(`coming-back-${DOSSIER_ID.fund}`);
    expect(known).toHaveTextContent('October 2025');
    expect(known).toHaveTextContent('72%Mar 31, 2025');
    expect(known).toHaveTextContent('$25.0M');
    expect(within(known).getByRole('link', { name: /^Taken on May 4, 2021/ })).toHaveAttribute(
      'href',
      `/pipeline/${OPP_ID.closed}`,
    );
    expect(known).toHaveTextContent(
      'A second exit before we commit again. Conditions then: A seat on the advisory committee',
    );
    expect(
      within(known).getByRole('link', { name: 'Example Growth Partners IV' }),
    ).toBeInTheDocument();
    // Nothing is made up for a fund nobody said anything of.
    const bare = screen.getByTestId(`coming-back-${PIPE_ID.sponsorFund}`);
    expect(bare).toHaveTextContent('-No month on record');
    expect(bare).toHaveTextContent('Vintage not on record');
    expect(bare).toHaveTextContent('Not here yet');
    expect(screen.getByText('1 now or within 12 months')).toBeInTheDocument();
  });

  it('says what will stand here while no fund is on record', async () => {
    mockApi(routes(['viewer'], { [DEAL_PATHS.comingBack]: ok(comingBackFixture({ items: [] })) }));
    renderWithQuery(<ComingBackPage />);
    expect(await screen.findByTestId('coming-back-empty')).toHaveTextContent(
      'No fund we committed to, and none with a next raise, is on record',
    );
  });

  it('stands on the page of a sponsor with its own funds only', async () => {
    mockApi(routes(['viewer'], { [DEAL_PATHS.comingBack]: ok(comingBackFixture()) }));
    renderWithQuery(<SponsorComingBackCard id={ID.sponsor1} />);
    const card = await screen.findByTestId('sponsor-coming-back');
    expect(within(card).queryByRole('columnheader', { name: 'Sponsor' })).toBeNull();
    cleanup();
    renderWithQuery(<SponsorComingBackCard id={ID.user} />);
    await waitFor(() =>
      expect(sentRequests().filter(([url]) => url === DEAL_PATHS.comingBack)).toHaveLength(2),
    );
    expect(screen.queryByTestId('sponsor-coming-back')).toBeNull();
  });
});

describe('the deals that closed in a month', () => {
  const CONFIRM = DEAL_PATHS.confirm(PIPE_ID.closing);
  const confirmed = (isCurrent: boolean) =>
    closingMonthFixture({
      items: closingMonthFixture().items.map((r) => ({
        ...r,
        confirmed: {
          by: PEOPLE.OPS,
          at: '2025-07-01T09:00:00Z',
          closedOn: isCurrent ? r.closeDate : '2025-06-18',
          commitmentAmount: r.commitmentAmount,
          isCurrent,
        },
      })),
      months: [{ month: '2025-06', closings: 1, open: isCurrent ? 0 : 1 }],
    });

  it('opens at the month the route picks, and confirms the date and the amount it shows', async () => {
    let list = closingMonthFixture();
    mockApi(
      routes(['operations'], {
        [DEAL_PATHS.closings]: () => ok(list),
        [CONFIRM]: () => {
          list = confirmed(true);
          return ok(list);
        },
      }),
    );
    renderWithQuery(<ClosingMonthPage />);
    expect(
      await screen.findByRole('heading', { name: /Closings in June 2025/ }),
    ).toBeInTheDocument();
    const row = screen.getByTestId(`closing-month-${PIPE_ID.closing}`);
    expect(row).toHaveTextContent('Jun 20, 2025Project Cove');
    expect(row).toHaveTextContent('Beach Co-Invest Fund I');
    expect(row).toHaveTextContent('To confirm');
    await userEvent.click(within(row).getByRole('button', { name: 'Confirm, Project Cove' }));
    await waitFor(() =>
      expect(screen.getByTestId('closing-month-status')).toHaveTextContent(
        'Project Cove confirmed for the month',
      ),
    );
    expect(sentPosts()).toEqual([
      [CONFIRM, { closeDate: '2025-06-20', commitmentAmount: '20000000.00' }],
    ]);
    await waitFor(() =>
      expect(screen.getByTestId(`closing-month-${PIPE_ID.closing}`)).toHaveTextContent(
        'ConfirmedRowan Castellanos, Jul 1, 2025',
      ),
    );
    expect(screen.queryByRole('button', { name: 'Confirm, Project Cove' })).toBeNull();
  });

  it('asks again when the date changed since, and waits for operations on the closing itself', async () => {
    mockApi(routes(['approver'], { [DEAL_PATHS.closings]: ok(confirmed(false)) }));
    renderWithQuery(<ClosingMonthPage />);
    const row = await screen.findByTestId(`closing-month-${PIPE_ID.closing}`);
    expect(row).toHaveTextContent('Changed since');
    expect(row).toHaveTextContent('Rowan Castellanos, Jul 1, 2025 confirmed Jun 18, 2025, $20.0M');
    await waitFor(() =>
      expect(within(row).getByRole('button', { name: 'Confirm, Project Cove' })).toBeEnabled(),
    );
    cleanup();
    vi.restoreAllMocks();

    const open = closingMonthFixture({
      items: closingMonthFixture().items.map((r) => ({ ...r, state: 'Open' as const })),
    });
    mockApi(routes(['operations'], { [DEAL_PATHS.closings]: ok(open) }));
    renderWithQuery(<ClosingMonthPage />);
    const button = await screen.findByRole('button', { name: 'Confirm, Project Cove' });
    await waitFor(() => expect(button).toHaveAttribute('title', 'After operations confirm it'));
    expect(button).toBeDisabled();
    // The row says it too: a phone shows no title.
    expect(screen.getByTestId(`closing-month-${PIPE_ID.closing}`)).toHaveTextContent(
      'To confirmAfter operations confirm it',
    );
    expect(screen.getByTestId('closing-month')).not.toHaveTextContent('Confirming needs');
  });

  it('shows the date a look was held back for, so that the next look is at that one', async () => {
    let list = closingMonthFixture();
    const moved = closingMonthFixture({
      items: list.items.map((r) => ({ ...r, closeDate: '2025-06-27' })),
    });
    mockApi(
      routes(['operations'], {
        [DEAL_PATHS.closings]: () => ok(list),
        [CONFIRM]: (_url, _method, body) => {
          if ((body as { closeDate: string }).closeDate === '2025-06-27') return ok(moved);
          list = moved;
          return {
            status: 409,
            body: { ...problemFixture(404, CONFIRM), status: 409, detail: 'look at it again' },
          };
        },
      }),
    );
    renderWithQuery(<ClosingMonthPage />);
    const row = await screen.findByTestId(`closing-month-${PIPE_ID.closing}`);
    const confirm = within(row).getByRole('button', { name: 'Confirm, Project Cove' });
    await waitFor(() => expect(confirm).toBeEnabled());
    await userEvent.click(confirm);
    await waitFor(() => expect(row).toHaveTextContent('Jun 27, 2025Project Cove'));
    expect(screen.getByTestId('closing-month-status')).toHaveTextContent('Look at it again');
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(screen.getByTestId('closing-month-status')).toHaveTextContent(
        'Project Cove confirmed for the month',
      ),
    );
    expect(sentPosts().map(([, body]) => (body as { closeDate: string }).closeDate)).toEqual([
      '2025-06-20',
      '2025-06-27',
    ]);
  });

  it('tells whoever may not confirm who does', async () => {
    mockApi(routes(['viewer'], { [DEAL_PATHS.closings]: ok(closingMonthFixture()) }));
    renderWithQuery(<ClosingMonthPage />);
    await waitFor(() =>
      expect(screen.getByTestId('closing-month')).toHaveTextContent(
        'Confirming needs operations or approver.',
      ),
    );
    expect(screen.getByRole('button', { name: 'Confirm, Project Cove' })).toBeDisabled();
  });

  it('says so when the route refuses, and what stands here before a deal has closed', async () => {
    mockApi(
      routes(['operations'], {
        [DEAL_PATHS.closings]: ok(closingMonthFixture()),
        [CONFIRM]: {
          status: 409,
          body: {
            ...problemFixture(404, CONFIRM),
            status: 409,
            detail:
              'closing: its date or its amount changed since you opened the list; look at it again',
          },
        },
      }),
    );
    renderWithQuery(<ClosingMonthPage />);
    const confirm = await screen.findByRole('button', { name: 'Confirm, Project Cove' });
    await waitFor(() => expect(confirm).toBeEnabled());
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(screen.getByTestId('closing-month-status')).toHaveTextContent(
        /Confirm Project Cove: .*look at it again/,
      ),
    );
    cleanup();
    vi.restoreAllMocks();

    mockApi(
      routes(['operations'], {
        [DEAL_PATHS.closings]: ok(closingMonthFixture({ items: [], months: [] })),
      }),
    );
    renderWithQuery(<ClosingMonthPage />);
    expect(await screen.findByTestId('closing-month-empty')).toHaveTextContent(
      'No deal has closed yet',
    );
    // No file fills this page: a closing comes from a deal on the board.
    expect(screen.getByRole('link', { name: 'Open the board' })).toHaveAttribute(
      'href',
      '/pipeline',
    );
    expect(screen.queryByRole('link', { name: 'Add files' })).toBeNull();
  });
});

describe('what each manager offered and what we answered', () => {
  it('says how many were taken and how fast, by sponsor and offer by offer', async () => {
    mockApi(routes(['viewer'], { [DEAL_PATHS.offers]: ok(offerLogFixture()) }));
    renderWithQuery(<OffersTab />);
    const tiles = await screen.findByTestId('offer-tiles');
    expect(within(tiles).getByRole('group', { name: 'Offers' })).toHaveTextContent('3');
    expect(within(tiles).getByRole('group', { name: 'Median days to answer' })).toHaveTextContent(
      'The median is over the 1 of 2 answers with a day on record.',
    );
    expect(document.body).toHaveTextContent('Taken 1 of 3, 1 still open, median answer in 48 days');
    expect(screen.getByRole('table', { name: 'Offers by sponsor' })).toHaveTextContent(
      'Kelpwood Capital Partners311148$20.0M$18.0M',
    );
    const passed = screen.getByTestId(`offer-row-${OPP_ID.passed}`);
    expect(passed).toHaveTextContent('Valuation. Asked for more than we would pay');
    expect(passed).toHaveTextContent(
      'Since then: Sold two years later at three times the cost (Trade press, Apr 1, 2025)',
    );
    const taken = screen.getByTestId(`offer-row-${OPP_ID.closed}`);
    expect(taken).toHaveTextContent('Decision date not given');
    // A reader is told that there are clients they do not read, and never which.
    expect(taken).toHaveTextContent('Example Pension Reserve, and others you do not read');
  });

  it('says of the sum of what we received how many of the deals we took are not in it', async () => {
    const log = offerLogFixture();
    const summary = { ...log.total, taken: 2, takenWithoutAmount: 1 };
    const sponsors = log.sponsors.map((s) => ({ ...s, summary }));
    mockApi(routes(['viewer'], { [DEAL_PATHS.offers]: ok({ ...log, total: summary, sponsors }) }));
    renderWithQuery(<OffersTab />);
    expect(
      await screen.findByRole('cell', { name: '$18.0MWithout 1 deal we took' }),
    ).toBeInTheDocument();
  });

  it('searches by sponsor and by the day it came in, and says when nothing is on record', async () => {
    const asked: string[] = [];
    mockApi(
      routes(['viewer'], {
        [DEAL_PATHS.offers]: (url) => {
          asked.push(url.search);
          const all = offerLogFixture();
          return ok(url.search === '' ? all : { ...all, items: [], sponsors: [] });
        },
      }),
    );
    renderWithQuery(<OffersTab />);
    const card = await screen.findByTestId('offers-by-sponsor');
    const counted = (): HTMLElement =>
      within(screen.getByTestId('offer-tiles')).getByRole('group', { name: 'Offers' });
    expect(counted()).toHaveTextContent('Every deal on record');
    await choose(card, 'Sponsor', 'Kelpwood Capital Partners');
    fireEvent.change(within(card).getByLabelText('Offered from'), {
      target: { value: '2025-01-01' },
    });
    expect(await within(card).findByTestId('offers-none-found')).toBeInTheDocument();
    await waitFor(() =>
      expect(askedLast(asked)).toEqual({ sponsorId: ID.sponsor1, from: '2025-01-01' }),
    );
    expect(searchNow()).toEqual({ sponsor: ID.sponsor1, from: '2025-01-01' });
    // The figures above are those of the search now, and say so.
    expect(counted()).toHaveTextContent('Those that match the search');
    expect(screen.queryByTestId('offers')).toBeNull();
    cleanup();
    vi.restoreAllMocks();

    const none = offerLogFixture();
    mockApi(
      routes(['viewer'], {
        [DEAL_PATHS.offers]: ok({ ...none, items: [], sponsors: [] }),
      }),
    );
    renderWithQuery(<OffersTab />);
    expect(await screen.findByTestId('offers-empty')).toHaveTextContent(
      'No offer is on record yet',
    );
  });

  it('stands on the page of a sponsor with its own offers', async () => {
    mockApi(
      routes(['viewer'], {
        [`${DEAL_PATHS.offers}?sponsorId=${ID.sponsor1}`]: ok(offerLogFixture()),
      }),
    );
    renderWithQuery(<SponsorOffersCard id={ID.sponsor1} name="Kelpwood Capital Partners" />);
    const card = await screen.findByTestId('sponsor-offers');
    await within(card).findByText('Taken 1 of 3, 1 still open, median answer in 48 days');
    expect(within(card).queryByRole('columnheader', { name: 'Sponsor' })).toBeNull();
  });
});
