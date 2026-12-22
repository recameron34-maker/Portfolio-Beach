import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { pageName } from './page-names.js';
import { router } from './router.js';
import { clearCredential, setCredential } from './session.js';

vi.mock('../pages/Home.js', () => ({
  HomePage: () => {
    throw new Error('Failed to fetch dynamically imported module');
  },
}));
vi.mock('../pages/admin/Taxonomy.js', () => ({ TaxonomyPage: () => 'The taxonomy' }));

afterEach(() => {
  cleanup();
  clearCredential();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openTheApp(): void {
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({}, { status: 404 })));
  vi.stubGlobal('scrollTo', () => undefined);
  setCredential('someone.one');
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

it('keeps the frame around a page that fails, and the way to every other page', async () => {
  // React reports what a boundary catches; the test is about what is shown.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  openTheApp();
  expect(
    await screen.findByRole('heading', { level: 1, name: 'This page could not be shown' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  await router.navigate({ to: '/data/taxonomy' });
  await waitFor(() => {
    expect(screen.getByText('The taxonomy')).toBeInTheDocument();
  });
});

it('says inside the frame that an address has no page, with the way on', async () => {
  openTheApp();
  router.history.push('/portfolio-of-last-year/42');
  expect(
    await screen.findByRole('heading', { level: 1, name: 'There is no page at this address' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/');
});

it('says in the browser tab which page is open, and of a record only what kind it is', async () => {
  openTheApp();
  const titles: [string, string][] = [
    ['/data/taxonomy', 'Taxonomy | Portfolio Beach'],
    ['/portfolio/6f1d/valuations?asOf=2025-06-30', 'Valuations · Investment | Portfolio Beach'],
    ['/portfolio-of-last-year/42', 'No page here | Portfolio Beach'],
  ];
  for (const [address, title] of titles) {
    router.history.push(address);
    await waitFor(() => {
      expect(document.title).toBe(title);
    });
  }
});

it('has a name for the browser tab of every page', () => {
  const unnamed = Object.keys(router.routesByPath).filter((path) => pageName(path) === undefined);
  // The two of the private portal, which have no page here.
  expect(unnamed).toEqual(['/guide', '/team']);
});

it('has the pages of the private portal in no other build', async () => {
  openTheApp();
  for (const own of ['/guide', '/team']) {
    router.history.push('/data/taxonomy');
    expect(await screen.findByText('The taxonomy')).toBeInTheDocument();
    router.history.push(own);
    expect(await screen.findByText('There is no page at this address')).toBeInTheDocument();
  }
});
