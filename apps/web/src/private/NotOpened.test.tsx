import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FocusManagerHost } from '../test/focus-manager.js';
import { downloadBytes } from '../lib/download.js';
import { NotOpened } from './NotOpened.js';
import { Rescue } from './rescue.js';
import type { PrivateServer } from './server.js';
import { SmallEngine, SmallStore } from './test-portal.js';

vi.mock('../lib/download.js', () => ({ downloadBytes: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** Two saved versions, and the page of a person on whose computer the second did not open. */
async function stuck(
  role: 'owner' | 'editor' | 'reviewer' | 'reader',
  engine = (): SmallEngine => new SmallEngine(),
) {
  const store = new SmallStore();
  store.seat = { ...store.seat, role };
  store.saveAs('Robin Sample', [{ id: 'a', name: 'one' }]);
  store.saveAs('Kim Example', [{ id: 'a', name: 'two' }]);
  const rescue = new Rescue({
    server: store as unknown as PrivateServer,
    makeEngine: () => Promise.resolve(engine()),
    state: await store.state(),
    book: store.newest!,
    why: 'This book is damaged.',
  });
  const onAgain = vi.fn();
  const versions = vi.spyOn(store, 'versions');
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <FocusManagerHost>
        <NotOpened rescue={rescue} onAgain={onAgain} />
      </FocusManagerHost>
    </QueryClientProvider>,
  );
  return { store, onAgain, versions, user: userEvent.setup() };
}
const press = async (name: string): Promise<void> => {
  await userEvent.click(await screen.findByRole('button', { name }));
};

describe('a saved book that does not open', () => {
  it('says which version it is, why it did not open and that it stays kept', async () => {
    await stuck('owner');
    expect(screen.getByTestId('start-failed')).toHaveTextContent('This book is damaged.');
    expect(screen.getByText(/^Version 2, saved by Kim Example on /)).toBeVisible();
    expect(screen.getByText(/stays in the private store as it was saved/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeEnabled();
  });

  it('lets the owner go back to a version before it, once that one has opened here', async () => {
    const opened: (Uint8Array | null)[] = [];
    const { store, onAgain } = await stuck('owner', () => {
      const engine = new SmallEngine();
      const start = engine.start.bind(engine);
      vi.spyOn(engine, 'start').mockImplementation((input) => {
        opened.push(input.book);
        return start(input);
      });
      return engine;
    });
    const table = await screen.findByRole('table', { name: 'Saved versions' });
    expect(within(table).queryByRole('button', { name: 'Go back to version 2' })).toBeNull();
    await press('Go back to version 1');
    const ask = await screen.findByRole('dialog');
    expect(ask).toHaveTextContent('when Robin Sample saved');
    expect(ask).toHaveTextContent('for everyone on the team');
    expect(store.newest?.version).toBe(2);
    await userEvent.click(within(ask).getByRole('button', { name: 'Go back' }));
    await vi.waitFor(() => {
      expect(onAgain).toHaveBeenCalledTimes(1);
    });
    expect(opened).toEqual([store.kept[0]?.bytes]);
    expect(store.newest).toMatchObject({ version: 3, note: 'Went back to version 1' });
  });

  it('changes nothing when the version before does not open here either', async () => {
    const { store, onAgain } = await stuck('owner', () => {
      const engine = new SmallEngine();
      engine.cannotOpen = 'This browser has no room.';
      return engine;
    });
    await press('Go back to version 1');
    await press('Go back');
    expect(
      await screen.findByText(
        'Version 1 does not open here either, so nothing was changed. The fault is then more likely in the portal or in this browser than in your records: try another browser or computer.',
      ),
    ).toBeVisible();
    expect(store.newest?.version).toBe(2);
    expect(onAgain).not.toHaveBeenCalled();
  });

  it('opens what someone else saved in the meantime rather than going back past it', async () => {
    const { store, onAgain } = await stuck('owner');
    await press('Go back to version 1');
    store.saveAs('Robin Sample', [{ id: 'a', name: 'three' }]);
    await press('Go back');
    await vi.waitFor(() => {
      expect(onAgain).toHaveBeenCalledTimes(1);
    });
    expect(store.newest).toMatchObject({ version: 3, by: 'Robin Sample', note: '' });
  });

  it('gives an editor every version to keep, and leaves going back to the owner', async () => {
    const { store } = await stuck('editor');
    await press('Download version 2');
    await vi.waitFor(() => {
      expect(downloadBytes).toHaveBeenCalledWith(
        expect.stringMatching(/^portfolio-beach-\d{4}-\d\d-\d\d-version-2\.pbbook$/),
        store.kept[1]?.bytes,
        'application/octet-stream',
      );
    });
    expect(screen.queryByRole('button', { name: /^Go back to version/ })).toBeNull();
    expect(screen.getByText(/Only the owner can go back to an earlier version/)).toBeVisible();
  });

  it('asks a viewer to tell the owner, and asks the store for no list', async () => {
    const { versions } = await stuck('reader');
    expect(screen.getByText(/Only the owner can go back to an earlier version/)).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
    expect(versions).not.toHaveBeenCalled();
  });

  it('says when the list of versions does not come, and asks again', async () => {
    const store = new SmallStore();
    store.seat = { ...store.seat, role: 'owner' };
    store.saveAs('Robin Sample', [{ id: 'a', name: 'one' }]);
    vi.spyOn(store, 'versions').mockRejectedValueOnce(new Error('The private store is busy.'));
    const rescue = new Rescue({
      server: store as unknown as PrivateServer,
      makeEngine: () => Promise.resolve(new SmallEngine()),
      state: await store.state(),
      book: store.newest!,
      why: 'This book is damaged.',
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <NotOpened rescue={rescue} onAgain={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Could not read the saved versions')).toBeVisible();
    expect(screen.getByText(/The private store is busy/)).toBeVisible();
    await press('Try again');
    expect(await screen.findByRole('table', { name: 'Saved versions' })).toBeVisible();
  });
});
