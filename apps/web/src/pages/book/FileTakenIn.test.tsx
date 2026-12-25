import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  BookChoices,
  BookFile,
  BookLink,
  BookRow,
  IntakeFile,
  UnderwritingWaitingCase,
} from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { fileNamed, mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { waitingFixture } from '../monitoring/fixtures.js';
import { arriveWith } from './arrival.js';
import { changesLocked } from './book.js';
import { FileTakenInPage } from './FileTakenIn.js';
import { forgetHeldFiles, holdFiles, markTaken, useHeldFiles } from './held-files.js';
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
  {
    as = ['operations'],
    first,
    choices,
  }: { as?: Roles; first?: (file: BookFile) => void; choices?: BookChoices } = {},
): Promise<BookFile> {
  api.signIn(['operations']);
  const said = choices === undefined ? {} : { choices };
  const body = { fileName: name, contentBase64: 'AAAA', ...said };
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
  forgetHeldFiles();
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
    // Nothing is left to press in a hurry: what waits is said with what settles it.
    expect(screen.queryByTestId('file-commands')).toBeNull();
    const left = screen.getByTestId('left-to-settle');
    expect(left).toHaveTextContent(
      /1 row waits for an answer.*What could be added is in the book and works without it\./,
    );
    expect(left).toHaveTextContent(
      'To settle it, add the same file again: it asks what it has to know, and nothing that is in the book is added twice.',
    );
    expect(within(left).getByRole('link', { name: 'Add the file again' })).toHaveAttribute(
      'href',
      '/data/add',
    );
    expect(screen.getByTestId('what-next')).toHaveTextContent(
      'Next: compare the totals with your own books, see what is missing, or add the next file.',
    );
  });

  it('leads back to the file while it waits in this tab, and says nothing of adding it again', async () => {
    const file = await open(STAND_IN_FILES.holdings, { first: approveAll });
    expect(screen.queryByRole('link', { name: 'Settle it' })).toBeNull();
    act(() => holdFiles([fileNamed(STAND_IN_FILES.holdings)]));
    const [held] = renderHook(() => useHeldFiles()).result.current;
    if (held === undefined) throw new Error('the file waits here');
    act(() => markTaken(held.key, { id: file.id, rows: file.rows }));
    const left = screen.getByTestId('left-to-settle');
    expect(await within(left).findByRole('link', { name: 'Settle it' })).toHaveAttribute(
      'href',
      `/data/add/${held.key}`,
    );
    expect(left).not.toHaveTextContent('add the same file again');
  });

  it('gives the rows to settle as a list, and turns them down only when somebody means to', async () => {
    const file = await open(STAND_IN_FILES.holdings, { first: approveAll });
    const left = screen.getByTestId('left-to-settle');
    await userEvent.click(within(left).getByRole('button', { name: 'Download: Rows to settle' }));
    await waitFor(() => expect(left).toHaveTextContent(/1 row/));
    await waitFor(() =>
      expect(sentPosts().find(([path]) => path.endsWith('/exports'))?.[1]).toMatchObject({
        list: 'file.left',
        rows: 1,
        record: file.id,
      }),
    );
    await userEvent.click(within(left).getByRole('button', { name: 'Turn it down' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'It belongs to nobody.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Turn down 1 row' }));
    expect(await screen.findByText('1 row turned down.')).toBeInTheDocument();
    expect(screen.queryByTestId('left-to-settle')).toBeNull();
  });

  it('says that rows which can be added wait beside those that cannot', async () => {
    await open(STAND_IN_FILES.holdings);
    expect(screen.getByTestId('left-to-settle')).toHaveTextContent(
      /1 row waits for an answer.*The others can be added without it\./,
    );
    // Nothing of the file is in the book yet, so nothing comes after it.
    expect(screen.queryByTestId('what-next')).toBeNull();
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

  it('shows the payments an answer made by themselves, and says where each value is from', async () => {
    await open(STAND_IN_FILES.once, {
      choices: {
        sheets: [{ sheet: 'Holdings', use: true, fixed: { noneReceived: 'yes', paidOnce: 'yes' } }],
      },
    });
    expect(
      screen.getByText(/^Holdings schedule, 7 rows and 7 payments from an answer: 14 waiting\./),
    ).toBeInTheDocument();
    const rows = screen.getByTestId('rows');
    await userEvent.click(within(rows).getByRole('button', { name: 'From an answer 7' }));
    const made = within(rows).getByRole('table', { name: 'Payments from an answer: Holdings' });
    expect(within(made).getAllByRole('row')).toHaveLength(8);
    await userEvent.click(within(made).getByRole('button', { name: /^Trial Beacon Optics/ }));
    const panel = await screen.findByRole('dialog');
    expect(within(panel).getByRole('row', { name: /^Type/ })).toHaveTextContent(
      'ContributionAn answer',
    );
    await userEvent.click(within(panel).getByRole('button', { name: 'Add this row' }));
    expect(await screen.findByText('1 row added to the book.')).toBeInTheDocument();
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
    await userEvent.click(screen.getByRole('button', { name: 'Turn it down' }));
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
    // Nothing is left to do: what waited goes, and what was done has the focus.
    await waitFor(() => expect(screen.queryByTestId('left-to-settle')).toBeNull());
    const done = screen.getByText('1 row turned down.').closest('[role="status"]');
    await waitFor(() => expect(done).toHaveFocus());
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
    expect(dialog).toHaveTextContent(
      'Row 5 of Holdings changes a value that is locked. Your reason is kept with what you add.',
    );
    await userEvent.type(within(dialog).getByRole('textbox'), 'The audited statement arrived');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 41 rows' }));
    expect(await screen.findByText('41 rows added to the book.')).toBeInTheDocument();
    expect(commands()).toEqual([
      { command: 'approve' },
      { command: 'approve', reason: 'The audited statement arrived' },
    ]);
    expect(file.rows).toHaveLength(42);
  });

  it('leaves base cases for the deal team and says which role that is', async () => {
    const {
      rows: [first],
    } = await open(STAND_IN_FILES.baseCases);
    if (first === undefined) throw new Error('the file has rows');
    expect(screen.getByTestId('for-deal-team')).toHaveTextContent(
      '4 rows are of base cases. They are added by the deal team role.',
    );
    expect(buttons()).toEqual(['Turn down 4 rows']);
    await userEvent.click(screen.getByRole('button', { name: first.title }));
    const panel = await screen.findByRole('dialog');
    expect(panel).toHaveTextContent('A base case is added by the deal team role.');
    expect(within(panel).queryByRole('button', { name: 'Add this row' })).toBeNull();
  });

  it('leads to Monitoring while the base cases it brought in wait for a second person', async () => {
    let waiting: UnderwritingWaitingCase[] = [];
    api = mockBookApi({
      others: {
        get '/api/v1/underwriting-cases/waiting'() {
          return { items: waiting };
        },
      },
    });
    await open(STAND_IN_FILES.baseCases, {
      as: ['operations', 'deal_team'],
      first: (file) => {
        api.signIn(['operations', 'deal_team']);
        approveAll(file);
        const { body } = api.answer('GET', `/api/v1/book/files/${file.id}`, undefined) ?? {};
        const ids = (body as BookFile).rows
          .filter((row) => row.kind === 'base_case')
          .map((row) => row.recordId ?? '');
        expect(ids).toHaveLength(2);
        // One of the two is confirmed already, and somebody else's waits as well.
        waiting = [ids[0] ?? '', '00000000-0000-4000-8000-0000000005d9'].map((id) =>
          waitingFixture({ case: { id }, held: 'own_figures' }),
        );
      },
    });
    const line = await screen.findByTestId('cases-to-confirm');
    expect(line).toHaveTextContent(
      '1 base case waits for a second person to confirm it, one by one or all at once.',
    );
    expect(within(line).getByRole('link', { name: 'Confirm under Monitoring' })).toHaveAttribute(
      'href',
      '/portfolio/monitoring',
    );
  });

  it('leads there from a file that holds the years of a plan alone, for the case they changed', async () => {
    const investmentId = '00000000-0000-4000-8000-0000000005da';
    // One is of another investment, and one was made of the same investment on another day.
    const items = [
      { investmentId, caseDate: '2023-06-30' },
      { investmentId: '00000000-0000-4000-8000-0000000005db', caseDate: '2023-06-30' },
      { investmentId, caseDate: '2024-06-30' },
    ].map((of) => waitingFixture({ case: of }));
    api = mockBookApi({ others: { '/api/v1/underwriting-cases/waiting': { items } } });
    await open(STAND_IN_FILES.baseCases, {
      as: ['operations', 'deal_team'],
      first: (file) => {
        api.signIn(['operations', 'deal_team']);
        approveAll(file);
        const { body } = api.answer('GET', `/api/v1/book/files/${file.id}`, undefined) ?? {};
        const taken = body as BookFile;
        const rows = taken.rows
          .filter((row) => row.kind === 'base_case_year')
          .map((row) => ({
            ...row,
            links: [
              {
                party: 'investment' as const,
                name: 'INV-0002',
                state: 'found' as const,
                recordId: investmentId,
                recordName: 'INV-0002',
                candidates: [],
              },
            ],
          }));
        expect(rows).toHaveLength(2);
        api.once(new RegExp(`/api/v1/book/files/${file.id}$`), () => ({
          status: 200,
          body: { ...taken, rows },
        }));
      },
    });
    expect(await screen.findByTestId('cases-to-confirm')).toHaveTextContent(
      '1 base case waits for a second person to confirm it',
    );
  });

  it('keeps a total that is typed, and asks why before rows are added while it differs', async () => {
    const file = await open(STAND_IN_FILES.holdings);
    const release = api.hold(/\/totals$/);
    const rows = screen.getByRole('textbox', { name: 'Holdings, Rows should be' });
    await userEvent.type(rows, '42{Enter}');
    // Held against the file at once, while it is on its way.
    expect(screen.getByTestId('control-totals')).toHaveTextContent('1 row less here');
    await userEvent.click(screen.getByRole('button', { name: 'Add 41 rows' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Holdings, Rows should be 42 and is 41.');
    await userEvent.type(within(dialog).getByRole('textbox'), 'One is settled later');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 41 rows' }));
    // The approval waits until the total is kept: the portal holds the rows against it.
    expect(commands()).toEqual([]);
    await release();
    expect(await screen.findByText('41 rows added to the book.')).toBeInTheDocument();
    expect(commands()).toEqual([{ command: 'approve', reason: 'One is settled later' }]);
    expect(sentPosts().find(([path]) => path.endsWith('/totals'))).toEqual([
      `/api/v1/book/files/${file.id}/totals`,
      { totals: [{ sheet: 'Holdings', measure: 'rows', given: '42' }] },
    ]);
    const card = screen.getByTestId('control-totals');
    expect(card).toHaveTextContent('Given by Operations One on Dec 21, 2026.');
    expect(card).toHaveTextContent(
      'Added all the same by Head One on Dec 21, 2026: One is settled later',
    );
  });

  it('has the totals of a large file behind one line, which opens by itself once one differs', async () => {
    const many = (file: BookFile): BookFile => ({
      ...file,
      rows: Array.from({ length: 301 }, (_, at): BookRow => {
        const row = file.rows[at % file.rows.length];
        if (row === undefined) throw new Error('the file has rows');
        const id = `00000000-0000-4000-8000-${String(at).padStart(12, '0')}`;
        return { ...row, id, row: at + 2 };
      }),
    });
    /** The file as it is kept each time it is asked for, with its rows many times over. */
    const large = (file: BookFile): void => {
      const path = `/api/v1/book/files/${file.id}`;
      api.once(new RegExp(`/book/files/${file.id}$`), () => {
        const kept = api.answer('GET', path)?.body as BookFile;
        large(file);
        return { status: 200, body: many(kept) };
      });
    };
    const { id } = await open(STAND_IN_FILES.holdings, { first: large });
    api.once(/\/totals$/, () => {
      const totals = [{ sheet: 'Holdings', measure: 'rows', given: '42' }];
      const kept = api.answer('POST', `/api/v1/book/files/${id}/totals`, { totals });
      return { status: 200, body: many(kept?.body as BookFile) };
    });
    const folded = screen.getByTestId('folded-totals');
    expect(folded).not.toHaveAttribute('open');
    expect(folded).toHaveTextContent('Control totals');
    await userEvent.click(within(folded).getByText('Control totals', { selector: 'summary *' }));
    const rows = within(folded).getByRole('textbox', { name: 'Holdings, Rows should be' });
    await userEvent.type(rows, '42{Enter}');
    // It stays where it was typed, for whoever goes on to the next line.
    expect(rows).toBeInTheDocument();
    expect(folded).toHaveAttribute('open');
    cleanup();
    // Whoever comes back finds it open while it differs.
    renderWithQuery(<FileTakenInPage />);
    expect(await screen.findByTestId('folded-totals')).toHaveAttribute('open');
  });

  it('says that a total is not kept, and puts back what was there', async () => {
    await open(STAND_IN_FILES.holdings);
    api.once(/\/totals$/, () => ({
      status: 503,
      body: { type: 'about:blank', title: 'Unavailable', status: 503, request_id: 'test' },
    }));
    const rows = screen.getByRole('textbox', { name: 'Holdings, Rows should be' });
    await userEvent.type(rows, '42{Enter}');
    expect(await screen.findByTestId('totals-not-kept')).toHaveTextContent(/^It was not kept\./);
    expect(rows).toHaveValue('');
    await userEvent.type(rows, '41{Enter}');
    await waitFor(() => expect(screen.queryByTestId('totals-not-kept')).toBeNull());
    expect(screen.getByTestId('control-totals')).toHaveTextContent('The total you gave agrees.');
  });

  it('shows what was given to someone who only reads, without a place to type', async () => {
    await open(STAND_IN_FILES.holdings, {
      as: ['auditor'],
      first: ({ id }) =>
        api.answer('POST', `/api/v1/book/files/${id}/totals`, {
          totals: [{ sheet: 'Holdings', measure: 'rows', given: '42' }],
        }),
    });
    const card = screen.getByTestId('control-totals');
    expect(within(card).queryByRole('textbox')).toBeNull();
    expect(card).toHaveTextContent('1 row less here');
  });

  it('says what the vehicles hold before and after it, once its rows are in the book', async () => {
    await open(STAND_IN_FILES.holdings, { as: ['approver'] });
    expect(screen.queryByTestId('figures')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Add \d+ rows$/ }));
    const card = within(await screen.findByTestId('figures'));
    expect(card.getByRole('heading')).toHaveTextContent('The book before and after this file');
    // Three positions of last quarter and one commitment were there before.
    expect(card.getByRole('row', { name: /^All vehicles, as on Home/ })).toHaveTextContent('was 4');
    // One row of the file is still to be settled.
    expect(card.getByText(/^As of Dec 21, 2026/)).toHaveTextContent(
      'The rows that still wait are not in it.',
    );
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

  it('goes to what a command did when that took its button away', async () => {
    await open(STAND_IN_FILES.holdings);
    await userEvent.click(screen.getByRole('button', { name: 'Add 41 rows' }));
    await waitFor(() => expect(status()).toHaveTextContent('41 rows added to the book.'));
    // One is left to settle, and it can wait: the bar with the button that had the focus is gone.
    expect(screen.queryByTestId('file-commands')).toBeNull();
    await waitFor(() => expect(status()).toHaveFocus());
  });

  it('goes back to the button that asked for a reason, in the panel of a row too', async () => {
    const { rows } = await open(STAND_IN_FILES.values, { as: ['approver', 'deal_team'] });
    const locked = rows.find(changesLocked);
    if (locked === undefined) throw new Error('a row changes a value that is locked');
    const leaves = async (name: string): Promise<void> => {
      const button = await screen.findByRole('button', { name });
      await userEvent.click(button);
      await screen.findByText(/^At least 3 characters/);
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(button, name).toHaveFocus());
    };
    await leaves('Add 3 rows');
    await leaves('Turn down 3 rows');
    await userEvent.click(await screen.findByRole('button', { name: locked.title }));
    await leaves('Add this row');
    await leaves('Turn it down');
  });

  it('leaves the person in the row they opened while the file was being added', async () => {
    const { rows } = await open(STAND_IN_FILES.values, { as: ['approver', 'deal_team'] });
    const [first] = rows;
    if (first === undefined) throw new Error('the file has rows');
    const answer = api.hold(/\/commands$/);
    await userEvent.click(screen.getByRole('button', { name: 'Add 3 rows' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'The audited statement arrived');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 3 rows' }));
    const name = await screen.findByRole('button', { name: first.title });
    await userEvent.click(name);
    const panel = await screen.findByRole('dialog');
    await act(answer);
    await waitFor(() => expect(status()).toHaveTextContent('3 rows added to the book.'));
    expect(panel).toContainElement(document.activeElement as HTMLElement);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(name).toHaveFocus());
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
    await userEvent.click(screen.getByRole('button', { name: 'Turn it down' }));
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
    expect(screen.getByTestId('left-to-settle')).toHaveTextContent('add the same file again');
    cleanup();
    const later = api.answer('POST', '/api/v1/book/files', {
      fileName: STAND_IN_FILES.holdings,
      contentBase64: 'AAAA',
      choices: { names: [{ party: 'fund', name: 'Example Growth Prtnrs III', recordId: null }] },
    })?.body as BookFile;
    renderWithQuery(<FileTakenInPage />);
    const left = await screen.findByTestId('left-to-settle');
    await waitFor(() => expect(left).toHaveTextContent('A file of this name was taken in later.'));
    expect(left).not.toHaveTextContent('add the same file again');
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

  /** A file as it is taken in after the first time, with its answers. */
  const takeAgain = (fileName: string, choices: BookChoices): BookFile =>
    api.answer('POST', '/api/v1/book/files', { fileName, contentBase64: 'AAAA', choices })
      ?.body as BookFile;

  it('tells who checks the rows that they were added from another file of this name', async () => {
    const first = takeAgain(STAND_IN_FILES.flows, {});
    approveAll(first);
    // The same file, read in thousands this time: a cash flow is known by its own amount.
    const again = takeAgain(STAND_IN_FILES.flows, {
      sheets: [{ sheet: STAND_IN_FILES.flows, use: true, scale: '1000' }],
    });
    at.id = again.id;
    api.signIn(['approver']);
    renderWithQuery(<FileTakenInPage />);
    const said = await screen.findByTestId('added-from-another');
    expect(said).toHaveTextContent(
      'Another file of this name was taken in on Dec 21, 2026. If this is the same file, read another way, 198 of the rows here are in the book already: added again, they would be there twice.',
    );
    expect(within(said).getByRole('link', { name: 'Open the other one' })).toHaveAttribute(
      'href',
      `/data/files/${first.id}`,
    );
    cleanup();
    api.fail(new RegExp(`/book/files/${first.id}$`), 'The service is down');
    renderWithQuery(<FileTakenInPage />);
    await waitFor(
      () =>
        expect(screen.getByTestId('added-from-another')).toHaveTextContent(
          'Whether its rows are the ones here could not be looked up: compare the two before you add them.',
        ),
      { timeout: 3000 },
    );
  });

  it('tells so of a file of which a part was taken back, and counts what stayed of it', async () => {
    const first = takeAgain(STAND_IN_FILES.flows, {});
    approveAll(first);
    const again = takeAgain(STAND_IN_FILES.flows, {
      sheets: [{ sheet: STAND_IN_FILES.flows, use: true, scale: '1000' }],
    });
    const list = api.answer('GET', '/api/v1/intake/files?source=book')?.body as {
      items: IntakeFile[];
    };
    const items = list.items.map((file) =>
      file.id === first.id ? { ...file, outcome: 'partly_taken_back' } : file,
    );
    api.once(/intake\/files/, () => ({ status: 200, body: { ...list, items } }));
    const then = api.answer('GET', `/api/v1/book/files/${first.id}`)?.body as BookFile;
    // Three of those it added stayed, and what was on record before it came is there as well.
    const added = then.rows.filter(({ effect }) => effect === 'new');
    const gone = new Set(added.slice(3).map(({ id }) => id));
    const rows = then.rows.map((row) => (gone.has(row.id) ? { ...row, takenBack: true } : row));
    api.once(new RegExp(`/book/files/${first.id}$`), () => ({
      status: 200,
      body: { ...then, rows },
    }));
    at.id = again.id;
    api.signIn(['approver']);
    renderWithQuery(<FileTakenInPage />);
    expect(await screen.findByTestId('added-from-another')).toHaveTextContent(
      `If this is the same file, read another way, ${198 - gone.size} of the rows here are in the book already: added again, they would be there twice.`,
    );
  });

  it('tells who checks the rows of a total they do not add up to, for as long as any wait', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const file = await open(STAND_IN_FILES.tracker, { as: ['approver'] });
    const said = screen.getByTestId('totals-apart');
    expect(said).toHaveTextContent('A total in the file is not what its rows add up to.');
    await userEvent.click(within(said).getByRole('button', { name: 'See it under Left out' }));
    expect(document.activeElement).toContainElement(
      screen.getByRole('list', { name: 'Totals in the file' }),
    );
    cleanup();
    approveAll(file);
    renderWithQuery(<FileTakenInPage />);
    await screen.findByTestId('rows');
    expect(screen.queryByTestId('totals-apart')).toBeNull();
    expect(screen.getByTestId('left-out')).toHaveTextContent('1,000,000 apart');
  });

  it('says nothing of another file of this name when its rows are not the ones that wait', async () => {
    const first = takeAgain(STAND_IN_FILES.holdings, {});
    approveAll(first);
    // The one row that was left to settle then is what waits now.
    const again = takeAgain(STAND_IN_FILES.holdings, {
      names: [{ party: 'fund', name: 'Example Growth Prtnrs III', recordId: null }],
    });
    at.id = again.id;
    renderWithQuery(<FileTakenInPage />);
    await screen.findByRole('button', { name: 'Add 1 row' });
    await waitFor(() =>
      expect(sentRequests().map(([path]) => path)).toContain(`/api/v1/book/files/${first.id}`),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByTestId('added-from-another')).toBeNull();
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
    expect(
      screen.getByText(
        'Files taken in are read by operations, the deal team, approvers and auditors.',
      ),
    ).toBeInTheDocument();
  });
});
