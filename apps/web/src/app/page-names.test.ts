import { describe, expect, it, vi } from 'vitest';
import type * as PageNames from './page-names.js';

const names = async (privateMode: boolean): Promise<typeof PageNames> => {
  vi.resetModules();
  vi.doMock('./env.js', () => ({ previewMode: false, privateMode }));
  return import('./page-names.js');
};

describe('the names of the pages', () => {
  it.each([
    { build: 'the app', privateMode: false, own: ['/guide', '/team'] },
    { build: 'the private portal', privateMode: true, own: [] },
  ])('leave no page of $build without one', async ({ privateMode, own }) => {
    const { pageName } = await names(privateMode);
    const { router } = await import('./router.js');
    const unnamed = Object.keys(router.routesByPath).filter((path) => pageName(path) === undefined);
    expect(unnamed).toEqual(own);
  });

  it('are the words of the menu, a tab with the area it belongs to', async () => {
    const { pageName } = await names(true);
    expect(
      [
        '/',
        '/portfolio',
        '/portfolio/watchlist',
        '/analytics',
        '/analytics/performance',
        '/data/health',
        '/data/add',
        '/guide',
      ].map(pageName),
    ).toEqual([
      'Home',
      'Portfolio',
      'Watchlist · Portfolio',
      'Analytics',
      'Performance · Analytics',
      'Data health',
      'Add files',
      'Guide',
    ]);
  });

  it('say of the page of a record what kind of record it is', async () => {
    const { pageName } = await names(true);
    expect(
      ['/portfolio/$id/', '/portfolio/$id/performance', '/sponsors/$id', '/data/files/$id'].map(
        pageName,
      ),
    ).toEqual(['Investment', 'Performance · Investment', 'Sponsor', 'File taken in']);
  });
});
