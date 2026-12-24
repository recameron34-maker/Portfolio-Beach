import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { bookReading } from '@pb/contracts';
import type { DocumentAddBody } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { fileNamed, mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate } from '../../test/router-mock.js';
import { documentDetailFixture } from '../documents/fixtures.js';
import { AddFilesPage } from './AddFiles.js';
import { forgetHeldFiles, holdFiles } from './held-files.js';
import { STAND_IN_FILES } from './test-api.js';

/*
 * The files no figure was found in (decision 0041, D24): offered to be kept as the documents they
 * are, each with what it says of itself, and never kept before a person says so.
 */

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const { memo, quarterLetter, deck, letter, scan, charts, statement } = STAND_IN_FILES;
/** Several of one file, each under a name of its own. */
const copies = (name: string, n: number): string[] =>
  Array.from({ length: n }, (_, at) => (at === 0 ? name : name.replace('.', ` (${at + 1}).`)));

const papers = (): Promise<HTMLElement> => screen.findByTestId('files-to-keep');
/** The line of a file among those without figures, once it is there. */
const line = async (name: string): Promise<HTMLElement> => {
  const cell = await within(await papers()).findByText(name, { selector: '.pb-book-file-name' });
  const row = cell.closest('tr');
  if (row === null) throw new Error(`${name} has a line`);
  return row;
};
/** What was sent to be kept, in the order it was sent. */
const kept = (): DocumentAddBody[] =>
  sentPosts().flatMap(([url, body]) =>
    url === '/api/v1/documents' ? [body as DocumentAddBody] : [],
  );
const recordOf = (api: BookApi, kind: 'deal' | 'fund', title: string): string => {
  const found = api.records(kind).find((record) => record.title === title);
  if (found === undefined) throw new Error(`${title} is on record`);
  return found.id;
};

