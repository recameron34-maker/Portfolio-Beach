import { describe, expect, it } from 'vitest';
import { appRole } from '@pb/contracts';
import { BOOK_LINKS, DATA_LINKS, NAV_GROUPS } from '../app/nav.js';
import {
  focusOf,
  KNOWN_PATHS,
  navFor,
  orderByFocus,
  ROLE_FOCUS,
  TAB_ROWS,
  tabsFor,
} from './role-focus.js';
import { HOME_SECTIONS } from './home-cards.js';

const SIGN_IN_ROLES = appRole.options.filter((role) => role !== 'service');
const EVERY_LINK = [...NAV_GROUPS, ...BOOK_LINKS, ...DATA_LINKS];

describe('the role focus configuration (config/role_focus.json)', () => {
  it('gives every sign-in role a focus, and ranks each of them once', () => {
    expect(Object.keys(ROLE_FOCUS.roles).sort()).toEqual([...SIGN_IN_ROLES].sort());
    expect([...ROLE_FOCUS.precedence].sort()).toEqual([...SIGN_IN_ROLES].sort());
  });

  it('names only pages that exist, and never Home or My work, which always come first', () => {
    const navigable = new Set(EVERY_LINK.map((item) => item.to));
    for (const [role, focus] of Object.entries(ROLE_FOCUS.roles)) {
      expect(new Set(focus.nav).size, role).toBe(focus.nav.length);
      for (const to of focus.nav) {
        expect(navigable.has(to), `${role} nav ${to}`).toBe(true);
        expect(['/', '/work'], role).not.toContain(to);
      }
      for (const link of focus.work)
        expect(KNOWN_PATHS.has(link.to), `${role} work ${link.to}`).toBe(true);
      expect(new Set(focus.work.map((link) => link.to)).size, role).toBe(focus.work.length);
      for (const [from, to] of Object.entries(focus.landing)) {
        expect(navigable.has(from), `${role} landing ${from}`).toBe(true);
        expect(KNOWN_PATHS.has(to), `${role} landing ${to}`).toBe(true);
      }
    }
  });

  it('orders the tabs of a real tab row, each tab once', () => {
    for (const [role, focus] of Object.entries(ROLE_FOCUS.roles))
      for (const [area, order] of Object.entries(focus.tabs)) {
        const row = TAB_ROWS[area];
        expect(row, `${role} ${area}`).toBeDefined();
        expect(new Set(order).size, `${role} ${area}`).toBe(order.length);
        for (const to of order)
          expect(
            row?.some((tab) => tab.to === to),
            `${role} ${area} ${to}`,
          ).toBe(true);
      }
  });

  it('lists the work first on every home page, and only sections the page has', () => {
    for (const [role, focus] of Object.entries(ROLE_FOCUS.roles)) {
      expect(focus.home[0], role).toBe('work');
      expect(new Set(focus.home).size, role).toBe(focus.home.length);
      for (const section of focus.home) expect(HOME_SECTIONS, role).toContain(section);
    }
  });

  it('says what a role does and what each link is for, in a sentence a person would write', () => {
    for (const [role, focus] of Object.entries(ROLE_FOCUS.roles)) {
      expect(focus.does, role).toMatch(/^[A-Z].*\.$/);
      for (const link of focus.work) {
        expect(link.what.length, `${role} ${link.label}`).toBeGreaterThan(12);
        expect(link.what, `${role} ${link.label}`).not.toMatch(/\.$/);
      }
    }
  });
});

describe('focusOf', () => {
  it('takes the first configured role the user holds, and none for the service account', () => {
    expect(focusOf(['operations'])?.role).toBe('operations');
    expect(focusOf(['viewer', 'approver'])?.role).toBe('approver');
    expect(focusOf(['deal_team', 'operations'])?.role).toBe('operations');
    expect(focusOf(['service'])).toBeNull();
    expect(focusOf([])).toBeNull();
    expect(focusOf(undefined)).toBeNull();
  });
});

