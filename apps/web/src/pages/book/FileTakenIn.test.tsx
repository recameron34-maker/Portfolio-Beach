import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookFile, BookLink, BookRow } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { arriveWith } from './arrival.js';
import { FileTakenInPage } from './FileTakenIn.js';
import { STAND_IN_FILES } from './test-api.js';

const at = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  return { ...routerMock(), useParams: () => ({ id: at.id }) };
});

let api: BookApi;

type Roles = Parameters<BookApi['signIn']>[0];

/** Operations takes a file in and leaves its rows waiting; then someone opens its page. */
async function open(
  name: string,
  { as = ['operations'], first }: { as?: Roles; first?: (file: BookFile) => void } = {},
): Promise<BookFile> {
  api.signIn(['operations']);
  const body = { fileName: name, contentBase64: 'AAAA' };
  const file = api.answer('POST', '/api/v1/book/files', body)?.body as BookFile;
  first?.(file);
  api.signIn(as);
  at.id = file.id;
  renderWithQuery(<FileTakenInPage />);
  await screen.findByTestId('rows');
  return file;
}
const approveAll = (file: BookFile): void => {
  api.answer('POST', `/api/v1/book/files/${file.id}/commands`, { command: 'approve' });
};
const commands = (): unknown[] =>
  sentPosts()
    .filter(([path]) => path.endsWith('/commands'))
    .map(([, body]) => body);
const buttons = (): string[] =>
  within(screen.getByTestId('file-commands'))
    .getAllByRole('button')
    .map((button) => button.textContent ?? '');

beforeEach(() => {
  setCredential('ops.one');
  api = mockBookApi();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  Reflect.deleteProperty(navigator, 'pdfViewerEnabled');
});

