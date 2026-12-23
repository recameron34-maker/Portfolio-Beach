import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DocumentDetail, OtherPaper } from '@pb/contracts';
import { UPLOADS_FOLDER } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import { refusalFixture, rolePrincipal, sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { DocumentDetailPage } from './DocumentDetail.js';
import { OtherPapersLine } from './OtherPapers.js';
import {
  DOC_ID,
  docTypeTaxonomyFixture,
  documentDetailFixture,
  documentPagesFixture,
} from './fixtures.js';

const route = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: route.id }),
}));
vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const FIRST = 'Sample Growth IV, March';
const LATER = 'Sample Growth IV, March, corrected';
const IN_USD = { earlier: 'USD', later: 'USD' };

const other = (over: Partial<OtherPaper> = {}): OtherPaper => ({
  id: DOC_ID.statement,
  title: LATER,
  addedAt: '2026-05-04T09:00:00.000Z',
  isLater: true,
  stands: 'replaced',
  saidBy: null,
  saidAt: null,
  figures: { given: 4, again: 4, changed: 2 },
  changes: [
    {
      kind: 'statement',
      about: 'Sample Growth IV, Mar 31, 2026',
      field: 'value',
      earlier: '1075000.00',
      later: '1080500.00',
      currencies: IN_USD,
    },
    {
      kind: 'statement',
      about: 'Sample Growth IV, Mar 31, 2026',
      field: 'unfunded',
      earlier: null,
      later: '250000.00',
      currencies: IN_USD,
    },
  ],
  ...over,
});

const paperWith = (others: OtherPaper[], over: Partial<DocumentDetail> = {}): DocumentDetail =>
  documentDetailFixture({
    title: FIRST,
    folder: UPLOADS_FOLDER,
    latestRun: null,
    duplicateOfId: null,
    duplicates: [],
    ...(others.length === 0 ? {} : { otherPapers: others }),
    ...over,
  });

async function open(
  doc: DocumentDetail,
  roles: Parameters<typeof rolePrincipal>[0] = ['operations'],
  answer = ok(doc),
): Promise<HTMLElement> {
  route.id = doc.id;
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(roles)),
    '/api/v1/taxonomy': ok(docTypeTaxonomyFixture()),
    [`/api/v1/documents/${doc.id}`]: ok(doc),
    [`/api/v1/documents/${doc.id}/pages`]: ok(documentPagesFixture({ documentId: doc.id })),
    [`/api/v1/documents/${doc.id}/commands`]: answer,
  });
  renderWithQuery(<DocumentDetailPage />);
  return screen.findByTestId('other-papers');
}

const NO_ONE_ELSE = ['This one replaces it', 'It replaces this one', 'Both count'];

