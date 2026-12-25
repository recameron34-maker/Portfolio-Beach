import { describe, expect, it, vi } from 'vitest';
import {
  ADMIN_TABS,
  ANALYTICS_TABS,
  BOOK_LINKS,
  CAPITAL_TABS,
  DATA_LINKS,
  DOCUMENTS_TABS,
  NAV_GROUPS,
} from '../app/nav.js';
import { focusOf, navFor, ROLE_FOCUS, tabsFor } from './role-focus.js';

vi.mock('../app/env.js', () => ({ previewMode: false, privateMode: true }));

/** The seats of the private portal, with the roles they hold (apps/engine/src/seats.ts). */
const SEATS: Readonly<Record<string, readonly string[]>> = {
  owner: ['operations', 'deal_team', 'investor_relations', 'approver', 'platform_admin', 'auditor'],
  'second look': ['deal_team', 'approver'],
  editor: ['operations', 'deal_team', 'investor_relations'],
  reviewer: ['deal_team', 'approver'],
  reader: ['viewer'],
};
const paths = (links: readonly { to: string }[]): string[] => links.map(({ to }) => to);

/*
 * The private portal keeps no bank details and has no connected system (decision 0041, D6 and
 * D11): a register of wires, a drop folder or an extraction run would be a page that can only say
 * that it has nothing. Who may do what is on the page of its team. The team makes no direct loans
 * (CLAUDE.md, section 4), so the book of them would be a page that is always empty.
 */
const NOTHING_THERE = [
  '/capital-activity/wires',
  '/capital-activity/tickets',
  '/documents/extraction',
  '/data/intake',
  '/data/weekly',
  '/data/lookthrough',
  '/admin/flags',
  '/admin/access',
  '/admin/health',
  '/analytics/credit',
];

describe('the navigation of the private portal', () => {
  it.each(Object.keys(SEATS))('leads the %s to no page that has nothing to show there', (seat) => {
    const focus = focusOf(SEATS[seat]);
    if (focus === null) throw new Error(`${seat} has a focus`);
    const nav = navFor(focus);
    const everyLink = [...nav.focus, ...nav.more, ...nav.data, ...nav.seldom];
    const tabs = [ADMIN_TABS, ANALYTICS_TABS, CAPITAL_TABS, DOCUMENTS_TABS].flatMap((row) =>
      tabsFor(row, focus),
    );
    const led = [...everyLink.map(({ href }) => href), ...paths(tabs), ...paths(focus.work)];
    for (const to of NOTHING_THERE) expect(led, to).not.toContain(to);
    // Every other area and every other data page is still there, each once.
    const kept = [...NAV_GROUPS, ...BOOK_LINKS, ...DATA_LINKS].filter(
      ({ to }) => to === '/admin/flags' || !NOTHING_THERE.includes(to),
    );
    expect(paths(everyLink).sort()).toEqual(paths(kept).sort());
  });

  it('has what is used every day in sight, in one place for every seat', () => {
    for (const roles of Object.values(SEATS)) {
      const nav = navFor(focusOf(roles));
      // No name over it: the pages of the day stand first, whoever signed in.
      expect(nav.area).toBeNull();
      expect(paths(nav.focus).slice(0, 3)).toEqual(['/', '/work', '/schedule']);
      expect(nav.more).toEqual([]);
      expect(paths(nav.data)).toEqual(['/data/add', '/data/records', '/data/missing']);
      expect(paths(nav.seldom)).toEqual([
        '/data/health',
        '/data/dictionary',
        '/data/taxonomy',
        '/data/exceptions',
        '/assistants',
        '/admin/flags',
      ]);
    }
    // The areas stand in the order of the seat.
    expect(paths(navFor(focusOf(SEATS.owner)).focus).slice(3)).toEqual([
      '/portfolio',
      '/analytics',
      '/capital-activity',
      '/valuations',
      '/documents',
      '/reporting',
      '/pipeline',
      '/sponsors',
    ]);
  });

  it('opens Admin on the audit trail', () => {
    const nav = navFor(focusOf(SEATS.owner));
    expect(nav.seldom.find((link) => link.label === 'Admin')?.href).toBe('/admin/audit');
    expect(paths(tabsFor(ADMIN_TABS, null))).toEqual([
      '/admin/audit',
      '/data/health',
      '/data/dictionary',
      '/data/taxonomy',
    ]);
  });

  it('keeps the rows of tabs that have everything', () => {
    expect(paths(tabsFor(CAPITAL_TABS, focusOf(SEATS.editor)))).toEqual([
      '/capital-activity',
      '/capital-activity/commitments',
    ]);
    expect(paths(tabsFor(DOCUMENTS_TABS, focusOf(SEATS.editor)))).toEqual([
      '/documents',
      '/documents/review',
      '/documents/expected',
    ]);
  });

  it('says nothing of money released to a person who signs a second time', () => {
    const { does, work } = ROLE_FOCUS.roles.approver ?? { does: '', work: [] };
    expect(does).not.toMatch(/ticket|wire/i);
    expect(paths(focusOf(SEATS.reviewer)?.work ?? [])).toEqual(
      paths(work).filter((to) => !NOTHING_THERE.includes(to)),
    );
  });
});
