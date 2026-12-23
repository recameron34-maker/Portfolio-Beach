import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate } from '../../test/router-mock.js';
import { DocumentsPage } from './Documents.js';
import { docTypeTaxonomyFixture, documentPageFixture, REPORT_TITLE } from './fixtures.js';
import { ReviewQueuePage } from './ReviewQueue.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);
vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));

const routes = (
  roles: Parameters<typeof rolePrincipal>[0],
  documents = documentPageFixture(),
): MockRoutes => ({
  '/api/v1/auth/me': ok(rolePrincipal(roles)),
  '/api/v1/taxonomy': ok(docTypeTaxonomyFixture()),
  '/api/v1/documents': ok(documents),
  '/api/v1/documents/review-queue': ok(documents),
});

/** The private portal has no document store to index and no model that reads a report. */
describe('the documents of the private portal', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('are added by hand, and say so', async () => {
    mockApi(routes(['operations', 'deal_team', 'investor_relations'], documentPageFixture([])));
    renderWithQuery(<DocumentsPage />);
    expect(await screen.findByText('No documents yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add documents' }));
    expect(navigate).toHaveBeenCalledWith({ to: '/data/add' });
    expect(screen.queryByRole('button', { name: 'Index documents' })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\bindex|classifier|document store/i);
  });

  it('list no reading by a model: neither its confidence nor its runs', async () => {
    mockApi(routes(['operations', 'deal_team', 'investor_relations']));
    renderWithQuery(<DocumentsPage />);
    const table = await screen.findByRole('table', { name: 'Documents' });
    expect(within(table).getByRole('link', { name: REPORT_TITLE })).toBeInTheDocument();
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Title', 'Type', 'Company, fund or deal', 'Period', 'Status', 'Received']);
    expect(within(table).queryByRole('link', { name: 'Succeeded' })).not.toBeInTheDocument();
  });

  it('are read by a viewer, who is told who adds them by the name of the seat', async () => {
    mockApi(routes(['viewer']));
    renderWithQuery(<DocumentsPage />);
    await screen.findByRole('table', { name: 'Documents' });
    expect(screen.queryByRole('button', { name: 'Add documents' })).not.toBeInTheDocument();
    expect(screen.getByTestId('documents-read-only')).toHaveTextContent(
      'An editor adds documents; you can read them.',
    );
  });

  it('wait for a person when nobody has said what they are', async () => {
    mockApi(routes(['operations'], documentPageFixture([])));
    renderWithQuery(<ReviewQueuePage />);
    expect(await screen.findByText('Nothing waits for review')).toBeInTheDocument();
    expect(screen.getByTestId('review-queue-empty')).toHaveTextContent(
      'A document whose type is not certain waits here until a person says what it is.',
    );
    expect(document.body.textContent).not.toMatch(/\bindex|classifier/i);
  });
});
