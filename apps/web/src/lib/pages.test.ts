import { describe, expect, it } from 'vitest';
import { everyPage, everyRow } from './pages.js';
import type { ListPage } from './pages.js';

const PAGES: Record<string, ListPage<string>> = {
  first: { items: ['a', 'b'], nextCursor: 'p2' },
  p2: { items: ['c'], nextCursor: 'p3' },
  p3: { items: [], nextCursor: null },
};
const page = (cursor: string | undefined): ListPage<string> => PAGES[cursor ?? 'first']!;

describe('a list that answers a page at a time', () => {
  it('is read to its end on its cursor, and refused when it never ends', async () => {
    const asked: (string | undefined)[] = [];
    await expect(
      everyPage((cursor) => {
        asked.push(cursor);
        return Promise.resolve(page(cursor));
      }),
    ).resolves.toEqual(['a', 'b', 'c']);
    expect(asked).toEqual([undefined, 'p2', 'p3']);
    // A cursor that comes back again, or a list longer than the page cap, is a fault, not a range.
    await expect(
      everyPage(() => Promise.resolve({ items: ['x'], nextCursor: 'again' })),
    ).rejects.toThrow('did not end');
    let n = 0;
    await expect(
      everyPage(() => {
        n += 1;
        return Promise.resolve({ items: [n], nextCursor: `p${n}` });
      }),
    ).rejects.toThrow('did not end');
  });

  it('is read on from the pages that are shown', async () => {
    const asked: string[] = [];
    const ask = (cursor: string): Promise<ListPage<string>> => {
      asked.push(cursor);
      return Promise.resolve(page(cursor));
    };
    await expect(everyRow([page(undefined)], ask)).resolves.toEqual(['a', 'b', 'c']);
    await expect(everyRow([page(undefined), page('p2')], ask)).resolves.toEqual(['a', 'b', 'c']);
    expect(asked).toEqual(['p2', 'p3', 'p3']);
    asked.length = 0;
    await expect(everyRow([{ items: ['a'], nextCursor: null }], ask)).resolves.toEqual(['a']);
    await expect(everyRow([], ask)).resolves.toEqual([]);
    expect(asked).toEqual([]);
  });
});
