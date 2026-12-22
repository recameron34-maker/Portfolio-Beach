import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import { analyticsFixture } from '../../test/fixtures.js';
import { dealDetailFixture } from '../../test/fixtures-deal.js';
import { missingFixture } from '../../test/fixtures-missing.js';
import { sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { HomePage } from '../Home.js';
import { AddFilesLine } from './AddFilesLine.js';
import { AddFilesPage } from './AddFiles.js';
import { FileTakenInPage } from './FileTakenIn.js';
import { InvestmentActions } from './InvestmentActions.js';
import { MissingPage } from './Missing.js';
import { ReadingPage } from './Reading.js';
import { RecordButton } from './RecordButton.js';
import { RecordListPage } from './RecordList.js';
import { RecordsPage } from './Records.js';

/* The demo runs on made-up data and takes in nobody's (decision 0041). */

vi.mock('../../app/env.js', () => ({ previewMode: true, privateMode: false }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: 'x', key: 'x', kind: 'holding' }),
}));

beforeEach(() => {
  setCredential('ops.one');
  mockBookApi();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

const PAGES: [string, () => ReactNode][] = [
  ['Add files', AddFilesPage],
  ['a file that was read', ReadingPage],
  ['a file taken in', FileTakenInPage],
  ['Records', RecordsPage],
  ['the records of one kind', RecordListPage],
];

describe('in the demo', () => {
  it.each(PAGES)(
    'the address of %s says in one line that it is not for the demo',
    (_name, Page) => {
      renderWithQuery(<Page />);
      expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
      expect(screen.getByTestId('own-data-only')).toHaveTextContent(
        "This page belongs to the portal with your team's own data. This demo shows made-up data only.",
      );
      expect(screen.queryByRole('button')).toBeNull();
      expect(sentRequests()).toEqual([]);
    },
  );

  it('no page offers to add a record or a file', async () => {
    renderWithQuery(
      <>
        <RecordButton kind="holding" onSaid={() => undefined} />
        <InvestmentActions detail={dealDetailFixture()} onSaid={() => undefined} />
        <AddFilesLine />
      </>,
    );
    // Who is signed in is known by now, and may add records in the team's own portal.
    await waitFor(() => expect(sentRequests()).toHaveLength(1));
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('What is missing says what the demo lacks, and that nothing is added to it', async () => {
    vi.restoreAllMocks();
    mockBookApi({ others: { '/api/v1/data/missing': missingFixture() } });
    renderWithQuery(<MissingPage />);
    expect(await screen.findByRole('table', { name: 'What the book holds' })).toBeInTheDocument();
    expect(screen.getByTestId('how-to-add')).toHaveTextContent(
      'This demo shows made-up data only, so nothing is added to it here.',
    );
    await waitFor(() => expect(sentRequests()).toHaveLength(2));
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.queryByRole('button', { hidden: true })).toBeNull();
    // Each gap still leads to its position, and to the page where one is settled.
    expect(
      screen.getAllByRole('link', { name: 'Trial Alder Systems', hidden: true }).length,
    ).toBeGreaterThan(0);
    expect(sentRequests().filter(([url]) => url.includes('/book/'))).toEqual([]);
  });

  it('Home never asks what is on record, nor leads to filling it', async () => {
    vi.restoreAllMocks();
    mockBookApi({
      empty: true,
      others: {
        '/api/v1/analytics/summary': analyticsFixture({
          activeInvestments: 0,
          realizedInvestments: 0,
        }),
      },
    });
    renderWithQuery(<HomePage />);
    expect(await screen.findByTestId('home-tiles')).toBeInTheDocument();
    expect(screen.queryByTestId('start-here')).toBeNull();
    expect(sentRequests().filter(([url]) => url.includes('/book/'))).toEqual([]);
    expect(screen.queryByRole('link', { name: /Add files|^Records$/ })).toBeNull();
  });
});