describe('another paper about the same', () => {
  it('is named with what it changed, figure by figure, and says that it replaces this one', async () => {
    const card = await open(paperWith([other()], { replacedById: DOC_ID.statement }));
    expect(within(card).getByRole('heading')).toHaveTextContent('Another paper about the same');
    expect(within(card).getByRole('link', { name: LATER })).toHaveAttribute(
      'href',
      `/documents/${DOC_ID.statement}`,
    );
    expect(card).toHaveTextContent('It replaces this one: 2 figures different or new.');
    const table = within(card).getByRole('table', {
      name: `What changed between this one and ${LATER}`,
    });
    expect(
      within(table)
        .getAllByRole('row')
        .map((row) => [...row.children].map((cell) => cell.textContent)),
    ).toEqual([
      ['Figure', 'This one', 'The later one'],
      ['Closing balance', '$1,075,000', '$1,080,500'],
      ['Unfunded', '-', '$250,000'],
    ]);
    // The figures say it, so nobody is asked; and the head of the page says it too.
    expect(within(card).queryByRole('group')).toBeNull();
    expect(screen.getByTestId('document-banner')).toHaveTextContent('Replaced');
  });

  it('is said to come before this one, on the page of the later one', async () => {
    const card = await open(
      paperWith([other({ id: DOC_ID.notice, title: FIRST, isLater: false })], { title: LATER }),
    );
    expect(card).toHaveTextContent('It was replaced by this one: 2 figures different or new.');
    expect(
      within(card)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Figure', 'The earlier one', 'This one']);
    expect(screen.getByTestId('document-banner')).not.toHaveTextContent('Replaced');
  });

  it('asks which one counts where the figures do not say it, and keeps the answer', async () => {
    const asked = other({
      isLater: false,
      stands: 'open',
      figures: { given: 4, again: 3, changed: 1 },
      changes: [],
    });
    const doc = paperWith([asked]);
    const card = await open(
      doc,
      ['deal_team'],
      ok({
        ...doc,
        otherPapers: [
          { ...asked, stands: 'beside', saidBy: 'Robin Sample', saidAt: '2026-12-21T10:00:00Z' },
        ],
      }),
    );
    expect(card).toHaveTextContent(
      'It speaks of the same: 1 figure different or new, 1 figure left out. Nobody has said yet which one counts.',
    );
    const answers = within(card).getByRole('group', { name: 'Which one counts?' });
    expect(
      within(answers)
        .getAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual(NO_ONE_ELSE);
    await userEvent.click(within(answers).getByRole('button', { name: 'Both count' }));
    await waitFor(() =>
      expect(screen.getByTestId('document-action-status')).toHaveTextContent(
        `Kept: this one and ${LATER} both count.`,
      ),
    );
    expect(sentPosts()).toEqual([
      [
        `/api/v1/documents/${doc.id}/commands`,
        { command: 'compare', otherId: DOC_ID.statement, answer: 'beside' },
      ],
    ]);
  });

  it('shows what was said, by whom, and takes another answer', async () => {
    const card = await open(
      paperWith([
        other({
          stands: 'beside',
          saidBy: 'Robin Sample',
          saidAt: '2026-12-21T10:00:00Z',
          figures: null,
          changes: [],
        }),
      ]),
    );
    expect(card).toHaveTextContent(
      'Both count. Neither replaces the other. Said by Robin Sample on Dec 21, 2026.',
    );
    expect(within(card).getByRole('button', { name: 'Both count' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // The same answer once more is nothing to send.
    await userEvent.click(within(card).getByRole('button', { name: 'Both count' }));
    expect(sentPosts()).toEqual([]);
  });

  it('says to a reader how the two stand, and asks them nothing', async () => {
    const card = await open(paperWith([other({ stands: 'open', figures: null, changes: [] })]), [
      'viewer',
    ]);
    expect(card).toHaveTextContent(
      'It is of the same type and the same period, for the same investment or fund. Nobody has said yet which one counts.',
    );
    expect(within(card).queryByRole('button')).toBeNull();
  });

  it('says why an answer was not kept', async () => {
    const card = await open(
      paperWith([other({ stands: 'open', figures: null, changes: [] })]),
      ['operations'],
      { status: 422, body: refusalFixture(422, 'Another paper replaces it already.') },
    );
    await userEvent.click(within(card).getByRole('button', { name: 'It replaces this one' }));
    await waitFor(() =>
      expect(screen.getByTestId('document-action-status')).toHaveTextContent(
        'Another paper replaces it already.',
      ),
    );
  });

  it('names what each figure is of where a paper speaks of more than one thing', async () => {
    const about = ['Trial Cedar Holdings', 'Sample Harbor Foods'];
    const card = await open(
      paperWith([
        other({
          figures: { given: 200, again: 200, changed: 60 },
          changes: about.map((company) => ({
            kind: 'fund_holding',
            about: company,
            field: 'value',
            earlier: '10',
            later: '11',
            currencies: IN_USD,
          })),
        }),
      ]),
    );
    expect(within(card).getAllByRole('columnheader')[0]).toHaveTextContent('About');
    for (const company of about) expect(card).toHaveTextContent(company);
    expect(card).toHaveTextContent('The first 2 of 60 are shown.');
  });
});

describe('the page of a file', () => {
  it('says what adding it does to the paper that was there before', () => {
    renderWithQuery(
      <OtherPapersLine
        documentId={DOC_ID.report}
        others={[other({ title: FIRST, isLater: false, stands: 'waits' })]}
      />,
    );
    expect(screen.getByTestId('other-papers')).toHaveTextContent(
      `${FIRST} is about the same. It spoke of the same before: 2 figures different or new. Once this one is added, its figures take the place of those from there. If this one is the older of the two, turn its rows down. See what changed`,
    );
    expect(screen.getByRole('link', { name: 'See what changed' })).toHaveAttribute(
      'href',
      `/documents/${DOC_ID.report}`,
    );
  });

  it('says nothing where there is no other paper', () => {
    renderWithQuery(<OtherPapersLine documentId={DOC_ID.report} others={undefined} />);
    expect(screen.queryByTestId('other-papers')).toBeNull();
  });
});
