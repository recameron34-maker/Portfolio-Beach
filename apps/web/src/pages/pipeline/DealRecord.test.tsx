import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DealStage } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import {
  opportunityDetailFixture,
  opportunityFitFixture,
  PIPE_PATHS,
} from '../../test/fixtures-pipeline.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { OpportunityPage } from './Opportunity.js';

/* The record of a deal changed on its own page, outside the demo. */

const params = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: params.id }),
}));

const NAME = 'Project Trial Heron';
let api: BookApi;
let others: Record<string, unknown>;

/** The page of a deal that is on record in the book beside it. */
const open = async (stage: DealStage): Promise<void> => {
  const record = api.records('deal').find(({ title }) => title.includes(NAME));
  const detail = opportunityDetailFixture({ id: record?.id ?? '', name: NAME, stage });
  params.id = detail.id;
  others[PIPE_PATHS.opportunity(detail.id)] = detail;
  others[PIPE_PATHS.fit(detail.id)] = opportunityFitFixture({ opportunityId: detail.id });
  renderWithQuery(<OpportunityPage />);
  await screen.findByTestId('opportunity-detail');
};

beforeEach(() => {
  setCredential('ops.one');
  others = {};
  api = mockBookApi({ roles: ['operations', 'deal_team'], others });
  api.add('sponsor', { sponsor: 'Trial Heron Partners' });
  api.add('deal', {
    name: NAME,
    company: 'Trial Heron Holdings',
    sponsor: 'Trial Heron Partners',
    dealType: 'deal_type.co_invest_equity',
    receivedDate: '2026-09-01',
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('the record of a deal on its page', () => {
  it('is changed in the form of the book, and the page says what came of it', async () => {
    await open('Screening');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Target commitment'), {
      target: { value: '12,500,000' },
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(sentPosts().at(-1)).toMatchObject([
        '/api/v1/book/entries',
        { kind: 'deal', recordId: params.id, values: { targetCommitment: '12500000' } },
      ]),
    );
    expect(await screen.findByTestId('opportunity-action-status')).toHaveTextContent(NAME);
  });

  it.each([['Closed' as const], ['Passed' as const]])(
    'is left as it is once the deal is %s',
    async (stage) => {
      await open(stage);
      await new Promise((done) => setTimeout(done, 20));
      expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    },
  );
});
