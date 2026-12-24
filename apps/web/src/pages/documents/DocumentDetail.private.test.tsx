import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { DocumentDetail } from '@pb/contracts';
import { UPLOADS_FOLDER } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { DocumentDetailPage } from './DocumentDetail.js';
import {
  CONTENT_HASH,
  DOC_ID,
  docTypeTaxonomyFixture,
  documentDetailFixture,
  documentPagesFixture,
  REPORT_FILE,
} from './fixtures.js';

const route = vi.hoisted(() => ({ id: '' }));

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: route.id }),
}));
vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));

async function factsOf(doc: DocumentDetail): Promise<string[][]> {
  route.id = doc.id;
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(['operations'])),
    '/api/v1/taxonomy': ok(docTypeTaxonomyFixture()),
    [`/api/v1/documents/${doc.id}`]: ok(doc),
    [`/api/v1/documents/${doc.id}/pages`]: ok(documentPagesFixture({ documentId: doc.id })),
  });
  renderWithQuery(<DocumentDetailPage />);
  const table = await screen.findByRole('table', { name: 'About this file' });
  return within(table)
    .getAllByRole('rowheader')
    .map((label) => [label.textContent ?? '', label.nextElementSibling?.textContent ?? '']);
}

const added = (over: Partial<DocumentDetail> = {}): DocumentDetail =>
  documentDetailFixture({
    folder: UPLOADS_FOLDER,
    classifiedBy: null,
    latestRun: null,
    duplicateOfId: null,
    duplicates: [],
    ...over,
  });

/** What a person who added a file wants to know of it, and nothing of how a machine rated it. */
describe('a document of the private portal', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('says where the file came from and what named its type', async () => {
    const facts = await factsOf(added());
    expect(facts.map(([label]) => label)).toEqual([
      'File name',
      'How it came in',
      'Size',
      'Pages',
      'Added',
      'Type named by',
    ]);
    expect(facts[0]?.[1]).toBe(REPORT_FILE);
    expect(facts[1]?.[1]).toBe('Added by hand');
    // The words in the file that told its type, so that a wrong one can be understood.
    expect(facts[5]?.[1]).toBe('Its text: quarterly report, period end. Jul 1, 2025');
    expect(document.body.textContent).not.toContain(CONTENT_HASH.slice(0, 12));
    expect(document.body.textContent).not.toMatch(/confidence|classifier|\bindexed\b|latest run/i);
  });

  it('names the person who said what it is', async () => {
    const facts = await factsOf(added({ classifiedBy: 'Robin Sample' }));
    expect(facts[5]?.[1]).toBe('Robin Sample, Jul 1, 2025');
  });

  it('asks a person what it is while nobody has said, as no model reads it there', async () => {
    await factsOf(added({ reviewStatus: 'NeedsReview', docType: null, classifiedAt: null }));
    const form = screen.getByTestId('document-classify');
    expect(form).toHaveTextContent('Nobody has said yet what it is.');
    expect(form).toHaveTextContent('a link left blank keeps the one it has now');
    expect(form).not.toHaveTextContent(/classifier/i);
  });

  it('names the other copy of the same file in plain words', async () => {
    await factsOf(added({ duplicateOfId: DOC_ID.notice, reviewStatus: 'Duplicate' }));
    expect(screen.getByTestId('document-duplicates')).toHaveTextContent(
      'The same file was added before: open the original.',
    );
  });
});
