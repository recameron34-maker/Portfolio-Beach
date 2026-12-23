import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { clearTaxonomyLabels } from '../lib/format.js';
import { mockApi, ok } from '../test/api-mock.js';
import type { MockRoutes } from '../test/api-mock.js';
import { mockBookApi } from '../test/book-api.js';
import { downloadOf, everyFile, exportRoute, shownTable } from '../test/downloads.js';
import {
  dataHealthFixture,
  ID,
  watchlistFixture,
  withoutFiguresFixture,
} from '../test/fixtures.js';
import { exceptionPageFixture } from '../test/fixtures-exceptions.js';
import {
  FILE_ID,
  intakeExportListFixture,
  intakeFileDetailFixture,
  intakeFilePageFixture,
  opsDropDropListFixture,
} from '../test/fixtures-intake.js';
import {
  lookthroughRunDetailFixture,
  lookthroughRunPageFixture,
  RUN_ID,
} from '../test/fixtures-lookthrough.js';
import { suggestionPageFixture, suggestionsFlagFixture } from '../test/fixtures-suggestions.js';
import {
  changeRequestPageFixture,
  mockUsersFixture,
  quarterEndCheckFixture,
  rolePrincipal,
} from '../test/fixtures-valuations.js';
import { primaryProgramFixture, VS_ID } from '../test/fixtures-vehicles-sponsors.js';
import {
  WEEKLY_FILE_ID,
  weeklyFileDetailFixture,
  weeklyFilePageFixture,
} from '../test/fixtures-weekly.js';
import { renderWithQuery } from '../test/render.js';
import { differences } from '../test/same-table.js';
import { AddFilesPage } from './book/AddFiles.js';
import { UW_ID } from './deal/underwriting.fixtures.js';
import { ExceptionsPage } from './exceptions/Exceptions.js';
import { LookthroughPage } from './lookthrough/Lookthrough.js';
import { LookthroughRunPage } from './lookthrough/LookthroughRun.js';
import { waitingFixture } from './monitoring/fixtures.js';
import { WaitingCases } from './monitoring/WaitingCases.js';
import { VehicleDetailPage } from './portfolio/Vehicles.js';
import { WatchlistPage } from './portfolio/Watchlist.js';
import { ChangeRequestsPage } from './valuations/ChangeRequests.js';
import { SuggestionsPage } from './valuations/Suggestions.js';
import { WeeklyPage } from './weekly/Weekly.js';
import { WeeklyFilePage } from './weekly/WeeklyFile.js';
import { IntakePage } from './intake/Intake.js';
import { IntakeFilePage } from './intake/IntakeFile.js';

/*
 * What was given to the portal, what waits for a person because of it, and what else the made-up
 * book has nothing of, taken away again (decision 0041, D31): each file is the table of its page.
 * The walk over every table (e2e/downloads.spec.ts) does not meet these.
 */

const route = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: route.id }),
}));

