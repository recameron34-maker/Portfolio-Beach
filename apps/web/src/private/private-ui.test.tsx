import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Dialog, DialogSurface } from '@fluentui/react-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCredential, getCredential, setCredential } from '../app/session.js';
import { FocusManagerHost } from '../test/focus-manager.js';
import { renderWithQuery } from '../test/render.js';
import { BookDesk } from './desk.js';
import type { DeskView } from './desk.js';
import { DeskContext } from './desk-context.js';
import type { Engine } from './engine.js';
import { leavePortal } from './leave.js';
import { createPortalFetch } from './portal-fetch.js';
import { LockScreen, PrivatePortal } from './PrivatePortal.js';
import { ConfirmOwn, PrivateBar, PrivateNotices, SeatSwitch } from './PrivateBar.js';
import { SavedLine } from './SavedLine.js';
import { RefusedError, SignedOutError, UnreachableError } from './server.js';
import type { PrivateServer } from './server.js';
import { PortalStart } from './start.js';
import TeamPage from './TeamPage.js';
import { API, SmallEngine, SmallStore } from './test-portal.js';
import { activityDetail, momentOf, sizeOf } from './words.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

const ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const write = { method: 'POST', path: API, headers: {}, body: '{"name":"one"}' };

async function deskOver(store: SmallStore): Promise<BookDesk> {
  return BookDesk.open({
    server: store as unknown as PrivateServer,
    makeEngine: (): Promise<Engine> => Promise.resolve(new SmallEngine()),
    onNewBook: () => undefined,
  });
}
/** A desk that says this of itself, for the words of a state. */
async function deskSaying(view: Partial<DeskView>): Promise<BookDesk> {
  const desk = await deskOver(new SmallStore());
  vi.spyOn(desk, 'view', 'get').mockReturnValue({ ...desk.view, ...view });
  return desk;
}
function show(desk: BookDesk, ui: ReactNode, client = new QueryClient()) {
  return render(
    <QueryClientProvider client={client}>
      <FocusManagerHost>
        <DeskContext.Provider value={desk}>{ui}</DeskContext.Provider>
      </FocusManagerHost>
    </QueryClientProvider>,
  );
}

/** What the browser makes of a picture; jsdom opens none. */
const pictures = vi.fn<(file: Blob) => Promise<ImageBitmap>>();

