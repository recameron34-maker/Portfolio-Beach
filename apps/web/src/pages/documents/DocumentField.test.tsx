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
import { DOC_ID, documentFixture, documentPageFixture, REPORT_TITLE } from './fixtures.js';

const env = vi.hoisted(() => ({ previewMode: false, privateMode: true }));
vi.mock('../../app/env.js', () => env);

const TIMEOUT = { timeout: 15_000 };
const LIST = '/api/v1/documents';
const MODEL = documentFixture({ id: DOC_ID.scan, title: 'Entry model of the trial position' });
/** The same document as the API answers it once it is added. */
const KEPT = { ...MODEL, duplicates: [] };
const report = { id: DOC_ID.report, title: REPORT_TITLE };

/** What the field handed over last. */
let chosen: ChosenDocument | null;
/** The searches the API was asked, as it was asked them. */
let asked: string[];

function open({
  roles = ['deal_team'],
  value = null,
  investmentId = null,
  ofPosition = [],
  fileType,
  added = () => ({ status: 201, body: { document: KEPT, alreadyHere: false } }),
}: {
  roles?: Parameters<typeof rolePrincipal>[0];
  value?: ChosenDocument | null;
  investmentId?: string | null;
  ofPosition?: (typeof MODEL)[];
  fileType?: string;
  added?: () => MockResponse;
} = {}): HTMLElement {
  chosen = value;
  asked = [];
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(roles)),
    [LIST]: (url, method) => {
      if (method === 'POST') return added();
      asked.push(url.search);
      const q = url.searchParams.get('q');
      if (url.searchParams.get('investmentId') !== null) return ok(documentPageFixture(ofPosition));
      const all = [documentFixture(), MODEL];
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
        investmentId={investmentId}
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
    expect(asked).toEqual(['?limit=200']);
  });

  it('searches as words are typed, once the typing rests, and says when nothing holds them', async () => {
    const field = open();
    await userEvent.click(field);
    expect(await options()).toHaveLength(2);
    // Typed without a rest between them, two words are asked about once.
    fireEvent.change(field, { target: { value: 'entry' } });
    fireEvent.change(field, { target: { value: 'entry mod' } });
    await waitFor(async () => expect(await options()).toHaveLength(1), TIMEOUT);
    expect(asked).toEqual(['?limit=200', '?limit=200&q=entry+mod']);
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

  it("offers a position's own documents first, and every other one once words are typed", async () => {
    const field = open({ investmentId: POSITION_ID.meridian, ofPosition: [documentFixture()] });
    await userEvent.click(field);
    expect(await options()).toHaveLength(1);
    expect(asked).toEqual([`?limit=200&investmentId=${POSITION_ID.meridian}`]);
    await userEvent.type(field, 'entry');
    expect(
      await screen.findByRole('option', { name: new RegExp(`^${MODEL.title}`) }, TIMEOUT),
    ).toBeVisible();
    expect(asked.at(-1)).toBe('?limit=200&q=entry');
  });

  it('offers every document when the position has none of its own yet', async () => {
    const field = open({ investmentId: POSITION_ID.meridian });
    await userEvent.click(field);
    expect(await options()).toHaveLength(2);
  });

  it('takes a file in on the spot and chooses it: its own text says what it is', async () => {
    const field = open();
    await addFile(FILE);
    await waitFor(() => expect(field).toHaveValue(MODEL.title));
    expect(chosen).toEqual({ id: MODEL.id, title: MODEL.title });
    expect(sentPosts()).toEqual([
      [LIST, { fileName: 'Trial model.xlsx', contentBase64: btoa('a trial model') }],
    ]);
    expect(screen.getByText(`${MODEL.title} is added to the documents.`)).toBeVisible();
  });

  it('files it as the place says, with the position it is about', async () => {
    open({ fileType: 'doc_type.closing_set', investmentId: POSITION_ID.meridian });
    await addFile(FILE);
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()[0]?.[1]).toMatchObject({
      filedAs: { docType: 'doc_type.closing_set', investmentId: POSITION_ID.meridian },
    });
  });

  it('takes none in the main app where no wall could follow it: a wall reaches a document through its position', async () => {
    env.privateMode = false;
    const offers = async (asked: Parameters<typeof open>[0]): Promise<boolean> => {
      open(asked);
      await userEvent.click(screen.getByRole('combobox', { name: 'Evidence' }));
      await options();
      const there = screen.queryByRole('button', { name: 'Add a file' }) !== null;
      cleanup();
      vi.restoreAllMocks();
      return there;
    };
    const fileType = 'doc_type.closing_set';
    expect(await offers({})).toBe(false);
    expect(await offers({ fileType })).toBe(false);
    expect(await offers({ investmentId: POSITION_ID.meridian })).toBe(false);
    expect(await offers({ fileType, investmentId: POSITION_ID.meridian })).toBe(true);
  });

  it('says when what the file is still has to be said, and when it was here before', async () => {
    const waiting = { ...KEPT, docType: null, reviewStatus: 'NeedsReview' as const };
    open({ added: () => ({ status: 201, body: { document: waiting, alreadyHere: false } }) });
    await addFile(FILE);
    expect(
      await screen.findByText(
        `${MODEL.title} is added to the documents. What kind of document it is could not be told: say so on its page.`,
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
