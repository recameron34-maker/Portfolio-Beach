import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { LISTS } from '@pb/contracts';
import type { ListAddress, ListName } from '@pb/contracts';
import { ClientLookThrough } from '../components/ClientLookThrough.js';
import { failing, mockApi, ok } from '../test/api-mock.js';
import type { MockRoutes } from '../test/api-mock.js';
import { noticePageFixture } from '../test/fixtures-capital.js';
import {
  closingMonthFixture,
  decisionListFixture,
  offerLogFixture,
} from '../test/fixtures-dossier.js';
import { exceptionPageFixture } from '../test/fixtures-exceptions.js';
import { clientListFixture, opportunityPageFixture } from '../test/fixtures-pipeline.js';
import { suggestionPageFixture, suggestionsFlagFixture } from '../test/fixtures-suggestions.js';
import { rolePrincipal } from '../test/fixtures-valuations.js';
import { sponsorPageFixture, vehicleListFixture } from '../test/fixtures-vehicles-sponsors.js';
import { weeklyFilePageFixture } from '../test/fixtures-weekly.js';
import { investmentFixture, investmentPageFixture } from '../test/fixtures.js';
import { renderWithQuery } from '../test/render.js';
import { setSearch } from '../test/router-mock.js';
import { PortfolioPage } from './Portfolio.js';
import { OffersTab } from './analytics/OffersTab.js';
import { CapitalActivityPage } from './capital/CapitalActivity.js';
import { DocumentsPage } from './documents/Documents.js';
import { ExpectedDocumentsPage } from './documents/ExpectedDocuments.js';
import { documentPageFixture, expectedPageFixture } from './documents/fixtures.js';
import { ExceptionsPage } from './exceptions/Exceptions.js';
import { ExtractionPage } from './extraction/Extraction.js';
import { runPageFixture } from './extraction/test-fixtures.js';
import { MonitoringPage } from './monitoring/Monitoring.js';
import { boardFixture } from './monitoring/fixtures.js';
import { ClosingMonthPage } from './pipeline/ClosingMonth.js';
import { DecisionsPage } from './pipeline/Decisions.js';
import { PipelinePage } from './pipeline/Pipeline.js';
import { VehiclesPage } from './portfolio/Vehicles.js';
import { SponsorsPage } from './sponsors/Sponsors.js';
import { SuggestionsPage } from './valuations/Suggestions.js';
import { WeeklyPage } from './weekly/Weekly.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

interface Narrowed {
  list: ListName;
  page: ReactElement;
  /** What the portal answers, whatever it is asked for. */
  answer: unknown;
  answered: ListAddress;
  /** Filters the portal does not answer. */
  refused: ListAddress;
  also: MockRoutes;
}
const narrowed = <L extends ListName>(
  list: L,
  page: ReactElement,
  answer: unknown,
  answered: ListAddress<L>,
  refused: ListAddress<L>,
  also: MockRoutes = {},
): Narrowed => ({ list, page, answer, answered, refused, also });

/** Every list that asks the portal again when it is narrowed. */
const NARROWED = [
  narrowed(
    'positions',
    <PortfolioPage />,
    investmentPageFixture([investmentFixture()]),
    { q: 'some' },
    { q: 'refused' },
  ),
  narrowed('vehicles', <VehiclesPage />, vehicleListFixture(), { q: 'some' }, { q: 'refused' }),
  narrowed('sponsors', <SponsorsPage />, sponsorPageFixture(), { q: 'some' }, { q: 'refused' }),
  narrowed('clients', <ClientLookThrough />, clientListFixture(), { q: 'some' }, { q: 'refused' }),
  narrowed('deals', <PipelinePage />, opportunityPageFixture(), { q: 'some' }, { q: 'refused' }),
  narrowed('decisions', <DecisionsPage />, decisionListFixture(), { q: 'some' }, { q: 'refused' }),
  narrowed(
    'offers.by_sponsor',
    <OffersTab />,
    offerLogFixture(),
    { from: '2024-01-01' },
    { from: '2025-01-01' },
  ),
  narrowed(
    'offers',
    <OffersTab />,
    offerLogFixture(),
    { from: '2024-01-01' },
    { from: '2025-01-01' },
  ),
  narrowed(
    'closings',
    <ClosingMonthPage />,
    closingMonthFixture(),
    { month: '2025-03' },
    { month: '2025-01' },
  ),
  narrowed(
    'notices',
    <CapitalActivityPage />,
    noticePageFixture(),
    { q: 'some' },
    { q: 'refused' },
  ),
  narrowed('documents', <DocumentsPage />, documentPageFixture(), { q: 'some' }, { q: 'refused' }),
  narrowed(
    'expected',
    <ExpectedDocumentsPage />,
    expectedPageFixture(),
    { status: 'late' },
    { status: 'missing' },
  ),
  narrowed(
    'exceptions',
    <ExceptionsPage />,
    exceptionPageFixture(),
    { state: 'open' },
    { state: 'resolved' },
  ),
  narrowed(
    'weekly_files',
    <WeeklyPage />,
    weeklyFilePageFixture(),
    { status: 'flagged' },
    { status: 'rejected' },
  ),
  narrowed(
    'runs',
    <ExtractionPage />,
    runPageFixture(),
    { state: 'Succeeded' },
    { state: 'Failed' },
  ),
  narrowed(
    'monitoring',
    <MonitoringPage />,
    boardFixture(),
    { quarter: '2025-03-31' },
    { quarter: '2024-12-31' },
  ),
  narrowed(
    'suggestions',
    <SuggestionsPage />,
    suggestionPageFixture(),
    { state: 'Accepted' },
    { state: 'Dismissed' },
    { '/api/v1/flags': ok(suggestionsFlagFixture(true)) },
  ),
];

/** Whether the list can be taken away: its button is there, and answers. */
const isOffered = (list: ListName): boolean =>
  screen
    .queryAllByRole('button', { name: `Download: ${LISTS[list].title}` })
    .some((button) => button.getAttribute('aria-disabled') !== 'true');

describe('the file of a list that is being narrowed', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // The rows of the filters before stay on the page meanwhile: a file of them would say on its
  // first sheet that they are what the new filters leave.
  it.each(NARROWED)(
    '$list: is not made of the rows that stood there before',
    async ({ list, page, answer, answered, refused, also }) => {
      const path = `/api/v1${LISTS[list].route}`;
      const isRefused = ({ searchParams }: URL): boolean =>
        [...searchParams.values()].includes(Object.values(refused)[0] ?? '');
      mockApi({
        '/api/v1/auth/me': ok(rolePrincipal(['operations'])),
        ...also,
        [path]: (url) => (isRefused(url) ? failing(403, path) : ok(answer)),
      });
      renderWithQuery(page);
      await waitFor(() => expect(isOffered(list)).toBe(true));

      act(() => setSearch({ ...answered }));
      expect(isOffered(list)).toBe(false);
      await waitFor(() => expect(isOffered(list)).toBe(true));

      act(() => setSearch({ ...refused }));
      expect(isOffered(list)).toBe(false);
      await act(() => new Promise<void>((done) => setTimeout(done, 50)));
      expect(isOffered(list)).toBe(false);
    },
  );
});