describe('a person who works every desk', () => {
  const EVERY_DESK = ['operations', 'deal_team', 'investor_relations'];
  const { holds, focus: whole } = ROLE_FOCUS.everyDesk;

  it('has the whole portfolio in focus, whatever else they hold', () => {
    expect([...holds].sort()).toEqual([...EVERY_DESK].sort());
    for (const roles of [EVERY_DESK, [...EVERY_DESK, 'approver', 'platform_admin', 'auditor']]) {
      const focus = focusOf(roles);
      expect(focus?.area).toBe('Portfolio team');
      expect(focus?.does).toBe(whole.does);
      expect(focus?.work).toEqual(whole.work);
    }
    // One desk less and the first configured role leads, as for everyone.
    expect(focusOf(['operations', 'deal_team'])?.area).toBe('Operations');
    expect(focusOf(['deal_team', 'approver'])?.area).toBe('Approvals');
  });

  it('is of the portfolio on Home: the figures, then what needs attention', () => {
    // Links to every page of the menu, and checks of the record, stood under it and said nothing new.
    expect(whole.home).toEqual(['tiles', 'attention', 'capital', 'exposure', 'trend']);
  });

  it('leads to what the book still lacks right after the way to add files', () => {
    // These people keep the whole record: what a file left out is their next piece of work.
    expect(whole.work.slice(0, 3).map((link) => link.to)).toEqual([
      '/data/add',
      '/data/missing',
      '/data/records',
    ]);
  });

  it('names only pages that exist, each once', () => {
    const navigable = new Set(EVERY_LINK.map((item) => item.to));
    for (const to of whole.nav) expect(navigable.has(to), to).toBe(true);
    for (const link of whole.work) expect(KNOWN_PATHS.has(link.to), link.to).toBe(true);
    expect(new Set(whole.nav).size).toBe(whole.nav.length);
    expect(new Set(whole.work.map((link) => link.to)).size).toBe(whole.work.length);
    expect(whole.work[0]?.to).toBe('/data/add');
    for (const link of whole.work) expect(link.what, link.label).not.toMatch(/\.$/);
  });

  it('calls those three as the Data menu does', () => {
    const menu = [...BOOK_LINKS, ...DATA_LINKS].slice(0, 3);
    const lead = whole.work.slice(0, 3).map(({ to, label }) => ({ to, label }));
    expect(lead).toHaveLength(menu.length);
    expect(lead).toEqual(expect.arrayContaining(menu));
  });
});

describe('navFor', () => {
  const paths = (links: { to: string }[]): string[] => links.map((link) => link.to);
  /** What stands before the areas of every role. */
  const FIRST = ['/', '/work', '/schedule'];

  it('keeps the usual order when there is no focus', () => {
    const nav = navFor(null);
    expect(nav.area).toBeNull();
    expect(paths(nav.focus)).toEqual(NAV_GROUPS.map((g) => g.to));
    expect(nav.more).toEqual([]);
    expect(paths(nav.data)).toEqual([...BOOK_LINKS, ...DATA_LINKS].map((g) => g.to));
  });

  it.each(SIGN_IN_ROLES)('puts the areas of %s first and leaves nothing out', (role) => {
    const focus = focusOf([role]);
    if (focus === null) throw new Error(`${role} has a focus`);
    const nav = navFor(focus);
    expect(nav.area).toBe(focus.area);
    expect(paths(nav.focus)).toEqual([...FIRST, ...focus.nav]);
    const all = [...nav.focus, ...nav.more, ...nav.data];
    expect(paths(all).sort()).toEqual(EVERY_LINK.map((g) => g.to).sort());
    expect(new Set(paths(all)).size).toBe(all.length);
    // The rest keeps the usual order.
    expect(paths(nav.more)).toEqual(
      NAV_GROUPS.map((g) => g.to).filter((to) => !FIRST.includes(to) && !focus.nav.includes(to)),
    );
  });

  it('brings the Data links a role works in into its own group', () => {
    const nav = navFor(focusOf(['operations']));
    expect(paths(nav.focus)).toContain('/data/intake');
    expect(paths(nav.data)).not.toContain('/data/intake');
    expect(paths(nav.data)).toContain('/data/dictionary');
  });

  it('has what is missing right after the files and the records that close it, for every role', () => {
    for (const role of ['approver', 'investor_relations', 'auditor', 'viewer', 'platform_admin'])
      expect(paths(navFor(focusOf([role])).data)[2], role).toBe('/data/missing');
    for (const role of ['operations', 'deal_team']) {
      const focus = focusOf([role]);
      expect(paths(navFor(focus).data)[0], role).toBe('/data/missing');
      // Those who fill the book have it among their work too, before the records themselves.
      const work = paths(focus?.work ?? []);
      expect(work.indexOf('/data/missing'), role).toBeGreaterThanOrEqual(0);
      expect(work.indexOf('/data/missing'), role).toBeLessThan(work.indexOf('/data/records'));
    }
  });

  it('leads the Data group with the files and the records, unless the role has them in its own', () => {
    for (const role of ['approver', 'investor_relations', 'auditor', 'viewer', 'platform_admin'])
      expect(paths(navFor(focusOf([role])).data).slice(0, 2), role).toEqual([
        '/data/add',
        '/data/records',
      ]);
    // Whoever fills the book finds both in the role's own order.
    const operations = navFor(focusOf(['operations']));
    expect(paths(operations.focus).slice(0, 4)).toEqual([...FIRST, '/data/add']);
    expect(paths(operations.focus)).toContain('/data/records');
    const dealTeam = navFor(focusOf(['deal_team']));
    expect(paths(dealTeam.focus).slice(-2)).toEqual(['/data/records', '/data/add']);
    for (const { data } of [operations, dealTeam])
      for (const { to } of BOOK_LINKS) expect(paths(data)).not.toContain(to);
  });

  it('sends the auditor from the Admin link to the audit trail, under the same name', () => {
    const admin = navFor(focusOf(['auditor'])).focus.find((link) => link.to === '/admin/flags');
    expect(admin).toEqual({ to: '/admin/flags', label: 'Admin', href: '/admin/audit' });
    const other = navFor(focusOf(['platform_admin'])).focus.find(
      (link) => link.to === '/admin/flags',
    );
    expect(other?.href).toBe('/admin/flags');
  });
});

