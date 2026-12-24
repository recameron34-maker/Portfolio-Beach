import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookFile, BookKind, BookValues, IntakeFile, TakeBack } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { fileNamed, mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { downloadOf, shownTable } from '../../test/downloads.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { differences } from '../../test/same-table.js';
import { AddFilesPage } from './AddFiles.js';
import { FileTakenInPage } from './FileTakenIn.js';
import { forgetHeldFiles, holdFiles, markTaken, useHeldFiles } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { RecordPanel } from './RecordPanel.js';
import { RecordsPage } from './Records.js';
import { STAND_IN_FILES } from './test-api.js';

/* Taking back what a file or a form wrote, from its page and from the record's own (decision 0041 D39). */

const at = vi.hoisted((): { id: string; search: { takeBack?: boolean } } => ({
  id: '',
  search: {},
}));
vi.mock('@tanstack/react-router', async () => {
  const { routerMockWithSearch } = await import('../../test/router-mock.js');
  return {
    ...routerMockWithSearch(),
    useParams: () => ({ id: at.id }),
    useSearch: () => at.search,
  };
});

let api: BookApi;
type Roles = Parameters<BookApi['signIn']>[0];

beforeEach(() => {
  setCredential('ops.one');
  api = mockBookApi();
  at.search = {};
  // The page goes to the section it opens, which a browser of a test cannot do.
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: () => undefined,
  });
});
afterEach(() => {
  cleanup();
  forgetHeldFiles();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

const files = '/api/v1/book/files';
/** What the stand-in answers, which a test that sets something up needs to have worked. */
function done<T>(method: string, path: string, body?: object): T {
  const answer = api.answer(method, path, body);
  if (answer === null || answer.status >= 300)
    throw new Error(`${method} ${path}: ${JSON.stringify(answer)}`);
  return answer.body as T;
}
/** A file whose rows are in the book. */
function added(name: string = STAND_IN_FILES.holdings): BookFile {
  api.signIn(['operations']);
  const file = done<BookFile>('POST', files, { fileName: name, contentBase64: 'AAAA' });
  done('POST', `${files}/${file.id}/commands`, { command: 'approve' });
  return file;
}
/** A record from a form, as its page keeps it. */
function entered(kind: BookKind, values: BookValues, recordId?: string): BookFile {
  api.signIn(['operations']);
  return done('POST', '/api/v1/book/entries', {
    kind,
    values,
    ...(recordId === undefined ? {} : { recordId }),
  });
}
const show = ({ id }: BookFile): TakeBack => done('GET', `${files}/${id}/take-back`);
const ask = (file: BookFile): void => {
  api.signIn(['operations']);
  done('POST', `${files}/${file.id}/take-back/commands`, {
    command: 'ask',
    reason: 'A test file',
    digest: show(file).digest,
  });
};
const approve = (file: BookFile): void => {
  api.signIn(['approver']);
  done('POST', `${files}/${file.id}/take-back/commands`, {
    command: 'approve',
    digest: show(file).digest,
  });
};
async function open(file: BookFile, as: Roles = ['operations']): Promise<void> {
  api.signIn(as);
  at.id = file.id;
  renderWithQuery(<FileTakenInPage />);
  await screen.findByTestId('rows');
}
const press = (name: string): Promise<void> =>
  userEvent.click(screen.getByRole('button', { name }));
/** The one file these tests hold. */
const heldFile = (): HeldFile => {
  const [file] = renderHook(() => useHeldFiles()).result.current;
  if (file === undefined) throw new Error('a file is held');
  return file;
};
const section = (): HTMLElement => screen.getByTestId('take-back');
const listed = (name: string): string[] =>
  within(within(section()).getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((item) => item.textContent ?? '');
/** Presses a button that asks for a reason, and gives one. */
async function pressFor(name: string, reason: string): Promise<void> {
  await press(name);
  const dialog = await screen.findByRole('dialog');
  await userEvent.type(within(dialog).getByRole('textbox'), reason);
  await userEvent.click(within(dialog).getByRole('button', { name }));
}
const commands = (): unknown[] =>
  sentPosts()
    .filter(([path]) => path.endsWith('/take-back/commands'))
    .map(([, body]) => body);

describe('Taking a file back', () => {
  it('shows everything that would leave before it is asked for, and then waits for somebody else', async () => {
    const file = added();
    await open(file);
    expect(screen.queryByTestId('take-back')).toBeNull();
    await press('Take this file back');
    expect(await within(section()).findByRole('list', { name: 'Leaves the book' })).toBeVisible();
    expect(listed('Leaves the book').join(' ')).toMatch(/38 holdings.* and 32 more/);
    await pressFor('Ask to take it back', 'The wrong file was loaded');
    expect(
      await screen.findByText(
        'You asked to take it back. The book stays as it is until somebody else decides.',
      ),
    ).toBeInTheDocument();
    expect(commands()).toEqual([
      {
        command: 'ask',
        reason: 'The wrong file was loaded',
        restOnly: false,
        digest: expect.any(String) as string,
      },
    ]);
    expect(screen.getByTestId('take-back-asked')).toHaveTextContent(
      'You asked on Dec 21, 2026 to take it back: "The wrong file was loaded"',
    );
    expect(screen.getByTestId('take-back-own')).toHaveTextContent(
      'Somebody else decides on what you asked for. It waits here for them.',
    );
    expect(api.records('holding').length).toBeGreaterThan(40);
  });

  it('is found by whoever decides, and leaves the book as it was once they approve it', async () => {
    const before = api.records('holding').length;
    const file = added();
    ask(file);
    await open(file, ['approver']);
    // Nobody has to look for it: the page opens with what waits.
    expect(await screen.findByTestId('take-back-asked')).toHaveTextContent(
      'Operations One asked on Dec 21, 2026 to take it back: "A test file"',
    );
    expect(screen.getByTestId('figures')).toHaveTextContent('Home and each vehicle');
    await press('Approve: take the file back');
    expect(await screen.findByText(/^Taken back\. \d+ records left the book\./)).toBeVisible();
    expect(commands()).toEqual([{ command: 'approve', digest: expect.any(String) as string }]);
    expect(await screen.findByTestId('taken-back')).toHaveTextContent(
      'What this file wrote was taken back on Dec 21, 2026, as Operations One had asked: "A test file". Nothing of it is in the book any more.',
    );
    expect(api.records('holding')).toHaveLength(before);
    expect(screen.queryByTestId('take-back')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Take this file back' })).toBeNull();
    const [row] = within(screen.getByTestId('rows')).getAllByText('Taken back');
    expect(row).toBeVisible();
    // The book does not say any more what this file made of it, and nobody ties its totals now.
    expect(screen.queryByTestId('figures')).toBeNull();
    expect(
      within(screen.getByTestId('control-totals')).queryByRole('textbox', { name: /should be$/ }),
    ).toBeNull();
    // The same file goes in again as a new one.
    api.signIn(['operations']);
    expect(added().id).not.toBe(file.id);
  });

  it('is refused with a reason, and stays in the book', async () => {
    const file = added();
    ask(file);
    await open(file, ['approver']);
    await screen.findByTestId('take-back-asked');
    await pressFor('Refuse', 'It is the right one');
    expect(
      await screen.findByText('The request was refused. The book stays as it is.'),
    ).toBeVisible();
    expect(commands()).toEqual([{ command: 'refuse', reason: 'It is the right one' }]);
    await press('Take this file back');
    expect(
      (await within(section()).findByRole('list', { name: 'Asked for before' })).textContent,
    ).toContain('Refused on Dec 21, 2026 by Head One: "It is the right one"');
  });

  it('is withdrawn by whoever asked for it', async () => {
    const file = added();
    ask(file);
    await open(file);
    await screen.findByTestId('take-back-asked');
    expect(screen.queryByRole('button', { name: 'Refuse' })).toBeNull();
    await press('Withdraw the request');
    expect(
      await screen.findByText('The request was withdrawn. The book stays as it is.'),
    ).toBeVisible();
    await waitFor(() => expect(screen.queryByTestId('take-back')).toBeNull());
  });

  const answer = (file: BookFile, more: Partial<TakeBack>): void => {
    const body = { ...show(file), ...more };
    api.once(/\/take-back$/, () => ({ status: 200, body }));
  };

  it('names what later work rests on, and offers the rest', async () => {
    const file = added();
    const other = '00000000-0000-4000-8000-00000000abcd';
    answer(file, {
      stays: [
        {
          because: 'file',
          words: 'flows.xlsx, taken in on Dec 20, 2026, is about them or changed them since.',
          fileId: other,
          rows: [{ called: 'investment', count: 1, titles: ['Trial Cedar Holdings'] }],
        },
        {
          because: 'report',
          words: 'A client package was made with them since.',
          fileId: null,
          rows: [{ called: 'values', count: 2, titles: [] }],
        },
      ],
    });
    await open(file);
    await press('Take this file back');
    await screen.findByTestId('take-back-rests');
    expect(listed('Stays, because later work rests on it')).toEqual([
      'flows.xlsx, taken in on Dec 20, 2026, is about them or changed them since. Open it1 investment: Trial Cedar Holdings',
      'A client package was made with them since. 2 values',
    ]);
    expect(within(section()).getByRole('link', { name: 'Open it' })).toHaveAttribute(
      'href',
      `/data/files/${other}`,
    );
    await pressFor('Ask to take back the rest only', 'Loaded by mistake');
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()).toEqual([expect.objectContaining({ restOnly: true })]);
  });

  it('is offered again for what stayed of it, also when that had come along with a row', async () => {
    const file = added();
    ask(file);
    approve(file);
    const after = done<BookFile>('GET', `${files}/${file.id}`);
    if (after.takenBack === undefined) throw new Error('it was not taken back');
    const body = { ...after, takenBack: { ...after.takenBack, isPart: true } };
    api.once(new RegExp(`${file.id}$`), () => ({ status: 200, body }));
    // Every row of it is out: a company that one of them had brought along is what stayed.
    expect(after.rows.filter((row) => row.status === 'promoted' && !row.takenBack)).toEqual([]);
    answer(file, {
      stops: null,
      leaves: [{ called: 'company', count: 1, titles: ['Trial Cedar Holdings'] }],
    });
    await open(file);
    expect(screen.getByTestId('taken-back')).toHaveTextContent(
      'What later work rests on stayed in the book.',
    );
    await press('Take back what stayed');
    await within(section()).findByRole('list', { name: 'Leaves the book' });
    expect(listed('Leaves the book')).toEqual(['1 companyTrial Cedar Holdings']);
  });

  it('leads to two records that were joined since, which is where that is undone', async () => {
    const file = added();
    const pair = {
      kind: 'sponsor' as const,
      stays: '00000000-0000-4000-8000-00000000aaaa',
      leaves: '00000000-0000-4000-8000-00000000bbbb',
    };
    answer(file, {
      stays: [
        {
          because: 'join',
          words:
            'Two records were joined since (Trial Bay LLC is now Trial Bay). Undo that first to take these back too.',
          fileId: null,
          pair,
          rows: [{ called: 'sponsor', count: 1, titles: ['Trial Bay LLC'] }],
        },
      ],
    });
    await open(file);
    await press('Take this file back');
    await screen.findByTestId('take-back-rests');
    expect(listed('Stays, because later work rests on it')).toEqual([
      'Two records were joined since (Trial Bay LLC is now Trial Bay). Undo that first to take these back too. Open the two1 sponsor: Trial Bay LLC',
    ]);
    expect(within(section()).getByRole('link', { name: 'Open the two' })).toHaveAttribute(
      'href',
      `/data/doubles/sponsor/${pair.stays}/${pair.leaves}`,
    );
  });

  it('says why nothing can be taken back, and offers nothing', async () => {
    const file = added();
    const stops = 'Everything this file wrote has later work resting on it.';
    answer(file, { leaves: [], stops });
    await open(file);
    await press('Take this file back');
    expect(await screen.findByTestId('take-back-stops')).toHaveTextContent(stops);
    expect(within(section()).queryByRole('button', { name: /^Ask/ })).toBeNull();
    await userEvent.click(within(section()).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('take-back')).toBeNull();
  });

  it('is not approved for something else than what was asked for', async () => {
    const file = added();
    ask(file);
    const { open: waits } = show(file);
    if (waits === null) throw new Error('nothing waits');
    answer(file, { open: { ...waits, isOwn: false, changed: true } });
    await open(file, ['approver']);
    expect(await screen.findByTestId('take-back-changed')).toHaveTextContent(
      'What it would do has changed since it was asked for. Refuse it, and have it asked for again.',
    );
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Refuse' })).toBeEnabled();
  });

  it('is not approved while something stands in its way, and says what', async () => {
    const file = added();
    ask(file);
    const { open: waits } = show(file);
    if (waits === null) throw new Error('nothing waits');
    const stops =
      'Trial Bay would have an exit date, Jun 30, 2023, before its investment date, Dec 29, 2023. Correct one of the two first, then take this file back.';
    answer(file, { stops, open: { ...waits, isOwn: false, changed: false } });
    await open(file, ['approver']);
    expect((await screen.findByTestId('take-back-stops')).textContent).toBe(stops);
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Refuse' })).toBeEnabled();
  });

  it('says what stands when the portal says no, and when no answer comes back', async () => {
    const file = added();
    await open(file);
    await press('Take this file back');
    await within(section()).findByRole('list', { name: 'Leaves the book' });
    const why =
      'The book has changed since this was shown. Read what it would do now, then try again.';
    api.once(/\/take-back\/commands$/, () => ({
      status: 409,
      body: { type: 'about:blank', title: 'Conflict', status: 409, detail: why, request_id: 't' },
    }));
    await pressFor('Ask to take it back', 'The wrong file');
    expect(
      await screen.findByText(`It was not asked for. Not allowed from the current state. ${why}`),
    ).toBeVisible();
    // Done, and the answer lost on its way: what stands is asked for before anything is said.
    api.lose(/\/take-back\/commands$/);
    await pressFor('Ask to take it back', 'The wrong file');
    expect(await screen.findByText(/^You asked to take it back\./)).toBeVisible();
    expect(screen.getByTestId('take-back-asked')).toBeVisible();
  });

  it('is done once, however quickly its button is pressed', async () => {
    const file = added();
    ask(file);
    await open(file, ['approver']);
    const yes = await screen.findByRole('button', { name: 'Approve: take the file back' });
    // Both come before the page shows the button as one that waits.
    act(() => {
      yes.click();
      yes.click();
    });
    expect(await screen.findByText(/^Taken back\. \d+ records left the book\./)).toBeVisible();
    expect(commands()).toHaveLength(1);
  });

  it('says that somebody was quicker, and not that nothing was taken back or asked for', async () => {
    const quicker = 'Somebody was a moment quicker. How it stands now is shown here.';
    const file = added();
    ask(file);
    await open(file, ['approver']);
    const yes = await screen.findByRole('button', { name: 'Approve: take the file back' });
    approve(file);
    await userEvent.click(yes);
    expect(await screen.findByText(quicker)).toBeVisible();
    expect(await screen.findByTestId('taken-back')).toBeVisible();
    cleanup();
    const second = added();
    await open(second);
    await press('Take this file back');
    await within(section()).findByRole('list', { name: 'Leaves the book' });
    ask(second);
    await pressFor('Ask to take it back', 'The wrong file');
    expect(await screen.findByText(quicker)).toBeVisible();
    expect(await screen.findByTestId('take-back-asked')).toHaveTextContent('"A test file"');
  });

  it('is read and not decided on by an auditor', async () => {
    const file = added();
    await open(file, ['auditor']);
    expect(screen.queryByRole('button', { name: 'Take this file back' })).toBeNull();
    cleanup();
    ask(file);
    await open(file, ['auditor']);
    await screen.findByTestId('take-back-asked');
    await within(section()).findByRole('list', { name: 'Leaves the book' });
    expect(within(section()).queryByRole('button')).toBeNull();
  });
});

describe('A file that was added again', () => {
  const NEWER = '00000000-0000-4000-8000-00000000beef';
  const like = async (more: Partial<BookFile>): Promise<void> => {
    const file = added();
    api.once(new RegExp(`${file.id}$`), () => ({ status: 200, body: { ...file, ...more } }));
    await open(file);
  };

  it('says that a newer reading took its place, and leads to it', async () => {
    await like({
      setAside: { at: '2026-12-21T09:45:00.000Z', by: 'Operations One', replacedBy: NEWER },
      sameAs: [
        { id: NEWER, fileName: 'Holdings schedule.xlsx', receivedAt: '2026-12-21T09:45:00.000Z' },
      ],
    });
    expect(screen.getByTestId('set-aside')).toHaveTextContent(
      'This file was set aside on Dec 21, 2026: Operations One added it again, and that reading took its place. Open the newer one',
    );
    expect(
      within(screen.getByTestId('set-aside')).getByRole('link', { name: 'Open the newer one' }),
    ).toHaveAttribute('href', `/data/files/${NEWER}`);
    // Named once, and not again among the others.
    expect(screen.queryByTestId('same-file')).toBeNull();
  });

  it('is linked to the first under another name', async () => {
    await like({
      sameAs: [{ id: NEWER, fileName: 'copy.xlsx', receivedAt: '2026-12-20T09:45:00.000Z' }],
    });
    expect(screen.getByTestId('same-file')).toHaveTextContent(
      'The same file was also taken in on Dec 20, 2026 as copy.xlsx.',
    );
  });

  it('says of a row who turned it down and why', async () => {
    const file = added();
    const [first, ...others] = file.rows;
    if (first === undefined) throw new Error('no row');
    const row = {
      ...first,
      status: 'rejected' as const,
      decided: { by: 'Head One', at: '2026-12-21T09:45:00.000Z', reason: 'A copy of the first' },
    };
    api.once(new RegExp(`${file.id}$`), () => ({
      status: 200,
      body: { ...file, rows: [row, ...others] },
    }));
    await open(file);
    await userEvent.click(
      within(screen.getByTestId('rows')).getByRole('button', { name: first.title }),
    );
    expect(await screen.findByTestId('row-became')).toHaveTextContent(
      'Turned down on Dec 21, 2026 by Head One: A copy of the first.',
    );
  });
});

describe('A record added by hand', () => {
  const vehicle = {
    vehicle: 'Trial Palm Program',
    vehicleType: 'vehicle_type.co_invest',
  };

  async function openPanel(kind: BookKind, name: string, mayClose = true): Promise<HTMLElement> {
    const record = api.records(kind).find(({ title }) => title === name);
    if (record === undefined) throw new Error(`no ${kind} named ${name}`);
    vi.spyOn(window, 'confirm').mockReturnValue(mayClose);
    renderWithQuery(
      <RecordPanel
        kind={kind}
        record={record}
        onSaid={() => undefined}
        onClosed={() => undefined}
      />,
    );
    return screen.findByTestId('origins');
  }

  it('says where it came from, and leads to where it is taken back', async () => {
    const form = entered('vehicle', vehicle);
    const origins = await openPanel('vehicle', vehicle.vehicle);
    expect(
      within(origins)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringMatching(
        /^Added in the Vehicle form, Dec 21, 2026 by Operations OneTake it back$/,
      ),
    ]);
    expect(within(origins).getByRole('link', { name: 'Take it back' })).toHaveAttribute(
      'href',
      `/data/files/${form.id}?takeBack=true`,
    );
    // The form above may be long: the top of the panel leads there.
    await press('Take it back');
    expect(origins).toHaveFocus();
  });

  it('names a file by its name, and a change by itself', async () => {
    const before = new Set(api.records('holding').map(({ id }) => id));
    const file = added();
    const known = api.records('holding').find(({ id }) => !before.has(id));
    if (known === undefined) throw new Error('no investment');
    const form = entered('holding', { investmentNumber: 'SB-977' }, known.id);
    const origins = await openPanel('holding', known.title);
    const [change, load] = within(origins).getAllByRole('listitem');
    expect(change).toHaveTextContent(/^Changed in the Holding form, .*Take back this change$/);
    expect(
      within(change ?? origins).getByRole('link', { name: 'Take back this change' }),
    ).toHaveAttribute('href', `/data/files/${form.id}?takeBack=true`);
    expect(load).toHaveTextContent(
      new RegExp(`^Added with ${file.fileName}, a file of 42 rows, .*Take the file back$`),
    );
  });

  it('is shown to an auditor without a way to take it back', async () => {
    entered('vehicle', vehicle);
    api.signIn(['auditor']);
    const origins = await openPanel('vehicle', vehicle.vehicle);
    expect(within(origins).getAllByRole('link')).toHaveLength(1);
    await press('Where it came from');
    expect(origins).toHaveFocus();
  });

  it('opens where it is taken back at once for whoever came for that', async () => {
    const form = entered('vehicle', vehicle);
    at.search = { takeBack: true };
    await open(form);
    expect(await within(section()).findByRole('list', { name: 'Leaves the book' })).toBeVisible();
    expect(listed('Leaves the book')).toEqual(['1 vehicleTrial Palm Program']);
    expect(within(section()).getByRole('heading', { name: 'Take it back' })).toBeVisible();
    expect(document.getElementById('take-back')).toHaveFocus();
  });

  it('gives a change back by saying what it said before', async () => {
    entered('vehicle', { ...vehicle, vintage: '2023' });
    const known = api.records('vehicle').find(({ title }) => title === vehicle.vehicle);
    const change = entered('vehicle', { vintage: '2024' }, known?.id);
    at.search = { takeBack: true };
    await open(change);
    expect(await within(section()).findByRole('list', { name: 'Goes back' })).toBeVisible();
    expect(listed('Goes back')).toEqual(['Vehicle: Trial Palm ProgramVintage: 2023 (now 2024)']);
    ask(change);
    approve(change);
    expect(api.records('vehicle').find(({ id }) => id === known?.id)?.values.vintage).toBe('2023');
  });
});

describe('What waits to be taken back', () => {
  it.each([
    ['Add files', AddFilesPage],
    ['Records', RecordsPage],
  ])('is found from %s', async (_name, Page) => {
    const file = added();
    api.signIn(['approver']);
    const { unmount } = renderWithQuery(<Page />);
    await screen.findByRole('table');
    expect(screen.queryByTestId('take-backs-waiting')).toBeNull();
    unmount();
    ask(file);
    api.signIn(['approver']);
    renderWithQuery(<Page />);
    const waits = await screen.findByTestId('take-backs-waiting');
    expect(waits).toHaveTextContent(
      `1 request to take something back waits for a decision: ${file.fileName}.`,
    );
    expect(within(waits).getByRole('link')).toHaveAttribute('href', `/data/files/${file.id}`);
  });

  it('is said of the file in the list of files taken in', async () => {
    const file = added();
    ask(file);
    renderWithQuery(<AddFilesPage />);
    expect(await screen.findByText('Waits to be taken back')).toBeVisible();
    cleanup();
    approve(file);
    api.signIn(['operations']);
    renderWithQuery(<AddFilesPage />);
    expect(await screen.findByText('Taken back')).toBeVisible();
    // The list as a file says the same of it.
    const { file: list } = await downloadOf('Files taken in');
    expect(differences(shownTable('Taken in before'), list)).toEqual([]);
  });

  it('is said to be in the book in part, where later work rests on some of it', async () => {
    const file = added();
    ask(file);
    approve(file);
    const after = done<BookFile>('GET', `${files}/${file.id}`);
    const said = done<{ items: IntakeFile[] }>('GET', '/api/v1/intake/files?source=book');
    const items = said.items.map((one) => ({ ...one, outcome: 'partly_taken_back' }));
    vi.restoreAllMocks();
    mockBookApi({ others: { '/api/v1/intake/files': { ...said, items } } });
    renderWithQuery(<AddFilesPage />);
    expect(await screen.findAllByText('Partly taken back')).toHaveLength(items.length);
    act(() => holdFiles([fileNamed(STAND_IN_FILES.holdings)]));
    const line = await screen.findByRole('list', { name: 'Files to add' });
    await waitFor(() => expect(line).toHaveTextContent('1 thing to settle'));
    const { key } = heldFile();
    act(() => markTaken(key, after));
    expect(line).toHaveTextContent('Partly taken back');
    expect(line).toHaveTextContent('What later work rests on stayed in the book.');
    expect(line).not.toHaveTextContent('Nothing of it is in the book');
  });
});
