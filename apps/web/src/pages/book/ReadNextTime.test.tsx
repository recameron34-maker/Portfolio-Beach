import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookFile, GivenByHand, LabelsOfFile, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { givenOf, LABELLED, labelOf, UNFUNDED } from '../../test/fixtures-labels.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { FileTakenInPage } from './FileTakenIn.js';
import { STAND_IN_FILES } from './test-api.js';

/* "Read it here next time?" (docs/18 section 29, decision 0041 D41), on the page of a paper. */

const at = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  return { ...routerMock(), useParams: () => ({ id: at.id }) };
});

let api: BookApi;
let others: Record<string, unknown>;

/** A paper that was taken in and approved, with what the API says was given by hand of it. */
async function open(
  items: readonly GivenByHand[],
  {
    as = ['operations'],
    name = STAND_IN_FILES.statement,
    approved = true,
    kept = true,
  }: { as?: Principal['roles']; name?: string; approved?: boolean; kept?: boolean } = {},
): Promise<string> {
  api.signIn(['operations', 'approver']);
  const body = { fileName: name, contentBase64: 'AAAA' };
  const { id } = api.answer('POST', '/api/v1/book/files', body)?.body as BookFile;
  if (approved) api.answer('POST', `/api/v1/book/files/${id}/commands`, { command: 'approve' });
  api.signIn(as);
  at.id = id;
  const answer: LabelsOfFile = { items: [...items], kept };
  others[`/api/v1/book/files/${id}/labels`] = answer;
  renderWithQuery(<FileTakenInPage />);
  await screen.findByTestId('rows');
  return `/api/v1/book/files/${id}/labels`;
}
const asked = (): Promise<HTMLElement> => screen.findByTestId('read-next-time');
/** The page has asked for its file, and nothing is asked of whoever reads it. */
async function isNotAsked(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByTestId('read-next-time')).toBeNull();
}
const labelsRead = (): number =>
  vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => (url as string).endsWith('/labels'))
    .length;

beforeEach(() => {
  setCredential('ops.one');
  others = {};
  api = mockBookApi({ others });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('Read it here next time', () => {
  it('is asked of each field that was given by hand, once for all accounts of the paper', async () => {
    await open([givenOf(), givenOf({ rowId: LABELLED.second }), givenOf({ field: UNFUNDED })]);
    const card = await asked();
    expect(card).toHaveTextContent('These were given by hand.');
    expect(card).toHaveTextContent(
      'They are tried on the papers on record first and wait for an approver.',
    );
    expect(
      within(card)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Closing balanceExample Growth PartnersOn 2 accountsRead it here next time',
      'UnfundedExample Growth PartnersRead it here next time',
    ]);
  });

  it('sends the row and the field, and stands there with what came of trying it', async () => {
    const path = await open([givenOf()]);
    await asked();
    api.once(/labels$/, () => {
      const label = labelOf({ proposedBy: LABELLED.me });
      others[path] = { items: [givenOf({ remembered: label })], kept: true };
      return { status: 201, body: label };
    });
    await userEvent.click(
      screen.getByRole('button', { name: 'Read it here next time: Closing balance' }),
    );
    const label = await screen.findByTestId(`label-${LABELLED.waiting}`);
    expect(label).toHaveTextContent('"Your interest stands at" is read as Closing balance');
    expect(label).toHaveTextContent('Waits for an approver');
    expect(sentPosts().at(-1)).toEqual([path, { rowId: LABELLED.row, field: 'value' }]);
    expect(screen.queryByRole('button', { name: /^Read it here next time/ })).toBeNull();
    // It is theirs: they may take it back here as well as on the page of all labels.
    expect(within(label).getByRole('button', { name: /^Turn it down/ })).toBeEnabled();
  });

  it('says beside the figure why its label cannot be remembered, and asks again when it is pressed', async () => {
    await open([givenOf(), givenOf({ field: UNFUNDED })]);
    await asked();
    const why =
      '"Money sent in" is not remembered: a paper on record would be read otherwise than it was approved.';
    api.once(/labels$/, () => ({
      status: 422,
      body: { type: 'about:blank', title: 'Refused', status: 422, detail: why, request_id: 'test' },
    }));
    const button = screen.getByRole('button', { name: 'Read it here next time: Closing balance' });
    await userEvent.click(button);
    await waitFor(() => expect(screen.getByTestId('given-value')).toHaveTextContent(why));
    expect(screen.getByTestId('given-unfunded')).not.toHaveTextContent(why);
    expect(button).toBeEnabled();
  });

  it('says what is missing where nobody is on record as the manager', async () => {
    await open([givenOf({ manager: null })]);
    const card = await asked();
    expect(card).toHaveTextContent('The record does not say who manages this investment.');
    expect(within(card).queryByRole('button')).toBeNull();
  });

  it('is asked of whoever adds papers; an approver sees what waits for them, and no question', async () => {
    await open([givenOf({ remembered: labelOf() }), givenOf({ field: UNFUNDED })], {
      as: ['approver'],
    });
    const card = await asked();
    expect(within(card).getAllByRole('listitem')).toHaveLength(1);
    expect(
      within(card)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Put it in use', 'Turn it down']);
  });

  it('is not asked where nothing was given by hand, or of a paper nobody kept', async () => {
    await open([]);
    await waitFor(() => expect(labelsRead()).toBe(1));
    await isNotAsked();
    cleanup();
    await open([givenOf()], { kept: false });
    await waitFor(() => expect(labelsRead()).toBe(2));
    await isNotAsked();
  });

  it('is not asked before the paper is on record, or of a workbook', async () => {
    await open([givenOf()], { approved: false });
    await isNotAsked();
    cleanup();
    await open([givenOf()], { name: STAND_IN_FILES.holdings });
    await isNotAsked();
    expect(labelsRead()).toBe(0);
  });
});