describe('tabsFor and orderByFocus', () => {
  const row = [{ to: '/a' }, { to: '/a/b' }, { to: '/a/c' }, { to: '/a/d' }];

  it('puts the listed items first and keeps the rest in their usual order', () => {
    expect(orderByFocus(row, ['/a/c', '/a']).map((t) => t.to)).toEqual([
      '/a/c',
      '/a',
      '/a/b',
      '/a/d',
    ]);
    expect(orderByFocus(row, ['/nowhere']).map((t) => t.to)).toEqual(row.map((t) => t.to));
  });

  it('orders the row a configured order belongs to, and leaves every other row alone', () => {
    const operations = focusOf(['operations']);
    const capital = TAB_ROWS['/capital-activity'] ?? [];
    expect(tabsFor(capital, operations).map((t) => t.to)).toEqual([
      '/capital-activity',
      '/capital-activity/tickets',
      '/capital-activity/wires',
      '/capital-activity/commitments',
    ]);
    const analytics = TAB_ROWS['/analytics'] ?? [];
    expect(tabsFor(analytics, operations)).toEqual([...analytics]);
    expect(tabsFor(capital, null)).toEqual([...capital]);
    expect(tabsFor(row, operations)).toEqual(row);
  });
});

describe('the client packages in the role focus (decision 0024)', () => {
  const reporting = TAB_ROWS['/reporting'] ?? [];
  const PACKAGES = '/reporting/packages';

  it('opens Reporting on the packages for the two roles that move them through the gate', () => {
    for (const role of ['investor_relations', 'approver'])
      expect(
        tabsFor(reporting, focusOf([role])).map((t) => t.to),
        role,
      ).toEqual([PACKAGES, '/reporting', '/reporting/clients', '/reporting/disclosures']);
    // Every other role keeps the usual order: the weekly report, then the packages.
    for (const role of ['operations', 'deal_team', 'auditor', 'viewer', 'platform_admin'])
      expect(
        tabsFor(reporting, focusOf([role])).map((t) => t.to),
        role,
      ).toEqual(['/reporting', PACKAGES, '/reporting/clients', '/reporting/disclosures']);
  });

  it('lists them first in the work of investor relations, and after the trade tickets for an approver', () => {
    expect(ROLE_FOCUS.roles.investor_relations?.work[0]).toEqual({
      to: PACKAGES,
      label: 'Client packages',
      what: "Start a client's quarterly package, run the checks and release it",
    });
    const approver = ROLE_FOCUS.roles.approver?.work ?? [];
    const at = approver.findIndex((link) => link.to === PACKAGES);
    expect(approver[at - 1]?.to).toBe('/capital-activity/tickets');
    expect(approver[at]).toEqual({
      to: PACKAGES,
      label: 'Client packages',
      what: 'Decide on failed checks and approve the packages in review',
    });
  });

  it('gives the roles that only read packages no work link: they use the Reporting tab', () => {
    for (const role of ['operations', 'auditor', 'deal_team', 'viewer', 'platform_admin'])
      expect(
        ROLE_FOCUS.roles[role]?.work.some((link) => link.to === PACKAGES),
        role,
      ).toBe(false);
    // No landing changes: the Reporting link still opens the weekly report for every role.
    for (const [role, focus] of Object.entries(ROLE_FOCUS.roles))
      expect(focus.landing['/reporting'], role).toBeUndefined();
  });
});
