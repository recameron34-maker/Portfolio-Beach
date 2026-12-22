import { describe, expect, it, vi } from 'vitest';
import { pageName } from './page-names.js';

// That every page has a name is checked beside the router, which knows them all.
vi.mock('./env.js', () => ({ previewMode: false, privateMode: true }));

const named = (...paths: string[]): (string | undefined)[] => paths.map(pageName);

describe('the names of the pages', () => {
  it('are the words of the menu, a tab with the area it belongs to', () => {
    expect(named('/', '/portfolio', '/portfolio/watchlist')).toEqual([
      'Home',
      'Portfolio',
      'Watchlist · Portfolio',
    ]);
    expect(named('/analytics', '/analytics/performance')).toEqual([
      'Analytics',
      'Performance · Analytics',
    ]);
    expect(named('/data/health', '/data/add', '/guide')).toEqual([
      'Data health',
      'Add files',
      'Guide',
    ]);
  });

  it('say of the page of a record what kind of record it is', () => {
    expect(named('/portfolio/$id/', '/portfolio/$id/performance')).toEqual([
      'Investment',
      'Performance · Investment',
    ]);
    expect(named('/sponsors/$id', '/data/files/$id')).toEqual(['Sponsor', 'File taken in']);
  });
});
