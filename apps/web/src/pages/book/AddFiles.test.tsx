import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setCredential } from '../../app/session.js';
import type * as Download from '../../lib/download.js';
import { fileNamed, mockBookApi } from '../../test/book-api.js';
import { sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate } from '../../test/router-mock.js';
import { AddFilesPage } from './AddFiles.js';
import { forgetHeldFiles, holdFiles, markTaken, say, useHeldFiles } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { STAND_IN_FILES } from './test-api.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const downloads = vi.hoisted(() => [] as string[]);
vi.mock('../../lib/download.js', async (original) => ({
  ...(await original<typeof Download>()),
  downloadBytes: (name: string) => downloads.push(name),
}));

const waiting = (): Promise<HTMLElement> => screen.findByRole('list', { name: 'Files to add' });
const line = async (name: string): Promise<HTMLElement> => {
  const item = within(await waiting())
    .getByText(name, { selector: '.pb-book-file-name' })
    .closest('li');
  if (item === null) throw new Error(`${name} has a line`);
  return item;
};
/** The one file these tests hold. */
const heldFile = (): HeldFile => {
  const [file] = renderHook(() => useHeldFiles()).result.current;
  if (file === undefined) throw new Error('a file is held');
  return file;
};
const input = (): HTMLInputElement => {
  const found = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (found === null) throw new Error('the page takes files');
  return found;
};

beforeEach(() => {
  setCredential('ops.one');
  downloads.length = 0;
});
afterEach(() => {
  cleanup();
  forgetHeldFiles();
  vi.restoreAllMocks();
  navigate.mockReset();
  window.sessionStorage.clear();
});

