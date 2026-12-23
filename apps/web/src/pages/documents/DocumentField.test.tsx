import { useState } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, ok } from '../../test/api-mock.js';
import type { MockResponse } from '../../test/api-mock.js';
import { POSITION_ID, rolePrincipal, sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { DocumentField } from './DocumentField.js';
import type { ChosenDocument } from './DocumentField.js';
import {
  DEAL,
  DOC_ID,
  documentFixture,
  documentPageFixture,
  memoFixture,
  REPORT_TITLE,
} from './fixtures.js';

const env = vi.hoisted(() => ({ previewMode: false, privateMode: true }));
vi.mock('../../app/env.js', () => env);

const TIMEOUT = { timeout: 15_000 };
const LIST = '/api/v1/documents';
const MODEL = documentFixture({ id: DOC_ID.scan, title: 'Entry model of the trial position' });
/** The same document as the API answers it once it is added. */
const KEPT = { ...MODEL, duplicates: [] };
const report = { id: DOC_ID.report, title: REPORT_TITLE };
const MEMO = memoFixture();
/** What the field asks before anything is typed: the papers of its deal, then every document. */
const OF_DEAL = `?limit=200&opportunityId=${DEAL.id}`;
const EVERY = '?limit=200';
const POSITION = { investmentId: POSITION_ID.meridian };

/** The paper of a deal that is not this one. */
const OTHER_DEALS = memoFixture({
  id: DOC_ID.notice,
  title: 'Entry memo of another deal',
  opportunityId: '00000000-0000-4000-8000-000000000932',
  opportunityName: 'Project Sample Lagoon',
});

/** What the field handed over last. */
let chosen: ChosenDocument | null;
/** The searches the API was asked, as it was asked them. */
let asked: string[];
/** Whether a file was on its way, each time the field said so. */
let adding: boolean[];

function open({
  home = { opportunityId: DEAL.id },
  roles = ['deal_team'],
  value = null,
  own = [],
  fileType,
  added = () => ({ status: 201, body: { document: KEPT, alreadyHere: false } }),
}: {
  home?: { opportunityId: string } | { investmentId: string };
  roles?: Parameters<typeof rolePrincipal>[0];
  value?: ChosenDocument | null;
  /** What is kept with the deal or the position. */
  own?: (typeof MODEL)[];
  fileType?: string;
  added?: () => MockResponse;
} = {}): HTMLElement {
  chosen = value;
  asked = [];
  adding = [];
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(roles)),
    [LIST]: (url, method) => {
      if (method === 'POST') return added();
      asked.push(url.search);
      const q = url.searchParams.get('q');
      if (url.searchParams.has('opportunityId') || url.searchParams.has('investmentId'))
        return ok(documentPageFixture(own));
      const all = [documentFixture(), MODEL, OTHER_DEALS, ...own];
      return ok(
        documentPageFixture(
          q === null ? all : all.filter((d) => d.title.toLowerCase().includes(q.toLowerCase())),
        ),
      );
    },
  });
  function Page(): ReactNode {
    const [held, setHeld] = useState(value);
    return (
      <DocumentField
        label="Evidence"
        value={held}
        onChange={(next) => {
          chosen = next;
          setHeld(next);
        }}
        onAdding={(isAdding) => adding.push(isAdding)}
        {...home}
        {...(fileType === undefined ? {} : { fileType })}
      />
    );
  }
  renderWithQuery(<Page />);
  return screen.getByRole('combobox', { name: 'Evidence' });
}
const options = async (): Promise<(string | null)[]> =>
  (await screen.findAllByRole('option', {}, TIMEOUT)).map((o) => o.textContent);
const addFile = async (file: File): Promise<void> => {
  await screen.findByRole('button', { name: 'Add a file' });
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error('no way to choose a file');
  await userEvent.upload(input, file);
};
const FILE = new File(['a trial model'], 'Trial model.xlsx');

