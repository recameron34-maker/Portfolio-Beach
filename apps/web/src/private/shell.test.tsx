import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearCredential, getCredential, setCredential } from '../app/session.js';
import { AppShell } from '../components/AppShell.js';
import { FocusManagerHost } from '../test/focus-manager.js';
import { BookDesk } from './desk.js';
import { DeskContext } from './desk-context.js';
import { leavePortal } from './leave.js';
import type { PrivateServer } from './server.js';
import { SmallEngine, SmallStore } from './test-portal.js';
import { setPlace } from '../test/router-mock.js';

vi.mock('../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);
vi.mock('./leave.js', () => ({ leavePortal: vi.fn() }));

/** The app's own frame around an empty page, for the owner. */
async function shell(ready = 'Take a second look'): Promise<BookDesk> {
  const store = new SmallStore();
  store.seat = { ...store.seat, role: 'owner' };
  const desk = await BookDesk.open({
    server: store as unknown as PrivateServer,
    makeEngine: () => Promise.resolve(new SmallEngine()),
    onNewBook: () => undefined,
  });
  setCredential('seat');
  // An answer takes a moment, as the engine's do: the frame is drawn in between.
  vi.stubGlobal('fetch', async (path: string) => {
    const second = getCredential() === 'second-look';
    await new Promise((resolve) => setTimeout(resolve, 20));
    if (path !== '/api/v1/auth/me') return Response.json({}, { status: 404 });
    return Response.json({
      userId: '00000000-0000-4000-8000-000000000001',
      externalId: 'seat:owner',
      displayName: second ? 'Alex Example, second look' : 'Alex Example',
      roles: ['deal_team'],
      clientIds: [],
      mockIdentity: false,
    });
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <FocusManagerHost>
        <DeskContext.Provider value={desk}>
          <AppShell />
        </DeskContext.Provider>
      </FocusManagerHost>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: ready });
  return desk;
}

afterEach(() => {
  cleanup();
  clearCredential();
  vi.unstubAllGlobals();
});

describe('the frame of every private page', () => {
  it('says whose book it is and whether it is saved, and leads to the versions and the team', async () => {
    await shell();
    const bar = within(screen.getByRole('banner'));
    expect(bar.getByText('Example Capital')).toBeInTheDocument();
    expect(bar.getByRole('link', { name: 'Nothing to save yet' })).toHaveAttribute('href', '/team');
    expect(screen.queryByText(/Prototype/)).toBeNull();
    const own = within(screen.getByRole('group', { name: 'Private portal' }));
    expect(own.getByRole('link', { name: 'Versions and team' })).toHaveAttribute('href', '/team');
    expect(own.getByRole('link', { name: 'Guide' })).toHaveAttribute('href', '/guide');
  });

  it('has what is used every day in sight, and the rest behind one line', async () => {
    await shell();
    const menu = screen.getByRole('navigation', { name: 'Main' });
    const seldom = within(menu).getByTestId('nav-seldom');
    const inSight = (): (string | null)[] =>
      [...menu.querySelectorAll('.pb-nav-label')]
        .filter((label) => !seldom.contains(label))
        .map((label) => label.textContent);
    // The areas of the seat come first once it is known whose it is.
    await vi.waitFor(() =>
      expect(inSight()).toEqual([
        'Home',
        'My work',
        'Team schedule',
        'Pipeline',
        'Portfolio',
        'Sponsors',
        'Analytics',
        'Documents',
        'Valuations',
        'Capital activity',
        'Reporting',
        'Investor relations',
        'Add files',
        'Records',
        'What is missing',
        'Guide',
        'Versions and team',
        'Preferences',
      ]),
    );
    expect(seldom).not.toHaveAttribute('open');
    expect(within(seldom).getByText('More')).toBeInTheDocument();
    expect(within(seldom).getByRole('link', { name: 'Admin', hidden: true })).toHaveAttribute(
      'href',
      '/admin/audit',
    );
    // On a page of these the line is open, so the menu shows where the person is.
    act(() => setPlace({ pathname: '/data/taxonomy' }));
    expect(seldom).toHaveAttribute('open');
    act(() => setPlace({ pathname: '/portfolio' }));
    expect(seldom).not.toHaveAttribute('open');
    await userEvent.click(within(seldom).getByText('More'));
    expect(seldom).toHaveAttribute('open');
    await userEvent.click(within(seldom).getByText('More'));
    expect(seldom).not.toHaveAttribute('open');
  });

  it("has the firm's logo in the menu on a phone, where the bar has no room for it", async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const desk = await shell('Open navigation');
    await act(() => desk.changeLogo(new File(['png'], 'first.png')));
    expect(screen.queryByRole('img', { name: 'Example Capital' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const menu = within(await screen.findByRole('dialog', { name: 'Navigation' }));
    expect(await menu.findByRole('img', { name: 'Example Capital' })).toHaveAttribute(
      'src',
      '/secret/team/logo?v=of first.png',
    );
  });

  it('keeps the keyboard on the button for a second look, there and back', async () => {
    await shell();
    await userEvent.click(screen.getByRole('button', { name: 'Take a second look' }));
    expect(await screen.findByText('Alex Example, second look')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to my seat' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText('Alex Example')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take a second look' })).toHaveFocus();
  });

  it('cuts the name short in a narrow bar, not the sign or a button', () => {
    const root = [resolve('apps/web/src'), resolve('src')].find((dir) => existsSync(dir)) ?? '';
    const css = (file: string): string => readFileSync(join(root, file), 'utf8');
    expect(css('private/private.css')).toMatch(
      /@media \(max-width: 760px\) \{[^}]*\.pb-topbar > \.pb-private-bar \{\s*flex: none;/,
    );
    expect(css('styles.css')).toMatch(
      /\.fui-Button\.pb-topbar-signout \{\s*flex: none;[^}]*white-space: nowrap;/,
    );
  });

  it('signs out through the private area', async () => {
    const desk = await shell();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await vi.waitFor(() => {
      expect(leavePortal).toHaveBeenCalledWith(desk);
    });
  });
});