beforeEach(() => {
  pictures.mockReset().mockResolvedValue({ width: 400, height: 64, close: () => undefined });
  vi.stubGlobal('createImageBitmap', pictures);
  // jsdom has no modal dialogs: enough of them to see one open and close.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  clearCredential();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('opening the portal', () => {
  const area = new URL('../', window.location.href).pathname;
  const starting = (answers: (path: string) => Response) => {
    vi.stubGlobal('fetch', (input: string) => Promise.resolve(answers(input.slice(area.length))));
    const engines: SmallEngine[] = [];
    const start = new PortalStart({
      makeEngine: () => {
        engines.push(new SmallEngine());
        return Promise.resolve(engines.at(-1)!);
      },
      queryClient: new QueryClient(),
      history: { location: { href: '/' }, replace: () => undefined },
    });
    return { start, engines };
  };
  const state = {
    seat: { id: 's', name: 'Alex Example', role: 'editor' },
    organization: 'Example Capital',
    remaining: 1_000,
    book: null,
  };

  it('shows the pages once the book is open, signed in to the engine as the seat', async () => {
    const { start, engines } = starting((path) =>
      path === 'book' ? new Response(null, { status: 204 }) : Response.json(state),
    );
    renderWithQuery(
      <PrivatePortal start={start}>
        <p>The pages</p>
      </PrivatePortal>,
    );
    expect(screen.getByRole('heading', { name: 'Opening the portal' })).toBeInTheDocument();
    expect(await screen.findByText('The pages')).toBeInTheDocument();
    expect(getCredential()).toBe('seat');
    expect(engines[0]?.started?.seat.name).toBe('Alex Example');
    const answer = await window.fetch(API, { headers: { authorization: 'Bearer seat' } });
    expect(await answer.json()).toEqual({ items: [] });
  });

  it('says why it did not open and tries again when asked', async () => {
    let up = false;
    const { start } = starting((path) =>
      !up
        ? new Response('', { status: 503 })
        : path === 'book'
          ? new Response(null, { status: 204 })
          : Response.json(state),
    );
    renderWithQuery(
      <PrivatePortal start={start}>
        <p>The pages</p>
      </PrivatePortal>,
    );
    expect(await screen.findByTestId('start-failed')).toHaveTextContent('does not answer');
    up = true;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('The pages')).toBeInTheDocument();
  });

  it('names the version that does not open, with what can be done about it', async () => {
    const book = { version: 7, base: 6, at: 1, by: 'Robin Sample', note: '', bytes: 2 };
    const { start } = starting((path) =>
      path === 'book'
        ? new Response('[]', { headers: { 'x-pb-book': encodeURIComponent(JSON.stringify(book)) } })
        : Response.json({ ...state, book }),
    );
    vi.spyOn(SmallEngine.prototype, 'start').mockRejectedValue(new Error('This book is damaged.'));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PrivatePortal start={start}>pages</PrivatePortal>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('start-failed')).toHaveTextContent('This book is damaged.');
    expect(screen.getByText(/^Version 7, saved by Robin Sample on /)).toBeVisible();
  });

  it('asks to sign in when there is no session', async () => {
    const { start } = starting(() => Response.json({ error: 'x' }, { status: 401 }));
    render(<PrivatePortal start={start}>pages</PrivatePortal>);
    expect(await screen.findByRole('heading', { name: 'Your sign-in has ended' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('gives the page back with the keyboard where it was, once the sign-in is there again', async () => {
    let signedIn = true;
    const { start } = starting((path) =>
      !signedIn
        ? Response.json({ error: 'Sign in first.' }, { status: 401 })
        : path === 'book'
          ? new Response(null, { status: 204 })
          : Response.json(state),
    );
    renderWithQuery(
      <PrivatePortal start={start}>
        <button type="button">One record</button>
      </PrivatePortal>,
    );
    const record = await screen.findByRole('button', { name: 'One record' });
    record.focus();
    signedIn = false;
    window.dispatchEvent(new Event('focus'));
    // A browser moves the keyboard into a modal dialog; jsdom has none.
    (await screen.findByRole('link', { name: 'Sign in again' })).focus();
    expect(record).not.toBeVisible();
    signedIn = true;
    await userEvent.click(screen.getByRole('button', { name: 'I have signed in' }));
    await waitFor(() => {
      expect(screen.queryByTestId('lock-screen')).toBeNull();
    });
    expect(record).toBeVisible();
    expect(record).toHaveFocus();
  });
});

describe('while the portal is open', () => {
  it('answers the API from the engine and lets every other address through', async () => {
    const desk = await deskOver(new SmallStore());
    const outside = vi.fn(() => Promise.resolve(new Response('file')));
    const portalFetch = createPortalFetch(desk, outside);
    const made = await portalFetch(API, { method: 'POST', body: '{"name":"one"}' });
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({ name: 'one' });
    expect(outside).not.toHaveBeenCalled();
    await portalFetch('./map.json');
    await portalFetch(`https://elsewhere.example${API}`);
    expect(outside).toHaveBeenCalledTimes(2);
    vi.spyOn(desk, 'request').mockResolvedValue({
      status: 204,
      headers: {},
      body: new Uint8Array(),
    });
    expect((await portalFetch(API, { method: 'DELETE' })).status).toBe(204);
    await expect(portalFetch(API, { signal: AbortSignal.abort() })).rejects.toThrow();
  });

  it('says in the bar whether everything is saved, aloud only when it is not', async () => {
    const store = new SmallStore();
    const desk = await deskOver(store);
    show(desk, <PrivateBar compact={false} />);
    expect(screen.getByText('Example Capital')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Nothing to save yet' })).toHaveAttribute(
      'href',
      '/team',
    );
    await act(async () => {
      await desk.request(write);
    });
    expect(screen.getByRole('link', { name: 'Saving' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('');
    store.reachable = false;
    await act(() => desk.saveNow());
    expect(screen.getByRole('link', { name: 'Not connected, 1 waiting' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Keep this tab open');
    store.reachable = true;
    await act(() => desk.saveNow());
    expect(screen.getByRole('link', { name: 'Saved' })).toBeInTheDocument();
  });

  it("shows the firm's logo in the place of its name, and the name when the picture does not come", async () => {
    const store = new SmallStore();
    const desk = await deskOver(store);
    show(desk, <PrivateBar compact={false} />);
    await act(() => desk.changeLogo(new File(['png'], 'first.png')));
    // Whoever hears the page instead of seeing it still hears whose portal it is.
    const logo = screen.getByRole('img', { name: 'Example Capital' });
    expect(logo).toHaveAttribute('src', '/secret/team/logo?v=of first.png');
    expect(logo.parentElement).toHaveClass('pb-private-mark');
    expect(screen.queryByText('Example Capital')).toBeNull();
    fireEvent.error(logo);
    expect(screen.getByText('Example Capital')).toBeVisible();
    // The next one is tried again.
    await act(() => desk.changeLogo(new File(['png'], 'second.png')));
    expect(screen.getByRole('img', { name: 'Example Capital' })).toHaveAttribute(
      'src',
      '/secret/team/logo?v=of second.png',
    );
    await act(() => desk.changeLogo(null));
    expect(screen.getByText('Example Capital')).toBeVisible();
  });

  it('covers everything when the sign-in ends, and carries on after the next one', async () => {
    const store = new SmallStore();
    const desk = await deskOver(store);
    await desk.request(write);
    store.signedIn = false;
    await desk.saveNow();
    show(desk, <LockScreen />);
    const lock = screen.getByTestId('lock-screen');
    expect(lock).toHaveAttribute('open');
    expect(lock).toHaveTextContent('1 change is waiting in this tab');
    expect(within(lock).getByRole('link', { name: 'Sign in again' })).toHaveAttribute(
      'href',
      '/secret/team/again',
    );
    // Closed by the browser, it stands there again.
    act(() => {
      lock.removeAttribute('open');
      lock.dispatchEvent(new Event('close'));
    });
    expect(lock).toHaveAttribute('open');
    store.signedIn = true;
    await userEvent.click(within(lock).getByRole('button', { name: 'I have signed in' }));
    await waitFor(() => {
      expect(desk.view).toMatchObject({ trouble: null, unsaved: 0 });
    });
  });

  it('says at the lock what asking again came to', async () => {
    const store = new SmallStore();
    const desk = await deskOver(store);
    store.signedIn = false;
    await desk.check();
    show(desk, <LockScreen />);
    const lock = within(screen.getByTestId('lock-screen'));
    const again = lock.getByRole('button', { name: 'I have signed in' });
    expect(lock.getByRole('status')).toHaveTextContent('');
    await userEvent.click(again);
    await waitFor(() => {
      expect(lock.getByRole('status')).toHaveTextContent('You are not signed in yet.');
    });
    store.reachable = false;
    await userEvent.click(again);
    await waitFor(() => {
      expect(lock.getByRole('status')).toHaveTextContent(
        'The private area does not answer. Check your connection, then try again.',
      );
    });
    store.reachable = true;
    await userEvent.click(again);
    await waitFor(() => {
      expect(lock.getByRole('status')).toHaveTextContent('You are not signed in yet.');
    });
  });

  it('lets the keyboard reach everything in the lock when a dialog of the app is under it', async () => {
    const store = new SmallStore();
    const desk = await deskOver(store);
    store.signedIn = false;
    await desk.check();
    const user = userEvent.setup();
    const Page = ({ locked }: { locked: boolean }): ReactNode => (
      <FocusManagerHost>
        <DeskContext.Provider value={desk}>
          <Dialog open>
            <DialogSurface>
              <button type="button">In the dialog</button>
            </DialogSurface>
          </Dialog>
          {locked ? <LockScreen /> : null}
        </DeskContext.Provider>
      </FocusManagerHost>
    );
    const { rerender } = render(<Page locked={false} />);
    await user.tab();
    (await screen.findByRole('button', { name: 'In the dialog' })).focus();
    rerender(<Page locked />);
    const lock = within(screen.getByTestId('lock-screen'));
    lock.getByText('Sign in again').focus();
    await user.tab();
    expect(lock.getByText('I have signed in')).toHaveFocus();
  });

  it('lets a person sign out whoever signed in from this browser after them', async () => {
    const store = Object.assign(new SmallStore(), {
      signOut: vi.fn(() => {
        store.signedIn = false;
        return Promise.resolve();
      }),
    });
    const desk = await deskOver(store);
    store.signedIn = false;
    await desk.check();
    show(desk, <LockScreen />);
    const lock = within(screen.getByTestId('lock-screen'));
    await userEvent.click(lock.getByRole('button', { name: 'I have signed in' }));
    expect(await lock.findByText(/^You are not signed in yet\./)).toBeInTheDocument();
    store.signedIn = true;
    store.seat = { id: 'seat-2', name: 'Kim Reader', role: 'reader' };
    await act(() => desk.check());
    expect(lock.getByText(/^This browser is signed in as Kim Reader now\./)).toBeInTheDocument();
    // Nobody asked about Kim yet.
    expect(lock.getByRole('status')).toHaveTextContent('');
    // The address to sign in again greets whoever is signed in, so it leads nowhere here.
    expect(lock.queryByRole('link', { name: 'Sign in again' })).toBeNull();
    await userEvent.click(lock.getByRole('button', { name: 'I have signed in' }));
    await waitFor(() => {
      expect(lock.getByRole('status')).toHaveTextContent(
        'This browser is still signed in as Kim Reader.',
      );
    });
    await userEvent.click(lock.getByRole('button', { name: 'Sign out Kim Reader' }));
    expect(await lock.findByRole('link', { name: 'Sign in again' })).toHaveFocus();
    expect(lock.getByRole('status')).toHaveTextContent('');
    expect(store.signOut).toHaveBeenCalledTimes(1);
    expect(desk.view.trouble).toEqual({ kind: 'signed-out' });
  });

  it('lets only the owner take a second look, on the page they are on', async () => {
    const editor = await deskOver(new SmallStore());
    const { unmount } = show(editor, <SeatSwitch />);
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    const store = new SmallStore();
    store.seat = { ...store.seat, role: 'owner' };
    setCredential('seat');
    const client = new QueryClient();
    const reset = vi.spyOn(client, 'resetQueries');
    show(await deskOver(store), <SeatSwitch />, client);
    await userEvent.click(screen.getByRole('button', { name: 'Take a second look' }));
    expect(getCredential()).toBe('second-look');
    expect(reset).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Back to my seat' }));
    expect(getCredential()).toBe('seat');
  });

  it('offers the owner that seat where a page says a second person confirms, and nobody else', async () => {
    const said = 'You entered this. A second person confirms it.';
    const { unmount } = show(await deskOver(new SmallStore()), <ConfirmOwn otherwise={said} />);
    expect(document.body).toHaveTextContent(said);
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    const store = new SmallStore();
    store.seat = { ...store.seat, role: 'owner' };
    setCredential('seat');
    show(
      await deskOver(store),
      <>
        <SeatSwitch />
        <main id="main" tabIndex={-1}>
          <ConfirmOwn otherwise={said} />
        </main>
      </>,
    );
    const page = within(screen.getByRole('main'));
    expect(page.getByText(/^You entered these figures\./)).toHaveTextContent(
      'You entered these figures. To confirm them yourself, take a second look: the audit trail says that you did.',
    );
    await userEvent.click(page.getByRole('button', { name: 'Take a second look' }));
    expect(getCredential()).toBe('second-look');
    // The button in the bar knows of it, and the keyboard is on the page and not lost.
    expect(screen.getByRole('button', { name: 'Back to my seat' })).toBeInTheDocument();
    expect(page.queryByRole('button')).toBeNull();
    // What was entered from the second seat is confirmed from the first one, and the page says so.
    expect(screen.getByRole('main')).toHaveTextContent(
      `${said} Go back to your seat to do it yourself.`,
    );
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('names the changes that no longer apply until the person has read them', async () => {
    const store = new SmallStore();
    store.saveAs('Robin Sample', [{ id: ID, name: 'shared' }]);
    const desk = await deskOver(store);
    await desk.request({ ...write, path: `${API}/${ID}`, headers: { 'if-match': '1' } });
    await desk.request(write);
    store.saveAs('Robin Sample', [{ id: ID, name: 'theirs', version: 2 }]);
    await desk.saveNow();
    show(desk, <PrivateNotices />);
    const news = screen.getByTestId('private-news');
    expect(news).toHaveTextContent('Robin Sample saved changes on');
    expect(news).toHaveTextContent('Your 1 unsaved change is kept.');
    expect(within(news).getByRole('listitem')).toHaveTextContent(
      'Valuations (one): Someone changed the record first.',
    );
    // Not "make them again": that would put them over what the colleague saved, unread.
    expect(news).toHaveTextContent(
      'These changes of yours were not kept. Look at the records, and make them again if they are still right:',
    );
    await userEvent.click(within(news).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('private-news')).toBeNull();
  });

  it('says whose version it is: a colleague’s, their own from elsewhere, or the last one again', async () => {
    const book = { version: 2, base: 1, at: 1_000, by: 'Alex Example', note: '', bytes: 1 };
    const lost = [{ what: 'Valuations', why: 'The portal refused it.' }];
    const words = async (news: DeskView['news']): Promise<string> => {
      const { unmount } = show(await deskSaying({ news }), <PrivateNotices />);
      const said = screen.getByTestId('private-news').textContent;
      unmount();
      return said;
    };
    expect(await words({ book: { ...book, by: 'Robin Sample' }, kept: 0, lost: [] })).toMatch(
      /^Robin Sample saved changes on .*, and this page shows them now\./,
    );
    expect(await words({ book, kept: 2, lost: [] })).toMatch(
      /^You saved changes elsewhere on .*, and this page shows them now\. Your 2 unsaved changes are kept\./,
    );
    expect(await words({ book: null, kept: 0, lost })).toMatch(
      /^The portal stopped in this tab and was started again on the last saved version\./,
    );
  });

  it('is heard as well as seen, and leaves the keyboard on the page once it is dismissed', async () => {
    const store = new SmallStore();
    const desk = await deskOver(store);
    show(
      desk,
      <main id="main" tabIndex={-1}>
        <PrivateNotices />
      </main>,
    );
    store.saveAs('Robin Sample', [{ id: ID, name: 'theirs' }]);
    // Only what appears inside a region that was there before is read out.
    const region = document.querySelector('[aria-live="polite"]');
    await act(() => desk.check());
    expect(within(region as HTMLElement).getByTestId('private-news')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('says what a stop means for the changes in the tab, and tries again before anything is lost', async () => {
    const trouble = {
      kind: 'stopped',
      message: 'This book was saved by a newer version.',
    } as const;
    const { unmount } = show(await deskSaying({ trouble }), <PrivateNotices />);
    expect(screen.getByTestId('portal-stopped')).toHaveTextContent(
      /^The portal has stopped in this tab\. This book was saved by a newer version\. *Try again *Reload the page$/,
    );
    unmount();
    const desk = await deskSaying({ trouble, unsaved: 2 });
    const again = vi.spyOn(desk, 'tryAgain').mockResolvedValue();
    show(desk, <PrivateNotices />);
    expect(screen.getByTestId('portal-stopped')).toHaveTextContent(
      'Your last 2 changes are not saved and are only in this tab: try again before you reload it.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('says on the page that changes are not saved once a second try did not get through either', async () => {
    const trouble = {
      kind: 'unreachable',
      why: 'The private store does not answer.',
      tries: 1,
      isSave: false,
    } as const;
    // One try that failed is most often a moment without a connection.
    const { unmount } = show(await deskSaying({ trouble, unsaved: 1 }), <PrivateNotices />);
    expect(screen.queryByTestId('not-saved-yet')).toBeNull();
    unmount();
    const desk = await deskSaying({ trouble: { ...trouble, tries: 2 }, unsaved: 2 });
    const again = vi.spyOn(desk, 'tryAgain').mockResolvedValue();
    const silent = show(desk, <PrivateNotices />);
    const notice = screen.getByTestId('not-saved-yet');
    expect(notice).toHaveTextContent(
      'Your last 2 changes are not saved yet and are only in this tab. The private store does not answer. Saving is tried again by itself: keep this tab open, or download a copy under Versions and team.',
    );
    expect(notice).not.toHaveTextContent('IT team');
    await userEvent.click(within(notice).getByRole('button', { name: 'Try again' }));
    expect(again).toHaveBeenCalledTimes(1);
    silent.unmount();
    // Where the store answers and only the save does not arrive, uploads are what is stopped.
    show(
      await deskSaying({ trouble: { ...trouble, tries: 2, isSave: true }, unsaved: 1 }),
      <PrivateNotices />,
    );
    expect(screen.getByTestId('not-saved-yet')).toHaveTextContent(
      `The private store can be read from here, but the last save did not reach it. Some company networks stop uploads: if this stays, ask your IT team to allow uploads to ${window.location.host}.`,
    );
  });

  it('says nothing over the page while nothing waits to be saved', async () => {
    const trouble = {
      kind: 'unreachable',
      why: 'The private store does not answer.',
      tries: 4,
      isSave: false,
    } as const;
    show(await deskSaying({ trouble, unsaved: 0 }), <PrivateNotices />);
    expect(screen.queryByTestId('not-saved-yet')).toBeNull();
  });

  it('says under what was just added whether it is saved, and when the tab can be closed', async () => {
    const store = new SmallStore();
    const desk = await deskOver(store);
    show(desk, <SavedLine />);
    // Nothing was ever saved and nothing waits: there is nothing to say.
    expect(screen.queryByTestId('saved-line')).toBeNull();
    await act(async () => {
      await desk.request(write);
    });
    expect(screen.getByTestId('saved-line')).toHaveTextContent(
      'Saving to your private store. Keep this tab open until it says saved.',
    );
    store.reachable = false;
    await act(() => desk.saveNow());
    expect(screen.getByTestId('saved-line')).toHaveTextContent('Not saved yet.');
    store.reachable = true;
    await act(() => desk.saveNow());
    expect(screen.getByTestId('saved-line')).toHaveTextContent(
      /^Saved on .+\. You can close this tab\.$/,
    );
  });

  it('says nothing about saving to who saves nothing', async () => {
    const seat = { id: 'seat-9', name: 'Kim Reader', role: 'reader' } as const;
    const book = { version: 3, base: 2, at: 1_000, by: 'Alex Example', note: '', bytes: 4 };
    show(await deskSaying({ seat, book }), <SavedLine />);
    expect(screen.queryByTestId('saved-line')).toBeNull();
  });

  it('says on the page what the store refuses, how to keep the work, and tries again', async () => {
    const desk = await deskSaying({
      trouble: { kind: 'refused', message: 'The book is larger than the private store takes.' },
      unsaved: 1,
    });
    const again = vi.spyOn(desk, 'tryAgain').mockResolvedValue();
    show(desk, <PrivateNotices />);
    const refused = screen.getByTestId('save-refused');
    expect(refused).toHaveTextContent(
      'Your last change is only in this tab: the private store did not take it. The book is larger than the private store takes. Do not close the tab: you can download a copy under Versions and team.',
    );
    expect(within(refused).getByRole('link', { name: 'Versions and team' })).toHaveAttribute(
      'href',
      '/team',
    );
    await userEvent.click(within(refused).getByRole('button', { name: 'Try again' }));
    expect(again).toHaveBeenCalledTimes(1);
  });
});

describe('versions and team', () => {
  const people = (store: SmallStore) =>
    Object.assign(store, {
      members: vi.fn(() =>
        Promise.resolve([
          { id: 'm1', alias: 'Robin Sample', role: 'reviewer', expires: 1_000, enrolled: 0 },
        ]),
      ),
      invite: vi.fn(() => Promise.resolve({ code: 'c0de-for-kim', expires: 2_000 })),
      revoke: vi.fn(() => Promise.resolve()),
      extend: vi.fn(() => Promise.resolve()),
      rename: vi.fn(() => Promise.resolve()),
      nameFirm: vi.fn(() => Promise.resolve()),
      activity: vi.fn(() =>
        Promise.resolve([{ at: 5, actor: 'Robin Sample', action: 'Signed in', detail: '' }]),
      ),
    });

  it('goes back to an earlier version after asking', async () => {
    const store = people(new SmallStore());
    store.seat = { ...store.seat, role: 'owner' };
    store.saveAs('Robin Sample', [{ id: ID, name: 'first' }]);
    store.saveAs('Robin Sample', [{ id: ID, name: 'second' }]);
    const desk = await deskOver(store);
    show(desk, <TeamPage />);
    const table = await screen.findByRole('table', { name: 'Saved versions' });
    // The newest version is the one on the page: there is nothing to go back to.
    expect(within(table).queryByRole('button', { name: 'Go back to version 2' })).toBeNull();
    await userEvent.click(within(table).getByRole('button', { name: 'Go back to version 1' }));
    const ask = screen.getByRole('dialog');
    expect(ask).toHaveTextContent('for everyone on the team');
    expect(store.newest?.version).toBe(2);
    await userEvent.click(within(ask).getByRole('button', { name: 'Go back' }));
    expect(await screen.findByText(/back at version 1, saved as the newest one/)).toBeVisible();
    expect(desk.view.book?.version).toBe(3);
  });

  it('invites a person, shows the invitation once, and removes access after asking', async () => {
    const store = people(new SmallStore());
    store.seat = { ...store.seat, role: 'owner' };
    const desk = await deskOver(store);
    const teamChanged = vi.spyOn(desk, 'teamChanged');
    const client = new QueryClient();
    // A page that was open before: whom it offers may be somebody else now.
    client.setQueryData(['people'], []);
    show(desk, <TeamPage />, client);
    const table = await screen.findByRole('table', { name: 'People with access' });
    expect(table).toHaveTextContent('Not signed in yet');
    await userEvent.type(screen.getAllByRole('textbox', { name: 'Name' })[0]!, 'Kim Reader');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Role' }), 'reader');
    await userEvent.click(screen.getByRole('button', { name: 'Invite' }));
    expect(await screen.findByTestId('invitation')).toHaveTextContent('/join#c0de-for-kim');
    expect(store.invite).toHaveBeenCalledWith('Kim Reader', 'reader');
    // Kim can be given something to do at once, and before the first sign-in.
    expect(teamChanged).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(client.getQueryState(['people'])?.isInvalidated).toBe(true);
    });
    await userEvent.click(screen.getByRole('button', { name: 'I have sent it' }));
    expect(screen.queryByText(/c0de-for-kim/)).toBeNull();
    await userEvent.click(
      within(table).getByRole('button', { name: 'Remove access, Robin Sample' }),
    );
    expect(store.revoke).not.toHaveBeenCalled();
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove access' }),
    );
    await waitFor(() => {
      expect(store.revoke).toHaveBeenCalledWith('m1');
    });
    await waitFor(() => {
      expect(teamChanged).toHaveBeenCalledTimes(2);
    });
  });

  it("takes the owner's own new name into the open book", async () => {
    const store = people(new SmallStore());
    store.seat = { ...store.seat, role: 'owner' };
    store.rename.mockImplementation(() => {
      store.team = [{ id: 'seat-1', name: 'Alex Example-Smith' }];
      return Promise.resolve();
    });
    const desk = await deskOver(store);
    const teamChanged = vi.spyOn(desk, 'teamChanged');
    show(desk, <TeamPage />);
    const field = screen.getByDisplayValue('Alex Example');
    await userEvent.clear(field);
    await userEvent.type(field, 'Alex Example-Smith');
    await userEvent.click(screen.getByRole('button', { name: 'Save the name' }));
    expect(
      await screen.findByText(/^Your name is Alex Example-Smith now, on what you did before/),
    ).toBeVisible();
    expect(teamChanged).toHaveBeenCalledTimes(1);
  });

  it("puts the firm's name right, at the top of every page", async () => {
    const store = people(new SmallStore());
    store.seat = { ...store.seat, role: 'owner' };
    const desk = await deskOver(store);
    show(desk, <TeamPage />);
    const field = screen.getByRole('textbox', { name: 'Name of the firm or team' });
    expect(field).toHaveValue('Example Capital');
    const save = screen.getByRole('button', { name: "Save the firm's name" });
    expect(save).toHaveAttribute('aria-disabled', 'true');
    await userEvent.clear(field);
    await userEvent.type(field, ' Example Capital (Sample) ');
    await userEvent.click(save);
    expect(
      await screen.findByText(/^The name is Example Capital \(Sample\) now\. Colleagues see it/),
    ).toBeVisible();
    expect(store.nameFirm).toHaveBeenCalledWith('Example Capital (Sample)');
    expect(desk.view.organization).toBe('Example Capital (Sample)');
  });

  /** The page of the owner, over two versions somebody else saved. */
  const ownersPage = async () => {
    const store = people(new SmallStore());
    store.seat = { ...store.seat, role: 'owner' };
    store.saveAs('Robin Sample', [{ id: ID, name: 'first' }]);
    store.saveAs('Robin Sample', [{ id: ID, name: 'second' }]);
    const desk = await deskOver(store);
    show(desk, <TeamPage />, new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    return { store, desk, user: userEvent.setup() };
  };
  const button = (name: string): Promise<HTMLElement> => screen.findByRole('button', { name });

  it('says what the last thing asked for came to, not one before it', async () => {
    const { store, user } = await ownersPage();
    await user.click(await button('Go back to version 1'));
    await user.click(await button('Go back'));
    expect(await screen.findByText(/^The portal is back at version 1/)).toBeVisible();
    vi.spyOn(store, 'open').mockResolvedValueOnce(null);
    await user.click(await button('Download version 2'));
    expect(await screen.findByText('This version is no longer kept.')).toBeVisible();
    expect(screen.queryByText(/^The portal is back at version 1/)).toBeNull();

    await user.click(await button('Extend access, Robin Sample'));
    expect(await screen.findByText(/another 30 days/)).toBeVisible();
    await user.type(screen.getAllByRole('textbox', { name: 'Name' })[0]!, 'Kim Reader');
    await user.click(await button('Invite'));
    expect(await screen.findByText(/^Kim Reader is invited\. Send them/)).toBeVisible();
    expect(screen.queryByText(/another 30 days/)).toBeNull();
  });

  it('keeps the list and the keyboard where they are while the next version is saved', async () => {
    const { store, desk } = await ownersPage();
    (await button('Download version 2')).focus();
    let answer = (): void => undefined;
    const read = store.versions.bind(store);
    vi.spyOn(store, 'versions').mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        answer = resolve;
      });
      return read();
    });
    await act(async () => {
      await desk.request(write);
      await desk.saveNow();
    });
    expect(desk.view.book?.version).toBe(3);
    expect(await button('Download version 2')).toHaveFocus();
    answer();
    expect(await button('Download version 3')).toBeVisible();
    expect(await button('Download version 2')).toHaveFocus();
  });

  it('leaves the keyboard on the button that was pressed, whatever it was asked', async () => {
    const { store, user } = await ownersPage();
    const back = await button('Go back to version 1');
    // The focus manager gives the focus back to those who move with the keyboard.
    await user.tab();
    back.focus();
    await user.keyboard('{Enter}');
    (await button('Cancel')).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(back).toHaveFocus();
    });
    await user.keyboard('{Enter}');
    (await button('Go back')).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(/^The portal is back at version 1/)).toBeVisible();
    await waitFor(() => {
      expect(back).toHaveFocus();
    });

    let answer = (): void => undefined;
    store.extend.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
    );
    const extend = await button('Extend access, Robin Sample');
    extend.focus();
    await user.keyboard('{Enter}');
    // Pressed again while the store has not answered, it asks nothing twice.
    await user.keyboard('{Enter}');
    expect(store.extend).toHaveBeenCalledTimes(1);
    // A browser takes the focus off a button that is switched off. This one only says that it is.
    expect(extend).toBeEnabled();
    expect(extend).toHaveAttribute('aria-disabled', 'true');
    expect(extend).toHaveFocus();
    answer();
    expect(await screen.findByText(/another 30 days/)).toBeVisible();
    expect(extend).toHaveFocus();
  });

  it('gives the keyboard another place when a button goes with what it did', async () => {
    const { store, desk, user } = await ownersPage();
    const press = async (name: string): Promise<void> => {
      (await button(name)).focus();
      await user.keyboard('{Enter}');
    };
    for (let n = 0; n < 12; n += 1) store.saveAs('Robin Sample', [{ id: ID, name: `more ${n}` }]);
    await act(() => desk.check());
    await press('Show all 14');
    expect(await button('Show the last 12')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Go back to version 1' })).toBeVisible();

    await user.type(screen.getAllByRole('textbox', { name: 'Name' })[0]!, 'Kim Reader{Enter}');
    await press('I have sent it');
    expect(await button('Invite')).toHaveFocus();

    store.members.mockResolvedValue([]);
    await press('Remove access, Robin Sample');
    await press('Remove access');
    expect(await screen.findByText('Only you so far')).toBeVisible();
    expect(await button('Invite')).toHaveFocus();
  });

  it('offers another try where a list could not be read', async () => {
    const store = people(new SmallStore());
    store.saveAs('Robin Sample', [{ id: ID, name: 'first' }]);
    vi.spyOn(store, 'versions').mockRejectedValueOnce(new UnreachableError());
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    show(await deskOver(store), <TeamPage />, client);
    expect(await screen.findByText('Could not read the saved versions')).toBeVisible();
    await userEvent.click(await button('Try again'));
    expect(await screen.findByRole('table', { name: 'Saved versions' })).toBeVisible();
  });

  it('covers the page when what was asked for finds the sign-in ended', async () => {
    const { store, desk, user } = await ownersPage();
    store.extend.mockRejectedValueOnce(new SignedOutError());
    const extend = await button('Extend access, Robin Sample');
    store.signedIn = false;
    await user.click(extend);
    await waitFor(() => {
      expect(desk.view.trouble).toEqual({ kind: 'signed-out' });
    });
  });

  it('asks before a copy takes the place of what the team sees', async () => {
    const { store, desk, user } = await ownersPage();
    const copy = new File([(await store.open(1))!.bytes as BlobPart], 'sample.pbbook');
    const choose = await screen.findByLabelText(/^Open a copy you downloaded/);
    await user.upload(choose, copy);
    expect(await screen.findByRole('dialog')).toHaveTextContent('for everyone on the team');
    await user.click(await button('Cancel'));
    expect(store.newest?.version).toBe(2);
    await user.upload(choose, copy);
    let answer = (): void => undefined;
    vi.spyOn(store, 'state').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => {
            resolve(store.state());
          };
        }),
    );
    await user.click(await button('Open the copy'));
    // It says that it is busy; switched off, the keyboard would be thrown off it.
    expect(choose).toBeEnabled();
    expect(choose).toHaveAttribute('aria-disabled', 'true');
    answer();
    expect(
      await screen.findByText('sample.pbbook is open now and saved as the newest version.'),
    ).toBeVisible();
    expect(desk.view.book?.version).toBe(3);
  });

  it("lets the owner give the firm's logo, change it and take it away", async () => {
    const { store, desk, user } = await ownersPage();
    const choose = (): Promise<HTMLElement> => screen.findByLabelText(/^(?:Add|Replace) the logo/);
    expect(await choose()).toHaveAccessibleName('Add the logo');
    expect(screen.getByRole('link', { name: 'Logos' })).toHaveAttribute('href', '/data/logos');
    expect(screen.queryByRole('button', { name: 'Take the logo away' })).toBeNull();
    await user.upload(await choose(), new File(['png'], 'first.png', { type: 'image/png' }));
    expect(
      await screen.findByText(
        'first.png is the logo now. Everyone who is signed in sees it within a minute.',
      ),
    ).toBeVisible();
    expect(desk.view.logo?.sha).toBe('of first.png');
    expect(screen.getByRole('img', { name: 'Example Capital' })).toBeVisible();
    expect(screen.getByText(/^Added by Alex Example, /)).toBeVisible();

    // What the store refuses is said in its own words, and the logo stays.
    store.refusal = new RefusedError('This is not a picture the portal can show.');
    expect(await choose()).toHaveAccessibleName('Replace the logo');
    await user.upload(await choose(), new File(['x'], 'other.png', { type: 'image/png' }));
    expect(await screen.findByText('This is not a picture the portal can show.')).toBeVisible();
    expect(desk.view.logo?.sha).toBe('of first.png');
    store.refusal = null;

    // The button goes with what it did, and the keyboard goes on to where a logo is given.
    (await button('Take the logo away')).focus();
    await user.keyboard('{Enter}');
    expect(
      await screen.findByText('The logo is gone. The portal shows the name in its place.'),
    ).toBeVisible();
    expect(desk.view.logo).toBeNull();
    expect(await choose()).toHaveFocus();
  });

  it('keeps the logo there is when the next picture does not open, or is a poster', async () => {
    const { desk, user } = await ownersPage();
    const choose = (): Promise<HTMLElement> => screen.findByLabelText(/^(?:Add|Replace) the logo/);
    const give = async (name: string): Promise<void> => {
      await user.upload(await choose(), new File(['png'], name, { type: 'image/png' }));
    };
    await give('first.png');
    await waitFor(() => expect(desk.view.logo?.sha).toBe('of first.png'));

    // Cut off on its way: its first bytes are those of a picture, which is all the store looks at.
    pictures.mockRejectedValueOnce(new DOMException('The source image could not be decoded.'));
    await give('cut.png');
    expect(await screen.findByText(/^cut\.png does not open as a picture/)).toHaveTextContent(
      'so nothing was changed',
    );
    // A page of one colour is a small file, and too much for a phone to open on every page.
    pictures.mockResolvedValueOnce({ width: 20_000, height: 9_000, close: () => undefined });
    await give('poster.png');
    expect(await screen.findByText(/^poster\.png is 20,000 by 9,000 pixels/)).toBeVisible();
    expect(desk.view.logo?.sha).toBe('of first.png');

    await give('second.png');
    expect(await screen.findByText(/^second\.png is the logo now\./)).toBeVisible();
    expect(desk.view.logo?.sha).toBe('of second.png');
  });

  it('gives a message to send, with the link and what to do with it', async () => {
    const { user } = await ownersPage();
    const copy = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockRejectedValueOnce(new Error('not allowed'));
    await user.type(screen.getAllByRole('textbox', { name: 'Name' })[0]!, 'Kim Reader');
    await user.click(await button('Invite'));
    const shown = await screen.findByTestId('invitation');
    await user.click(await button('Copy the invitation'));
    expect(await screen.findByText(/Select the invitation and copy it yourself/)).toBeVisible();
    await user.click(await button('Copy the invitation'));
    expect(await button('Copied')).toBeVisible();
    expect(screen.queryByText(/Select the invitation and copy it yourself/)).toBeNull();
    const text = copy.mock.lastCall?.[0] ?? '';
    expect(shown.textContent).toContain(text);
    expect(text).toMatch(/^Hello Kim Reader,/);
    // On a line of its own, so that a mail program makes a link of the whole of it.
    expect(text.split('\n')).toContain(`${window.location.origin}/join#c0de-for-kim`);
    expect(text).toMatch(/1\. .*\n2\. .*authenticator app.*\n3\. .*six digits/);
    expect(text).toContain(`It works until ${momentOf(2_000)}`);
  });

  it('names roles, people and room in its own words', async () => {
    expect(activityDetail('Robin Sample · reader')).toBe('Robin Sample, viewer');
    expect(activityDetail('Robin Sample')).toBe('Robin Sample');
    expect([0, 1, 3 * 1024 ** 2, 1023 * 1024 ** 2, 4 * 1024 ** 3].map(sizeOf)).toEqual([
      '0 KB',
      '1 KB',
      '3.0 MB',
      '1023.0 MB',
      '4.0 GB',
    ]);
    const store = people(new SmallStore());
    store.seat = { ...store.seat, role: 'owner' };
    const [robin] = await store.members();
    const desk = await deskOver(store);
    for (const [count, words] of [
      [1, '1 person'],
      [2, '2 people'],
    ] as const) {
      store.members.mockResolvedValue(
        Array.from({ length: count }, (_none, n) => ({ ...robin!, id: `m${String(n)}` })),
      );
      const { unmount } = show(desk, <TeamPage />);
      expect(await screen.findByText(words)).toBeInTheDocument();
      unmount();
    }
  });

  it('says whether everything is saved, and which version is on the page', async () => {
    const store = people(new SmallStore());
    store.saveAs('Robin Sample', [{ id: ID, name: 'first' }]);
    const desk = await deskOver(store);
    show(desk, <TeamPage />);
    const now = screen.getByRole('table', { name: 'Now' });
    const says = (label: string): HTMLElement =>
      within(now).getByRole('rowheader', { name: label }).nextElementSibling as HTMLElement;
    expect(says('Your changes')).toHaveTextContent(/^Saved$/);
    expect(says('You are on')).toHaveTextContent('Version 1, saved by Robin Sample');
    store.reachable = false;
    await act(async () => {
      await desk.request(write);
      await desk.saveNow();
    });
    expect(says('Your changes')).toHaveTextContent('1 change not saved yet.');
  });

  it('shows each role what it may use', async () => {
    const sections = async (role: 'reader' | 'editor' | 'owner'): Promise<string[]> => {
      const store = people(new SmallStore());
      store.seat = { ...store.seat, role };
      const { unmount } = show(await deskOver(store), <TeamPage />);
      const found = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent ?? '');
      unmount();
      return found;
    };
    expect(await sections('reader')).toEqual(['Now']);
    expect((await sections('editor')).map((h) => h.split('the last')[0])).toEqual([
      'Now',
      'Saved versions',
      'Access and sign-in activity',
    ]);
    expect((await sections('owner')).map((h) => h.split('the last')[0])).toEqual([
      'Now',
      'Saved versions',
      'People with access',
      'Your name',
      "Your firm's name",
      "Your firm's logo",
      'Access and sign-in activity',
    ]);
  });
});

describe('signing out', () => {
  /** A store that ends the sign-in when asked, if it can be reached. */
  const leaving = async () => {
    const store = Object.assign(new SmallStore(), {
      signOut: vi.fn(() => {
        if (store.reachable) store.signedIn = false;
        return Promise.resolve();
      }),
    });
    const page = { ask: vi.fn(() => false), tell: vi.fn(), go: vi.fn() };
    setCredential('seat');
    return { store, page, desk: await deskOver(store) };
  };

  it('saves first, and asks before leaving changes behind', async () => {
    const { store, page, desk } = await leaving();
    await desk.request(write);
    store.refusal = new RefusedError('The book is larger than the private store takes.');
    await leavePortal(desk, page);
    expect(page.ask).toHaveBeenCalledWith('1 change could not be saved. Sign out and lose it?');
    expect(store.signOut).not.toHaveBeenCalled();
    expect(page.go).not.toHaveBeenCalled();
    store.refusal = null;
    await leavePortal(desk, page);
    expect(store.newest?.version).toBe(1);
    expect(page.ask).toHaveBeenCalledTimes(1);
    expect(store.signOut).toHaveBeenCalledTimes(1);
    expect(getCredential()).toBeNull();
    expect(page.go).toHaveBeenCalledWith(new URL('./', window.location.href).href);
    expect(desk.waiting).toBe(0);
  });

  it('stays, with everything, when the private area did not hear it, and says so', async () => {
    const { store, page, desk } = await leaving();
    await desk.request(write);
    page.ask.mockReturnValue(true);
    store.reachable = false;
    await leavePortal(desk, page);
    expect(page.tell).toHaveBeenCalledWith(
      'The private area did not answer, so this browser is still signed in. Check your connection, then sign out again.',
    );
    expect(page.go).not.toHaveBeenCalled();
    expect(getCredential()).toBe('seat');
    expect(desk.waiting).toBe(1);
    store.reachable = true;
    await leavePortal(desk, page);
    expect(store.newest?.version).toBe(1);
    expect(page.tell).toHaveBeenCalledTimes(1);
    expect(page.go).toHaveBeenCalledTimes(1);
  });
});
