import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { BookDesk } from '../private/desk.js';
import { DeskContext } from '../private/desk-context.js';
import type { PrivateServer } from '../private/server.js';
import { SmallEngine, SmallStore } from '../private/test-portal.js';
import { router } from './router.js';
import { clearCredential, setCredential } from './session.js';

vi.mock('./env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('../pages/Home.js', () => ({ HomePage: () => 'Home' }));

afterEach(() => {
  cleanup();
  clearCredential();
  vi.unstubAllGlobals();
});

it('opens the guide at its own address', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({}, { status: 404 })));
  vi.stubGlobal('scrollTo', () => undefined);
  const desk = await BookDesk.open({
    server: new SmallStore() as unknown as PrivateServer,
    makeEngine: () => Promise.resolve(new SmallEngine()),
    onNewBook: () => undefined,
  });
  setCredential('seat');
  router.history.push('/guide');
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DeskContext.Provider value={desk}>
        <RouterProvider router={router} />
      </DeskContext.Provider>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('heading', { level: 1, name: 'Guide' })).toBeInTheDocument();
});