describe('a field that holds a document', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    env.previewMode = false;
    env.privateMode = true;
  });

  it('offers the documents newest first, with what each one is, and takes the one pressed', async () => {
    const field = open();
    await userEvent.click(field);
    expect(await options()).toEqual([
      `${REPORT_TITLE}Quarterly financials, Jun 30, 2025`,
      `${MODEL.title}Quarterly financials, Jun 30, 2025`,
    ]);
    await userEvent.click(screen.getByRole('option', { name: new RegExp(`^${MODEL.title}`) }));
    expect(chosen).toEqual({ id: MODEL.id, title: MODEL.title });
    expect(field).toHaveValue(MODEL.title);
    expect(asked).toEqual([OF_DEAL, EVERY]);
  });

  it('searches as words are typed, once the typing rests, and says when nothing holds them', async () => {
    const field = open();
    await userEvent.click(field);
    expect(await options()).toHaveLength(2);
    // Typed without a rest between them, two words are asked about once.
    fireEvent.change(field, { target: { value: 'entry' } });
    fireEvent.change(field, { target: { value: 'entry mod' } });
    await waitFor(async () => expect(await options()).toHaveLength(1), TIMEOUT);
    expect(asked).toEqual([OF_DEAL, EVERY, '?limit=200&q=entry+mod']);
    await userEvent.type(field, 'zz');
    expect(await screen.findByText('No document holds these words.', {}, TIMEOUT)).toBeVisible();
    // Words that were never settled on a document are not kept as if they were one.
    await userEvent.tab();
    expect(field).toHaveValue('');
    expect(chosen).toBeNull();
  });

  it('keeps the document chosen when words are typed and left, and lets it go when it is cleared', async () => {
    const field = open({ value: report });
    expect(field).toHaveValue(REPORT_TITLE);
    await userEvent.type(field, 'x');
    await userEvent.tab();
    expect(field).toHaveValue(REPORT_TITLE);
    expect(chosen).toEqual(report);
    await userEvent.clear(field);
    await userEvent.tab();
    expect(chosen).toBeNull();
    expect(field).toHaveValue('');
  });

  it("offers the deal's own papers first, and every document of no deal once words are typed", async () => {
    const field = open({ own: [MEMO] });
    await userEvent.click(field);
    expect(await options()).toEqual([`${MEMO.title}Investment memo, Jul 1, 2025`]);
    expect(asked).toEqual([OF_DEAL]);
    // The words find the memo of another deal as well, which this deal may not name.
    await userEvent.type(field, 'entry');
    await waitFor(
      async () => expect(await options()).toEqual([expect.stringMatching(`^${MODEL.title}`)]),
      TIMEOUT,
    );
    expect(asked.at(-1)).toBe('?limit=200&q=entry');
  });

  it('serves a form of a position too, with the papers of the deal it came from among its own', async () => {
    const field = open({ home: POSITION, own: [MEMO] });
    await userEvent.click(field);
    expect(await options()).toEqual([`${MEMO.title}Investment memo, Jul 1, 2025`]);
    expect(asked).toEqual([`?limit=200&investmentId=${POSITION_ID.meridian}`]);
    // The words find the memos of two deals, and the position names only the one of its own.
    await userEvent.type(field, 'memo');
    await waitFor(() => expect(asked.at(-1)).toBe('?limit=200&q=memo'), TIMEOUT);
    await waitFor(
      async () => expect(await options()).toEqual([expect.stringMatching(`^${MEMO.title}`)]),
      TIMEOUT,
    );
  });

  it('takes a file for a position only where the place says what it is', async () => {
    const field = open({ home: POSITION });
    await userEvent.click(field);
    await options();
    expect(screen.queryByRole('button', { name: 'Add a file' })).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    open({ home: POSITION, fileType: 'doc_type.closing_set' });
    await addFile(FILE);
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()[0]?.[1]).toMatchObject({
      filedAs: { docType: 'doc_type.closing_set', ...POSITION },
    });
  });

  it('takes a file in on the spot, keeps it with the deal and chooses it: its own text says what it is', async () => {
    const field = open();
    await addFile(FILE);
    await waitFor(() => expect(field).toHaveValue(MODEL.title));
    expect(chosen).toEqual({ id: MODEL.id, title: MODEL.title });
    expect(sentPosts()).toEqual([
      [
        LIST,
        {
          fileName: 'Trial model.xlsx',
          contentBase64: btoa('a trial model'),
          filedAs: { opportunityId: DEAL.id },
        },
      ],
    ]);
    expect(screen.getByText(`${MODEL.title} is added to the documents.`)).toBeVisible();
    // The form holds its own command until then: sent before, it would leave the paper out.
    expect(adding).toEqual([true, false]);
  });

  it('files it as the place says, in the main app as well: the wall of the deal is its own', async () => {
    env.privateMode = false;
    open({ fileType: 'doc_type.closing_set' });
    await addFile(FILE);
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()[0]?.[1]).toMatchObject({
      filedAs: { docType: 'doc_type.closing_set', opportunityId: DEAL.id },
    });
  });

  it('says when what the file is still has to be said, and when it was here before', async () => {
    const waiting = { ...KEPT, docType: null, reviewStatus: 'NeedsReview' as const };
    open({ added: () => ({ status: 201, body: { document: waiting, alreadyHere: false } }) });
    await addFile(FILE);
    expect(
      await screen.findByText(
        `${MODEL.title} is added to the documents. Say on its page what kind of document it is.`,
      ),
    ).toBeVisible();
    cleanup();
    vi.restoreAllMocks();
    open({ added: () => ({ status: 200, body: { document: KEPT, alreadyHere: true } }) });
    await addFile(FILE);
    expect(await screen.findByText('This file was here already, and is chosen.')).toBeVisible();
    expect(chosen).toEqual({ id: MODEL.id, title: MODEL.title });
  });

  it('chooses nothing when the file is kept where the reader may not open it', async () => {
    open({ added: () => ({ status: 200, body: { document: null, alreadyHere: true } }) });
    await addFile(FILE);
    expect(
      await screen.findByText(
        'This file is kept already, among documents you cannot open. Someone who can open it has to choose it.',
      ),
    ).toBeVisible();
    expect(chosen).toBeNull();
    expect(adding).toEqual([true, false]);
  });

  it('sends no empty file and no file that is too large, and says why one was refused', async () => {
    open({
      added: () => ({
        status: 400,
        body: {
          type: 'https://portfolio-beach.example/problems/validation',
          title: 'Bad request',
          status: 400,
          detail: 'This is not a file the hub takes',
          instance: LIST,
          request_id: 'test',
        },
      }),
    });
    await addFile(new File([], 'Empty.pdf'));
    expect(await screen.findByText('The file is empty.')).toBeVisible();
    const large = new File(['x'], 'Large.pdf');
    Object.defineProperty(large, 'size', { value: 30 * 1024 ** 2 });
    await addFile(large);
    expect(await screen.findByText(/^This file is 30 MB; the limit is /)).toBeVisible();
    expect(sentPosts()).toEqual([]);
    await addFile(FILE);
    expect(await screen.findByText(/This is not a file the hub takes/)).toBeVisible();
    expect(chosen).toBeNull();
    // Refused here before it is sent, twice, and then by the API.
    expect(adding).toEqual([false, false, true, false]);
  });

  it('is no way to add a file for a role that adds none, nor in the demo', async () => {
    open({ roles: ['approver'] });
    await userEvent.click(screen.getByRole('combobox', { name: 'Evidence' }));
    await options();
    expect(screen.queryByRole('button', { name: 'Add a file' })).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    env.previewMode = true;
    open();
    await userEvent.click(screen.getByRole('combobox', { name: 'Evidence' }));
    await options();
    expect(screen.queryByRole('button', { name: 'Add a file' })).toBeNull();
  });

  it('says when the documents cannot be read', async () => {
    open();
    mockApi({ '/api/v1/auth/me': ok(rolePrincipal(['deal_team'])) });
    await userEvent.click(screen.getByRole('combobox', { name: 'Evidence' }));
    const problem = await screen.findByText(/^The documents could not be read/, {}, TIMEOUT);
    expect(within(document.body).queryAllByRole('option')).toEqual([]);
    expect(problem).toBeVisible();
  });
});