describe('A file taken in', () => {
  it('says what became of its rows, and offers what this person can do with those that wait', async () => {
    await open(STAND_IN_FILES.holdings);
    expect(
      screen.getByText(/^Holdings schedule, 42 rows: 41 waiting, 1 to settle\. Taken in /),
    ).toBeInTheDocument();
    expect(buttons()).toEqual(['Add 41 rows', 'Turn down 42 rows']);
    await userEvent.click(screen.getByRole('button', { name: 'Add 41 rows' }));
    expect(await screen.findByText('41 rows added to the book.')).toBeInTheDocument();
    expect(commands()).toEqual([{ command: 'approve' }]);
    expect(buttons()).toEqual(['Turn down 1 row']);
    expect(screen.getByTestId('left-to-settle')).toHaveTextContent(
      '1 row is left to settle. Add the file again, answer what it asks, and it is added.',
    );
  });

  it('opens with what was just done, and reads it out', async () => {
    const body = { fileName: STAND_IN_FILES.holdings, contentBase64: 'AAAA' };
    const file = api.answer('POST', '/api/v1/book/files', body)?.body as BookFile;
    approveAll(file);
    at.id = file.id;
    arriveWith({ fileId: file.id, tone: 'good', words: '41 rows added to the book.' });
    renderWithQuery(<FileTakenInPage />);
    const status = await screen.findByText('41 rows added to the book.');
    expect(status.closest('[role="status"]')).toHaveFocus();
    // Said once: a later visit does not repeat it.
    cleanup();
    renderWithQuery(<FileTakenInPage />);
    await screen.findByTestId('rows');
    expect(screen.queryByText('41 rows added to the book.')).toBeNull();
  });

  it('shows a paper by its figures and the words they stand in', async () => {
    await open(STAND_IN_FILES.statement);
    expect(
      screen.getByText(/^Capital account statement: 1 waiting\. Taken in /),
    ).toBeInTheDocument();
    const says = screen.getByTestId('rows');
    expect(within(says).getByRole('heading', { name: 'What it says' })).toBeInTheDocument();
    expect(within(says).getByRole('row', { name: /^Closing balance/ })).toHaveTextContent(
      '$20,050,000Ending capital account balance $20,050,000',
    );
    expect(buttons()).toEqual(['Add 1 row', 'Turn down 1 row']);
    expect(screen.getByTestId('left-out')).toHaveTextContent('Other figures');
  });

  it('says what a record is that no value of the row names', async () => {
    const name = 'Trial Fund II for Sample Program';
    const commitment: BookLink = {
      party: 'commitment',
      name,
      state: 'found',
      recordId: 'a1a1a1a1-0000-4000-8000-000000000001',
      recordName: name,
      candidates: [],
    };
    await open(STAND_IN_FILES.statement, {
      first: (file) =>
        api.once(new RegExp(`/api/v1/book/files/${file.id}$`), () => ({
          status: 200,
          body: {
            ...file,
            rows: file.rows.map((row) => ({ ...row, links: [...row.links, commitment] })),
          },
        })),
    });
    expect(screen.getByRole('list', { name: 'Other records it is about' })).toHaveTextContent(
      `Its commitment: ${name} On record`,
    );
  });

  it('opens the paper its figures were read from, and leads to it among the documents', async () => {
    const { documentId } = await open(STAND_IN_FILES.statement);
    expect(documentId).toBeDefined();
    expect(screen.getByRole('link', { name: 'Kept among the documents' })).toHaveAttribute(
      'href',
      `/documents/${documentId}`,
    );
    const location = { replace: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue({ document: { body: {} }, location } as never);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:paper');
    api.once(new RegExp(`/api/v1/documents/${documentId}/file$`), () => ({
      status: 200,
      body: 'the paper',
    }));
    await userEvent.click(screen.getByRole('button', { name: 'Open the file' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalledWith('blob:paper'));
  });

  it('shows the paper beside its figures, and asks for it once it is to be seen', async () => {
    const asked = (id: string | undefined): number =>
      vi
        .mocked(fetch)
        .mock.calls.filter(
          ([url]) => typeof url === 'string' && url.endsWith(`/documents/${id}/file`),
        ).length;
    Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true, configurable: true });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:paper');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    api.once(/\/api\/v1\/documents\/[^/]+\/file$/, () => ({ status: 200, body: 'the paper' }));
    const { documentId } = await open(STAND_IN_FILES.statement);
    const paper = screen.getByTestId('paper');
    await waitFor(() => expect(paper.querySelector('iframe')).not.toBeNull());
    expect(asked(documentId)).toBe(1);
    await userEvent.click(
      within(screen.getByTestId('rows')).getAllByRole('button', { name: /^Page 2/ })[0]!,
    );
    expect(paper.querySelector('iframe')).toHaveAttribute(
      'src',
      'blob:paper#page=2&view=FitH&navpanes=0',
    );
    // Turning a page is not another reading of it.
    expect(asked(documentId)).toBe(1);
    await userEvent.click(within(paper).getByRole('button', { name: 'Hide the paper' }));
    expect(paper.querySelector('iframe')).toBeNull();
    api.once(/\/api\/v1\/documents\/[^/]+\/file$/, () => ({ status: 200, body: 'the paper' }));
    await userEvent.click(within(paper).getByRole('button', { name: 'Show the paper' }));
    await waitFor(() => expect(paper.querySelector('iframe')).not.toBeNull());
    expect(asked(documentId)).toBe(2);
  });

  it('has no paper to open for a workbook, which is not kept as one', async () => {
    await open(STAND_IN_FILES.holdings);
    expect(screen.queryByRole('button', { name: 'Open the file' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Kept among the documents' })).toBeNull();
  });

  it('turns rows down only with a reason', async () => {
    const file = await open(STAND_IN_FILES.holdings, { first: approveAll });
    const flagged = file.rows.filter((row) => row.status === 'flagged').map((row) => row.id);
    expect(flagged).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Turn down 1 row' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Turn down 1 row' });
    await userEvent.click(confirm);
    expect(commands()).toEqual([]);
    await userEvent.type(within(dialog).getByRole('textbox'), 'The fund was named by mistake');
    await userEvent.click(confirm);
    expect(await screen.findByText('1 row turned down.')).toBeInTheDocument();
    expect(commands()).toEqual([
      { command: 'reject', rowIds: flagged, reason: 'The fund was named by mistake' },
    ]);
    // Nothing is left to do: the buttons go, and what was done has the focus.
    await waitFor(() => expect(screen.queryByTestId('file-commands')).toBeNull());
    expect(screen.getByText('1 row turned down.').closest('[role="status"]')).toHaveFocus();
  });

  it('leaves a change of a locked value for an approver and says which role that is', async () => {
    await open(STAND_IN_FILES.values);
    expect(buttons()).toEqual(['Add 2 rows', 'Turn down 3 rows']);
    expect(screen.getByTestId('for-approver')).toHaveTextContent(
      '1 row changes a value that is locked. It is added by the approver role, with a reason.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add 2 rows' }));
    await screen.findByText('2 rows added to the book.');
    expect(commands()).toEqual([{ command: 'approve' }]);
    expect(screen.getByTestId('for-approver')).toBeInTheDocument();
  });

  it('asks for the reason when the refusal is the first to say that a value is locked', async () => {
    const file = await open(STAND_IN_FILES.holdings, { as: ['approver', 'deal_team'] });
    api.once(/\/commands$/, () => ({
      status: 422,
      body: {
        type: 'about:blank',
        title: 'Not accepted',
        status: 422,
        detail: 'Row 5 of Holdings changes a value that is locked.',
        request_id: 'test',
        errors: [{ path: 'reason', message: 'Say why the locked value changes.' }],
      },
    }));
    await userEvent.click(screen.getByRole('button', { name: 'Add 41 rows' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('A value that is locked would change.');
    await userEvent.type(within(dialog).getByRole('textbox'), 'The audited statement arrived');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 41 rows' }));
    expect(await screen.findByText('41 rows added to the book.')).toBeInTheDocument();
    expect(commands()).toEqual([
      { command: 'approve' },
      { command: 'approve', reason: 'The audited statement arrived' },
    ]);
    expect(file.rows).toHaveLength(42);
  });

  it('says so when nothing was added, since what waits is for someone else', async () => {
    const file = await open(STAND_IN_FILES.holdings);
    api.once(/\/commands$/, () => ({ status: 200, body: file }));
    await userEvent.click(screen.getByRole('button', { name: 'Add 41 rows' }));
    expect(
      await screen.findByText('Nothing was added: what still waits here is added by someone else.'),
    ).toBeInTheDocument();
  });

  it('asks an approver for the reason a locked value changes', async () => {
    await open(STAND_IN_FILES.values, { as: ['approver', 'deal_team'] });
    await userEvent.click(screen.getByRole('button', { name: 'Add 3 rows' }));
    const dialog = await screen.findByRole('dialog');
    // Nobody gives a reason for a change they have not seen.
    expect(dialog).toHaveTextContent(
      '1 row changes a value that is locked. Sample Dune Logistics in Example Shore Income Fund, Jun 30, 2026: value $7,400,000, was $7,250,000. Your reason is kept with the change.',
    );
    await userEvent.type(within(dialog).getByRole('textbox'), 'The audited statement arrived');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 3 rows' }));
    expect(await screen.findByText('3 rows added to the book.')).toBeInTheDocument();
    expect(commands()).toEqual([{ command: 'approve', reason: 'The audited statement arrived' }]);
  });

  it('shows an approver the rows that change what is on record, among all that wait', async () => {
    const file = await open(STAND_IN_FILES.holdings, { as: ['approver', 'deal_team'] });
    const rows = within(screen.getByTestId('rows'));
    await userEvent.click(rows.getByRole('button', { name: 'Changed 3' }));
    const names = rows.getAllByRole('button', { name: / in / }).map((name) => name.textContent);
    expect(names).toEqual(
      file.rows.filter((row) => row.effect === 'changed').map((row) => row.title),
    );
  });

  it('adds one row from its panel, and says a refusal beside its button', async () => {
    const file = await open(STAND_IN_FILES.holdings);
    const [first] = file.rows;
    if (first === undefined) throw new Error('the file has rows');
    await userEvent.click(screen.getByRole('button', { name: first.title }));
    const panel = await screen.findByRole('dialog');
    api.once(/\/commands$/, () => ({
      status: 409,
      body: {
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        detail: 'This row no longer matches the record.',
        request_id: 'test',
      },
    }));
    await userEvent.click(within(panel).getByRole('button', { name: 'Add this row' }));
    expect(
      await within(panel).findByText(/This row no longer matches the record\./),
    ).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('button', { name: 'Add this row' }));
    expect(await screen.findByText('1 row added to the book.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(commands().at(-1)).toEqual({ command: 'approve', rowIds: [first.id] });
  });

  /** Opens one row of a file and adds it over a slow connection. */
  async function addSlowly(): Promise<{
    first: BookRow;
    second: BookRow;
    answer: () => Promise<void>;
  }> {
    const { rows } = await open(STAND_IN_FILES.holdings);
    const [first, second] = rows;
    if (first === undefined || second === undefined) throw new Error('the file has rows');
    await userEvent.click(screen.getByRole('button', { name: first.title }));
    const answer = api.hold(/\/commands$/);
    await userEvent.click(await screen.findByRole('button', { name: 'Add this row' }));
    return { first, second, answer };
  }
  const refuse = (detail: string): void =>
    api.once(/\/commands$/, () => ({
      status: 409,
      body: { type: 'about:blank', title: 'Conflict', status: 409, detail, request_id: 'test' },
    }));
  const status = (): HTMLElement => screen.getByTestId('book-file-status');

  it('says on the page that a row was not added when its panel was closed meanwhile', async () => {
    refuse('This row no longer matches the record.');
    const { first, answer } = await addSlowly();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await act(answer);
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        `${first.title}: nothing was added. Not allowed from the current state. This row no longer matches the record.`,
      ),
    );
  });

  it('leaves the panel on the next row when the one before is added, and counts each once', async () => {
    const { second, answer } = await addSlowly();
    const panel = screen.getByRole('dialog');
    await userEvent.click(within(panel).getByRole('button', { name: 'Next row' }));
    expect(within(panel).getByRole('heading', { name: second.title })).toBeInTheDocument();
    // The second is added first: the answer about the first holds both.
    await userEvent.click(within(panel).getByRole('button', { name: 'Add this row' }));
    await waitFor(() => expect(status()).toHaveTextContent('1 row added to the book.'));
    await userEvent.click(screen.getByRole('button', { name: second.title, hidden: true }));
    await act(answer);
    await waitFor(() => expect(status()).toHaveTextContent('1 row added to the book.'));
    expect(status()).not.toHaveTextContent('2 rows');
    expect(
      within(screen.getByRole('dialog')).getByRole('heading', { name: second.title }),
    ).toBeInTheDocument();
  });

  it('says what came of a command the next time the file is opened, when the page was left', async () => {
    await open(STAND_IN_FILES.holdings);
    refuse('A row no longer matches the record.');
    const answer = api.hold(/\/commands$/);
    await userEvent.click(screen.getByRole('button', { name: 'Add 41 rows' }));
    cleanup();
    await act(answer);
    renderWithQuery(<FileTakenInPage />);
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'Nothing was added. Not allowed from the current state. A row no longer matches the record.',
      ),
    );
  });

  it('says what was added when only the answer was lost, and that it is not known when nobody can tell', async () => {
    await open(STAND_IN_FILES.holdings);
    api.lose(/\/commands$/);
    await userEvent.click(screen.getByRole('button', { name: 'Add 41 rows' }));
    await waitFor(() => expect(status()).toHaveTextContent('41 rows added to the book.'));
    api.connect(false);
    await userEvent.click(screen.getByRole('button', { name: 'Turn down 1 row' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'The fund was named by mistake');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Turn down 1 row' }));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'No answer came back, so it is not known whether that was done.',
      ),
    );
    expect(screen.getByTestId('rows')).toBeInTheDocument();
  });

  it('leads on from what was left to settle to the file as it was taken in later', async () => {
    const file = await open(STAND_IN_FILES.holdings, { first: approveAll });
    expect(screen.getByTestId('left-to-settle')).toHaveTextContent('Add the file again');
    cleanup();
    const later = api.answer('POST', '/api/v1/book/files', {
      fileName: STAND_IN_FILES.holdings,
      contentBase64: 'AAAA',
      choices: { names: [{ party: 'fund', name: 'Example Growth Prtnrs III', recordId: null }] },
    })?.body as BookFile;
    renderWithQuery(<FileTakenInPage />);
    const left = await screen.findByTestId('left-to-settle');
    await waitFor(() => expect(left).toHaveTextContent('A file of this name was taken in later.'));
    expect(left).not.toHaveTextContent('Add the file again');
    expect(within(left).getByRole('link', { name: 'Open the later one' })).toHaveAttribute(
      'href',
      `/data/files/${later.id}`,
    );
    expect(later.id).not.toBe(file.id);
    // The later one itself leads nowhere else.
    cleanup();
    at.id = later.id;
    renderWithQuery(<FileTakenInPage />);
    await screen.findByTestId('rows');
    expect(screen.queryByText(/taken in later/)).toBeNull();
  });

  it('keeps its rows in sight when it cannot be brought up to date, and says so', async () => {
    await open(STAND_IN_FILES.holdings);
    api.fail(/\/book\/files\/[^/]+$/, 'The service is down');
    await userEvent.click(screen.getByRole('button', { name: 'Add 41 rows' }));
    const behind = await screen.findByTestId('may-be-behind');
    expect(status()).toHaveTextContent('41 rows added to the book.');
    expect(screen.getByTestId('rows')).toBeInTheDocument();
    await userEvent.click(within(behind).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByTestId('may-be-behind')).toBeNull());
  });

  it('shows what was left out, for the person who looks second', async () => {
    await open(STAND_IN_FILES.tracker, { as: ['deal_team'] });
    expect(screen.getByTestId('left-out')).toHaveTextContent('This sheet holds a chart');
    expect(screen.queryByRole('button', { name: /Read row/ })).toBeNull();
  });

  it('names a record that came from a form as one', async () => {
    const entered = api.answer('POST', '/api/v1/book/entries', {
      kind: 'sponsor',
      values: { sponsor: 'Sample Harbor Capital' },
    })?.body as BookFile;
    at.id = entered.id;
    renderWithQuery(<FileTakenInPage />);
    expect(await screen.findByText(/^Sponsor entered in a form /)).toBeInTheDocument();
  });

  it('says so when the file cannot be opened by this person, or is not there', async () => {
    at.id = '00000000-0000-4000-8000-0000000000ff';
    renderWithQuery(<FileTakenInPage />);
    expect(await screen.findByTestId('no-file')).toHaveTextContent('There is no file here');
    expect(screen.getByRole('link', { name: 'Go to Add files' })).toBeInTheDocument();
    cleanup();
    api.signIn(['investor_relations']);
    renderWithQuery(<FileTakenInPage />);
    expect(await screen.findByText('You cannot open this file')).toBeInTheDocument();
  });
});
