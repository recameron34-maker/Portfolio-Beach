import { describe, expect, it } from 'vitest';
import { LISTS, listAddress } from './lists.js';
import type { ListDefinition, ListFilter } from './lists.js';
import { API_PREFIX } from './route.js';
import { ROUTES } from './routes.js';

const VEHICLE = '0a5bd4a6-6f0a-4b2e-9a55-0c4c5a4a3d11';

describe('what the address of a list keeps', () => {
  it('keeps the filters the list has and the values they can hold, and drops the rest', () => {
    expect(
      listAddress('notices', {
        q: '  Trial Cedar ',
        state: 'Received',
        type: 'notice_type.capital_call',
        vehicle: VEHICLE,
        settled: 'no',
        page: '3',
      }),
    ).toEqual({
      q: 'Trial Cedar',
      state: 'Received',
      type: 'notice_type.capital_call',
      vehicle: VEHICLE,
      settled: 'no',
    });
    expect(
      listAddress('notices', {
        q: '   ',
        state: 'Issued',
        type: 'capital call',
        vehicle: 'Sample Beach Co-Invest I',
        settled: 'maybe',
      }),
    ).toEqual({});
    expect(listAddress('documents', { period: '2025-06-31' })).toEqual({});
    expect(listAddress('documents', { period: '2025-06-30' })).toEqual({ period: '2025-06-30' });
  });

  it('reads a number or a yes as the text that was typed, as a router hands them over', () => {
    expect(listAddress('vehicles', { q: 2021 })).toEqual({ q: '2021' });
    expect(listAddress('vehicles', { q: true })).toEqual({ q: 'true' });
    expect(listAddress('vehicles', { q: { a: 1 } })).toEqual({});
    expect(listAddress('vehicles', { q: null })).toEqual({});
  });

  it('keeps the order and the grouping of the positions, and no other', () => {
    expect(listAddress('positions', { sort: '-nav', group: 'sponsor', vintage: 2021 })).toEqual({
      sort: '-nav',
      group: 'sponsor',
      vintage: '2021',
    });
    expect(listAddress('positions', { sort: 'colour', group: 'nav', vintage: '21' })).toEqual({});
  });
});

describe('the lists of the portal', () => {
  const lists = Object.entries<ListDefinition>(LISTS);

  it('are each answered by a route that is read', () => {
    for (const [name, { route }] of lists)
      expect(
        ROUTES.some(({ method, path }) => method === 'GET' && path === `${API_PREFIX}${route}`),
        name,
      ).toBe(true);
  });

  it('share a filter of the address with another list of their page only when it is the same one', () => {
    const seen = new Map<string, ListFilter>();
    for (const [name, { page, filters = {} }] of lists)
      for (const [key, filter] of Object.entries(filters)) {
        if (page === undefined) continue;
        const other = seen.get(`${page} ${key}`);
        if (other !== undefined) expect(filter, `${name}.${key}`).toEqual(other);
        seen.set(`${page} ${key}`, filter);
      }
  });

  it('are each called by what can name the sheet of their rows', () => {
    const refused = Object.values(LISTS).filter(
      ({ title }) => title.length > 31 || /[\\/?*[\]:]/.test(title),
    );
    expect(refused).toEqual([]);
  });

  it('say what each filter is called, and the values of a choice', () => {
    for (const [name, { filters = {} }] of lists)
      for (const [key, filter] of Object.entries(filters)) {
        expect(filter.label, `${name}.${key}`).not.toBe('');
        expect(filter.values !== undefined, `${name}.${key}`).toBe(filter.kind === 'choice');
      }
  });
});
