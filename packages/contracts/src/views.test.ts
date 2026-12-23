import { describe, expect, it } from 'vitest';
import { LISTS } from './lists.js';
import type { ListDefinition } from './lists.js';
import { PAGE_FILTERS, changeViewCommand, keepViewCommand, pageAddress } from './views.js';

/** What a page says in its address beside its filters: which view is open, and which part of a long list. */
const NOT_FILTERS = ['view', 'older', 'newer'];

describe('the pages a view is kept of', () => {
  it('are the ones with a list whose address narrows it, each with the filters of all its lists', () => {
    const lists: ListDefinition[] = Object.values(LISTS);
    const expected: Record<string, Set<string>> = {};
    for (const { page, filters } of lists)
      if (page !== undefined && filters !== undefined)
        for (const key of Object.keys(filters)) (expected[page] ??= new Set()).add(key);
    expect(
      Object.fromEntries(
        Object.entries(PAGE_FILTERS).map(([page, filters]) => [
          page,
          new Set(Object.keys(filters)),
        ]),
      ),
    ).toEqual(expected);
    expect(Object.keys(PAGE_FILTERS)).toContain('/admin/audit');
  });

  it('have no filter by the name of something else the address says', () => {
    for (const [page, filters] of Object.entries(PAGE_FILTERS))
      for (const key of NOT_FILTERS) expect(Object.keys(filters), page).not.toContain(key);
  });

  it('keep of an address what narrows the list and nothing else', () => {
    expect(
      pageAddress('/portfolio', { vintage: 2021, q: ' cedar ', view: 'all', status: 'sold' }),
    ).toEqual({ vintage: '2021', q: 'cedar' });
    expect(pageAddress('/no-such-page', { q: 'cedar' })).toEqual({});
  });
});

describe('keeping a view', () => {
  const view = { page: '/sponsors', name: 'Growth', filters: { q: 'growth' } };
  it('asks for a name and a page that has views', () => {
    expect(keepViewCommand.parse(view)).toEqual({ ...view, shared: false, first: false });
    expect(keepViewCommand.safeParse({ ...view, name: '  ' }).success).toBe(false);
    expect(keepViewCommand.safeParse({ ...view, page: '/admin/flags' }).success).toBe(false);
    expect(keepViewCommand.safeParse({ ...view, rows: [] }).success).toBe(false);
  });
  it('changes something or is refused', () => {
    expect(changeViewCommand.safeParse({}).success).toBe(false);
    expect(changeViewCommand.safeParse({ first: true }).success).toBe(true);
  });
});