describe('Add files', () => {
  it('takes several files at once and says of each what it is and what it needs', async () => {
    mockBookApi();
    renderWithQuery(<AddFilesPage />);
    expect(await screen.findByRole('button', { name: 'Choose files' })).toBeInTheDocument();
    expect(input()).toHaveAttribute('multiple');
    await userEvent.upload(
      input(),
      [
        fileNamed(STAND_IN_FILES.holdings),
        fileNamed(STAND_IN_FILES.tracker),
        fileNamed(STAND_IN_FILES.flows),
        fileNamed(STAND_IN_FILES.charts),
        fileNamed(STAND_IN_FILES.damaged),
        fileNamed('empty.csv', ''),
        fileNamed(STAND_IN_FILES.statement),
        fileNamed(STAND_IN_FILES.letter),
      ],
      { applyAccept: false },
    );

    const holdings = await line(STAND_IN_FILES.holdings);
    await waitFor(() => expect(holdings).toHaveTextContent('1 thing to settle'));
    expect(holdings).toHaveTextContent(
      'Holdings schedule, 42 rows: 38 new, 3 changed, 1 to settle.',
    );
    // What a sheet holds, a date, a currency, a name close to one on record, two new names close
    // to each other and the rows that cannot be read.
    await waitFor(async () =>
      expect(await line(STAND_IN_FILES.tracker)).toHaveTextContent('6 things to settle'),
    );
    await waitFor(async () =>
      expect(await line(STAND_IN_FILES.charts)).toHaveTextContent('No rows read'),
    );
    const damaged = await line(STAND_IN_FILES.damaged);
    await waitFor(() => expect(damaged).toHaveTextContent('Cannot be read'));
    expect(damaged).toHaveTextContent('Open it in Excel, save a new copy and add that.');
    expect(within(damaged).queryByRole('button', { name: /Read again/ })).toBeNull();
    const empty = await line('empty.csv');
    expect(empty).toHaveTextContent('Cannot be read');
    expect(empty).toHaveTextContent(
      'The file is empty. Save it again where it was made, and add that copy.',
    );
    // A PDF has its place among them: it is read, or it says what it needs.
    expect(
      screen.getByText(/^Excel, CSV, PDF, Word and PowerPoint, up to 20 MB each\./),
    ).toBeInTheDocument();
    await waitFor(async () =>
      expect(await line(STAND_IN_FILES.statement)).toHaveTextContent('Ready'),
    );
    expect(await line(STAND_IN_FILES.statement)).toHaveTextContent(
      'Capital account statement: 1 new.',
    );
    // One without a figure is no file to add: it stands among those to keep (KeepFiles.test.tsx).
    const papers = await screen.findByTestId('files-to-keep');
    expect(within(papers).getByText(STAND_IN_FILES.letter)).toBeInTheDocument();
    expect(within(await waiting()).queryByText(STAND_IN_FILES.letter)).toBeNull();
  });

  it('opens a file that was read, and lets one go', async () => {
    mockBookApi();
    renderWithQuery(<AddFilesPage />);
    await screen.findByRole('button', { name: 'Choose files' });
    act(() => holdFiles([fileNamed(STAND_IN_FILES.flows), fileNamed(STAND_IN_FILES.damaged)]));
    const flows = await line(STAND_IN_FILES.flows);
    await userEvent.click(
      await within(flows).findByRole('button', { name: `Check and add, ${STAND_IN_FILES.flows}` }),
    );
    expect(navigate).toHaveBeenCalledWith({
      to: '/data/add/$key',
      params: { key: expect.stringMatching(/^file-\d+$/) as string },
    });
    await userEvent.click(
      within(await line(STAND_IN_FILES.damaged)).getByRole('button', {
        name: `Remove, ${STAND_IN_FILES.damaged}`,
      }),
    );
    expect(within(await waiting()).getAllByRole('listitem')).toHaveLength(1);
    // The person who removed a file with the keyboard is not sent back to the top of the page.
    expect(screen.getByRole('button', { name: 'Choose more files' })).toHaveFocus();
    await userEvent.click(within(flows).getByRole('button', { name: /^Remove/ }));
    expect(screen.queryByRole('list', { name: 'Files to add' })).toBeNull();
  });

  it('says that a file waits here only while one does', async () => {
    mockBookApi();
    renderWithQuery(<AddFilesPage />);
    await screen.findByRole('button', { name: 'Choose files' });
    const note =
      /^A file waits here until you add, keep or remove it\. Closing this tab lets it go/;
    act(() => holdFiles([fileNamed(STAND_IN_FILES.flows)]));
    const flows = await line(STAND_IN_FILES.flows);
    await waitFor(() => expect(flows).toHaveTextContent('2 things to settle'));
    expect(screen.getByText(note)).toBeInTheDocument();
    const { key } = heldFile();
    act(() => markTaken(key, { id: 'taken-1', rows: [] }));
    act(() => holdFiles([fileNamed('empty.csv', '')]));
    expect(await line('empty.csv')).toHaveTextContent('The file is empty.');
    expect(screen.queryByText(note)).toBeNull();
  });

  it('keeps the files, and what was read of them, while the person is on another page', async () => {
    mockBookApi();
    const first = renderWithQuery(<AddFilesPage />);
    await screen.findByRole('button', { name: 'Choose files' });
    act(() => holdFiles([fileNamed(STAND_IN_FILES.holdings)]));
    const item = await line(STAND_IN_FILES.holdings);
    await waitFor(() => expect(item).toHaveTextContent('1 thing to settle'));
    first.unmount();
    renderWithQuery(<AddFilesPage />);
    expect(await line(STAND_IN_FILES.holdings)).toHaveTextContent('1 thing to settle');
  });

  it('takes a file dropped anywhere on the page, so the browser does not open it instead', async () => {
    mockBookApi();
    renderWithQuery(<AddFilesPage />);
    const zone = (await screen.findByRole('button', { name: 'Choose files' })).closest('div');
    const dataTransfer = { types: ['Files'], files: [fileNamed('statement.pdf')], dropEffect: '' };
    const over = fireEvent.dragOver(document.body, { dataTransfer });
    expect(over).toBe(false);
    expect(zone?.closest('[data-over]')).not.toBeNull();
    const dropped = fireEvent.drop(document.body, { dataTransfer });
    expect(dropped).toBe(false);
    expect(await line('statement.pdf')).toBeInTheDocument();
    expect(document.querySelector('[data-over]')).toBeNull();
    // Text dragged over the page is the browser's own business.
    expect(fireEvent.dragOver(document.body, { dataTransfer: { types: ['text/plain'] } })).toBe(
      true,
    );
  });

  it('reads a file again when the portal did not answer', async () => {
    const api = mockBookApi();
    api.once(/\/book\/readings$/, () => ({
      status: 503,
      body: { type: 'about:blank', title: 'Unavailable', status: 503, request_id: 'r' },
    }));
    renderWithQuery(<AddFilesPage />);
    await screen.findByRole('button', { name: 'Choose files' });
    act(() => holdFiles([fileNamed(STAND_IN_FILES.flows)]));
    const flows = await line(STAND_IN_FILES.flows);
    await waitFor(() => expect(flows).toHaveTextContent('Not read yet'));
    expect(flows).toHaveTextContent('Something went wrong while the file was read. Try again.');
    const answer = api.hold(/\/book\/readings$/);
    await userEvent.click(within(flows).getByRole('button', { name: /^Read again/ }));
    // The button stays while the file is read, so that the focus does, and then opens the file.
    const again = within(flows).getByRole('button', { name: /^Read again/ });
    expect(again).toHaveFocus();
    expect(again).toHaveAttribute('aria-disabled', 'true');
    await answer();
    await waitFor(() => expect(flows).toHaveTextContent('2 things to settle'));
    expect(within(flows).getByRole('button', { name: /^Check and add/ })).toHaveFocus();
  });

  it('leads with the first file that has something to add or to settle', async () => {
    mockBookApi();
    renderWithQuery(<AddFilesPage />);
    await screen.findByRole('button', { name: 'Choose files' });
    const names = [STAND_IN_FILES.takenIn, STAND_IN_FILES.values, STAND_IN_FILES.flows];
    act(() => holdFiles(names.map((name) => fileNamed(name))));
    const buttons = await Promise.all(
      names.map(async (name) =>
        within(await line(name)).findByRole('button', { name: /^(?:See the rows|Check and add)/ }),
      ),
    );
    const [onRecord, first, second] = buttons.map((button) => button.className);
    // All of the first file is on record: its button looks as one the page does not lead with.
    expect(onRecord).toBe(second);
    expect(first).not.toBe(second);
  });

  it('leads back to a file that cannot be read with what was said of it, where that is taken back', async () => {
    const api = mockBookApi();
    renderWithQuery(<AddFilesPage />);
    await screen.findByRole('button', { name: 'Choose files' });
    act(() => holdFiles([fileNamed(STAND_IN_FILES.flows)]));
    const flows = await line(STAND_IN_FILES.flows);
    await within(flows).findByRole('button', { name: /^Check and add/ });
    api.once(/\/book\/readings$/, () => ({
      status: 422,
      body: {
        type: 'about:blank',
        title: 'Not accepted',
        status: 422,
        detail: 'A choice names a sheet the file does not have.',
        request_id: 'r',
      },
    }));
    const { key } = heldFile();
    act(() => say(key, () => ({ sheets: [{ sheet: 'gone', use: false }] })));
    await waitFor(() => expect(flows).toHaveTextContent('Cannot be read'), { timeout: 3000 });
    await userEvent.click(within(flows).getByRole('button', { name: /^See what was read/ }));
    expect(navigate).toHaveBeenCalledWith({ to: '/data/add/$key', params: { key } });
  });

  it('says that a file was taken in before, with a link to it, and lists those taken in, newest first', async () => {
    mockBookApi();
    renderWithQuery(<AddFilesPage />);
    const table = await screen.findByRole('table', { name: 'Taken in before' });
    const [, row] = within(table).getAllByRole('row');
    expect(row).toHaveTextContent('Dec 21, 2026');
    expect(row).toHaveTextContent('Operations One');
    // The list's counts do not tell a row added from one on record already, so it claims no number.
    expect(row).toHaveTextContent('Added');
    // On a phone the first two columns are in sight: what became of a file stands beside its name.
    const columns = within(table).getAllByRole('columnheader');
    expect(columns.slice(0, 2).map((column) => column.textContent)).toEqual(['File', 'State']);
    const link = within(table).getByRole('link', { name: STAND_IN_FILES.takenIn });
    expect(link).toHaveAttribute('href', expect.stringMatching(/^\/data\/files\/[0-9a-f-]{36}$/));
    act(() => holdFiles([fileNamed(STAND_IN_FILES.takenIn)]));
    const item = await line(STAND_IN_FILES.takenIn);
    await waitFor(() => expect(item).toHaveTextContent('Already taken in'));
    expect(item).toHaveTextContent('all of them are on record already');
    expect(within(item).getByRole('link', { name: 'See what became of it' })).toHaveAttribute(
      'href',
      link.getAttribute('href'),
    );
  });

  it('offers the workbook to fill in and the page for an AI, until a file is on the page', async () => {
    mockBookApi();
    renderWithQuery(<AddFilesPage />);
    const offer = await screen.findByTestId('not-in-a-file');
    expect(offer).toHaveTextContent(
      'The blank workbook has a sheet for each kind of record. Fill it in by hand',
    );
    for (const [button, file] of [
      ['Download the blank workbook', 'Portfolio Beach entry workbook.xlsx'],
      ['Download the AI instructions', 'Instructions for your AI.md'],
    ] as const) {
      await userEvent.click(within(offer).getByRole('button', { name: button }));
      await waitFor(() =>
        expect(screen.getByTestId('entry-status')).toHaveTextContent(`Download started: ${file}.`),
      );
    }
    expect(downloads).toEqual([
      'Portfolio Beach entry workbook.xlsx',
      'Instructions for your AI.md',
    ]);
    act(() => holdFiles([fileNamed(STAND_IN_FILES.holdings)]));
    await waitFor(() => expect(screen.queryByTestId('not-in-a-file')).toBeNull());
  });

  it('says so when no file was taken in, and asks for nothing more', async () => {
    mockBookApi({ empty: true });
    renderWithQuery(<AddFilesPage />);
    expect(await screen.findByText(/No file has been taken in yet/)).toBeInTheDocument();
    expect(sentPosts()).toEqual([]);
  });

  it('shows someone who only checks the files taken in, and no way to add one', async () => {
    mockBookApi({ roles: ['auditor'] });
    renderWithQuery(<AddFilesPage />);
    const table = await screen.findByRole('table', { name: 'Taken in before' });
    expect(screen.queryByRole('button', { name: /Choose/ })).toBeNull();
    expect(screen.getByText(/Files are added by operations/)).toBeInTheDocument();
    // What was added to the book, and from where, is theirs to check.
    expect(within(table).getByRole('link', { name: STAND_IN_FILES.takenIn })).toBeInTheDocument();
  });

  it('tells a role that sees none of it who does, and asks the API for nothing it would refuse', async () => {
    mockBookApi({ roles: ['viewer'] });
    renderWithQuery(<AddFilesPage />);
    expect(await screen.findByText(/Files are added by operations/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Taken in before' })).toBeNull();
    expect(sentRequests().filter(([path]) => path.includes('/intake/'))).toEqual([]);
  });
});
