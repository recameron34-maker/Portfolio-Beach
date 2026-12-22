import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { act, cleanup, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import fixture from '../../../../ChatGPT/hosting/fixtures/earlier-portal.json';
import { setCredential } from '../app/session.js';
import { AddFilesPage } from '../pages/book/AddFiles.js';
import { bodyOf, forgetHeldFiles, useHeldFiles } from '../pages/book/held-files.js';
import { mockBookApi } from '../test/book-api.js';
import { renderWithQuery } from '../test/render.js';
import { BookDesk } from './desk.js';
import { DeskContext } from './desk-context.js';
import { UnreachableError } from './server.js';
import type { EarlierBook, PrivateServer } from './server.js';
import { SmallEngine, SmallStore } from './test-portal.js';

vi.mock('../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

const NAME = 'earlier-portal-version-9.xlsx';
const saved = fixture.answers.state as EarlierBook;
/** The one file these tests hold, as it would be sent. */
const content = (): string | undefined => {
  const [file] = renderHook(() => useHeldFiles()).result.current;
  return file === undefined ? undefined : bodyOf(file, file.choices)?.contentBase64;
};

/** Add files in the private portal, over an earlier portal that holds these rows. */
async function page(
  before: Partial<EarlierBook>,
  api: Parameters<typeof mockBookApi>[0] = {},
): Promise<{ asked: Mock<() => Promise<EarlierBook>> }> {
  const store = new SmallStore();
  store.before = { ...store.before, ...before };
  const asked = vi.spyOn(store, 'earlier');
  const desk = await BookDesk.open({
    server: store as unknown as PrivateServer,
    makeEngine: () => Promise.resolve(new SmallEngine()),
    onNewBook: () => undefined,
  });
  setCredential('seat');
  mockBookApi(api);
  renderWithQuery(
    <DeskContext.Provider value={desk}>
      <AddFilesPage />
    </DeskContext.Provider>,
  );
  await screen.findByRole('heading', { name: 'Taken in before' });
  return { asked };
}
const card = (): Promise<HTMLElement> => screen.findByTestId('earlier-portal');

beforeEach(() => window.sessionStorage.clear());
afterEach(() => {
  cleanup();
  forgetHeldFiles();
  vi.restoreAllMocks();
});

describe('the card for the rows of the earlier portal', () => {
  it('says which copy it is, how many rows are read here and what stays', async () => {
    await page(saved);
    const text = await card();
    expect(text).toHaveTextContent('Rows from the earlier portal');
    expect(text).toHaveTextContent(
      /Version 9, saved on Nov 30, 2026, .+\. Version 7 is the one approved there\./,
    );
    expect(text).toHaveTextContent(
      'It holds 62 rows. 50 can be read here, the 5 under Investment details as part of the positions they describe.',
    );
    expect(text).toHaveTextContent('Nothing is deleted there.');
    expect(text).toHaveTextContent('What stays there, 12 rows in all:');
    const stays = within(within(text).getByRole('list')).getAllByRole('listitem');
    expect(stays.map((item) => item.textContent)).toEqual([
      '1 company that only stands for a fund. The fund itself is read.',
      '1 opportunity closed or passed there. A deal added here starts at the first stage.',
      '2 valuations replaced by a later version, or not locked there.',
      '1 cash flow not approved there.',
      'The strategy of 8 positions. The deal type under Investment details is read in its place.',
      'These sheets, which lack what this portal needs or have no place in it yet: Tasks (3 rows), Fund aliases (1 row), Contacts (1 row), Document register (1 row) and Credit terms (1 row).',
    ]);
    expect(within(text).getByRole('link', { name: 'Open the earlier portal' })).toHaveAttribute(
      'href',
      '/secret/team/portal',
    );
  });

  it('hands the rows to the reading of files, where they wait like any file', async () => {
    await page(saved);
    await userEvent.click(within(await card()).getByRole('button', { name: 'Read these rows' }));
    const waiting = await screen.findByRole('list', { name: 'Files to add' });
    expect(within(waiting).getByText(NAME)).toBeInTheDocument();
    expect(await card()).toHaveTextContent(`They wait as ${NAME} under Files to add.`);
    expect(within(await card()).queryByRole('button')).toBeNull();
    await waitFor(() => expect(content()).toBeDefined());
    const bytes = Buffer.from(content() ?? '', 'base64');
    const { sheets } = await readWorkbook(bytes, { inflateRaw: nodeInflateRaw });
    expect(sheets[0]?.name).toBe('Holdings');
    expect(sheets[0]?.rows).toHaveLength(9);
  });

  it('is not there when the earlier portal holds nothing', async () => {
    const { asked } = await page({ tables: { task: [] } });
    await waitFor(() => expect(asked).toHaveBeenCalled());
    // Time for the answer to be drawn.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByTestId('earlier-portal')).toBeNull();
  });

  it('names what it cannot read when there is nothing else, and offers nothing', async () => {
    await page({ version: 2, tables: { task: [['T1'], ['T2']], somethingNew: [['x']] } });
    const text = await card();
    expect(text).toHaveTextContent('It holds 3 rows, and none of them can be read here.');
    expect(text).toHaveTextContent('No version is approved there yet.');
    expect(text).toHaveTextContent('Tasks (2 rows) and somethingNew (1 row).');
    expect(within(text).queryByRole('button')).toBeNull();
  });

  it.each([
    ['submitted', 'Version 9 waits for approval there.'],
    ['returned', 'Version 9 was sent back there for changes.'],
    ['approved', 'Version 9 is the one approved there.'],
  ] as const)('says where a copy stands that is %s', async (phase, words) => {
    await page({ ...saved, phase, savedAt: null, approved: phase === 'approved' ? 9 : 7 });
    expect(await card()).toHaveTextContent(words);
  });

  it('is for people who may add files, and asks for nobody else', async () => {
    // A viewer, a reviewer, and an owner while taking the second look.
    for (const roles of [['auditor'], ['deal_team', 'approver']] as const) {
      const { asked } = await page(saved, { roles: [...roles] });
      expect(asked).not.toHaveBeenCalled();
      expect(screen.queryByTestId('earlier-portal')).toBeNull();
      cleanup();
    }
  });

  it('says that it could not be read, and reads it again when asked', async () => {
    vi.spyOn(SmallStore.prototype, 'earlier').mockRejectedValueOnce(new UnreachableError());
    await page(saved);
    const text = await card();
    expect(text).toHaveTextContent('The private store does not answer.');
    await userEvent.click(within(text).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Read these rows' })).toBeInTheDocument();
  });

  it('leads to what became of them once they were taken in', async () => {
    const id = '00000000-0000-4000-8000-0000000000aa';
    const file = {
      id,
      source: 'book',
      fileName: NAME,
      contentHash: 'a',
      templateSignature: null,
      receivedAt: '2026-12-22T09:00:00.000Z',
      receivedBy: 'Alex Example',
      rowCount: 45,
      status: 'promoted',
      counts: { new: 0, validated: 0, flagged: 0, approved: 0, rejected: 0, promoted: 45 },
      fileFindings: [],
      exceptions: 0,
      rowVersion: 1,
    };
    await page(saved, {
      others: { '/api/v1/intake/files': { items: [file], nextCursor: null } },
    });
    const text = await card();
    expect(text).toHaveTextContent('Version 9 was taken in here on Dec 22, 2026.');
    expect(within(text).getByRole('link', { name: 'See what became of it' })).toHaveAttribute(
      'href',
      `/data/files/${id}`,
    );
    expect(within(text).queryByRole('button', { name: 'Read these rows' })).toBeNull();
    expect(within(text).getByRole('button', { name: 'Read them again' })).toBeInTheDocument();
  });
});