/** Opens the page and adds these files to it. */
async function add(names: readonly string[]): Promise<void> {
  renderWithQuery(<AddFilesPage />);
  await screen.findByRole('button', { name: 'Choose files' });
  act(() => holdFiles(names.map((name) => fileNamed(name))));
}
/** Chooses from a list by the name the page gives its field. */
async function choose(field: HTMLElement, option: string): Promise<void> {
  await userEvent.click(field);
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

beforeEach(() => setCredential('ops.one'));
afterEach(() => {
  cleanup();
  forgetHeldFiles();
  vi.restoreAllMocks();
  navigate.mockReset();
  window.sessionStorage.clear();
});

describe('Files without figures', () => {
  it('keeps the twelve papers among thirty files at once, each as what it says it is', async () => {
    const api = mockBookApi();
    await add([
      ...copies(statement, 18),
      ...copies(memo, 3),
      ...copies(quarterLetter, 4),
      ...copies(deck, 2),
      ...copies(letter, 2),
      scan,
    ]);
    const card = await papers();
    await waitFor(() => expect(within(card).getAllByRole('row')).toHaveLength(13));
    expect(card).toHaveTextContent('12 files');
    expect(card).toHaveTextContent('No figures were found in them. Keep each as a document?');
    expect(
      within(screen.getByRole('list', { name: 'Files to add' })).getAllByRole('listitem'),
    ).toHaveLength(18);

    // What each says of itself stands in its fields, with how far that is to be trusted.
    const first = await line(memo);
    expect(within(first).getByRole('combobox', { name: `What it is, ${memo}` })).toHaveTextContent(
      'Investment memo',
    );
    expect(first).toHaveTextContent('From its first page.');
    expect(within(first).getByRole('combobox', { name: `What it is about, ${memo}` })).toHaveValue(
      'Trial Cedar buyout',
    );
    expect(first).toHaveTextContent('Named in the file.');
    expect(first).toHaveTextContent('Not needed');
    const ofFund = await line(quarterLetter);
    expect(within(ofFund).getByLabelText(`Quarter or date, ${quarterLetter}`)).toHaveValue(
      '2026-09-30',
    );
    expect(await line(deck)).toHaveTextContent('Told from its name: check it.');

    // Nothing is kept for a type nobody has said, and nothing was sent yet.
    expect(within(card).getByRole('button', { name: 'Keep the 9 that are ready' })).toBeEnabled();
    expect(card).toHaveTextContent('3 have no type yet, and wait here.');
    expect(kept()).toEqual([]);
    await choose(
      within(card).getByRole('combobox', { name: 'The 3 without a type are' }),
      'Side letter',
    );
    const all = within(card).getByRole('button', { name: 'Keep all 12' });
    // What is about nothing on record stands behind no wall (SEC-5.3): said before it is kept.
    expect(card).toHaveTextContent(
      '2 types were told from the name alone: check those first. 5 are about nothing on record: everyone who signs in can open them.',
    );
    await userEvent.click(all);
    await within(card).findByText(/^All 12 are kept\./, {}, { timeout: 5000 });

    const sent = kept();
    expect(sent.map(({ fileName }) => fileName)).toEqual([
      ...copies(memo, 3),
      ...copies(quarterLetter, 4),
      ...copies(deck, 2),
      ...copies(letter, 2),
      scan,
    ]);
    expect(sent[0]?.filedAs).toEqual({
      docType: 'doc_type.investment_memo',
      opportunityId: recordOf(api, 'deal', 'Trial Cedar buyout'),
    });
    expect(sent[3]?.filedAs).toEqual({
      docType: 'doc_type.quarterly_letter',
      sponsorFundId: recordOf(api, 'fund', 'Example Growth Partners III'),
      periodEnd: '2026-09-30',
    });
    expect(sent[7]?.filedAs).toEqual({ docType: 'doc_type.management_presentation' });
    expect(sent[11]?.filedAs).toEqual({ docType: 'doc_type.side_letter' });
    // Each says what it was kept as, and leads to the document it became.
    const done = await line(memo);
    expect(done).toHaveTextContent('Kept');
    expect(done).toHaveTextContent('Trial Cedar buyout');
    // That it is kept is said once in its line.
    expect(done).not.toHaveTextContent('added to the documents');
    expect(within(done).getByRole('link', { name: 'Open it' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/documents\/[0-9a-f-]{36}$/),
    );
    // The button that was pressed is gone: whoever works with the keyboard goes on from its place.
    expect(within(card).getByText(/^All 12 are kept\./)).toHaveFocus();
    expect(within(card).getByRole('link', { name: 'See the documents' })).toHaveAttribute(
      'href',
      '/documents',
    );
  }, 60_000);

  it('keeps nothing until its type is said, and says why', async () => {
    mockBookApi();
    await add([scan]);
    const row = await line(scan);
    expect(await papers()).toHaveTextContent('No figures were found in it. Keep it as a document?');
    expect(row).toHaveTextContent('Without one, everyone can open it.');
    const button = within(row).getByRole('button', { name: `Keep, ${scan}` });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('title', 'Choose what it is first.');
    await userEvent.click(button);
    expect(kept()).toEqual([]);
    await choose(within(row).getByRole('combobox', { name: `What it is, ${scan}` }), 'Closing set');
    await userEvent.click(button);
    await waitFor(() => expect(row).toHaveTextContent('Kept'));
    expect(kept().map(({ filedAs }) => filedAs)).toEqual([{ docType: 'doc_type.closing_set' }]);
    expect(await papers()).toHaveTextContent('It is kept.');
  });

  it('takes the word of the person over what was told of the file', async () => {
    const api = mockBookApi();
    await add([deck, memo]);
    const row = await line(deck);
    await choose(
      within(row).getByRole('combobox', { name: `What it is, ${deck}` }),
      'Quarterly letter',
    );
    expect(row).not.toHaveTextContent('Told from its name');
    // A letter is of a quarter: the field for it stands there from now on.
    const day = within(row).getByLabelText(`Quarter or date, ${deck}`);
    await userEvent.type(day, '2026-09-30');
    const about = within(row).getByRole('combobox', { name: `What it is about, ${deck}` });
    expect(row).toHaveTextContent('Without one, everyone');
    await userEvent.type(about, 'ridge');
    expect(await screen.findByRole('group', { name: 'Sponsor funds' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('option', { name: /^Sample Ridge Capital IV/ }));
    expect(about).toHaveValue('Sample Ridge Capital IV');
    expect(row).not.toHaveTextContent('Without one, everyone');
    // Emptied, a file is about none of the records, whatever it says itself.
    const other = within(await line(memo)).getByRole('combobox', {
      name: `What it is about, ${memo}`,
    });
    await userEvent.clear(other);
    await userEvent.tab();
    expect(other).toHaveValue('');
    await userEvent.click(within(await papers()).getByRole('button', { name: 'Keep all 2' }));
    await within(await papers()).findByText(/^All 2 are kept\./);
    expect(kept().map(({ filedAs }) => filedAs)).toEqual([
      {
        docType: 'doc_type.quarterly_letter',
        sponsorFundId: recordOf(api, 'fund', 'Sample Ridge Capital IV'),
        periodEnd: '2026-09-30',
      },
      { docType: 'doc_type.investment_memo' },
    ]);
  });

  it('says once what all of them are about, and leaves what was said of one alone', async () => {
    const api = mockBookApi();
    await add([letter, scan, quarterLetter]);
    const card = await papers();
    await waitFor(() => expect(within(card).getAllByRole('row')).toHaveLength(4));
    const own = within(await line(scan)).getByRole('combobox', {
      name: `What it is about, ${scan}`,
    });
    await userEvent.type(own, 'harbor equity');
    await userEvent.click(await screen.findByRole('option', { name: /^Trial Harbor Equity II/ }));
    const all = within(card).getByRole('combobox', { name: 'All of them are about' });
    await userEvent.type(all, 'cedar buyout');
    await userEvent.click(await screen.findByRole('option', { name: /^Trial Cedar buyout/ }));
    const aboutOf = async (name: string): Promise<HTMLElement> =>
      within(await line(name)).getByRole('combobox', { name: `What it is about, ${name}` });
    expect(await aboutOf(letter)).toHaveValue('Trial Cedar buyout');
    expect(await aboutOf(quarterLetter)).toHaveValue('Trial Cedar buyout');
    expect(await aboutOf(scan)).toHaveValue('Trial Harbor Equity II');
    // A file added later was not among them: nothing is said of it without a word.
    act(() => holdFiles([fileNamed('letter (2).pdf')]));
    expect(await aboutOf('letter (2).pdf')).toHaveValue('');
    expect(all).toHaveValue('');
    expect(recordOf(api, 'deal', 'Trial Cedar buyout')).toBeTruthy();
  });

  it('goes on past a file that is refused, says why it was, and keeps it once that is put right', async () => {
    const api = mockBookApi();
    await add([...copies(memo, 3)]);
    const card = await papers();
    await waitFor(() => expect(within(card).getAllByRole('row')).toHaveLength(4));
    api.once(/\/api\/v1\/documents$/, () => ({
      status: 422,
      body: {
        type: 'about:blank',
        title: 'Not accepted',
        status: 422,
        detail: 'This Word file holds a macro. Save it as .docx and add that copy.',
        request_id: 'r',
      },
    }));
    await userEvent.click(within(card).getByRole('button', { name: 'Keep all 3' }));
    const refused = await line(memo);
    await waitFor(() => expect(refused).toHaveTextContent('Not kept'));
    expect(refused).toHaveTextContent(
      'This Word file holds a macro. Save it as .docx and add that copy.',
    );
    await waitFor(async () =>
      expect(await line('investment-memo-cedar (3).docx')).toHaveTextContent('Kept'),
    );
    await userEvent.click(within(refused).getByRole('button', { name: `Keep, ${memo}` }));
    await within(card).findByText(/^All 3 are kept\./);
    expect(refused).not.toHaveTextContent('holds a macro');
  });

  it('goes on while the person is on another page', async () => {
    const api = mockBookApi();
    const page = renderWithQuery(<AddFilesPage />);
    await screen.findByRole('button', { name: 'Choose files' });
    act(() => holdFiles(copies(memo, 2).map((name) => fileNamed(name))));
    const card = await papers();
    await waitFor(() => expect(within(card).getAllByRole('row')).toHaveLength(3));
    const goOn = api.hold(/\/api\/v1\/documents$/);
    await userEvent.click(within(card).getByRole('button', { name: 'Keep all 2' }));
    expect(within(card).getByRole('button', { name: 'Keeping them, 2 to go' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    page.unmount();
    await act(goOn);
    renderWithQuery(<AddFilesPage />);
    await within(await papers()).findByText(/^All 2 are kept\./);
    expect(kept()).toHaveLength(2);
  });

  it('says that a file is kept already, and asks nothing of it', async () => {
    mockBookApi();
    await add([memo]);
    await userEvent.click(within(await line(memo)).getByRole('button', { name: `Keep, ${memo}` }));
    await waitFor(async () => expect(await line(memo)).toHaveTextContent('Kept'));
    // The same file again, on another day.
    act(() => {
      forgetHeldFiles();
      holdFiles([fileNamed(memo)]);
    });
    const again = await line(memo);
    await waitFor(() =>
      expect(again).toHaveTextContent('It is kept already, as investment-memo-cedar.'),
    );
    expect(within(again).getByRole('link', { name: 'investment-memo-cedar' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/documents\//),
    );
    expect(within(again).queryByRole('combobox')).toBeNull();
    expect(within(again).queryByRole('button', { name: /^Keep/ })).toBeNull();
    expect(await papers()).not.toHaveTextContent('Keep it as a document?');
    expect(kept()).toHaveLength(1);
  });

  it('says of a file that somebody else kept meanwhile what it stands as', async () => {
    const api = mockBookApi();
    await add([memo]);
    const row = await line(memo);
    const document = documentDetailFixture({ title: 'Trial Cedar memo' });
    api.once(/\/api\/v1\/documents$/, () => ({
      status: 200,
      body: { document, alreadyHere: true },
    }));
    await userEvent.click(within(row).getByRole('button', { name: `Keep, ${memo}` }));
    await waitFor(() => expect(row).toHaveTextContent('Kept already'));
    expect(row).toHaveTextContent(
      'This file was here already, as Trial Cedar memo, and stays filed as it was.',
    );
  });

  it('keeps a workbook without rows as a document only where a person asks for it', async () => {
    mockBookApi();
    await add([charts]);
    const row = within(await screen.findByRole('list', { name: 'Files to add' }));
    await row.findByText('No rows read');
    expect(screen.queryByTestId('files-to-keep')).toBeNull();
    await userEvent.click(row.getByRole('button', { name: `Keep as a document, ${charts}` }));
    const moved = await line(charts);
    expect(screen.queryByRole('list', { name: 'Files to add' })).toBeNull();
    await userEvent.click(
      within(moved).getByRole('button', { name: /^Put it back among the files to add/ }),
    );
    expect(await screen.findByRole('list', { name: 'Files to add' })).toHaveTextContent(charts);
  });

  it('offers a paper beside the files to add when all it says is on record', async () => {
    const api = mockBookApi();
    const body = { fileName: statement, contentBase64: 'AAAA' };
    const read = bookReading.parse(api.answer('POST', '/api/v1/book/readings', body)?.body);
    const rows = read.rows.map((row) => ({ ...row, effect: 'unchanged' as const, changes: [] }));
    const counts = { new: 0, changed: 0, unchanged: rows.length, problem: 0 };
    const keepAs = {
      docType: 'doc_type.capital_account_statement',
      sure: true,
      periodEnd: '2026-06-30',
      about: null,
      document: null,
    };
    api.once(/\/book\/readings$/, () => ({ status: 200, body: { ...read, rows, counts, keepAs } }));
    await add([statement]);
    const files = within(await screen.findByRole('list', { name: 'Files to add' }));
    await files.findByText('On record already');
    expect(screen.queryByTestId('files-to-keep')).toBeNull();
    await userEvent.click(files.getByRole('button', { name: `Keep as a document, ${statement}` }));
    await userEvent.click(
      within(await line(statement)).getByRole('button', { name: `Keep, ${statement}` }),
    );
    await waitFor(async () => expect(await line(statement)).toHaveTextContent('Kept'));
    expect(kept()).toMatchObject([
      { fileName: statement, filedAs: { docType: keepAs.docType, periodEnd: keepAs.periodEnd } },
    ]);
  });

  it('opens how a paper was read, where it holds figures that were not found', async () => {
    mockBookApi();
    await add([letter, memo]);
    await userEvent.click(
      within(await line(letter)).getByRole('button', { name: `Point at its figures, ${letter}` }),
    );
    expect(navigate).toHaveBeenCalledWith({
      to: '/data/add/$key',
      params: { key: expect.stringMatching(/^file-\d+$/) as string },
    });
    // A Word file is not read for figures: there is nothing more to see of it.
    expect(within(await line(memo)).queryByRole('button', { name: /figures|read/ })).toBeNull();
  });

  it('says of a scan that it is one, and leads to its pages to type its figures', async () => {
    mockBookApi();
    await add([scan]);
    const row = await line(scan);
    expect(row).toHaveTextContent('It is a scan: no word on it can be read.');
    await userEvent.click(within(row).getByRole('button', { name: `Type its figures, ${scan}` }));
    expect(navigate).toHaveBeenCalledWith({
      to: '/data/add/$key',
      params: { key: expect.stringMatching(/^file-\d+$/) as string },
    });
  });
});
