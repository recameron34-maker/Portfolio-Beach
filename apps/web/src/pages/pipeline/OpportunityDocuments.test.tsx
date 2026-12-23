import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DocumentSummary, OpportunityDetail } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { ID } from '../../test/fixtures.js';
import {
  clientListFixture,
  closingDetailFixture,
  closingOpportunityFixture,
  OPP_ID,
  opportunityDetailFixture,
  opportunityFitFixture,
  PIPE_ID,
  PIPE_PATHS,
} from '../../test/fixtures-pipeline.js';
import { rolePrincipal, sentPosts, vehicleListFixture } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { DOC_ID, docTypeTaxonomyFixture, memoFixture, scanFixture } from '../documents/fixtures.js';
import { ClosingPage } from './Closing.js';
import { OpportunityPage } from './Opportunity.js';

/* What a deal is judged on is kept with the deal (decision 0041, D24): its page, its evidence, its
   checklist and the committee's paper. */

const env = vi.hoisted(() => ({ previewMode: false, privateMode: true }));
vi.mock('../../app/env.js', () => env);
const params = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: params.id }),
}));

const TIMEOUT = { timeout: 15_000 };
const DOCUMENTS = '/api/v1/documents';
const DEAL_NAME = 'Project Dune';
const memoOf = (id: string, overrides: Partial<DocumentSummary> = {}): DocumentSummary =>
  memoFixture({ opportunityId: id, opportunityName: DEAL_NAME, ...overrides });

/** The papers of the deal as the API has them, and the searches it was asked. */
let kept: DocumentSummary[];
let asked: string[];

function routes(
  roles: Parameters<typeof rolePrincipal>[0],
  detail: OpportunityDetail,
  extra: MockRoutes,
): MockRoutes {
  params.id = detail.id;
  asked = [];
  return {
    [PIPE_PATHS.me]: ok(rolePrincipal(roles)),
    [PIPE_PATHS.opportunity(detail.id)]: ok(detail),
    [PIPE_PATHS.fit(detail.id)]: ok(opportunityFitFixture({ opportunityId: detail.id })),
    [PIPE_PATHS.taxonomy]: ok(docTypeTaxonomyFixture()),
    [PIPE_PATHS.vehicles]: ok(vehicleListFixture()),
    [PIPE_PATHS.clients]: ok(clientListFixture()),
    [DOCUMENTS]: (url, method) => {
      if (method === 'POST') {
        const added = memoOf(detail.id);
        kept = [added];
        return {
          status: 201,
          body: { document: { ...added, duplicates: [] }, alreadyHere: false },
        };
      }
      asked.push(url.search);
      const items = url.searchParams.get('opportunityId') === null ? [scanFixture()] : kept;
      return ok({ items, nextCursor: null });
    },
    ...extra,
  };
}
function open(
  roles: Parameters<typeof rolePrincipal>[0],
  detail: OpportunityDetail = opportunityDetailFixture(),
  extra: MockRoutes = {},
): void {
  mockApi(routes(roles, detail, extra));
  renderWithQuery(<OpportunityPage />);
}
const addFile = async (within: HTMLElement): Promise<void> => {
  const input = within.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error('no way to choose a file');
  await userEvent.upload(input, new File(['a memo'], 'Investment memo, draft 2.docx'));
};
const options = async (): Promise<(string | null)[]> =>
  (await screen.findAllByRole('option', {}, TIMEOUT)).map((o) => o.textContent);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  env.privateMode = true;
});

