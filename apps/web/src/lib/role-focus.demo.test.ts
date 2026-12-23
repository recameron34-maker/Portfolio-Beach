import { describe, expect, it, vi } from 'vitest';
import { BOOK_LINKS, DATA_LINKS, NAV_GROUPS, NOT_IN_DEMO } from '../app/nav.js';
import { focusOf, navFor, ROLE_FOCUS } from './role-focus.js';

vi.mock('../app/env.js', () => ({ previewMode: true, privateMode: false }));

/** The demo has no book of a team's own, so no link in it leads to one. */
describe('the navigation of the demo', () => {
  const own = [...NOT_IN_DEMO];
  const kept = DATA_LINKS.filter(({ to }) => !NOT_IN_DEMO.has(to));
  const paths = (links: readonly { to: string }[]): string[] => links.map(({ to }) => to);

  it('keeps the usual order without the files, the records, the statements and the papers', () => {
    expect(own).toEqual([...paths(BOOK_LINKS), '/data/statements', '/data/labels']);
    expect(paths(navFor(null).data)).toEqual(paths(kept));
  });

  it.each(Object.keys(ROLE_FOCUS.roles))(
    'leads %s to none of them, in the navigation or the work',
    (role) => {
      const focus = focusOf([role]);
      const nav = navFor(focus);
      const all = paths([...nav.focus, ...nav.more, ...nav.data]);
      expect([...all].sort()).toEqual(paths([...NAV_GROUPS, ...kept]).sort());
      for (const to of own) {
        expect(all).not.toContain(to);
        expect(paths(focus?.work ?? [])).not.toContain(to);
      }
      // What is left of the role's work is still worth a list.
      expect(focus?.work.length).toBeGreaterThan(0);
    },
  );
});