const INTAKE = '/api/v1/intake';
const TABLES: readonly [title: string, Page: ComponentType, answers: MockRoutes, id?: string][] = [
  ['Intake files', IntakePage, { [`${INTAKE}/files`]: ok(intakeFilePageFixture()) }],
  [
    'Staged rows',
    IntakeFilePage,
    { [`${INTAKE}/files/${FILE_ID.update}`]: ok(intakeFileDetailFixture()) },
    FILE_ID.update,
  ],
  [
    'Waiting in the drop folders',
    IntakePage,
    {
      [`${INTAKE}/files`]: ok(intakeFilePageFixture()),
      [`${INTAKE}/accounting/exports`]: ok(intakeExportListFixture()),
      [`${INTAKE}/ops-drop/drops`]: ok(opsDropDropListFixture()),
    },
  ],
  ['Weekly files', WeeklyPage, { [`${INTAKE}/files`]: ok(weeklyFilePageFixture()) }],
  [
    'Staged weekly values',
    WeeklyFilePage,
    { [`${INTAKE}/weekly/files/${WEEKLY_FILE_ID.update}`]: ok(weeklyFileDetailFixture()) },
    WEEKLY_FILE_ID.update,
  ],
  ['Reconcile runs', LookthroughPage, { [`${INTAKE}/files`]: ok(lookthroughRunPageFixture()) }],
  [
    'Reconciled positions',
    LookthroughRunPage,
    { [`${INTAKE}/lookthrough/runs/${RUN_ID.defects}`]: ok(lookthroughRunDetailFixture()) },
    RUN_ID.defects,
  ],
  ['Data exceptions', ExceptionsPage, { '/api/v1/data-exceptions': ok(exceptionPageFixture()) }],
  [
    'Valuation suggestions',
    SuggestionsPage,
    {
      '/api/v1/flags': ok(suggestionsFlagFixture(true)),
      '/api/v1/valuation-suggestions': ok(suggestionPageFixture()),
    },
  ],
  [
    'Positions without figures',
    WatchlistPage,
    {
      '/api/v1/monitoring/watchlist': ok(
        watchlistFixture({ withoutFigures: withoutFiguresFixture() }),
      ),
    },
  ],
  [
    'Fund commitments',
    VehicleDetailPage,
    { [`/api/v1/vehicles/${VS_ID.vehiclePrimary}`]: ok(primaryProgramFixture()) },
    VS_ID.vehiclePrimary,
  ],
  [
    'Base cases to confirm',
    WaitingCases,
    {
      '/api/v1/auth/me': ok(rolePrincipal(['approver'])),
      '/api/v1/underwriting-cases/waiting': ok({
        items: [
          waitingFixture(),
          waitingFixture({
            investmentNumber: 'INV-0002',
            companyName: 'Summit Care Group',
            held: 'no_source',
            case: { id: UW_ID.second, investmentId: ID.inv2, kind: 'correction', points: [] },
          }),
        ],
      }),
    },
  ],
];

describe('what the made-up book has nothing of, taken away', () => {
  afterEach(() => {
    cleanup();
    clearTaxonomyLabels();
    vi.restoreAllMocks();
  });

  it.each(TABLES)('gives "%s" as the table of its page', async (title, Page, answers, id = '') => {
    route.id = id;
    mockApi({
      '/api/v1/auth/me': ok(rolePrincipal(['operations'])),
      '/api/v1/exports': exportRoute,
      ...answers,
    });
    renderWithQuery(<Page />);
    await screen.findByRole('table', { name: title });
    const { file } = await downloadOf(title);
    expect(differences(shownTable(title), file)).toEqual([]);
    expect(file.rows.length).toBeGreaterThan(1);
  });

  it('gives the files taken in as the table under them', async () => {
    mockBookApi();
    renderWithQuery(<AddFilesPage />);
    await screen.findByRole('table', { name: 'Taken in before' });
    expect(await everyFile()).toEqual({ titles: ['Files taken in'], wrong: [] });
  });

  it('gives the requests a quarter-end check found open as the table it shows', async () => {
    const REQUESTS = '/api/v1/change-requests';
    mockApi({
      '/api/v1/auth/me': ok(rolePrincipal(['operations'])),
      '/api/v1/auth/mock-users': ok(mockUsersFixture()),
      '/api/v1/data-health': ok(dataHealthFixture()),
      '/api/v1/exports': exportRoute,
      [REQUESTS]: ok(changeRequestPageFixture()),
      [`${REQUESTS}/quarter-end-check`]: ok(quarterEndCheckFixture()),
    });
    renderWithQuery(<ChangeRequestsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run quarter-end check' }));
    await screen.findByRole('table', { name: 'Unapplied change requests' });
    expect(await everyFile()).toEqual({
      titles: ['Change requests', 'Unapplied change requests'],
      wrong: [],
    });
  });
});
