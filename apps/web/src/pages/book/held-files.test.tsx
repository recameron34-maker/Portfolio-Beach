import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '../../api/client.js';
import { clearCredential, setCredential } from '../../app/session.js';
import { bytesOf } from '../../lib/file-bytes.js';
import { LARGEST_FILE_BYTES } from '../../lib/file-size.js';
import { fileNamed, mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { readingSentence } from './book.js';
import { sayFact, sayName } from './choices.js';
import {
  bodyOf,
  failTaking,
  forgetHeldFiles,
  holdFiles,
  letGo,
  markTaken,
  originalOf,
  say,
  sayChecked,
  startAgain,
  startTaking,
  useHeldFiles,
  useReading,
  whyNotRead,
} from './held-files.js';
import type { HeldFile } from './held-files.js';
import { STAND_IN_FILES } from './test-api.js';

/** What the hook last gave, kept where a test can look at it. */
const held: { files: readonly HeldFile[] } = { files: [] };

function Line({ file }: { file: HeldFile }): ReactNode {
  const { reading, settled, problem } = useReading(file);
  return (
    <li aria-label={file.name} data-settled={settled}>
      {file.status} | {reading === null ? 'nothing yet' : readingSentence(reading)} |{' '}
      {problem?.words ?? file.problem ?? 'no problem'}
    </li>
  );
}
function Probe(): ReactNode {
  const files = useHeldFiles();
  useEffect(() => {
    held.files = files;
  }, [files]);
  return (
    <ul>
      {files.map((file) => (
        <Line key={file.key} file={file} />
      ))}
    </ul>
  );
}

let client: QueryClient;
let api: BookApi;
const show = (): ReturnType<typeof render> =>
  render(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );
const line = (name: string): Promise<HTMLElement> => screen.findByRole('listitem', { name });
const readings = (): unknown[] =>
  sentPosts()
    .filter(([path]) => path.endsWith('/book/readings'))
    .map(([, body]) => body);
const drop = (...added: File[]): void => act(() => holdFiles(added));

beforeEach(() => {
  client = new QueryClient();
  setCredential('ops.one');
  api = mockBookApi();
});
afterEach(() => {
  cleanup();
  forgetHeldFiles();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('files held in the page', () => {
  it('reads every file that is added, each on its own line', async () => {
    show();
    drop(fileNamed(STAND_IN_FILES.holdings), fileNamed(STAND_IN_FILES.damaged));
    await waitFor(async () =>
      expect(await line(STAND_IN_FILES.holdings)).toHaveTextContent(
        'Holdings schedule, 42 rows: 38 new, 3 changed, 1 to settle.',
      ),
    );
    await waitFor(async () =>
      expect(await line(STAND_IN_FILES.damaged)).toHaveTextContent(
        'This workbook cannot be opened: the file is damaged.',
      ),
    );
  });

  it('reads a PDF as it reads a workbook', async () => {
    show();
    drop(fileNamed(STAND_IN_FILES.statement));
    await waitFor(async () =>
      expect(await line(STAND_IN_FILES.statement)).toHaveTextContent(
        'held | Capital account statement: 1 new. | no problem',
      ),
    );
  });

  it('does not send an empty file, one over the limit or the same file again', async () => {
    show();
    const sized = (name: string, size: number): File => {
      const file = fileNamed(name);
      Object.defineProperty(file, 'size', { value: size });
      return file;
    };
    drop(
      fileNamed('empty.csv', ''),
      sized('large.xlsx', LARGEST_FILE_BYTES + 1),
      sized('report.PDF', 25_000_000),
      sized('ledger.csv', 25_000_000),
    );
    expect(await line('empty.csv')).toHaveTextContent('refused | nothing yet | The file is empty.');
    // A byte over never reads as the limit itself.
    expect(await line('large.xlsx')).toHaveTextContent(
      'This file is 20.1 MB; the limit is 20 MB. Save the sheets you need as a workbook of their own, and add that.',
    );
    expect(await line('report.PDF')).toHaveTextContent(
      'This file is 23.9 MB; the limit is 20 MB. Print the pages you need to a PDF of their own, and add that.',
    );
    expect(await line('ledger.csv')).toHaveTextContent(
      'the limit is 20 MB. Split it into smaller files, and add those.',
    );
    drop(fileNamed(STAND_IN_FILES.holdings, 'same'));
    await waitFor(() => expect(readings()).toHaveLength(1));
    drop(fileNamed('a copy.xlsx', 'same'));
    await waitFor(async () =>
      expect(await line('a copy.xlsx')).toHaveTextContent(
        `It is the same file as ${STAND_IN_FILES.holdings}, which is on this page already.`,
      ),
    );
    expect(readings()).toHaveLength(1);
  });

  it('sends a name of any length, cut in its middle so that it still says what the file is', async () => {
    show();
    const long = `${'Schedule of holdings '.repeat(12)}Q3.xlsx`;
    drop(fileNamed(long));
    await waitFor(() => expect(readings()).toHaveLength(1));
    const { fileName } = readings()[0] as { fileName: string };
    expect(fileName.length).toBeLessThanOrEqual(200);
    expect(fileName).toMatch(/^Schedule of holdings .*Q3\.xlsx$/);
    expect(held.files[0]?.name).toBe(long);
  });

  it('leaves out of a name what nobody sees, which would have the file refused when it is kept', async () => {
    show();
    // What an archive packed on another system makes of a dash.
    drop(fileNamed('Trial Cedar Holdings \u0096 board deck.pdf'));
    await waitFor(() => expect(readings()).toHaveLength(1));
    expect(readings()).toMatchObject([{ fileName: 'Trial Cedar Holdings  board deck.pdf' }]);
  });

  it('says why a file is refused in the words of what is wrong with it', async () => {
    api.once(/\/book\/readings$/, () => ({
      status: 400,
      body: {
        type: 'about:blank',
        title: 'Bad request',
        status: 400,
        detail: 'Invalid file',
        request_id: 'r',
        errors: [{ path: 'contentBase64', message: 'The file did not arrive whole' }],
      },
    }));
    show();
    drop(fileNamed(STAND_IN_FILES.flows));
    await waitFor(async () =>
      expect(await line(STAND_IN_FILES.flows)).toHaveTextContent('The file did not arrive whole.'),
    );
  });

  it('takes answers given in a row as one, and says the reading is not current until it is', async () => {
    show();
    drop(fileNamed(STAND_IN_FILES.tracker));
    const item = await line(STAND_IN_FILES.tracker);
    await waitFor(() => expect(item).toHaveAttribute('data-settled', 'true'));
    const sheet = held.files[0]?.reading?.sheets.find((one) => one.name === 'Commitments');
    if (sheet === undefined) throw new Error('no such sheet');
    const key = held.files[0]?.key ?? '';
    act(() => say(key, (choices) => sayFact(choices, sheet, 'asOf', '2026-09-30')));
    act(() => say(key, (choices) => sayFact(choices, sheet, 'currency', 'USD')));
    expect(item).toHaveAttribute('data-settled', 'false');
    await waitFor(() => expect(item).toHaveAttribute('data-settled', 'true'));
    expect(readings()).toHaveLength(2);
    expect(readings()[1]).toMatchObject({
      choices: {
        sheets: [
          { sheet: 'Commitments', use: true, fixed: { asOf: '2026-09-30', currency: 'USD' } },
        ],
      },
    });
    // What was asked keeps its place once it is answered.
    expect(held.files[0]?.asked.map((one) => one.key).slice(0, 2)).toEqual([
      'need|Commitments|asOf',
      'need|Commitments|currency',
    ]);
    expect(held.files[0]?.reading?.sheets.flatMap((one) => one.needs)).toEqual([]);
  });

  it('never lets a slow answer replace a newer one', async () => {
    let answerFirst: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      answerFirst = resolve;
    });
    const old = api.answer('POST', '/api/v1/book/readings', {
      fileName: STAND_IN_FILES.holdings,
      contentBase64: 'AAAA',
    });
    api.once(/book\/readings/, async () => {
      await slow;
      return old ?? { status: 500, body: {} };
    });
    show();
    drop(fileNamed(STAND_IN_FILES.holdings));
    await waitFor(() => expect(readings()).toHaveLength(1));
    const key = held.files[0]?.key ?? '';
    act(() => say(key, (choices) => sayName(choices, 'fund', 'Example Growth Prtnrs III', null)));
    const item = await line(STAND_IN_FILES.holdings);
    await waitFor(() => expect(item).toHaveTextContent('39 new, 3 changed.'));
    await act(async () => {
      answerFirst();
      await slow;
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(item).toHaveTextContent('39 new, 3 changed.');
    expect(held.files[0]?.reading?.counts.problem).toBe(0);
  });

  it('keeps the files while another page is open, and reads one again when the book changes', async () => {
    const first = show();
    drop(fileNamed(STAND_IN_FILES.holdings));
    const item = await line(STAND_IN_FILES.holdings);
    await waitFor(() => expect(item).toHaveAttribute('data-settled', 'true'));
    first.unmount();
    show();
    expect(await line(STAND_IN_FILES.holdings)).toHaveTextContent(
      '38 new, 3 changed, 1 to settle.',
    );
    expect(readings()).toHaveLength(1);
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(readings()).toHaveLength(2));
  });

  it('says at once that nothing answers, and reads the file by itself when the connection is back', async () => {
    api.connect(false);
    onlineManager.setOnline(false);
    show();
    drop(fileNamed(STAND_IN_FILES.holdings));
    const item = await line(STAND_IN_FILES.holdings);
    await waitFor(() =>
      expect(item).toHaveTextContent(
        'The portal did not answer. Check your connection, then try again.',
      ),
    );
    api.connect(true);
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(item).toHaveTextContent('38 new, 3 changed, 1 to settle.'));
  });

  it('is not read again while it is taken in, and is once that has failed', async () => {
    show();
    drop(fileNamed(STAND_IN_FILES.holdings));
    const item = await line(STAND_IN_FILES.holdings);
    await waitFor(() => expect(item).toHaveAttribute('data-settled', 'true'));
    const key = held.files[0]?.key ?? '';
    act(() => startTaking(key, 'add'));
    await act(() => client.invalidateQueries());
    expect(readings()).toHaveLength(1);
    expect(item).toHaveTextContent('38 new, 3 changed, 1 to settle.');
    act(() => failTaking(key, 'Nothing was added.'));
    await waitFor(() => expect(readings()).toHaveLength(2));
    // What went wrong is said until the person does something about it.
    expect(held.files[0]?.notTaken).toBe('Nothing was added.');
    act(() => say(key, (choices) => choices));
    expect(held.files[0]?.notTaken).toBeNull();
  });

  it("shows a person's files to that person only", async () => {
    const first = show();
    drop(fileNamed('statement.pdf'));
    await line('statement.pdf');
    first.unmount();
    setCredential('deal.one');
    const second = show();
    expect(screen.queryAllByRole('listitem')).toEqual([]);
    second.unmount();
    setCredential('ops.one');
    show();
    expect(await line('statement.pdf')).toBeInTheDocument();
  });

  it('lets the content go when a file is removed or taken in, and stores nothing in the browser', async () => {
    show();
    drop(fileNamed(STAND_IN_FILES.holdings), fileNamed(STAND_IN_FILES.flows));
    await waitFor(() => expect(held.files.map((file) => file.status)).toEqual(['held', 'held']));
    const [one, two] = held.files;
    if (one === undefined || two === undefined) throw new Error('two files are held');
    expect(bodyOf(one, {})?.contentBase64).toBe(btoa(`the content of ${STAND_IN_FILES.holdings}`));
    act(() => letGo(one.key));
    act(() => markTaken(two.key, { id: 'x', rows: [] }));
    expect([bodyOf(one, {}), bodyOf(two, {})]).toEqual([null, null]);
    expect(held.files.map((file) => [file.name, file.status, file.reading])).toEqual([
      [STAND_IN_FILES.flows, 'taken', null],
    ]);
    expect(Object.keys(window.sessionStorage)).toEqual(['pb.credential']);
    expect(Object.keys(window.localStorage)).toEqual([]);
  });

  it('gives a file back as it was chosen while it is held, to be looked at', async () => {
    show();
    drop(fileNamed(STAND_IN_FILES.statement, 'the words of the paper'));
    await waitFor(() => expect(held.files.map((file) => file.status)).toEqual(['held']));
    const [file] = held.files;
    if (file === undefined) throw new Error('no file is held');
    const words = new TextDecoder().decode(await bytesOf(await originalOf(file)));
    expect(words).toBe('the words of the paper');
    act(() => letGo(file.key));
    await expect(originalOf(file)).rejects.toThrow('This file is no longer on the page.');
  });

  it('asks before the tab is closed with a file in it, and only then', async () => {
    /** Whether the browser asks before it closes the tab or loads it again. */
    const asks = (): boolean =>
      !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    show();
    expect(asks()).toBe(false);
    drop(fileNamed(STAND_IN_FILES.holdings));
    await line(STAND_IN_FILES.holdings);
    await waitFor(() => expect(asks()).toBe(true));
    // Whoever has signed out leaves without being asked.
    clearCredential();
    expect(asks()).toBe(false);
    setCredential('ops.one');
    expect(asks()).toBe(true);
    act(() => letGo(held.files[0]?.key ?? ''));
    expect(asks()).toBe(false);
  });

  it('keeps a file that was taken in with rows left to settle, so they can be settled and added', async () => {
    show();
    drop(fileNamed(STAND_IN_FILES.holdings));
    await waitFor(() => expect(held.files[0]?.reading?.rows).toHaveLength(42));
    const file = held.files[0];
    if (file === undefined) throw new Error('a file is held');
    const rows = (file.reading?.rows ?? []).map((row) => ({
      ...row,
      status: row.effect === 'problem' ? ('flagged' as const) : ('promoted' as const),
    }));
    act(() => markTaken(file.key, { id: 'x', rows }));
    expect(held.files[0]).toMatchObject({
      status: 'held',
      taken: { fileId: 'x', words: '41 added, 1 to settle' },
    });
    expect(bodyOf(file, {})).not.toBeNull();
    expect(held.files[0]?.asked).toHaveLength(1);
  });
});

describe('what was checked of a file', () => {
  it('stays with it, and goes when the answers are taken back or the papers are added', async () => {
    show();
    drop(fileNamed(STAND_IN_FILES.bundle));
    await waitFor(() => expect(held.files[0]?.reading?.rows).toHaveLength(2));
    const { key = '', reading } = held.files[0] ?? {};
    const before = readings().length;
    act(() => sayChecked(key, ['the first paper, as it was seen']));
    expect(held.files[0]?.checked).toEqual(['the first paper, as it was seen']);
    // A tick says nothing of how the file is read, so it is not read again for it.
    expect(readings()).toHaveLength(before);
    act(() => startAgain(key));
    expect(held.files[0]?.checked).toEqual([]);
    act(() => sayChecked(key, ['the first paper, as it was seen']));
    const rows = (reading?.rows ?? []).map((row, at) => ({
      ...row,
      status: at === 0 ? ('promoted' as const) : ('flagged' as const),
    }));
    act(() => markTaken(key, { id: 'x', rows }));
    expect(held.files[0]?.checked).toEqual([]);
  });
});

describe('why a file was not read', () => {
  const refused = (status: number, detail: string): ApiError =>
    new ApiError({ type: 'about:blank', title: 'Not now', status, detail, request_id: 'r' });

  it('offers to ask again when the file is not to blame', () => {
    expect(whyNotRead(new TypeError('Failed to fetch'))).toEqual({
      words: 'The portal did not answer. Check your connection, then try again.',
      help: 'again',
    });
    expect(whyNotRead(refused(401, 'expired'))).toEqual({
      words: 'Your session is no longer valid. Sign in again.',
      help: 'again',
    });
    expect(whyNotRead(refused(429, 'Too many requests. Wait a minute.'))).toEqual({
      words: 'Too many requests. Wait a minute.',
      help: 'again',
    });
    expect(whyNotRead(refused(503, 'pool exhausted'))).toEqual({
      words: 'Something went wrong while the file was read. Try again.',
      help: 'again',
    });
  });

  it('offers to take the answers back when they or the file are what was refused', () => {
    expect(whyNotRead(refused(422, 'The file is damaged.'))).toEqual({
      words: 'The file is damaged.',
      help: 'over',
    });
    expect(whyNotRead(refused(403, 'no')).help).toBeNull();
    expect(whyNotRead(refused(413, 'too large'), 'book.xlsx').help).toBeNull();
  });
});
