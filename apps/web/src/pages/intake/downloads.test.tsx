import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { clearTaxonomyLabels } from '../../lib/format.js';
import { mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { downloadOf, exportRoute, shownTable } from '../../test/downloads.js';
import { exceptionPageFixture } from '../../test/fixtures-exceptions.js';
import {
  FILE_ID,
  intakeFileDetailFixture,
  intakeFilePageFixture,
} from '../../test/fixtures-intake.js';
import {
  lookthroughRunDetailFixture,
  lookthroughRunPageFixture,
  RUN_ID,
} from '../../test/fixtures-lookthrough.js';
import { suggestionPageFixture, suggestionsFlagFixture } from '../../test/fixtures-suggestions.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import {
  WEEKLY_FILE_ID,
  weeklyFileDetailFixture,
  weeklyFilePageFixture,
} from '../../test/fixtures-weekly.js';
import { renderWithQuery } from '../../test/render.js';
import { differences } from '../../test/same-table.js';
import { ExceptionsPage } from '../exceptions/Exceptions.js';
import { LookthroughPage } from '../lookthrough/Lookthrough.js';
import { LookthroughRunPage } from '../lookthrough/LookthroughRun.js';
import { SuggestionsPage } from '../valuations/Suggestions.js';
import { WeeklyPage } from '../weekly/Weekly.js';
import { WeeklyFilePage } from '../weekly/WeeklyFile.js';
import { IntakePage } from './Intake.js';
import { IntakeFilePage } from './IntakeFile.js';

/*
 * What was given to the portal, and what waits for a person because of it, taken away again
 * (decision 0041, D31): each file is the table of its page. The made-up book holds none of it, so
 * the walk over every table (e2e/downloads.spec.ts) does not meet these.
 */

const route = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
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
];

describe('what was given to the portal, taken away', () => {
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
});