describe('the documents of a deal', () => {
  it('takes one in with what it is, and lists it to be opened', async () => {
    kept = [];
    open(['deal_team']);
    const card = await screen.findByTestId('opportunity-documents');
    expect(await within(card).findByTestId('opportunity-documents-empty')).toHaveTextContent(
      'No documents for this dealAdd what the deal is judged on',
    );
    await userEvent.click(await within(card).findByRole('button', { name: 'Add a document' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a document' });
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'What it is' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Other' }, TIMEOUT));
    await addFile(dialog);
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()[0]).toEqual([
      DOCUMENTS,
      {
        fileName: 'Investment memo, draft 2.docx',
        contentBase64: btoa('a memo'),
        filedAs: { docType: 'doc_type.other', opportunityId: OPP_ID.diligence },
      },
    ]);
    const row = await screen.findByRole('row', { name: /^Investment memo, draft 2/ }, TIMEOUT);
    expect(within(row).getByRole('link', { name: 'Investment memo, draft 2' })).toHaveAttribute(
      'href',
      `/documents/${DOC_ID.memo}`,
    );
    expect(row).toHaveTextContent('Investment memo');
    expect(row).toHaveTextContent('Classified');
    // It is on the page of its own deal: nothing says so again.
    expect(row).not.toHaveTextContent('Kept with the deal');
    // Said once, beside the documents, and in the page's list of what was done on it.
    const said = 'Investment memo, draft 2 is added to the documents.';
    expect(within(card).getByRole('status')).toHaveTextContent(said);
    expect(screen.getByRole('list', { name: 'Actions this session' })).toHaveTextContent(said);
    expect(screen.getByTestId('opportunity-action-status')).toBeEmptyDOMElement();
  }, 30_000);

  it('asks for a file only once somebody adds one, and gives the keyboard its place back', async () => {
    kept = [];
    open(['deal_team']);
    const add = await screen.findByRole('button', { name: 'Add a document' });
    // Fluent plants stops for the keyboard around a dialog that is in the page, open or not.
    const stops = (): number =>
      document.querySelectorAll('[aria-hidden="true"][tabindex="0"]').length;
    expect(stops()).toBe(0);
    await userEvent.click(add);
    const dialog = await screen.findByRole('dialog', { name: 'Add a document' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(add).toHaveFocus());
  }, 30_000);

  it('are what evidence is chosen from first, and what a file added there joins', async () => {
    kept = [memoOf(OPP_ID.diligence)];
    open(['deal_team'], opportunityDetailFixture(), {
      [PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskLegal)]: ok(
        opportunityDetailFixture(),
      ),
    });
    // The list of the page is loaded first: the field reads the same documents in its own way.
    await screen.findByRole('row', { name: /^Investment memo, draft 2/ }, TIMEOUT);
    await userEvent.click(
      screen.getByRole('button', { name: 'Complete, Legal due diligence summary' }),
    );
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByRole('combobox', { name: 'Evidence' });
    await userEvent.click(field);
    expect(await options()).toEqual(['Investment memo, draft 2Investment memo, Jul 1, 2025']);
    await addFile(dialog);
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    // What it is, its own words say: the person is asked on its page when they do not.
    expect(sentPosts()[0]?.[1]).toMatchObject({ filedAs: { opportunityId: OPP_ID.diligence } });
    await waitFor(() => expect(field).toHaveValue('Investment memo, draft 2'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Complete' }));
    await waitFor(() => expect(sentPosts()).toHaveLength(2));
    expect(sentPosts()[1]?.[1]).toEqual({
      command: 'complete',
      evidenceDocumentId: DOC_ID.memo,
    });
  }, 30_000);

  /** A file as large as a committee's paper is on its way for a while. */
  const slowly = (): (() => void) => {
    const answer = vi.mocked(fetch).getMockImplementation()!;
    let arrive = (): void => undefined;
    const sending = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (init?.method === 'POST' && input === DOCUMENTS) await sending;
      return answer(input, init);
    });
    return arrive;
  };

  it('are waited for by the task they show to be done', async () => {
    kept = [];
    open(['deal_team'], opportunityDetailFixture(), {
      [PIPE_PATHS.taskCommands(OPP_ID.diligence, PIPE_ID.taskLegal)]: ok(
        opportunityDetailFixture(),
      ),
    });
    const arrive = slowly();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Complete, Legal due diligence summary' }, TIMEOUT),
    );
    const dialog = await screen.findByRole('dialog');
    await addFile(dialog);
    await within(dialog).findByText('Adding Investment memo, draft 2.docx');
    const complete = within(dialog).getByRole('button', { name: 'Complete' });
    await userEvent.click(complete);
    expect(sentPosts().filter(([path]) => path !== DOCUMENTS)).toEqual([]);
    arrive();
    await waitFor(() => expect(complete).toBeEnabled());
    await userEvent.click(complete);
    await waitFor(() => expect(sentPosts()).toHaveLength(2));
    expect(sentPosts()[1]?.[1]).toEqual({ command: 'complete', evidenceDocumentId: DOC_ID.memo });
  }, 30_000);

  it("are waited for by the committee's decision", async () => {
    kept = [];
    const atIc = opportunityDetailFixture({ id: OPP_ID.ic, stage: 'IC' });
    open(['approver', 'deal_team'], atIc, { [PIPE_PATHS.decisions(OPP_ID.ic)]: ok(atIc) });
    const arrive = slowly();
    const form = await screen.findByTestId('ic-decision-form');
    fireEvent.change(within(form).getByLabelText(/Decision date/), {
      target: { value: '2025-06-20' },
    });
    await userEvent.click(within(form).getByRole('combobox', { name: /Decision$/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Approved' }, TIMEOUT));
    await addFile(form);
    await within(form).findByText('Adding Investment memo, draft 2.docx');
    const record = within(form).getByRole('button', { name: 'Record decision' });
    await userEvent.click(record);
    expect(sentPosts().filter(([path]) => path !== DOCUMENTS)).toEqual([]);
    arrive();
    await waitFor(() => expect(record).toBeEnabled());
    await userEvent.click(record);
    await waitFor(() => expect(sentPosts()).toHaveLength(2));
    expect(sentPosts()[1]?.[1]).toMatchObject({ memoDocumentId: DOC_ID.memo });
  }, 30_000);

  it("hold the committee's paper, recorded with its decision and opened from it", async () => {
    kept = [memoOf(OPP_ID.ic)];
    const atIc = opportunityDetailFixture({ id: OPP_ID.ic, stage: 'IC' });
    const decided = {
      ...atIc,
      icDecisions: [
        {
          id: PIPE_ID.decision,
          decisionDate: '2025-06-20',
          decision: 'approved' as const,
          amount: null,
          conditions: [],
          memoDocumentId: DOC_ID.memo,
          recordedBy: { id: ID.user, name: 'Harper Lindqvist' },
        },
      ],
    };
    open(['approver'], atIc, {
      [PIPE_PATHS.opportunity(OPP_ID.ic)]: () => ok(sentPosts().length > 0 ? decided : atIc),
      [PIPE_PATHS.decisions(OPP_ID.ic)]: ok(decided),
    });
    const form = await screen.findByTestId('ic-decision-form');
    fireEvent.change(within(form).getByLabelText(/Decision date/), {
      target: { value: '2025-06-20' },
    });
    await userEvent.click(within(form).getByRole('combobox', { name: /Decision$/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Approved' }, TIMEOUT));
    await userEvent.click(within(form).getByRole('combobox', { name: 'Committee paper' }));
    await userEvent.click(await screen.findByRole('option', { name: /^Investment memo/ }, TIMEOUT));
    // An approver records the decision and adds no document (docs/04 M3).
    expect(within(form).queryByRole('button', { name: 'Add a file' })).toBeNull();
    await userEvent.click(within(form).getByRole('button', { name: 'Record decision' }));
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()[0]?.[1]).toMatchObject({ memoDocumentId: DOC_ID.memo });
    const table = await screen.findByRole('table', { name: 'IC decisions' }, TIMEOUT);
    expect(within(table).getByRole('link', { name: 'Committee paper' })).toHaveAttribute(
      'href',
      `/documents/${DOC_ID.memo}`,
    );
  }, 30_000);

  it('are what the closing checklist is ticked with, in the main app as well', async () => {
    env.privateMode = false;
    kept = [memoOf(OPP_ID.closing)];
    const closing = closingDetailFixture();
    mockApi(
      routes(['operations'], closingOpportunityFixture(), {
        [PIPE_PATHS.closing(PIPE_ID.closing)]: ok(closing),
      }),
    );
    renderWithQuery(<ClosingPage />);
    await screen.findByTestId('closing-panel');
    await userEvent.click(screen.getByRole('button', { name: 'Receive, Wire confirmation' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /^Document/ }));
    expect(await options()).toHaveLength(1);
    expect(asked).toEqual([`?limit=200&opportunityId=${OPP_ID.closing}`]);
    await addFile(dialog);
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()[0]?.[1]).toMatchObject({
      filedAs: { docType: 'doc_type.closing_set', opportunityId: OPP_ID.closing },
    });
  }, 30_000);
});
